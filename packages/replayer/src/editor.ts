import type { CellData, FrameSnapshot, CursorState } from '@replay/core';
import { COLOR_DEFAULT } from '@replay/core';
import type { CanvasRenderer } from './canvas-renderer.js';
import type { FontMetrics } from './font-metrics.js';
import type { Player } from './player.js';

export interface CellEdit {
  /** Visual frame index where the edit starts */
  fromFrame: number;
  row: number;
  col: number;
  /** Original cell value (for undo) */
  original: CellData;
  /** New cell value */
  replacement: CellData;
}

/**
 * Inline editor for terminal recordings.
 * Click on text to position cursor, type to replace characters.
 * Edits propagate forward until the cell changes naturally.
 */
export class Editor {
  private edits: CellEdit[] = [];
  private active = false;
  private cursorRow = -1;
  private cursorCol = -1;
  private canvas!: HTMLCanvasElement;
  private metrics!: FontMetrics;
  private padding = 0;
  private chromeHeight = 0;

  constructor(private player: Player) {}

  /**
   * Enable edit mode — adds click and keyboard handlers to the canvas.
   */
  enable(): void {
    if (this.active) return;
    this.active = true;

    this.canvas = this.player.getCanvas();
    // Access renderer internals via the player
    const renderer = (this.player as any).renderer;
    this.metrics = renderer.metrics;
    this.padding = renderer.padding;
    this.chromeHeight = renderer.chromeHeight;

    this.canvas.style.cursor = 'text';
    this.canvas.addEventListener('click', this.onClick);
    document.addEventListener('keydown', this.onKeyDown);

    this.player.pause();
  }

  /**
   * Disable edit mode.
   */
  disable(): void {
    if (!this.active) return;
    this.active = false;
    this.cursorRow = -1;
    this.cursorCol = -1;

    this.canvas.style.cursor = '';
    this.canvas.removeEventListener('click', this.onClick);
    document.removeEventListener('keydown', this.onKeyDown);

    // Re-render to clear edit cursor
    this.renderCurrentWithEdits();
  }

  /**
   * Get all edits.
   */
  getEdits(): CellEdit[] {
    return [...this.edits];
  }

  /**
   * Apply all edits to an NDJSON string, returning edited NDJSON.
   */
  bake(ndjson: string): string {
    if (this.edits.length === 0) return ndjson;

    const lines = ndjson.trim().split('\n');
    const header = lines[0];

    // Parse events
    const events: any[] = [];
    for (let i = 1; i < lines.length; i++) {
      try { events.push(JSON.parse(lines[i])); } catch { events.push(null); }
    }

    // Build a map: which visual frame index corresponds to which event index
    let visualIdx = 0;
    const visualToEvent: number[] = [];
    for (let i = 0; i < events.length; i++) {
      if (!events[i]) continue;
      const type = events[i][1];
      if (type === 'full' || type === 'diff') {
        visualToEvent.push(i);
        visualIdx++;
      }
    }

    // For each edit, apply to all frames from fromFrame onward
    // until we find a frame that naturally changes that cell
    for (const edit of this.edits) {
      for (let vi = edit.fromFrame; vi < visualToEvent.length; vi++) {
        const ei = visualToEvent[vi];
        const ev = events[ei];
        if (!ev) continue;

        if (ev[1] === 'full') {
          const snap = ev[2];
          if (snap[edit.row] && snap[edit.row][edit.col]) {
            // Check if this frame naturally changed the cell (after the edit frame)
            if (vi > edit.fromFrame) {
              const orig = snap[edit.row][edit.col];
              if (orig[0] !== edit.original[0] || orig[1] !== edit.original[1]) {
                break; // Cell was naturally changed, stop propagating
              }
            }
            snap[edit.row][edit.col] = edit.replacement;
          }
        }

        if (ev[1] === 'diff') {
          const runs = ev[2];
          // Check if any run touches this cell
          let touchesCell = false;
          for (const run of runs) {
            const [row, col, ...cells] = run;
            if (row === edit.row) {
              const endCol = col + cells.length;
              if (edit.col >= col && edit.col < endCol) {
                if (vi > edit.fromFrame) {
                  touchesCell = true;
                  break; // Cell naturally changed
                }
                // Edit this cell in the diff
                cells[edit.col - col] = edit.replacement;
              }
            }
          }
          if (touchesCell) break;
        }

        events[ei] = ev;
      }
    }

    // Rebuild NDJSON
    const result = [header];
    for (let i = 0; i < events.length; i++) {
      if (events[i] === null) {
        result.push(lines[i + 1]); // Keep corrupted lines as-is
      } else {
        result.push(JSON.stringify(events[i]));
      }
    }
    return result.join('\n') + '\n';
  }

  /**
   * Apply edits as overlays on a materialized frame.
   */
  applyOverlays(snapshot: FrameSnapshot, frameIndex: number): FrameSnapshot {
    if (this.edits.length === 0) return snapshot;

    // Clone only if needed
    let cloned = false;
    let result = snapshot;

    for (const edit of this.edits) {
      if (frameIndex >= edit.fromFrame) {
        if (!cloned) {
          result = snapshot.map(row => [...row]);
          cloned = true;
        }
        if (result[edit.row]) {
          // Check if cell still matches the original (hasn't been naturally changed)
          const current = result[edit.row][edit.col];
          if (
            current[0] === edit.original[0] &&
            current[1] === edit.original[1] &&
            current[2] === edit.original[2]
          ) {
            result[edit.row][edit.col] = edit.replacement;
          }
        }
      }
    }

    return result;
  }

  private onClick = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Convert to cell coordinates
    const col = Math.floor((x - this.padding) / this.metrics.cellWidth);
    const row = Math.floor((y - this.padding - this.chromeHeight) / this.metrics.cellHeight);

    const header = this.player.getHeader();
    if (row >= 0 && row < header.height && col >= 0 && col < header.width) {
      this.cursorRow = row;
      this.cursorCol = col;
      this.renderCurrentWithEdits();
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.cursorRow < 0) return;

    const header = this.player.getHeader();

    if (e.key === 'Escape') {
      this.disable();
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (this.cursorCol > 0) this.cursorCol--;
      this.renderCurrentWithEdits();
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (this.cursorCol < header.width - 1) this.cursorCol++;
      this.renderCurrentWithEdits();
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.cursorRow > 0) this.cursorRow--;
      this.renderCurrentWithEdits();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (this.cursorRow < header.height - 1) this.cursorRow++;
      this.renderCurrentWithEdits();
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      if (this.cursorCol > 0) {
        this.cursorCol--;
        this.editCell(this.cursorRow, this.cursorCol, '');
      }
      return;
    }

    if (e.key === 'Delete') {
      e.preventDefault();
      this.editCell(this.cursorRow, this.cursorCol, '');
      return;
    }

    // Printable character
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      this.editCell(this.cursorRow, this.cursorCol, e.key);
      if (this.cursorCol < header.width - 1) this.cursorCol++;
      return;
    }
  };

  private editCell(row: number, col: number, char: string): void {
    const frame = this.player.getCurrentFrame();
    if (!frame) return;

    const currentFrameIndex = this.player.getCurrentFrameIndex();
    const snapshot = this.applyOverlays(frame.snapshot, currentFrameIndex);
    const original = snapshot[row][col];

    // Create replacement cell: keep original colors/attrs, change char
    const replacement: CellData = [
      char || '',
      char ? original[1] || COLOR_DEFAULT : COLOR_DEFAULT,
      original[2],
      char ? original[3] : 0,
    ];

    // Check if there's already an edit for this cell at this frame
    const existing = this.edits.findIndex(
      e => e.fromFrame === currentFrameIndex && e.row === row && e.col === col
    );
    if (existing >= 0) {
      this.edits[existing].replacement = replacement;
    } else {
      this.edits.push({
        fromFrame: currentFrameIndex,
        row,
        col,
        original: frame.snapshot[row][col], // Original from the un-edited frame
        replacement,
      });
    }

    this.renderCurrentWithEdits();
  }

  private renderCurrentWithEdits(): void {
    const frame = this.player.getCurrentFrame();
    if (!frame) return;

    const frameIndex = this.player.getCurrentFrameIndex();
    const edited = this.applyOverlays(frame.snapshot, frameIndex);

    // Use the edit cursor position instead of the recording's cursor
    const cursor: CursorState = this.cursorRow >= 0
      ? [this.cursorCol, this.cursorRow, true]
      : frame.cursor;

    const renderer = (this.player as any).renderer;
    renderer.renderFrame(edited, cursor);
  }
}
