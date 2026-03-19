import { createRequire } from 'module';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import type { CellData, FrameSnapshot } from '@replay/core';
import {
  COLOR_DEFAULT,
  COLOR_RGB_FLAG,
  ATTR_BOLD,
  ATTR_ITALIC,
  ATTR_DIM,
  ATTR_UNDERLINE,
  ATTR_BLINK,
  ATTR_INVERSE,
  ATTR_STRIKETHROUGH,
  ATTR_OVERLINE,
  ATTR_WIDE,
} from '@replay/core';
import type { Recording, TimedEvent } from './recording.js';

// Load xterm-headless via require (CJS module)
const __dirname = dirname(fileURLToPath(import.meta.url));
const req = createRequire(resolve(__dirname, '../package.json'));
const { Terminal } = req('@xterm/headless');

function encodeColor(color: number, isRGB: boolean, isPalette: boolean, isDefault: boolean): number {
  if (isDefault) return COLOR_DEFAULT;
  if (isRGB) return COLOR_RGB_FLAG | color;
  if (isPalette) return color + 1;
  return COLOR_DEFAULT;
}

function serializeCell(cell: any): CellData {
  const char = cell.getChars();
  const fg = encodeColor(cell.getFgColor(), cell.isFgRGB(), cell.isFgPalette(), cell.isFgDefault());
  const bg = encodeColor(cell.getBgColor(), cell.isBgRGB(), cell.isBgPalette(), cell.isBgDefault());

  let attrs = 0;
  if (cell.isBold()) attrs |= ATTR_BOLD;
  if (cell.isItalic()) attrs |= ATTR_ITALIC;
  if (cell.isDim()) attrs |= ATTR_DIM;
  if (cell.isUnderline()) attrs |= ATTR_UNDERLINE;
  if (cell.isBlink()) attrs |= ATTR_BLINK;
  if (cell.isInverse()) attrs |= ATTR_INVERSE;
  if (cell.isStrikethrough()) attrs |= ATTR_STRIKETHROUGH;
  if (cell.isOverline()) attrs |= ATTR_OVERLINE;
  if (cell.getWidth() === 2) attrs |= ATTR_WIDE;

  return [char, fg, bg, attrs];
}

function snapshotBuffer(buffer: any, cols: number, rows: number): FrameSnapshot {
  const snapshot: FrameSnapshot = [];
  let reusableCell: any;
  for (let r = 0; r < rows; r++) {
    const line = buffer.getLine(r);
    const row: CellData[] = [];
    if (!line) {
      for (let c = 0; c < cols; c++) row.push(['', 0, 0, 0]);
      snapshot.push(row);
      continue;
    }
    for (let c = 0; c < cols; c++) {
      const cell = line.getCell(c, reusableCell);
      if (!cell) { row.push(['', 0, 0, 0]); continue; }
      reusableCell = cell;
      row.push(serializeCell(cell));
    }
    snapshot.push(row);
  }
  return snapshot;
}

function cellsEqual(a: CellData, b: CellData): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function computeDiff(prev: FrameSnapshot, curr: FrameSnapshot) {
  const runs: any[] = [];
  for (let r = 0; r < curr.length; r++) {
    let c = 0;
    while (c < curr[r].length) {
      if (prev[r] && cellsEqual(prev[r][c], curr[r][c])) { c++; continue; }
      const startCol = c;
      const cells: CellData[] = [];
      while (c < curr[r].length && !(prev[r] && cellsEqual(prev[r][c], curr[r][c]))) {
        cells.push(curr[r][c]);
        c++;
      }
      runs.push([r, startCol, ...cells]);
    }
  }
  return runs;
}

export interface RerenderOptions {
  onProgress?: (current: number, total: number) => void;
  /** Time ranges to mute — process "o" events but don't emit frames */
  muteRanges?: Array<{ start: number; end: number }>;
}

/**
 * Re-render a recording from its "o" (output) events.
 * Feeds output through xterm-headless and captures new screen snapshots.
 * Returns a new Recording with fresh frame/cursor/title events.
 */
export async function rerender(rec: Recording, opts: RerenderOptions = {}): Promise<Recording> {
  const { Recording: RecordingClass } = await import('./recording.js');
  const COLS = rec.header.width;
  const ROWS = rec.header.height;

  const outputEvents = rec.events.filter(ev => ev.type === 'o');
  if (outputEvents.length === 0) {
    throw new Error('No "o" (output) events found');
  }

  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true, scrollback: 0 });

  const newEvents: TimedEvent[] = [];
  let prevSnapshot: FrameSnapshot | null = null;
  let lastTitle: string | null = null;

  term.onTitleChange((title: string) => { lastTitle = title; });

  function writeAndWait(data: string): Promise<void> {
    return new Promise(resolve => { term.write(data, resolve); });
  }

  const muteRanges = opts.muteRanges ?? [];
  function isMuted(time: number): boolean {
    return muteRanges.some(r => time >= r.start && time < r.end);
  }

  for (let i = 0; i < outputEvents.length; i++) {
    const { time, data } = outputEvents[i];

    // Always process through xterm (builds terminal state)
    await writeAndWait(data);

    // But only emit frames for non-muted ranges
    if (isMuted(time)) {
      // Keep the "o" event for future re-renders but skip frame capture
      newEvents.push({ time, type: 'o', data });
      if (lastTitle !== null) {
        newEvents.push({ time, type: 'title', data: lastTitle });
        lastTitle = null;
      }
      if (opts.onProgress && (i + 1) % 100 === 0) {
        opts.onProgress(i + 1, outputEvents.length);
      }
      continue;
    }

    const buffer = term.buffer.active;
    const snapshot = snapshotBuffer(buffer, COLS, ROWS);
    const hidden = (term as any)._core?.coreService?.isCursorHidden ?? false;
    const cursor = [buffer.cursorX, buffer.cursorY, !hidden];

    if (prevSnapshot === null) {
      newEvents.push({ time, type: 'full', data: snapshot });
    } else {
      const diff = computeDiff(prevSnapshot, snapshot);
      if (diff.length > 0) {
        const totalCells = COLS * ROWS;
        let diffCells = 0;
        for (const run of diff) diffCells += run.length - 2;
        if (diffCells > totalCells * 0.5) {
          newEvents.push({ time, type: 'full', data: snapshot });
        } else {
          newEvents.push({ time, type: 'diff', data: diff });
        }
      }
    }

    newEvents.push({ time, type: 'cursor', data: cursor });

    if (lastTitle !== null) {
      newEvents.push({ time, type: 'title', data: lastTitle });
      lastTitle = null;
    }

    newEvents.push({ time, type: 'o', data });
    prevSnapshot = snapshot;

    if (opts.onProgress && (i + 1) % 100 === 0) {
      opts.onProgress(i + 1, outputEvents.length);
    }
  }

  term.dispose();
  return new RecordingClass(rec.header, newEvents);
}
