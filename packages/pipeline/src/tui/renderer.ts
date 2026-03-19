import type { CellData, FrameSnapshot, CursorState } from '@replay/core';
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
} from '@replay/core';
import type { TuiState } from './state.js';

// --- ANSI rendering (adapted from packages/recorder/src/play.ts) ---

function colorToAnsi(encoded: number, isFg: boolean): string {
  if (encoded === COLOR_DEFAULT) return '';

  const base = isFg ? 38 : 48;

  if (encoded & COLOR_RGB_FLAG) {
    const rgb = encoded & 0xffffff;
    const r = (rgb >> 16) & 0xff;
    const g = (rgb >> 8) & 0xff;
    const b = rgb & 0xff;
    return `\x1b[${base};2;${r};${g};${b}m`;
  }

  // Palette (1-indexed in our encoding)
  const idx = encoded - 1;
  if (idx < 8) return `\x1b[${isFg ? 30 + idx : 40 + idx}m`;
  if (idx < 16) return `\x1b[${isFg ? 90 + (idx - 8) : 100 + (idx - 8)}m`;
  return `\x1b[${base};5;${idx}m`;
}

function cellToAnsi(cell: CellData): string {
  const [char, fg, bg, attrs] = cell;
  let seq = '';

  const parts: number[] = [];
  if (attrs & ATTR_BOLD) parts.push(1);
  if (attrs & ATTR_DIM) parts.push(2);
  if (attrs & ATTR_ITALIC) parts.push(3);
  if (attrs & ATTR_UNDERLINE) parts.push(4);
  if (attrs & ATTR_BLINK) parts.push(5);
  if (attrs & ATTR_INVERSE) parts.push(7);
  if (attrs & ATTR_STRIKETHROUGH) parts.push(9);

  if (parts.length > 0) seq += `\x1b[${parts.join(';')}m`;
  seq += colorToAnsi(fg, true);
  seq += colorToAnsi(bg, false);
  seq += char || ' ';
  seq += '\x1b[0m';

  return seq;
}

// --- Viewport calculation ---

interface Viewport {
  ofsX: number;  // column offset for centering
  ofsY: number;  // row offset for centering
  maxRow: number; // how many rows of the recording to show
  maxCol: number; // how many cols of the recording to show
}

function computeViewport(state: TuiState): Viewport {
  const availRows = state.termRows - 3; // reserve 3 rows for status bar
  const maxRow = Math.min(state.header.height, availRows);
  const maxCol = Math.min(state.header.width, state.termCols);
  const ofsX = Math.max(0, Math.floor((state.termCols - state.header.width) / 2));
  const ofsY = Math.max(0, Math.floor((availRows - state.header.height) / 2));
  return { ofsX, ofsY, maxRow, maxCol };
}

// --- Frame rendering ---

let prevRenderedSnapshot: FrameSnapshot | null = null;

export function renderFrame(state: TuiState): void {
  const frame = state.frames[state.currentFrameIndex];
  if (!frame) return;

  const { snapshot, cursor } = frame;
  const vp = computeViewport(state);

  let out = '\x1b[?25l'; // hide cursor during render

  // Determine if we can do differential rendering
  const canDiff = prevRenderedSnapshot !== null
    && state.lastRenderFrameIndex >= 0
    && Math.abs(state.currentFrameIndex - state.lastRenderFrameIndex) === 1;

  for (let r = 0; r < vp.maxRow; r++) {
    const row = snapshot[r];
    if (!row) continue;

    // Skip unchanged rows
    if (canDiff && prevRenderedSnapshot
        && rowsEqual(prevRenderedSnapshot[r], row, vp.maxCol)) {
      continue;
    }

    out += `\x1b[${vp.ofsY + r + 1};${vp.ofsX + 1}H`;
    for (let c = 0; c < vp.maxCol; c++) {
      const cell = row[c];
      out += cell ? cellToAnsi(cell) : ' ';
    }
  }

  // Show cursor from the recording
  if (cursor && cursor[2]) {
    const cx = vp.ofsX + cursor[0] + 1;
    const cy = vp.ofsY + cursor[1] + 1;
    if (cy <= vp.ofsY + vp.maxRow && cx <= vp.ofsX + vp.maxCol) {
      out += `\x1b[${cy};${cx}H`;
      out += '\x1b[?25h';
    }
  }

  process.stdout.write(out);
  prevRenderedSnapshot = snapshot;
}

function rowsEqual(a: CellData[] | undefined, b: CellData[] | undefined, maxCol: number): boolean {
  if (!a || !b) return false;
  for (let c = 0; c < maxCol; c++) {
    const ac = a[c];
    const bc = b[c];
    if (!ac || !bc) return false;
    if (ac[0] !== bc[0] || ac[1] !== bc[1] || ac[2] !== bc[2] || ac[3] !== bc[3]) {
      return false;
    }
  }
  return true;
}

// --- Status bar rendering ---

export function renderStatusBar(state: TuiState): void {
  const barRow = state.termRows - 2;
  const infoRow = state.termRows - 1;
  const helpRow = state.termRows;

  let out = '';

  // --- Timeline bar ---
  out += `\x1b[${barRow};1H\x1b[2K`;
  const barWidth = Math.max(10, state.termCols - 2);
  const progress = state.duration > 0 ? state.currentTimeMs / state.duration : 0;
  const filled = Math.round(progress * barWidth);

  out += '\x1b[90m[\x1b[0m';

  // Pre-compute marker positions in the bar
  const markerInPos = state.markers.inPoint !== null
    ? Math.round((state.frames[state.markers.inPoint].timeMs / state.duration) * barWidth)
    : -1;
  const markerOutPos = state.markers.outPoint !== null
    ? Math.round((state.frames[state.markers.outPoint].timeMs / state.duration) * barWidth)
    : -1;

  // Pre-compute search hit positions
  const searchPositions = new Set<number>();
  for (const r of state.searchResults) {
    searchPositions.add(Math.round((r.time / state.duration) * barWidth));
  }

  for (let i = 0; i < barWidth; i++) {
    if (i === markerInPos) {
      out += '\x1b[33;1m[\x1b[0m';
    } else if (i === markerOutPos) {
      out += '\x1b[33;1m]\x1b[0m';
    } else if (markerInPos >= 0 && markerOutPos >= 0
        && i > Math.min(markerInPos, markerOutPos)
        && i < Math.max(markerInPos, markerOutPos)) {
      // Highlighted region between markers
      out += i < filled ? '\x1b[33m\u2593\x1b[0m' : '\x1b[33m\u2591\x1b[0m';
    } else if (searchPositions.has(i)) {
      out += '\x1b[32m*\x1b[0m';
    } else if (i < filled) {
      out += '\x1b[36m\u2593\x1b[0m';
    } else {
      out += '\x1b[90m\u2591\x1b[0m';
    }
  }
  out += '\x1b[90m]\x1b[0m';

  // --- Info line ---
  out += `\x1b[${infoRow};1H\x1b[2K`;
  const playIcon = state.playback === 'playing' ? '\u25b6' : '\u23f8';
  const timeStr = formatTime(state.currentTimeMs);
  const durStr = formatTime(state.duration);
  const frameStr = `${state.currentFrameIndex + 1}/${state.frames.length}`;
  const speedStr = `${state.speed}x`;

  let info = ` ${playIcon} ${timeStr} / ${durStr}  |  Frame ${frameStr}  |  ${speedStr}`;

  if (state.markers.inPoint !== null || state.markers.outPoint !== null) {
    const inStr = state.markers.inPoint !== null
      ? formatTime(state.frames[state.markers.inPoint].timeMs) : '-';
    const outStr = state.markers.outPoint !== null
      ? formatTime(state.frames[state.markers.outPoint].timeMs) : '-';
    info += `  |  [${inStr} \u2192 ${outStr}]`;
  }

  if (state.editCount > 0) {
    info += `  |  Edits: ${state.editCount}`;
    const parts: string[] = [];
    if (state.undoStack.length > 0) parts.push(`u:${state.undoStack.length}`);
    if (state.redoStack.length > 0) parts.push(`r:${state.redoStack.length}`);
    if (parts.length > 0) info += ` (${parts.join(' ')})`;
  }
  if (state.unsavedChanges) info += ' \x1b[31m*\x1b[0m';

  // Truncate if too long
  const plainLen = info.replace(/\x1b\[[^m]*m/g, '').length;
  if (plainLen > state.termCols) {
    // Rough truncation — good enough for status line
    info = info.slice(0, state.termCols + (info.length - plainLen));
  }

  out += `\x1b[1m${info}\x1b[0m`;

  // --- Help / mode line ---
  out += `\x1b[${helpRow};1H\x1b[2K`;

  if (state.mode.kind === 'search') {
    out += ` /\x1b[33m${state.mode.query}\x1b[0m\x1b[K`;
    if (state.searchResults.length > 0) {
      out += `\x1b[90m  (${state.searchIndex + 1}/${state.searchResults.length})\x1b[0m`;
    }
  } else if (state.mode.kind === 'prompt') {
    out += ` ${state.mode.label}: \x1b[33m${state.mode.value}\x1b[0m\x1b[K`;
  } else if (state.mode.kind === 'rerendering') {
    const pct = state.mode.total > 0
      ? Math.round((state.mode.progress / state.mode.total) * 100) : 0;
    const barW = 30;
    const f = Math.round((state.mode.progress / state.mode.total) * barW);
    out += ` Re-rendering... [${'='.repeat(f)}${' '.repeat(barW - f)}] ${pct}%`;
  } else {
    if (state.message && Date.now() < state.messageExpiry) {
      out += ` \x1b[32m${state.message}\x1b[0m`;
    } else {
      out += ' \x1b[90mSPC=play \u2190\u2192=step \u2191\u2193=\u00b130s []=mark x=cut s=speed u/r=undo/redo /=search w=save q=quit\x1b[0m';
    }
  }

  process.stdout.write(out);
}

export function formatTime(ms: number): string {
  const s = ms / 1000;
  const min = Math.floor(s / 60);
  const sec = s % 60;
  return min > 0 ? `${min}:${sec.toFixed(1).padStart(4, '0')}` : `${sec.toFixed(1)}s`;
}

/** Clear the alternate screen and paint the recording background */
export function clearScreen(): void {
  process.stdout.write('\x1b[2J\x1b[H');
}

/** Reset differential rendering state (force full redraw) */
export function resetRenderState(): void {
  prevRenderedSnapshot = null;
}
