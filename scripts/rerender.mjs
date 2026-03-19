/**
 * Re-render a .replay file from its raw output stream.
 *
 * Reads "o" (output) events, feeds them through xterm-headless,
 * captures new screen snapshots, and writes a new .replay file.
 *
 * This is the edit→re-render pipeline:
 *   1. Modify "o" events (insert, delete, find/replace bytes)
 *   2. Run this script to regenerate screen frames
 *   3. Replay the new file
 *
 * Usage: node scripts/rerender.mjs <input.replay> [output.replay]
 */

import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(resolve(__dirname, '../packages/recorder/src/dummy.js'));
const { Terminal } = require('@xterm/headless');

const input = process.argv[2];
const output = process.argv[3] ?? input;

if (!input) {
  console.error('Usage: node scripts/rerender.mjs <input.replay> [output.replay]');
  process.exit(1);
}

// --- Cell serialization (duplicated from core to avoid import issues) ---

const COLOR_DEFAULT = 0;
const COLOR_RGB_FLAG = 0x1000000;
const ATTR_BOLD = 1 << 0;
const ATTR_ITALIC = 1 << 1;
const ATTR_DIM = 1 << 2;
const ATTR_UNDERLINE = 1 << 3;
const ATTR_BLINK = 1 << 4;
const ATTR_INVERSE = 1 << 5;
const ATTR_STRIKETHROUGH = 1 << 6;
const ATTR_OVERLINE = 1 << 7;
const ATTR_WIDE = 1 << 10;

function encodeColor(color, isRGB, isPalette, isDefault) {
  if (isDefault) return COLOR_DEFAULT;
  if (isRGB) return COLOR_RGB_FLAG | color;
  if (isPalette) return color + 1;
  return COLOR_DEFAULT;
}

function serializeCell(cell) {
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

function snapshotBuffer(buffer, cols, rows) {
  const snapshot = [];
  let reusableCell;
  for (let r = 0; r < rows; r++) {
    const line = buffer.getLine(r);
    const row = [];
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

function cellsEqual(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

function computeDiff(prev, curr) {
  const runs = [];
  for (let r = 0; r < curr.length; r++) {
    let c = 0;
    while (c < curr[r].length) {
      if (prev[r] && cellsEqual(prev[r][c], curr[r][c])) { c++; continue; }
      const startCol = c;
      const cells = [];
      while (c < curr[r].length && !(prev[r] && cellsEqual(prev[r][c], curr[r][c]))) {
        cells.push(curr[r][c]);
        c++;
      }
      runs.push([r, startCol, ...cells]);
    }
  }
  return runs;
}

// --- Main ---

const text = readFileSync(input, 'utf8');
const lines = text.trim().split('\n');
const header = JSON.parse(lines[0]);
const COLS = header.width;
const ROWS = header.height;

// Parse all events
const allEvents = [];
for (let i = 1; i < lines.length; i++) {
  try { allEvents.push(JSON.parse(lines[i])); } catch {}
}

// Extract output events
const outputEvents = allEvents.filter(ev => ev[1] === 'o');

if (outputEvents.length === 0) {
  console.error('No "o" (output) events found. Record with the latest recorder to include raw output.');
  process.exit(1);
}

console.log(`Found ${outputEvents.length} output events`);

// Create headless terminal
const term = new Terminal({
  cols: COLS,
  rows: ROWS,
  allowProposedApi: true,
  scrollback: 0,
});

// Feed output through terminal and capture snapshots
const newEvents = [];
let prevSnapshot = null;
let frameCount = 0;
let lastTitle = null;

// Capture title changes
term.onTitleChange(title => {
  lastTitle = title;
});

// Helper: write to terminal and wait for parsing to complete
function writeAndWait(data) {
  return new Promise(resolve => {
    term.write(data, resolve);
  });
}

// Process each output event, waiting for xterm to parse each one
for (let i = 0; i < outputEvents.length; i++) {
  const [timestamp, , data] = outputEvents[i];

  await writeAndWait(data);

  const buffer = term.buffer.active;
  const snapshot = snapshotBuffer(buffer, COLS, ROWS);
  const hidden = term._core?.coreService?.isCursorHidden ?? false;
  const cursor = [buffer.cursorX, buffer.cursorY, !hidden];

  if (prevSnapshot === null) {
    newEvents.push([timestamp, 'full', snapshot]);
    frameCount++;
  } else {
    const diff = computeDiff(prevSnapshot, snapshot);
    if (diff.length > 0) {
      const totalCells = COLS * ROWS;
      let diffCells = 0;
      for (const run of diff) diffCells += run.length - 2;

      if (diffCells > totalCells * 0.5) {
        newEvents.push([timestamp, 'full', snapshot]);
      } else {
        newEvents.push([timestamp, 'diff', diff]);
      }
      frameCount++;
    }
  }

  newEvents.push([timestamp, 'cursor', cursor]);
  if (lastTitle !== null) {
    newEvents.push([timestamp, 'title', lastTitle]);
    lastTitle = null;
  }
  newEvents.push([timestamp, 'o', data]);

  prevSnapshot = snapshot;

  if ((i + 1) % 100 === 0) {
    process.stdout.write(`\r  ${i + 1}/${outputEvents.length} events processed...`);
  }
}
if (outputEvents.length >= 100) process.stdout.write('\r' + ' '.repeat(50) + '\r');

// Write output
const outputLines = [lines[0]]; // original header
for (const ev of newEvents) {
  outputLines.push(JSON.stringify(ev));
}
writeFileSync(output, outputLines.join('\n') + '\n');

const sizeKB = (Buffer.byteLength(outputLines.join('\n') + '\n') / 1024).toFixed(0);
console.log(`Re-rendered: ${frameCount} frames, ${newEvents.length} total events, ${sizeKB} KB`);
console.log(`Saved to ${output}`);
