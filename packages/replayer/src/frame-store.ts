import {
  type RecordingHeader,
  type RecordingEvent,
  type FrameSnapshot,
  type CursorState,
  type CellData,
  type DiffRun,
  ATTR_BOLD,
  applyDiff,
  emptySnapshot,
} from '@replay/core';

export interface MaterializedFrame {
  snapshot: FrameSnapshot;
  cursor: CursorState;
  timeMs: number;
  title?: string;
  /** Visual frame index */
  frameIndex: number;
}

export interface LoadOptions {
  /** Max idle gap in ms. Gaps larger than this are compressed. Default: 2000 */
  maxIdleMs?: number;
}

/**
 * Loads a recording and materializes frames on demand.
 * Builds a keyframe index for fast seeking.
 */
export class FrameStore {
  private _header!: RecordingHeader;
  private events: RecordingEvent[] = [];

  /** Maps event index to the full-frame snapshot at that index */
  private keyframes = new Map<number, FrameSnapshot>();
  /** Event indices that are full frames or diffs (visual events) */
  private visualEventIndices: number[] = [];
  /** LRU cache of recently materialized frames */
  private cache = new Map<number, MaterializedFrame>();
  private cacheMaxSize = 64;

  get header(): RecordingHeader {
    return this._header;
  }

  get duration(): number {
    if (this.events.length === 0) return 0;
    return this.events[this.events.length - 1][0];
  }

  get eventCount(): number {
    return this.events.length;
  }

  get frameCount(): number {
    return this.visualEventIndices.length;
  }

  /**
   * Load a recording from NDJSON text.
   */
  load(ndjson: string, options: LoadOptions = {}): void {
    const maxIdle = options.maxIdleMs ?? 2000;
    const lines = ndjson.trim().split('\n');
    if (lines.length === 0) throw new Error('Empty recording');

    this._header = JSON.parse(lines[0]) as RecordingHeader;
    this.events = [];
    this.keyframes.clear();
    this.visualEventIndices = [];
    this.cache.clear();

    // First pass: parse all events
    const rawEvents: RecordingEvent[] = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      try {
        rawEvents.push(JSON.parse(line) as RecordingEvent);
      } catch {
        console.warn(`[replay] skipping corrupted line ${i}`);
      }
    }

    // Second pass: compress idle gaps
    if (rawEvents.length > 0) {
      let timeShift = 0;
      let prevTime = rawEvents[0][0];

      for (const event of rawEvents) {
        const originalTime = event[0];
        const gap = originalTime - prevTime;
        if (gap > maxIdle) {
          timeShift += gap - maxIdle;
        }
        prevTime = originalTime;

        // Apply time shift
        const adjusted: RecordingEvent = [originalTime - timeShift, event[1], event[2]] as RecordingEvent;

        const eventIndex = this.events.length;
        this.events.push(adjusted);

        const type = adjusted[1];
        if (type === 'full' || type === 'diff') {
          this.visualEventIndices.push(eventIndex);
          if (type === 'full') {
            this.keyframes.set(eventIndex, adjusted[2] as FrameSnapshot);
          }
        }
      }

      if (timeShift > 0) {
        console.log(`[replay] compressed ${(timeShift / 1000).toFixed(1)}s of idle time`);
      }
    }

    this.cleanArtifacts();
  }

  /**
   * Load from a URL (fetches the recording).
   */
  async loadUrl(url: string): Promise<void> {
    const response = await fetch(url);
    const text = await response.text();
    this.load(text);
  }

  /**
   * Get the materialized frame at a given playback time.
   * Uses binary search for efficiency.
   */
  getFrameAtTime(timeMs: number): MaterializedFrame {
    if (this.visualEventIndices.length === 0) {
      return { snapshot: emptySnapshot(this._header.height, this._header.width), cursor: [0, 0, false], timeMs: 0, frameIndex: 0 };
    }

    // Binary search for the last visual event at or before timeMs
    let lo = 0;
    let hi = this.visualEventIndices.length - 1;
    let result = 0;

    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const eventIdx = this.visualEventIndices[mid];
      if (this.events[eventIdx][0] <= timeMs) {
        result = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    return this.getFrameAtIndex(result);
  }

  /**
   * Get the materialized frame at a given visual frame index.
   */
  getFrameAtIndex(frameIndex: number): MaterializedFrame {
    frameIndex = Math.max(0, Math.min(frameIndex, this.visualEventIndices.length - 1));

    const cached = this.cache.get(frameIndex);
    if (cached) return cached;

    const eventIndex = this.visualEventIndices[frameIndex];
    const frame = this.materialize(eventIndex);

    // Find the most recent cursor event at or before this event
    const cursor = this.findCursorAt(eventIndex);
    const title = this.findTitleAt(eventIndex);
    const timeMs = this.events[eventIndex][0];

    const result: MaterializedFrame = { snapshot: frame, cursor, timeMs, title, frameIndex };

    // LRU cache management
    if (this.cache.size >= this.cacheMaxSize) {
      const firstKey = this.cache.keys().next().value!;
      this.cache.delete(firstKey);
    }
    this.cache.set(frameIndex, result);

    return result;
  }

  /**
   * Find the most recent title at or before a given event index.
   */
  private findTitleAt(eventIndex: number): string | undefined {
    for (let i = eventIndex; i >= 0; i--) {
      if (this.events[i][1] === 'title') {
        return this.events[i][2] as string;
      }
    }
    return undefined;
  }

  /**
   * Strip ^C% terminal artifacts from all visual events in-place.
   *
   * The pattern is three consecutive cells on any row:
   *   col N: char '^'
   *   col N+1: char 'C'
   *   col N+2: char '%'
   *
   * When found, all three cells are blanked to ['', 0, 0, 0].
   *
   * Also cleans a lone '%' with ATTR_BOLD at col 0 when preceded by
   * '^C' on the same row (zsh's no-trailing-newline marker).
   */
  private cleanArtifacts(): void {
    const blank: CellData = ['', 0, 0, 0];

    const cleanRow = (cells: CellData[]): void => {
      let hasCtrlC = false;

      // First pass: blank ^C% triplets and note if ^C appears
      for (let c = 0; c <= cells.length - 3; c++) {
        if (
          cells[c][0] === '^' &&
          cells[c + 1][0] === 'C' &&
          cells[c + 2][0] === '%'
        ) {
          cells[c] = [...blank];
          cells[c + 1] = [...blank];
          cells[c + 2] = [...blank];
          hasCtrlC = true;
        }
      }

      // Also detect standalone ^C (without adjacent %)
      if (!hasCtrlC) {
        for (let c = 0; c <= cells.length - 2; c++) {
          if (cells[c][0] === '^' && cells[c + 1][0] === 'C') {
            hasCtrlC = true;
            break;
          }
        }
      }

      // If ^C appeared on this row, blank a lone bold '%' at col 0
      if (
        hasCtrlC &&
        cells.length > 0 &&
        cells[0][0] === '%' &&
        (cells[0][3] & ATTR_BOLD) !== 0
      ) {
        cells[0] = [...blank];
      }
    };

    for (const event of this.events) {
      const type = event[1];

      if (type === 'full') {
        const snapshot = event[2] as FrameSnapshot;
        for (const row of snapshot) {
          cleanRow(row);
        }
      } else if (type === 'diff') {
        const runs = event[2] as DiffRun[];

        // Track which rows contain ^C (for lone % cleanup)
        const rowsWithCtrlC = new Set<number>();
        // Track runs that have a bold '%' at col 0 (for lone % cleanup)
        const boldPercentRuns: Array<{ run: DiffRun; cellIndex: number }> = [];

        for (const run of runs) {
          const rowIdx = run[0] as number;
          const startCol = run[1] as number;
          const cellCount = run.length - 2;

          // Check consecutive cells within this run for the ^C% pattern
          for (let i = 0; i <= cellCount - 3; i++) {
            const cell = run[i + 2] as CellData;
            const next = run[i + 3] as CellData;
            const next2 = run[i + 4] as CellData;
            if (
              cell[0] === '^' &&
              next[0] === 'C' &&
              next2[0] === '%'
            ) {
              run[i + 2] = [...blank];
              run[i + 3] = [...blank];
              run[i + 4] = [...blank];
              rowsWithCtrlC.add(rowIdx);
            }
          }

          // Detect standalone ^C within the run
          for (let i = 0; i <= cellCount - 2; i++) {
            const cell = run[i + 2] as CellData;
            const next = run[i + 3] as CellData;
            if (cell[0] === '^' && next[0] === 'C') {
              rowsWithCtrlC.add(rowIdx);
            }
          }

          // Track bold '%' at col 0
          if (startCol === 0 && cellCount > 0) {
            const firstCell = run[2] as CellData;
            if (firstCell[0] === '%' && (firstCell[3] & ATTR_BOLD) !== 0) {
              boldPercentRuns.push({ run, cellIndex: 2 });
            }
          }
        }

        // Clean lone bold '%' at col 0 on rows that also had ^C
        for (const { run, cellIndex } of boldPercentRuns) {
          const rowIdx = run[0] as number;
          if (rowsWithCtrlC.has(rowIdx)) {
            run[cellIndex] = [...blank];
          }
        }
      }
    }
  }

  /**
   * Materialize a frame by finding the nearest keyframe and applying diffs.
   */
  private materialize(targetEventIndex: number): FrameSnapshot {
    const targetEvent = this.events[targetEventIndex];

    if (targetEvent[1] === 'full') {
      return targetEvent[2] as FrameSnapshot;
    }

    // Find the nearest preceding keyframe
    let keyframeIndex = -1;
    for (let i = targetEventIndex; i >= 0; i--) {
      if (this.keyframes.has(i)) {
        keyframeIndex = i;
        break;
      }
    }

    let snapshot: FrameSnapshot;
    if (keyframeIndex === -1) {
      snapshot = emptySnapshot(this._header.height, this._header.width);
    } else {
      // Deep clone the keyframe
      snapshot = this.keyframes.get(keyframeIndex)!.map(row => [...row]);
    }

    // Apply diffs from keyframe to target
    for (let i = keyframeIndex + 1; i <= targetEventIndex; i++) {
      const event = this.events[i];
      if (event[1] === 'diff') {
        snapshot = applyDiff(snapshot, event[2] as DiffRun[]);
      } else if (event[1] === 'full') {
        snapshot = (event[2] as FrameSnapshot).map(row => [...row]);
      }
    }

    return snapshot;
  }

  /**
   * Find the most recent cursor state at or before a given event index.
   */
  private findCursorAt(eventIndex: number): CursorState {
    for (let i = eventIndex; i >= 0; i--) {
      if (this.events[i][1] === 'cursor') {
        return this.events[i][2] as CursorState;
      }
    }
    return [0, 0, false]; // hidden by default
  }
}
