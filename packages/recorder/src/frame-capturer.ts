import type { IBuffer, IBufferCell } from '@xterm/headless';
import {
  type CellData,
  type FrameSnapshot,
  type CursorState,
  type RecordingEvent,
  type ThemeConfig,
  serializeCell,
  emptySnapshot,
  computeDiff,
  shouldUseFull,
} from '@replay/core';

/**
 * Reads the xterm.js buffer and produces frame events (full or diff).
 */
export class FrameCapturer {
  private prevSnapshot: FrameSnapshot | null = null;
  private prevCursor: CursorState | null = null;
  private frameIndex = 0;

  constructor(
    private cols: number,
    private rows: number,
  ) {}

  /**
   * Capture the current buffer state and produce recording events.
   */
  capture(buffer: IBuffer, timestampMs: number, cursorHidden?: boolean): RecordingEvent[] {
    const events: RecordingEvent[] = [];
    const snapshot = this.snapshotBuffer(buffer);
    const visible = !(cursorHidden ?? false);
    const cursor: CursorState = [buffer.cursorX, buffer.cursorY, visible];

    if (this.frameIndex === 0 || this.prevSnapshot === null) {
      // First frame is always full
      events.push([timestampMs, 'full', snapshot]);
    } else {
      const diff = computeDiff(this.prevSnapshot, snapshot);

      if (diff.length === 0) {
        // No visual change — only emit cursor if it moved
      } else if (shouldUseFull(diff, this.cols * this.rows)) {
        events.push([timestampMs, 'full', snapshot]);
      } else {
        events.push([timestampMs, 'diff', diff]);
      }
    }

    // Emit cursor event if changed
    if (
      !this.prevCursor ||
      cursor[0] !== this.prevCursor[0] ||
      cursor[1] !== this.prevCursor[1] ||
      cursor[2] !== this.prevCursor[2]
    ) {
      events.push([timestampMs, 'cursor', cursor]);
    }

    this.prevSnapshot = snapshot;
    this.prevCursor = cursor;
    this.frameIndex++;

    return events;
  }

  /**
   * Read every cell from the buffer into a FrameSnapshot.
   */
  private snapshotBuffer(buffer: IBuffer): FrameSnapshot {
    const snapshot: FrameSnapshot = [];

    for (let r = 0; r < this.rows; r++) {
      const line = buffer.getLine(r);
      const row: CellData[] = [];

      if (!line) {
        // Shouldn't happen, but fill with empty cells
        for (let c = 0; c < this.cols; c++) {
          row.push(['', 0, 0, 0]);
        }
        snapshot.push(row);
        continue;
      }

      // Reuse a single cell object to avoid allocation
      let reusableCell: IBufferCell | undefined;

      for (let c = 0; c < this.cols; c++) {
        const cell = line.getCell(c, reusableCell);
        if (!cell) {
          row.push(['', 0, 0, 0]);
          continue;
        }
        reusableCell = cell;
        row.push(serializeCell(cell));
      }

      snapshot.push(row);
    }

    return snapshot;
  }

  /**
   * Update dimensions (after resize).
   */
  updateDimensions(cols: number, rows: number): void {
    this.cols = cols;
    this.rows = rows;
    // Force next frame to be full since dimensions changed
    this.prevSnapshot = null;
  }
}
