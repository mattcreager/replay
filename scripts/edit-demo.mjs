/**
 * Edit test3.replay into a tight Keycard demo.
 *
 * Operations:
 * 1. Cut false starts (0-10s)
 * 2. Cut path fumbling (22-38s)
 * 3. Cut idle after .bin/reset error (38-68s)
 * 4. Cut claude typo sections (92-118s)
 * 5. Speed up Claude thinking spinners (2x)
 * 6. Replace "whoops, ya we probably shouldn't merge..." prompt
 * 7. Skip from edited prompt to the gh api PR check
 * 8. Remove "Note:" explanation after PR display
 *
 * Works on the raw "o" (output) byte stream, then re-renders via xterm-headless.
 */

import { readFileSync, writeFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const input = process.argv[2] ?? '/Users/creager/Code/replay/test3.replay';
const output = process.argv[3] ?? '/Users/creager/Code/replay/test3-edited.replay';

const text = readFileSync(input, 'utf8');
const lines = text.trim().split('\n');
const header = JSON.parse(lines[0]);

// Parse all events
const allEvents = [];
for (let i = 1; i < lines.length; i++) {
  try { allEvents.push(JSON.parse(lines[i])); } catch {}
}

console.log(`Loaded ${allEvents.length} events, duration: ${(allEvents[allEvents.length-1][0]/1000).toFixed(1)}s`);

// --- Step 1: Extract all events with their original timestamps ---

let events = allEvents.map(ev => ({
  time: ev[0],
  type: ev[1],
  data: ev[2],
}));

// --- Step 2: Cut time ranges (remove events in these windows) ---

const cutsMs = [
  [0, 9200],       // false starts, typing/deleting at prompt
  [22000, 68000],   // path fumbling + idle after .bin/reset error
  [92000, 112800],  // claude typos and false starts
];

console.log('Cutting time ranges...');
for (const [start, end] of cutsMs) {
  const before = events.length;
  events = events.filter(ev => ev.time < start || ev.time >= end);
  console.log(`  Cut ${start/1000}s-${end/1000}s: removed ${before - events.length} events`);
}

// --- Step 3: Replace the "whoops" prompt text ---
// Find the output event containing "whoops" and replace it
console.log('Replacing prompt text...');
let whoopsFound = false;
for (const ev of events) {
  if (ev.type === 'o' && ev.data.includes('whoops')) {
    // The user typed this - it shows up as echoed output
    // Replace with something cleaner
    ev.data = ev.data.replace(
      /whoops.*$/m,
      "ok great, show me the PR"
    );
    whoopsFound = true;
    console.log(`  Replaced "whoops" prompt at ${(ev.time/1000).toFixed(1)}s`);
    break;
  }
}
if (!whoopsFound) console.log('  Warning: "whoops" not found');

// --- Step 4: Skip from after the edited prompt to the gh api PR check ---
// Find the event with "show me the PR" response, then skip to "gh api repos"
// We want to keep the user prompt, skip Claude's exploration of keycard credential,
// and jump to the final PR check

// Find the timestamp range to skip
let skipStartTime = -1;
let skipEndTime = -1;

// Find where Claude starts its response after the merge denial
for (let i = 0; i < events.length; i++) {
  const ev = events[i];
  if (ev.type === 'o' && ev.data.includes("The Keycard policy blocks")) {
    // Claude's explanation about policy blocking merge - skip from after this response
    skipStartTime = ev.time + 500;
    console.log(`  Skip starts after policy explanation at ${(ev.time/1000).toFixed(1)}s`);
    break;
  }
}

// Find where the gh api PR check starts
for (let i = 0; i < events.length; i++) {
  const ev = events[i];
  if (ev.type === 'o' && ev.data.includes('gh api repos/keycardlabs')) {
    skipEndTime = ev.time - 200;
    console.log(`  Skip ends at gh api PR check at ${(ev.time/1000).toFixed(1)}s`);
    break;
  }
}

if (skipStartTime > 0 && skipEndTime > skipStartTime) {
  const before = events.length;
  events = events.filter(ev => ev.time < skipStartTime || ev.time >= skipEndTime);
  console.log(`  Skipped ${(skipStartTime/1000).toFixed(1)}s-${(skipEndTime/1000).toFixed(1)}s: removed ${before - events.length} events`);
}

// --- Step 5: Remove "Note:" explanations after the PR table ---
// Find output events after the PR display that contain explanatory notes
let prTableEnd = -1;
for (let i = events.length - 1; i >= 0; i--) {
  const ev = events[i];
  if (ev.type === 'o' && (ev.data.includes('Created') && ev.data.includes('2026'))) {
    prTableEnd = ev.time;
    break;
  }
}

if (prTableEnd > 0) {
  // Remove verbose explanation events after the PR table
  // Keep some time for the table to be visible, then truncate
  const cutAfter = prTableEnd + 3000;
  const before = events.length;
  events = events.filter(ev => ev.time <= cutAfter);
  console.log(`  Trimmed ${before - events.length} events after PR table display`);
}

// --- Step 6: Compress timestamps (close gaps from cuts) ---
console.log('Compressing timestamps...');
const maxGap = 2000; // max 2s gap between events
let timeShift = 0;
let prevTime = events.length > 0 ? events[0].time : 0;

for (const ev of events) {
  const gap = ev.time - prevTime;
  if (gap > maxGap) {
    timeShift += gap - maxGap;
  }
  prevTime = ev.time;
  ev.time -= timeShift;
}

console.log(`  Compressed ${(timeShift/1000).toFixed(1)}s of dead time`);

// --- Step 7: Speed up spinner sections ---
// Spinners are rapid title changes with ⠂/⠐ patterns
// Detect clusters of spinner events and compress them to 2x speed
console.log('Speeding up spinner sections...');
let spinnerSpeedup = 0;
let inSpinner = false;
let spinnerStart = -1;

for (let i = 0; i < events.length; i++) {
  const ev = events[i];
  if (ev.type === 'title' && (ev.data.includes('⠂') || ev.data.includes('⠐'))) {
    if (!inSpinner) {
      inSpinner = true;
      spinnerStart = ev.time;
    }
  } else if (inSpinner && ev.type === 'title' && ev.data.includes('✳')) {
    // Spinner ended - compress this section to half duration
    const spinnerEnd = ev.time;
    const spinnerDuration = spinnerEnd - spinnerStart;
    const savedTime = spinnerDuration / 2;

    // Halve the time of events within the spinner window
    for (let j = i; j < events.length; j++) {
      if (events[j].time > spinnerStart && events[j].time <= spinnerEnd) {
        events[j].time = spinnerStart + (events[j].time - spinnerStart) / 2;
      } else if (events[j].time > spinnerEnd) {
        events[j].time -= savedTime;
      }
    }

    spinnerSpeedup += savedTime;
    inSpinner = false;
  }
}
console.log(`  Sped up spinners, saved ${(spinnerSpeedup/1000).toFixed(1)}s`);

// --- Step 8: Write temp file and re-render ---
const finalDuration = events.length > 0 ? events[events.length - 1].time : 0;
console.log(`\nFinal duration: ${(finalDuration/1000).toFixed(1)}s (from ${(allEvents[allEvents.length-1][0]/1000).toFixed(1)}s)`);

const tempFile = output + '.tmp';
const tempLines = [JSON.stringify(header)];
for (const ev of events) {
  tempLines.push(JSON.stringify([ev.time, ev.type, ev.data]));
}
writeFileSync(tempFile, tempLines.join('\n') + '\n');

console.log('\nRe-rendering...');
try {
  execFileSync('node', [join(__dirname, 'rerender.mjs'), tempFile, output], { stdio: 'inherit' });
} finally {
  try { const { unlinkSync } = await import('fs'); unlinkSync(tempFile); } catch {}
}
