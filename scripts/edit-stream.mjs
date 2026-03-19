/**
 * Edit the raw output stream in a .replay file, then re-render.
 *
 * Operations:
 *   --insert-before <pattern> --text <text>   Insert text before first occurrence
 *   --insert-after <pattern> --text <text>    Insert text after first occurrence
 *   --replace <pattern> --with <text>         Find/replace in output stream
 *   --delete <pattern>                        Delete all occurrences
 *   --insert-at <timestamp_ms> --text <text>  Insert raw output at a timestamp
 *
 * After editing the stream, re-renders screen snapshots via xterm-headless.
 *
 * Usage: node scripts/edit-stream.mjs <input.replay> <output.replay> [operations...]
 */

import { readFileSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { execFileSync } from 'child_process';

const args = process.argv.slice(2);
const input = args[0];
const output = args[1];

if (!input || !output) {
  console.error('Usage: node scripts/edit-stream.mjs <input.replay> <output.replay> [operations...]');
  console.error('');
  console.error('Operations:');
  console.error('  --insert-at <ms> --text <text>         Insert raw output at timestamp');
  console.error('  --replace <pattern> --with <text>      Find/replace in output');
  console.error('  --delete <pattern>                     Delete from output');
  console.error('  --insert-before <pattern> --text <t>   Insert before pattern');
  console.error('  --insert-after <pattern> --text <t>    Insert after pattern');
  process.exit(1);
}

const text = readFileSync(input, 'utf8');
const lines = text.trim().split('\n');
const header = JSON.parse(lines[0]);

// Parse events
const events = [];
for (let i = 1; i < lines.length; i++) {
  try { events.push(JSON.parse(lines[i])); } catch {}
}

// Extract output events (mutable)
let outputEvents = events.filter(ev => ev[1] === 'o').map(ev => ({
  timestamp: ev[0],
  data: ev[2],
}));

if (outputEvents.length === 0) {
  console.error('No "o" events found. Record with latest recorder to include raw output.');
  process.exit(1);
}

// Parse operations
let i = 2;
while (i < args.length) {
  const op = args[i];

  if (op === '--insert-at') {
    const timestamp = parseInt(args[i + 1]);
    i += 2;
    let txt = '';
    if (args[i] === '--text') { txt = args[i + 1].replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\e/g, '\x1b'); i += 2; }

    outputEvents.push({ timestamp, data: txt });
    outputEvents.sort((a, b) => a.timestamp - b.timestamp);
    console.log(`Inserted ${txt.length} bytes at ${timestamp}ms`);
  }

  else if (op === '--replace') {
    const pattern = args[i + 1];
    i += 2;
    let replacement = '';
    if (args[i] === '--with') { replacement = args[i + 1].replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\e/g, '\x1b'); i += 2; }

    let count = 0;
    for (const ev of outputEvents) {
      if (ev.data.includes(pattern)) {
        ev.data = ev.data.replaceAll(pattern, replacement);
        count++;
      }
    }
    console.log(`Replaced "${pattern}" in ${count} events`);
  }

  else if (op === '--delete') {
    const pattern = args[i + 1];
    i += 2;
    let count = 0;
    for (const ev of outputEvents) {
      if (ev.data.includes(pattern)) {
        ev.data = ev.data.replaceAll(pattern, '');
        count++;
      }
    }
    // Remove empty events
    outputEvents = outputEvents.filter(ev => ev.data.length > 0);
    console.log(`Deleted "${pattern}" from ${count} events`);
  }

  else if (op === '--insert-before' || op === '--insert-after') {
    const pattern = args[i + 1];
    i += 2;
    let txt = '';
    if (args[i] === '--text') { txt = args[i + 1].replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\e/g, '\x1b'); i += 2; }

    // Find first event containing the pattern
    for (const ev of outputEvents) {
      if (ev.data.includes(pattern)) {
        if (op === '--insert-before') {
          ev.data = txt + ev.data;
        } else {
          ev.data = ev.data + txt;
        }
        console.log(`Inserted ${txt.length} bytes ${op === '--insert-before' ? 'before' : 'after'} "${pattern}" at ${ev.timestamp}ms`);
        break;
      }
    }
  }

  else {
    i++;
  }
}

// Write modified output events as a new .replay file (output-only, no snapshots)
// Then call rerender.mjs to regenerate frames
const tempFile = output + '.tmp';
const outputLines = [JSON.stringify(header)];
for (const ev of outputEvents) {
  outputLines.push(JSON.stringify([ev.timestamp, 'o', ev.data]));
}
writeFileSync(tempFile, outputLines.join('\n') + '\n');

console.log(`\nRe-rendering...`);

// Call rerender.mjs
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
const __dirname = dirname(fileURLToPath(import.meta.url));

try {
  execFileSync('node', [join(__dirname, 'rerender.mjs'), tempFile, output], { stdio: 'inherit' });
} finally {
  // Clean up temp file
  try { const { unlinkSync } = await import('fs'); unlinkSync(tempFile); } catch {}
}
