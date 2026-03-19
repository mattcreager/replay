/**
 * CLI replayer — plays .replay files directly in the terminal.
 * Converts pre-rendered cell data back to ANSI escape sequences.
 *
 * Usage: node dist/play.js [options] <file.replay>
 */

import { parseArgs } from 'util';
import { readFileSync } from 'fs';
import type {
  RecordingHeader,
  RecordingEvent,
  CellData,
  FrameSnapshot,
  CursorState,
  DiffRun,
} from '@replay/core';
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
  applyDiff,
  emptySnapshot,
} from '@replay/core';

// --- ANSI rendering ---

function colorToAnsi(encoded: number, isFg: boolean, palette: string[]): string {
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
  if (idx < 8) {
    return `\x1b[${isFg ? 30 + idx : 40 + idx}m`;
  }
  if (idx < 16) {
    return `\x1b[${isFg ? 90 + (idx - 8) : 100 + (idx - 8)}m`;
  }
  return `\x1b[${base};5;${idx}m`;
}

function cellToAnsi(cell: CellData, palette: string[]): string {
  const [char, fg, bg, attrs] = cell;
  let seq = '';

  // Attributes
  const parts: number[] = [];
  if (attrs & ATTR_BOLD) parts.push(1);
  if (attrs & ATTR_DIM) parts.push(2);
  if (attrs & ATTR_ITALIC) parts.push(3);
  if (attrs & ATTR_UNDERLINE) parts.push(4);
  if (attrs & ATTR_BLINK) parts.push(5);
  if (attrs & ATTR_INVERSE) parts.push(7);
  if (attrs & ATTR_STRIKETHROUGH) parts.push(9);

  if (parts.length > 0) {
    seq += `\x1b[${parts.join(';')}m`;
  }

  seq += colorToAnsi(fg, true, palette);
  seq += colorToAnsi(bg, false, palette);
  seq += char || ' ';
  seq += '\x1b[0m';

  return seq;
}

function renderFrameToAnsi(
  snapshot: FrameSnapshot,
  cursor: CursorState | null,
  header: RecordingHeader,
): string {
  let out = '';

  // Move cursor to top-left, hide cursor
  out += '\x1b[?25l'; // hide cursor
  out += '\x1b[H';    // home

  const palette = header.theme.palette;

  for (let r = 0; r < snapshot.length; r++) {
    const row = snapshot[r];
    // Move to row start
    out += `\x1b[${r + 1};1H`;

    // Optimize: batch cells with same styling
    for (let c = 0; c < row.length; c++) {
      out += cellToAnsi(row[c], palette);
    }
  }

  // Show and position cursor
  if (cursor && cursor[2]) {
    out += `\x1b[${cursor[1] + 1};${cursor[0] + 1}H`;
    out += '\x1b[?25h'; // show cursor
  }

  return out;
}

// --- Frame materialization ---

function materializeFrames(events: RecordingEvent[], header: RecordingHeader) {
  const frames: Array<{
    timeMs: number;
    snapshot: FrameSnapshot;
    cursor: CursorState;
  }> = [];

  let currentSnapshot: FrameSnapshot = emptySnapshot(header.height, header.width);
  let currentCursor: CursorState = [0, 0, true];

  for (const event of events) {
    const [timeMs, type, payload] = event;

    switch (type) {
      case 'full':
        currentSnapshot = payload as FrameSnapshot;
        break;
      case 'diff':
        currentSnapshot = applyDiff(currentSnapshot, payload as DiffRun[]);
        break;
      case 'cursor':
        currentCursor = payload as CursorState;
        continue; // Don't create a new frame for cursor-only events
      case 'resize':
        continue;
    }

    // Deduplicate: if last frame has same timestamp, update it
    if (frames.length > 0 && frames[frames.length - 1].timeMs === timeMs) {
      frames[frames.length - 1].snapshot = currentSnapshot;
      frames[frames.length - 1].cursor = currentCursor;
    } else {
      frames.push({
        timeMs,
        snapshot: currentSnapshot,
        cursor: currentCursor,
      });
    }
  }

  return frames;
}

// --- Playback ---

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function playback(filePath: string, speed: number): Promise<void> {
  const content = readFileSync(filePath, 'utf-8');
  const lines = content.trim().split('\n');

  if (lines.length < 2) {
    console.error('Recording has no events');
    process.exit(1);
  }

  const header = JSON.parse(lines[0]) as RecordingHeader;
  const events: RecordingEvent[] = lines.slice(1).map(l => JSON.parse(l));

  const frames = materializeFrames(events, header);

  if (frames.length === 0) {
    console.error('Recording has no visual frames');
    process.exit(1);
  }

  // Setup terminal
  const cols = header.width;
  const rows = header.height;

  // Enter alternate screen, clear it
  process.stdout.write('\x1b[?1049h'); // alternate screen
  process.stdout.write('\x1b[2J');      // clear
  process.stdout.write('\x1b[H');       // home

  // Handle Ctrl+C gracefully
  const cleanup = () => {
    process.stdout.write('\x1b[?25h');   // show cursor
    process.stdout.write('\x1b[?1049l'); // exit alternate screen
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  // Handle keypress for controls
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', (data: Buffer) => {
      const key = data.toString();
      if (key === 'q' || key === '\x03') { // q or Ctrl+C
        cleanup();
      }
    });
  }

  // Play frames
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const ansi = renderFrameToAnsi(frame.snapshot, frame.cursor, header);
    process.stdout.write(ansi);

    // Wait for next frame
    if (i < frames.length - 1) {
      const delay = (frames[i + 1].timeMs - frame.timeMs) / speed;
      if (delay > 0) {
        await sleep(delay);
      }
    }
  }

  // Hold on last frame for 1 second, then exit
  await sleep(1000);
  cleanup();
}

// --- CLI ---

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      speed: { type: 'string', short: 's', default: '1' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  if (values.help || positionals.length === 0) {
    console.log(`
replay-play — Play terminal recordings in the terminal

Usage: replay-play [options] <file.replay>

Options:
  -s, --speed <n>   Playback speed multiplier (default: 1)
  -h, --help        Show this help

Controls:
  q / Ctrl+C        Quit
`);
    process.exit(0);
  }

  const filePath = positionals[0];
  const speed = parseFloat(values.speed!);

  await playback(filePath, speed);
}

main().catch((err) => {
  process.stdout.write('\x1b[?25h');
  process.stdout.write('\x1b[?1049l');
  console.error('Fatal error:', err);
  process.exit(1);
});
