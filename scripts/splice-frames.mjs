/**
 * Splice new frames into a .replay recording.
 * Inserts Keycard authentication output between "claude" command and Claude UI.
 *
 * Usage: node scripts/splice-frames.mjs <input.replay> <output.replay>
 */

import { readFileSync, writeFileSync } from 'fs';

const input = process.argv[2] ?? 'test.replay';
const output = process.argv[3] ?? input;

const COLOR_DEFAULT = 0;
const COLOR_RGB_FLAG = 0x1000000;
const ATTR_BOLD = 1;
const ATTR_DIM = 4;

// Palette (1-indexed)
const WHITE = 8;
const GRAY = COLOR_RGB_FLAG | 0x6a737d;
const BRIGHT_WHITE = 16;
const CYAN = COLOR_RGB_FLAG | 0x56b6c2;
const GREEN = COLOR_RGB_FLAG | 0x0dbc79;
const DIM_WHITE = COLOR_RGB_FLAG | 0x888888;
const HEADING_BG = 0; // default

const text = readFileSync(input, 'utf8');
const lines = text.trim().split('\n');
const header = JSON.parse(lines[0]);
const COLS = header.width;
const ROWS = header.height;

// Parse all events
const rawEvents = [];
for (let i = 1; i < lines.length; i++) {
  try { rawEvents.push(JSON.parse(lines[i])); } catch {}
}

// Find insertion point: last frame before Claude UI appears (the ╭ box)
// We want to insert after the "replay → claude" prompt shows and before the Claude banner
let insertAfterIdx = -1;
let baseSnapshot = Array.from({length: ROWS}, () => Array.from({length: COLS}, () => ['', 0, 0, 0]));

function applyDiff(base, diff) {
  const r = base.map(row => [...row]);
  for (const run of diff) {
    const [row, col, ...cells] = run;
    if (!r[row]) continue;
    for (let i = 0; i < cells.length; i++) r[row][col + i] = cells[i];
  }
  return r;
}

function rowText(snap, r) {
  return snap[r].map(c => c[0] || ' ').join('').trimEnd();
}

for (let i = 0; i < rawEvents.length; i++) {
  const ev = rawEvents[i];
  if (ev[1] === 'full') baseSnapshot = ev[2];
  if (ev[1] === 'diff') baseSnapshot = applyDiff(baseSnapshot, ev[2]);

  if (ev[1] === 'full' || ev[1] === 'diff') {
    const line0 = rowText(baseSnapshot, 0);
    const line1 = rowText(baseSnapshot, 1);
    // Found: "claude" typed but Claude UI not yet shown
    if (line0.includes('claude') && !line1.includes('╭') && !line1.includes('Claude')) {
      insertAfterIdx = i;
    }
    // Stop once Claude UI appears
    if (line1.includes('╭') || line1.includes('Claude')) {
      break;
    }
  }
}

if (insertAfterIdx === -1) {
  console.error('Could not find insertion point');
  process.exit(1);
}

const insertTime = rawEvents[insertAfterIdx][0];
console.log('Inserting after event', insertAfterIdx, 'at', insertTime, 'ms');

// Clone the base snapshot at insertion point
const base = baseSnapshot.map(row => row.map(cell => [...cell]));

// Helper: write styled text into a snapshot
function writeText(snap, row, col, str, fg = COLOR_DEFAULT, bg = COLOR_DEFAULT, attrs = 0) {
  for (let i = 0; i < str.length && col + i < COLS; i++) {
    snap[row][col + i] = [str[i], fg, bg, attrs];
  }
}

// Helper: clear a row
function clearRow(snap, row) {
  for (let c = 0; c < COLS; c++) {
    snap[row][c] = ['', COLOR_DEFAULT, COLOR_DEFAULT, 0];
  }
}

// Build the Keycard frames
// We'll show content appearing progressively on rows below the prompt

// Frame 1: blank line after prompt, then first heading appears (after a pause)
const frame1 = base.map(row => row.map(cell => [...cell]));
clearRow(frame1, 1);
clearRow(frame1, 2);

// The Keycard content lines
const keycardContent = [
  // [row_offset, text_segments]
  // Each segment: [col, text, fg, bg, attrs]
  { delay: 300, row: 2, segments: [
    [0, '# ', DIM_WHITE, 0, ATTR_BOLD],
    [2, 'Run a Command in a Keycard Secure Session ', COLOR_DEFAULT, 0, ATTR_BOLD],
    [44, '`keycard run`', CYAN, 0, 0],
  ]},
  { delay: 100, row: 3, segments: [
    [2, '| ', DIM_WHITE, 0, 0],
    [4, "We'll confirm your setup, exchange tokens, and run your command.", DIM_WHITE, 0, 0],
  ]},
  { delay: 400, row: 4, segments: [
    [2, '- ', DIM_WHITE, 0, 0],
    [4, 'Exchanged [ ', COLOR_DEFAULT, 0, 0],
    [16, 'urn:DD_API_KEY, urn:DD_APP_KEY', COLOR_DEFAULT, 0, 0],
    [46, ' ].', COLOR_DEFAULT, 0, 0],
  ]},
  { delay: 600, row: 6, segments: [
    [0, '# ', DIM_WHITE, 0, ATTR_BOLD],
    [2, 'Authorize Access to Resources ', COLOR_DEFAULT, 0, ATTR_BOLD],
    [32, '`keycard auth resource`', CYAN, 0, 0],
  ]},
  { delay: 100, row: 7, segments: [
    [2, '| ', DIM_WHITE, 0, 0],
    [4, "We'll sign in and grant access to your resources.", DIM_WHITE, 0, 0],
  ]},
  { delay: 800, row: 8, segments: [
    [2, '- ', DIM_WHITE, 0, 0],
    [4, 'creager@keycard.ai', GREEN, 0, 0],
    [23, 'Authorized: [ ', COLOR_DEFAULT, 0, 0],
    [37, 'https://api.github.com', CYAN, 0, 0],
    [59, ' ]', COLOR_DEFAULT, 0, 0],
  ]},
  { delay: 500, row: 10, segments: [
    [0, '<< Begin Keycard Secure Session', COLOR_DEFAULT, 0, ATTR_BOLD],
  ]},
];

// Generate progressive frames
const newEvents = [];
let currentSnap = base.map(row => row.map(cell => [...cell]));
// Clear rows 1+ for the Keycard output
for (let r = 1; r < ROWS; r++) clearRow(currentSnap, r);

let t = insertTime + 200; // small pause after "claude" is typed

for (const line of keycardContent) {
  t += line.delay;

  // Write segments
  for (const [col, str, fg, bg, attrs] of line.segments) {
    writeText(currentSnap, line.row, col, str, fg, bg, attrs);
  }

  // Emit as full frame + cursor
  const snapCopy = currentSnap.map(row => row.map(cell => [...cell]));
  newEvents.push([t, 'full', snapCopy]);
  newEvents.push([t, 'cursor', [0, line.row + 1, true]]);
}

// Hold the complete Keycard screen for a moment
t += 800;

// Add a cursor blink on the last line
newEvents.push([t, 'cursor', [0, 11, true]]);

// CRITICAL: Restore the original screen state so subsequent diffs apply correctly.
// Materialize what the screen looked like right at insertAfterIdx in the ORIGINAL recording.
t += 400;
const restoreSnap = baseSnapshot.map(row => row.map(cell => [...cell]));
newEvents.push([t, 'full', restoreSnap]);
newEvents.push([t, 'cursor', [0, 0, true]]);

// Shift all subsequent events forward
const timeShift = t - insertTime + 200; // small gap before Claude UI appears

// Build output
const outputEvents = [];

// Events before insertion point (inclusive)
for (let i = 0; i <= insertAfterIdx; i++) {
  outputEvents.push(rawEvents[i]);
}

// Spliced Keycard frames
for (const ev of newEvents) {
  outputEvents.push(ev);
}

// Events after insertion point, time-shifted
for (let i = insertAfterIdx + 1; i < rawEvents.length; i++) {
  const ev = rawEvents[i];
  outputEvents.push([ev[0] + timeShift, ev[1], ev[2]]);
}

// Write output
const outputLines = [lines[0]]; // header
for (const ev of outputEvents) {
  outputLines.push(JSON.stringify(ev));
}
writeFileSync(output, outputLines.join('\n') + '\n');

const totalNew = newEvents.length;
console.log(`Spliced ${totalNew} Keycard frames at ${insertTime}ms`);
console.log(`Shifted ${rawEvents.length - insertAfterIdx - 1} subsequent events by ${timeShift}ms`);
console.log(`Saved to ${output}`);
