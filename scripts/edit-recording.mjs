/**
 * Edit a .replay file: remove specific cell content by pattern.
 *
 * Usage: node scripts/edit-recording.mjs <input.replay> <output.replay> [options]
 *
 * Currently: removes ^C% artifacts from row 24.
 */

import { readFileSync, writeFileSync } from 'fs';

const input = process.argv[2] ?? 'test.replay';
const output = process.argv[3] ?? input;

const text = readFileSync(input, 'utf8');
const lines = text.trim().split('\n');
const header = JSON.parse(lines[0]);

let edited = 0;

for (let i = 1; i < lines.length; i++) {
  let ev;
  try { ev = JSON.parse(lines[i]); } catch { continue; }

  const [ts, type, payload] = ev;
  let changed = false;

  if (type === 'full') {
    // Clear ^C% on any row
    for (let r = 0; r < payload.length; r++) {
      const row = payload[r];
      for (let c = 0; c < row.length - 2; c++) {
        if (row[c][0] === '^' && row[c+1][0] === 'C' && row[c+2][0] === '%') {
          row[c] = ['', 0, 0, 0];
          row[c+1] = ['', 0, 0, 0];
          row[c+2] = ['', 0, 0, 0];
          changed = true;
        }
      }
    }
  }

  if (type === 'diff') {
    for (const run of payload) {
      const [row, col, ...cells] = run;
      for (let j = 0; j < cells.length - 2; j++) {
        if (cells[j][0] === '^' && cells[j+1][0] === 'C' && cells[j+2][0] === '%') {
          cells[j] = ['', 0, 0, 0];
          cells[j+1] = ['', 0, 0, 0];
          cells[j+2] = ['', 0, 0, 0];
          changed = true;
        }
      }
    }
  }

  if (changed) {
    lines[i] = JSON.stringify(ev);
    edited++;
  }
}

writeFileSync(output, lines.join('\n') + '\n');
console.log(`Edited ${edited} events, saved to ${output}`);
