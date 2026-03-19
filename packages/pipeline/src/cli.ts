import { parseArgs } from 'util';
import { Recording } from './recording.js';
import {
  cut,
  trim,
  trimAfter,
  replace,
  replaceRegex,
  deleteText,
  skipBetween,
  compressIdle,
  speedRange,
  speedUpSpinners,
  insertOutput,
  replaceCells,
  info,
  grep,
} from './operations.js';
import { retype } from './retype.js';
import { rerender } from './rerender.js';

function parseTime(s: string): number {
  // Accepts: "10s", "10.5s", "1m30s", "1500ms", "1500"
  if (s.endsWith('ms')) return parseFloat(s);
  if (s.endsWith('s') && !s.includes('m')) return parseFloat(s) * 1000;
  if (s.includes('m')) {
    const [m, rest] = s.split('m');
    return parseFloat(m) * 60000 + (rest ? parseFloat(rest) * 1000 : 0);
  }
  return parseFloat(s);
}

function parseTimeRange(s: string): [number, number] {
  const [start, end] = s.split('-').map(t => t.trim());
  return [parseTime(start), parseTime(end)];
}

async function main() {
  const args = process.argv.slice(2);

  // Handle info/grep subcommands
  if (args[0] === 'info') {
    const file = args[1];
    if (!file) { console.error('Usage: replay-edit info <file>'); process.exit(1); }
    const rec = Recording.loadFile(file);
    console.log(info(rec));
    return;
  }

  if (args[0] === 'grep') {
    const pattern = args[1];
    const file = args[2];
    if (!pattern || !file) { console.error('Usage: replay-edit grep <pattern> <file>'); process.exit(1); }
    const rec = Recording.loadFile(file);
    const results = grep(rec, pattern);
    for (const r of results) {
      console.log(`${(r.time / 1000).toFixed(1)}s: ${r.context}`);
    }
    console.log(`\n${results.length} matches`);
    return;
  }

  // Main edit mode: replay-edit <input> <output> [operations...]
  const input = args[0];
  const output = args[1];
  if (!input || !output) {
    printUsage();
    process.exit(1);
  }

  console.log(`Loading ${input}...`);
  let rec = Recording.loadFile(input);
  console.log(`  ${rec.events.length} events, ${(rec.duration / 1000).toFixed(1)}s`);

  // Parse and apply operations
  let i = 2;
  let needsRerender = false;
  const postRenderOps: Array<() => void> = [];

  while (i < args.length) {
    const op = args[i];

    if (op === '--cut') {
      const [start, end] = parseTimeRange(args[++i]);
      const removed = cut(rec, start, end);
      console.log(`cut ${(start/1000).toFixed(1)}s-${(end/1000).toFixed(1)}s: ${removed} events removed`);
      needsRerender = true;
      i++;
    }

    else if (op === '--trim') {
      const [start, end] = parseTimeRange(args[++i]);
      trim(rec, start, end);
      console.log(`trim to ${(start/1000).toFixed(1)}s-${(end/1000).toFixed(1)}s`);
      needsRerender = true;
      i++;
    }

    else if (op === '--trim-after') {
      const pattern = args[++i];
      let keepMs = 3000;
      if (args[i + 1] === '--keep') { keepMs = parseTime(args[i + 2]); i += 2; }
      const removed = trimAfter(rec, pattern, keepMs);
      console.log(`trim-after "${pattern}" (+${keepMs/1000}s): ${removed} events removed`);
      needsRerender = true;
      i++;
    }

    else if (op === '--replace') {
      const pattern = args[++i];
      let replacement = '';
      if (args[i + 1] === '--with') { replacement = unescape(args[i + 2]); i += 2; }
      const count = replace(rec, pattern, replacement);
      console.log(`replace "${pattern}": ${count} events modified`);
      needsRerender = true;
      i++;
    }

    else if (op === '--replace-regex') {
      const pattern = new RegExp(args[++i], 'g');
      let replacement = '';
      if (args[i + 1] === '--with') { replacement = unescape(args[i + 2]); i += 2; }
      const count = replaceRegex(rec, pattern, replacement);
      console.log(`replace-regex /${pattern.source}/: ${count} events modified`);
      needsRerender = true;
      i++;
    }

    else if (op === '--delete') {
      const pattern = args[++i];
      const count = deleteText(rec, pattern);
      console.log(`delete "${pattern}": ${count} events modified`);
      needsRerender = true;
      i++;
    }

    else if (op === '--skip-between') {
      const startPattern = args[++i];
      const endPattern = args[++i];
      const removed = skipBetween(rec, startPattern, endPattern);
      console.log(`skip-between "${startPattern}" → "${endPattern}": ${removed} events removed`);
      needsRerender = true;
      i++;
    }

    else if (op === '--max-idle') {
      const maxMs = parseTime(args[++i]);
      const saved = compressIdle(rec, maxMs);
      console.log(`max-idle ${maxMs}ms: compressed ${(saved/1000).toFixed(1)}s`);
      i++;
    }

    else if (op === '--speed') {
      const [start, end] = parseTimeRange(args[++i]);
      let factor = 2;
      if (args[i + 1] && !args[i + 1].startsWith('--')) {
        factor = parseFloat(args[++i].replace('x', ''));
      }
      const saved = speedRange(rec, start, end, factor);
      console.log(`speed ${factor}x ${(start/1000).toFixed(1)}s-${(end/1000).toFixed(1)}s: saved ${(saved/1000).toFixed(1)}s`);
      i++;
    }

    else if (op === '--speed-up-spinners') {
      let factor = 2;
      if (args[i + 1] && !args[i + 1].startsWith('--')) {
        factor = parseFloat(args[++i].replace('x', ''));
      }
      const saved = speedUpSpinners(rec, factor);
      console.log(`speed-up-spinners ${factor}x: saved ${(saved/1000).toFixed(1)}s`);
      i++;
    }

    else if (op === '--retype') {
      const timeMs = parseTime(args[++i]);
      const oldText = args[++i];
      const newText = args[++i];
      const result = retype(rec, timeMs, oldText, newText);
      console.log(`retype at ${(timeMs/1000).toFixed(1)}s: "${oldText}" → "${newText}" (${result.removed} removed, ${result.inserted} inserted)`);
      needsRerender = true;
      i++;
    }

    else if (op === '--replace-cells') {
      const oldText = args[++i];
      let newTextVal = '';
      if (args[i + 1] === '--with') { newTextVal = unescape(args[i + 2]); i += 2; }
      // This runs on rendered frames, not byte stream — no re-render needed
      // But it needs frames to exist, so mark as post-render operation
      postRenderOps.push(() => {
        const count = replaceCells(rec, oldText, newTextVal);
        console.log(`replace-cells "${oldText}" → "${newTextVal}": ${count} frames modified`);
      });
      i++;
    }

    else if (op === '--insert-at') {
      const timeMs = parseTime(args[++i]);
      let text = '';
      if (args[i + 1] === '--text') { text = unescape(args[i + 2]); i += 2; }
      insertOutput(rec, timeMs, text);
      console.log(`insert-at ${(timeMs/1000).toFixed(1)}s: ${text.length} bytes`);
      needsRerender = true;
      i++;
    }

    else {
      console.error(`Unknown operation: ${op}`);
      i++;
    }
  }

  // Re-render if any content-modifying operations were applied
  if (needsRerender) {
    console.log(`\nRe-rendering ${rec.outputEvents.length} output events...`);
    const muteRanges = (rec as any)._muteRanges ?? [];
    rec = await rerender(rec, {
      muteRanges,
      onProgress: (cur, total) => {
        if (cur % 200 === 0) process.stdout.write(`\r  ${cur}/${total}`);
      },
    });
    process.stdout.write('\r' + ' '.repeat(30) + '\r');

    // Strip muted "o" events and compress the time gaps they leave
    if (muteRanges.length > 0) {
      rec.events = rec.events.filter(ev => {
        return !muteRanges.some((r: any) => ev.time >= r.start && ev.time < r.end && ev.type === 'o');
      });
      // Compress gaps left by muted ranges
      for (const range of muteRanges as Array<{start: number; end: number}>) {
        const gap = range.end - range.start;
        for (const ev of rec.events) {
          if (ev.time >= range.end) {
            ev.time -= gap;
          }
        }
      }
    }

    console.log(`  ${rec.events.filter(e => e.type === 'full' || e.type === 'diff').length} frames`);
  }

  // Run post-render operations (frame-level text replacement, etc.)
  for (const op of postRenderOps) {
    op();
  }

  rec.save(output);
  console.log(`\nSaved: ${output} (${(rec.duration / 1000).toFixed(1)}s)`);
}

function unescape(s: string): string {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\e/g, '\x1b');
}

function printUsage() {
  console.log(`
replay-edit — Edit terminal recordings

Usage:
  replay-edit <input> <output> [operations...]
  replay-edit info <file>
  replay-edit grep <pattern> <file>

Operations (applied in order):
  --cut <start>-<end>                   Remove events in time range
  --trim <start>-<end>                  Keep only events in time range
  --trim-after <pattern> [--keep <t>]   Trim after last match (+3s default)
  --replace <text> --with <replacement> Find/replace in output stream
  --replace-regex <regex> --with <text> Regex find/replace
  --delete <text>                       Delete text from output stream
  --skip-between <start> <end>          Remove events between two content markers
  --max-idle <duration>                 Cap gaps between events (default: 2s)
  --speed-up-spinners [factor]          Speed up spinner sections (default: 2x)
  --insert-at <time> --text <text>      Insert raw output at timestamp

Time formats: 10s, 10.5s, 1m30s, 1500ms, 1500

Examples:
  replay-edit in.replay out.replay --cut 0s-10s --max-idle 2s
  replay-edit in.replay out.replay --replace "password123" --with "********"
  replay-edit in.replay out.replay --skip-between "Loading..." "Done!" --speed-up-spinners
  replay-edit grep "error" recording.replay
`);
}

main().catch(err => {
  console.error('Error:', err.message);
  process.exit(1);
});
