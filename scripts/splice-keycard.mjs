/**
 * Insert Keycard output into the raw byte stream, then re-render.
 *
 * Finds the moment after "claude" is typed and Enter pressed,
 * inserts Keycard authentication output as raw ANSI bytes,
 * then re-renders all frames via xterm-headless.
 */

import { readFileSync, writeFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const input = process.argv[2] ?? 'test2.replay';
const output = process.argv[3] ?? 'test2-keycard.replay';

const text = readFileSync(input, 'utf8');
const lines = text.trim().split('\n');
const header = JSON.parse(lines[0]);

const allEvents = [];
for (let i = 1; i < lines.length; i++) {
  try { allEvents.push(JSON.parse(lines[i])); } catch {}
}

// Find the "o" event that contains Claude's UI start (╭)
let claudeUIIndex = -1;
for (let i = 0; i < allEvents.length; i++) {
  if (allEvents[i][1] === 'o' && allEvents[i][2].includes('╭')) {
    claudeUIIndex = i;
    break;
  }
}

if (claudeUIIndex === -1) {
  console.error('Could not find Claude UI start in output events');
  process.exit(1);
}

const claudeUITime = allEvents[claudeUIIndex][0];
console.log('Found Claude UI at event', claudeUIIndex, 'time', claudeUITime, 'ms');

// Build the Keycard ANSI output
// Using standard ANSI escape codes for colors
const ESC = '\x1b';
const RESET = `${ESC}[0m`;
const BOLD = `${ESC}[1m`;
const DIM = `${ESC}[2m`;
const CYAN = `${ESC}[36m`;
const GREEN = `${ESC}[32m`;
const WHITE = `${ESC}[37m`;

const keycardLines = [
  '',
  `${BOLD}${WHITE}# Run a Command in a Keycard Secure Session ${RESET}${CYAN}\`keycard run\`${RESET}`,
  `${DIM}  | We'll confirm your setup, exchange tokens, and run your command.${RESET}`,
  `  - Exchanged [ urn:DD_API_KEY, urn:DD_APP_KEY ].`,
  '',
  `${BOLD}${WHITE}# Authorize Access to Resources ${RESET}${CYAN}\`keycard auth resource\`${RESET}`,
  `${DIM}  | We'll sign in and grant access to your resources.${RESET}`,
  `  - ${GREEN}creager@keycard.ai${RESET} Authorized: [ ${CYAN}https://api.github.com${RESET} ]`,
  '',
  `${BOLD}<< Begin Keycard Secure Session${RESET}`,
  '',
];

const keycardOutput = keycardLines.join('\r\n') + '\r\n';

// Create timed Keycard events - stagger them for progressive reveal
const keycardEvents = [];
let t = claudeUITime - 100; // start just before Claude UI

// Group 1: Header + first section (appears together)
const group1 = keycardLines.slice(0, 4).join('\r\n') + '\r\n';
keycardEvents.push([t - 2500, 'o', group1]);

// Group 2: Authorization section
const group2 = keycardLines.slice(4, 8).join('\r\n') + '\r\n';
keycardEvents.push([t - 1500, 'o', group2]);

// Group 3: Begin session + blank line
const group3 = keycardLines.slice(8).join('\r\n') + '\r\n';
keycardEvents.push([t - 500, 'o', group3]);

// Shift Claude UI events forward to make room
const timeShift = 3500; // ms of Keycard content

// Build new event list
const newEvents = [];
for (let i = 0; i < allEvents.length; i++) {
  if (i === claudeUIIndex) {
    // Insert Keycard events here
    for (const ke of keycardEvents) {
      newEvents.push(ke);
    }
  }

  const ev = allEvents[i];
  if (i >= claudeUIIndex) {
    // Shift subsequent events forward
    newEvents.push([ev[0] + timeShift, ev[1], ev[2]]);
  } else {
    newEvents.push(ev);
  }
}

// Write temp file with modified events
const tempFile = output + '.tmp';
const tempLines = [lines[0]];
for (const ev of newEvents) {
  tempLines.push(JSON.stringify(ev));
}
writeFileSync(tempFile, tempLines.join('\n') + '\n');

console.log('Inserted Keycard output, shifted subsequent events by', timeShift, 'ms');
console.log('Re-rendering...');

try {
  execFileSync('node', [join(__dirname, 'rerender.mjs'), tempFile, output], { stdio: 'inherit' });
} finally {
  try { const fs = await import('fs'); fs.unlinkSync(tempFile); } catch {}
}
