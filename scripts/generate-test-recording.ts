/**
 * Generates a synthetic .replay file for testing the replayer.
 * No PTY needed — constructs frame data directly.
 *
 * Usage: npx tsx scripts/generate-test-recording.ts [output.replay]
 */

import { writeFileSync } from 'fs';
import type {
  RecordingHeader,
  RecordingEvent,
  CellData,
  FrameSnapshot,
} from '@replay/core';
import {
  DARK_THEME,
  COLOR_DEFAULT,
  COLOR_RGB_FLAG,
  ATTR_BOLD,
  ATTR_DIM,
} from '@replay/core';

const COLS = 80;
const ROWS = 24;
const output = process.argv[2] ?? 'test.replay';

// --- helpers ---

function emptyRow(): CellData[] {
  return Array.from({ length: COLS }, (): CellData => ['', COLOR_DEFAULT, COLOR_DEFAULT, 0]);
}

function emptyFrame(): FrameSnapshot {
  return Array.from({ length: ROWS }, () => emptyRow());
}

function writeText(
  frame: FrameSnapshot,
  row: number,
  col: number,
  text: string,
  fg: number = COLOR_DEFAULT,
  bg: number = COLOR_DEFAULT,
  attrs: number = 0,
): void {
  for (let i = 0; i < text.length && col + i < COLS; i++) {
    frame[row][col + i] = [text[i], fg, bg, attrs];
  }
}

// Palette colors (1-indexed for our encoding)
const GREEN = 3;   // palette index 2 → encoded as 3
const BLUE = 5;    // palette index 4 → encoded as 5
const CYAN = 7;    // palette index 6 → encoded as 7
const WHITE = 8;   // palette index 7 → encoded as 8
const BRIGHT_GREEN = 11;
const BRIGHT_YELLOW = 12;
const BRIGHT_BLUE = 13;
const BRIGHT_CYAN = 15;

// RGB colors
const ORANGE = COLOR_RGB_FLAG | 0xff8c00;
const PURPLE = COLOR_RGB_FLAG | 0xb48ead;
const PINK = COLOR_RGB_FLAG | 0xff79c6;
const GRAY = COLOR_RGB_FLAG | 0x6a737d;

const events: RecordingEvent[] = [];
let t = 0;

function addFrame(frame: FrameSnapshot, cursorX: number, cursorY: number): void {
  events.push([t, 'full', frame]);
  events.push([t, 'cursor', [cursorX, cursorY, true]]);
}

// --- Frame 1: Empty shell prompt (t=0ms) ---
{
  const f = emptyFrame();
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  addFrame(f, 27, 0);
  t += 800;
}

// --- Frame 2: Typing "echo" (t=800ms) ---
{
  const f = emptyFrame();
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  writeText(f, 0, 27, 'echo', WHITE);
  addFrame(f, 31, 0);
  t += 200;
}

// --- Frame 3: Typing full command (t=1000ms) ---
{
  const f = emptyFrame();
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  addFrame(f, 48, 0);
  t += 500;
}

// --- Frame 4: Command output (t=1500ms) ---
{
  const f = emptyFrame();
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  writeText(f, 1, 0, 'Hello, Replay!', COLOR_DEFAULT);
  writeText(f, 2, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 14, ' on ', GRAY);
  writeText(f, 2, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 24, ' ❯ ', PURPLE);
  addFrame(f, 27, 2);
  t += 1200;
}

// --- Frame 5: Typing ls command (t=2700ms) ---
{
  const f = emptyFrame();
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  writeText(f, 1, 0, 'Hello, Replay!', COLOR_DEFAULT);
  writeText(f, 2, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 14, ' on ', GRAY);
  writeText(f, 2, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 24, ' ❯ ', PURPLE);
  writeText(f, 2, 27, 'ls -la', WHITE);
  addFrame(f, 33, 2);
  t += 400;
}

// --- Frame 6: ls output (t=3100ms) ---
{
  const f = emptyFrame();
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  writeText(f, 1, 0, 'Hello, Replay!', COLOR_DEFAULT);
  writeText(f, 2, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 14, ' on ', GRAY);
  writeText(f, 2, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 24, ' ❯ ', PURPLE);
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
    writeText(f, row, col, count, COLOR_DEFAULT);
    col += count.length;
    writeText(f, row, col, meta, COLOR_DEFAULT);
    col += meta.length;
    writeText(f, row, col, date, GRAY, COLOR_DEFAULT, ATTR_DIM);
    col += date.length;
    const nameColor = name.endsWith('/') ? BRIGHT_BLUE : COLOR_DEFAULT;
    const nameAttrs = name.endsWith('/') ? ATTR_BOLD : 0;
    writeText(f, row, col, name, nameColor, COLOR_DEFAULT, nameAttrs);
  }

  writeText(f, 10, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 10, 14, ' on ', GRAY);
  writeText(f, 10, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 10, 24, ' ❯ ', PURPLE);
  addFrame(f, 27, 10);
  t += 1500;
}

// --- Frame 7: Typing a colorful command (t=4600ms) ---
{
  const f = emptyFrame();
  // Copy previous context...
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  writeText(f, 0, 27, 'echo "Hello, Replay!"', WHITE);
  writeText(f, 1, 0, 'Hello, Replay!', COLOR_DEFAULT);

  // Show some colorful output
  writeText(f, 2, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 14, ' on ', GRAY);
  writeText(f, 2, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 2, 24, ' ❯ ', PURPLE);
  writeText(f, 2, 27, 'cat package.json', WHITE);

  writeText(f, 3, 0, '{', COLOR_DEFAULT);
  writeText(f, 4, 0, '  "name"', BRIGHT_CYAN);
  writeText(f, 4, 8, ': ', COLOR_DEFAULT);
  writeText(f, 4, 10, '"replay"', BRIGHT_GREEN);
  writeText(f, 4, 18, ',', COLOR_DEFAULT);
  writeText(f, 5, 0, '  "private"', BRIGHT_CYAN);
  writeText(f, 5, 11, ': ', COLOR_DEFAULT);
  writeText(f, 5, 13, 'true', ORANGE);
  writeText(f, 5, 17, ',', COLOR_DEFAULT);
  writeText(f, 6, 0, '  "scripts"', BRIGHT_CYAN);
  writeText(f, 6, 11, ': {', COLOR_DEFAULT);
  writeText(f, 7, 0, '    "build"', BRIGHT_CYAN);
  writeText(f, 7, 11, ': ', COLOR_DEFAULT);
  writeText(f, 7, 13, '"pnpm -r build"', BRIGHT_GREEN);
  writeText(f, 7, 28, ',', COLOR_DEFAULT);
  writeText(f, 8, 0, '    "dev"', BRIGHT_CYAN);
  writeText(f, 8, 9, ': ', COLOR_DEFAULT);
  writeText(f, 8, 11, '"pnpm -r --parallel dev"', BRIGHT_GREEN);
  writeText(f, 9, 0, '  }', COLOR_DEFAULT);
  writeText(f, 10, 0, '}', COLOR_DEFAULT);

  writeText(f, 11, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 11, 14, ' on ', GRAY);
  writeText(f, 11, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 11, 24, ' ❯ ', PURPLE);
  addFrame(f, 27, 11);
  t += 2000;
}

// --- Frame 8: Final idle frame (t=6600ms) ---
{
  const f = emptyFrame();
  writeText(f, 0, 0, '~/code/replay', BRIGHT_BLUE, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 14, ' on ', GRAY);
  writeText(f, 0, 18, ' main', BRIGHT_GREEN, COLOR_DEFAULT, ATTR_BOLD);
  writeText(f, 0, 24, ' ❯ ', PURPLE);
  writeText(f, 0, 27, 'exit', WHITE);
  writeText(f, 1, 0, 'Goodbye! 👋', COLOR_DEFAULT);
  addFrame(f, 0, 2);
  t += 1000;
}

// --- Write NDJSON ---

const header: RecordingHeader = {
  version: 1,
  width: COLS,
  height: ROWS,
  timestamp: Date.now(),
  title: 'Test Recording',
  command: '/bin/zsh',
  theme: DARK_THEME,
  fontFamily: 'Geist Mono, Menlo, Monaco, Courier New, monospace',
  fontSize: 14,
};

const lines = [JSON.stringify(header)];
for (const event of events) {
  lines.push(JSON.stringify(event));
}

writeFileSync(output, lines.join('\n') + '\n');
console.log(`Generated ${output} (${events.length} events, ${(t / 1000).toFixed(1)}s duration)`);
