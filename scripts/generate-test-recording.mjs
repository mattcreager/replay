/**
 * Generates a synthetic .replay file for testing the replayer.
 * No external dependencies — self-contained.
 *
 * Usage: node scripts/generate-test-recording.mjs [output.replay]
 */

import { writeFileSync } from 'fs';

const COLS = 80;
const ROWS = 24;
const output = process.argv[2] ?? 'test.replay';

const COLOR_DEFAULT = 0;
const COLOR_RGB_FLAG = 0x1000000;
const ATTR_BOLD = 1;
const ATTR_DIM = 4;

function emptyRow() {
  return Array.from({ length: COLS }, () => ['', COLOR_DEFAULT, COLOR_DEFAULT, 0]);
}

function emptyFrame() {
  return Array.from({ length: ROWS }, () => emptyRow());
}

function writeText(frame, row, col, text, fg = COLOR_DEFAULT, bg = COLOR_DEFAULT, attrs = 0) {
  for (let i = 0; i < text.length && col + i < COLS; i++) {
    frame[row][col + i] = [text[i], fg, bg, attrs];
  }
}

// Palette colors (1-indexed: encoded = palette_index + 1)
const GREEN = 3;
const CYAN = 7;
const WHITE = 8;
const BRIGHT_GREEN = 11;
const BRIGHT_BLUE = 13;
const BRIGHT_CYAN = 15;

// RGB colors
const ORANGE = COLOR_RGB_FLAG | 0xff8c00;
const PURPLE = COLOR_RGB_FLAG | 0xb48ead;
const GRAY = COLOR_RGB_FLAG | 0x6a737d;

const events = [];
let t = 0;

function addFrame(frame, cursorX, cursorY) {
  events.push([t, 'full', frame]);
  events.push([t, 'cursor', [cursorX, cursorY, true]]);
}

function promptAt(f, row) {
  writeText(f, row, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, row, 14, ' on ', GRAY);
  writeText(f, row, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, row, 24, ' \u276f ', PURPLE);
}

// --- Frame 1: Empty shell prompt ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  addFrame(f, 27, 0);
  t += 800;
}

// --- Frame 2: Typing "echo" ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  writeText(f, 0, 27, 'echo', WHITE);
  addFrame(f, 31, 0);
  t += 200;
}

// --- Frame 3: Full command typed ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  addFrame(f, 48, 0);
  t += 500;
}

// --- Frame 4: Command output ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  writeText(f, 1, 0, 'Hello, Replay!');
  promptAt(f, 2);
  addFrame(f, 27, 2);
  t += 1200;
}

// --- Frame 5: Typing ls command ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  writeText(f, 1, 0, 'Hello, Replay!');
  promptAt(f, 2);
  writeText(f, 2, 27, 'ls -la', WHITE);
  addFrame(f, 33, 2);
  t += 400;
}

// --- Frame 6: ls output ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  writeText(f, 1, 0, 'Hello, Replay!');
  promptAt(f, 2);
  writeText(f, 2, 27, 'ls -la', WHITE);
  writeText(f, 3, 0, 'total 48', GRAY, COLOR_DEFAULT, ATTR_DIM);

  const lsLines = [
    ['drwxr-xr-x', '  5 ', 'creager  staff   160 ', 'Mar 18 22:01 ', '.'],
    ['drwxr-xr-x', ' 40 ', 'creager  staff  1280 ', 'Mar 18 22:01 ', '..'],
    ['-rw-r--r--', '  1 ', 'creager  staff   285 ', 'Mar 18 22:01 ', 'package.json'],
    ['-rw-r--r--', '  1 ', 'creager  staff    31 ', 'Mar 18 22:01 ', 'pnpm-workspace.yaml'],
    ['drwxr-xr-x', '  6 ', 'creager  staff   192 ', 'Mar 18 22:01 ', 'packages/'],
    ['-rw-r--r--', '  1 ', 'creager  staff   412 ', 'Mar 18 22:01 ', 'tsconfig.base.json'],
  ];

  for (let i = 0; i < lsLines.length; i++) {
    const [perms, count, meta, date, name] = lsLines[i];
    const row = 4 + i;
    let col = 0;
    writeText(f, row, col, perms, GRAY);
    col += perms.length;
    writeText(f, row, col, count);
    col += count.length;
    writeText(f, row, col, meta);
    col += meta.length;
    writeText(f, row, col, date, GRAY, COLOR_DEFAULT, ATTR_DIM);
    col += date.length;
    const nameColor = name.endsWith('/') ? BRIGHT_BLUE : COLOR_DEFAULT;
    const nameAttrs = name.endsWith('/') ? ATTR_BOLD : 0;
    writeText(f, row, col, name, nameColor, COLOR_DEFAULT, nameAttrs);
  }

  promptAt(f, 10);
  addFrame(f, 27, 10);
  t += 1500;
}

// --- Frame 7: cat package.json with syntax colors ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  writeText(f, 0, 27, 'cat package.json', WHITE);

  writeText(f, 1, 0, '{');
  writeText(f, 2, 0, '  "name"', BRIGHT_CYAN);
  writeText(f, 2, 8, ': ');
  writeText(f, 2, 10, '"replay"', BRIGHT_GREEN);
  writeText(f, 2, 18, ',');
  writeText(f, 3, 0, '  "private"', BRIGHT_CYAN);
  writeText(f, 3, 11, ': ');
  writeText(f, 3, 13, 'true', ORANGE);
  writeText(f, 3, 17, ',');
  writeText(f, 4, 0, '  "scripts"', BRIGHT_CYAN);
  writeText(f, 4, 11, ': {');
  writeText(f, 5, 0, '    "build"', BRIGHT_CYAN);
  writeText(f, 5, 11, ': ');
  writeText(f, 5, 13, '"pnpm -r build"', BRIGHT_GREEN);
  writeText(f, 5, 28, ',');
  writeText(f, 6, 0, '    "dev"', BRIGHT_CYAN);
  writeText(f, 6, 9, ': ');
  writeText(f, 6, 11, '"pnpm -r --parallel dev"', BRIGHT_GREEN);
  writeText(f, 7, 0, '  }');
  writeText(f, 8, 0, '}');

  promptAt(f, 9);
  addFrame(f, 27, 9);
  t += 2000;
}

// --- Frame 8: exit ---
{
  const f = emptyFrame();
  promptAt(f, 0);
  writeText(f, 0, 27, 'exit', WHITE);
  writeText(f, 1, 0, 'Goodbye!');
  addFrame(f, 0, 2);
  t += 1000;
}

// --- Write NDJSON ---

const header = {
  version: 1,
  width: COLS,
  height: ROWS,
  timestamp: Date.now(),
  title: 'Test Recording',
  command: '/bin/zsh',
  theme: {
    foreground: '#d4d4d4',
    background: '#1e1e1e',
    cursor: '#ffffff',
    selectionBackground: '#264f78',
    palette: [
      '#000000', '#cd3131', '#0dbc79', '#e5e510',
      '#2472c8', '#bc3fbc', '#11a8cd', '#e5e5e5',
      '#666666', '#f14c4c', '#23d18b', '#f5f543',
      '#3b8eea', '#d670d6', '#29b8db', '#e5e5e5',
    ],
  },
  fontFamily: 'Geist Mono, Menlo, Monaco, Courier New, monospace',
  fontSize: 14,
};

const lines = [JSON.stringify(header)];
for (const event of events) {
  lines.push(JSON.stringify(event));
}

writeFileSync(output, lines.join('\n') + '\n');

const sizeKB = (Buffer.byteLength(lines.join('\n') + '\n') / 1024).toFixed(1);
console.log(`Generated ${output}`);
console.log(`  ${events.length} events, ${(t / 1000).toFixed(1)}s duration, ${sizeKB} KB`);
