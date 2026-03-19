import type { Recording, TimedEvent } from './recording.js';

/**
 * Retype: replace typed input by deleting keystroke echo events
 * and injecting new character-by-character output events.
 *
 * Strategy:
 * 1. Find keystroke echo events matching `oldText` near `startMs`
 * 2. Delete them all
 * 3. Inject new events that write the replacement text char by char
 *    using the same cursor positioning pattern from the original
 * 4. The full-screen redraw after Enter is handled separately via --replace
 */
export function retype(
  rec: Recording,
  startMs: number,
  oldText: string,
  newText: string,
): { removed: number; inserted: number } {
  // --- Phase 1: Find keystroke echo events ---
  // Each keystroke is an "o" event matching: \x1b[{col}C\x1b[{rows}A{char}\x1b[7m
  const keystrokeIndices: number[] = [];
  const keystrokeChars: string[] = [];
  let rowsUp = '3'; // default, will detect from actual events
  let prefix = '\x1b[?2026h\r';
  let suffix = '\r\r\n\r\n\r\n\x1b[?2026l';
  let startCol = 2; // column where typing begins (after prompt "❯ ")

  for (let i = 0; i < rec.events.length; i++) {
    const ev = rec.events[i];
    if (ev.type !== 'o') continue;
    if (ev.time < startMs - 1000) continue;
    if (ev.time > startMs + 30000) break;

    // Match keystroke echo pattern
    const m = ev.data.match(/\x1b\[(\d+)C\x1b\[(\d+)A(.)\x1b\[7m/);
    if (m) {
      keystrokeIndices.push(i);
      keystrokeChars.push(m[3]);
      rowsUp = m[2];

      // Detect startCol from first keystroke
      if (keystrokeIndices.length === 1) {
        startCol = parseInt(m[1]);
        // Extract prefix/suffix from this event
        const pMatch = ev.data.match(/^(.*?)\x1b\[\d+C\x1b\[\d+A/);
        const sMatch = ev.data.match(/\x1b\[27m(.*)$/s);
        if (pMatch) prefix = pMatch[1];
        if (sMatch) suffix = sMatch[1];
      }
    }
  }

  if (keystrokeIndices.length === 0) return { removed: 0, inserted: 0 };

  // Find the old text in collected chars
  const collected = keystrokeChars.join('');
  const matchIdx = collected.indexOf(oldText);
  if (matchIdx < 0) return { removed: 0, inserted: 0 };

  // --- Phase 2: Determine timing ---
  const firstIdx = keystrokeIndices[matchIdx];
  const lastIdx = keystrokeIndices[matchIdx + oldText.length - 1];
  const firstTime = rec.events[firstIdx].time;
  const lastTime = rec.events[lastIdx].time;

  // --- Phase 3: Build replacement events ---
  // Char-by-char with natural timing
  let seed = 42;
  function jitter(): number {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return 0.7 + (seed % 1000) / 1000 * 0.6; // 0.7-1.3
  }

  const avgDelay = (lastTime - firstTime) / oldText.length;
  const newEvents: TimedEvent[] = [];
  let t = firstTime;

  for (let i = 0; i < newText.length; i++) {
    const col = startCol + matchIdx + i;
    const char = newText[i];

    // Build the keystroke echo: position cursor, write char, cursor block highlight
    const data = `${prefix}\x1b[${col}C\x1b[${rowsUp}A${char}\x1b[7m \x1b[27m${suffix}`;
    newEvents.push({ time: Math.round(t), type: 'o', data });

    const delay = avgDelay * jitter();
    t += char === ' ' ? delay * 1.4 : delay;
  }

  // If new text is shorter, clear the remaining chars
  if (newText.length < oldText.length) {
    const clearCol = startCol + matchIdx + newText.length;
    // Position cursor at end of new text, clear to end of line
    const clearData = `${prefix}\x1b[${clearCol}C\x1b[${rowsUp}A\x1b[K\x1b[27m${suffix}`;
    newEvents.push({ time: Math.round(t + 10), type: 'o', data: clearData });
  }

  // --- Phase 4: Remove old events and insert new ones ---
  const toRemove = new Set<number>();
  for (let i = matchIdx; i < matchIdx + oldText.length; i++) {
    toRemove.add(keystrokeIndices[i]);
  }

  // Time shift for subsequent events
  const oldDuration = lastTime - firstTime;
  const newDuration = t - firstTime;
  const timeShift = newDuration - oldDuration;

  const result: TimedEvent[] = [];
  let inserted = false;

  for (let i = 0; i < rec.events.length; i++) {
    if (toRemove.has(i)) {
      // Replace first removed event with new events
      if (!inserted) {
        result.push(...newEvents);
        inserted = true;
      }
      continue;
    }

    const ev = rec.events[i];
    if (timeShift !== 0 && ev.time > lastTime) {
      ev.time = Math.max(0, ev.time + timeShift);
    }
    result.push(ev);
  }

  rec.events = result;
  return { removed: oldText.length, inserted: newText.length };
}
