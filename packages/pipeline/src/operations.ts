import type { Recording, TimedEvent } from './recording.js';

/**
 * Cut: remove a time range from playback.
 * ALL events in the range are kept (for terminal state), but tagged
 * as muted. The rerender will process them through xterm but won't
 * emit visible frames. After re-render, muted events are stripped
 * and timestamps are compressed.
 */
export function cut(rec: Recording, startMs: number, endMs: number): number {
  const before = rec.events.length;

  // For beginning cuts (startMs === 0): find the last screen-clearing "o" event
  // before the cut point and keep it + everything after. This preserves the
  // terminal setup (prompt, colors, etc.) without showing the cut content.
  if (startMs === 0) {
    // Find the last clear-screen event before endMs
    let lastClearIdx = -1;
    for (let i = 0; i < rec.events.length; i++) {
      const ev = rec.events[i];
      if (ev.time >= endMs) break;
      if (ev.type === 'o' && typeof ev.data === 'string' &&
          (ev.data.includes('\x1b[2J') || ev.data.includes('\x1b[3J'))) {
        lastClearIdx = i;
      }
    }

    if (lastClearIdx >= 0) {
      // Keep the clear event and everything after it
      const clearTime = rec.events[lastClearIdx].time;
      rec.events = rec.events.filter((ev, idx) => idx >= lastClearIdx);
      // Shift all timestamps so recording starts at 0
      const offset = rec.events[0]?.time ?? 0;
      for (const ev of rec.events) {
        ev.time = Math.max(0, ev.time - offset);
      }
    } else {
      // No clear found — just remove everything
      rec.events = rec.events.filter(ev => ev.time >= endMs);
    }
  } else {
    // Tag as mute range for re-render
    if (!(rec as any)._muteRanges) (rec as any)._muteRanges = [];
    (rec as any)._muteRanges.push({ start: startMs, end: endMs });

    // Keep "o" events so xterm can build state, remove visual events
    rec.events = rec.events.filter(ev => {
      if (ev.time < startMs || ev.time >= endMs) return true;
      return ev.type === 'o' || ev.type === 'title';
    });
  }

  return before - rec.events.length;
}

/**
 * Trim: keep only events within a time range.
 */
export function trim(rec: Recording, startMs: number, endMs: number): void {
  rec.events = rec.events.filter(ev => ev.time >= startMs && ev.time <= endMs);
}

/**
 * Trim after: keep events up to `durationMs` after the last event matching `pattern`.
 */
export function trimAfter(rec: Recording, pattern: string, keepMs: number): number {
  let matchTime = -1;
  for (let i = rec.events.length - 1; i >= 0; i--) {
    const ev = rec.events[i];
    if (ev.type === 'o' && typeof ev.data === 'string' && ev.data.includes(pattern)) {
      matchTime = ev.time;
      break;
    }
  }
  if (matchTime < 0) return 0;

  const cutoff = matchTime + keepMs;
  const before = rec.events.length;
  rec.events = rec.events.filter(ev => ev.time <= cutoff);
  return before - rec.events.length;
}

/**
 * Replace: find/replace in output event data.
 */
export function replace(rec: Recording, pattern: string, replacement: string): number {
  let count = 0;
  for (const ev of rec.events) {
    if (ev.type === 'o' && typeof ev.data === 'string' && ev.data.includes(pattern)) {
      ev.data = ev.data.replaceAll(pattern, replacement);
      count++;
    }
  }
  return count;
}

/**
 * Replace with regex.
 */
export function replaceRegex(rec: Recording, pattern: RegExp, replacement: string): number {
  let count = 0;
  for (const ev of rec.events) {
    if (ev.type === 'o' && typeof ev.data === 'string' && pattern.test(ev.data)) {
      ev.data = ev.data.replace(pattern, replacement);
      count++;
    }
  }
  return count;
}

/**
 * Delete: remove text from output events.
 */
export function deleteText(rec: Recording, pattern: string): number {
  return replace(rec, pattern, '');
}

/**
 * Skip between: remove events between two content markers in the output stream.
 */
export function skipBetween(rec: Recording, startPattern: string, endPattern: string): number {
  let startIdx = -1;
  let endIdx = -1;

  for (let i = 0; i < rec.events.length; i++) {
    const ev = rec.events[i];
    if (ev.type === 'o' && typeof ev.data === 'string') {
      if (startIdx < 0 && ev.data.includes(startPattern)) {
        startIdx = i;
      }
      if (startIdx >= 0 && endIdx < 0 && i > startIdx && ev.data.includes(endPattern)) {
        endIdx = i;
        break;
      }
    }
  }

  if (startIdx < 0 || endIdx < 0) return 0;

  // Keep the start event, cut everything between start+1 and end (exclusive)
  const startTime = rec.events[startIdx].time;
  const endTime = rec.events[endIdx].time;

  // Find the first event AFTER the start match
  let cutFrom = rec.events[startIdx + 1]?.time ?? startTime + 1;
  return cut(rec, cutFrom, endTime);
}

/**
 * Speed up a time range by a factor. Events in the range are compressed,
 * events after are shifted back. Adds natural jitter (±20%) to avoid
 * robotic uniform timing.
 */
export function speedRange(rec: Recording, startMs: number, endMs: number, factor: number): number {
  const duration = endMs - startMs;
  const newDuration = duration / factor;
  const saved = duration - newDuration;

  // Seed a simple deterministic "random" for reproducibility
  let seed = 42;
  function jitter(): number {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return 0.8 + (seed % 1000) / 1000 * 0.4; // 0.8 to 1.2
  }

  let prevNewTime = startMs;
  for (const ev of rec.events) {
    if (ev.time > startMs && ev.time <= endMs) {
      const raw = startMs + (ev.time - startMs) / factor;
      // Apply jitter to the gap between consecutive events
      const gap = raw - prevNewTime;
      const jittered = startMs + (raw - startMs) + gap * (jitter() - 1);
      ev.time = Math.max(prevNewTime + 1, Math.round(jittered));
      prevNewTime = ev.time;
    } else if (ev.time > endMs) {
      ev.time -= saved;
    }
  }

  return saved;
}

/**
 * Compress idle: cap gaps between events to maxMs.
 */
export function compressIdle(rec: Recording, maxMs: number): number {
  if (rec.events.length === 0) return 0;

  let shift = 0;
  let prev = rec.events[0].time;

  for (const ev of rec.events) {
    const gap = ev.time - prev;
    if (gap > maxMs) {
      shift += gap - maxMs;
    }
    prev = ev.time;
    ev.time -= shift;
  }

  return shift;
}

/**
 * Speed up sections where the terminal title shows spinner characters.
 */
export function speedUpSpinners(rec: Recording, factor: number = 2): number {
  let saved = 0;
  let inSpinner = false;
  let spinnerStart = -1;

  // Collect spinner ranges first
  const ranges: Array<{ start: number; end: number }> = [];

  for (const ev of rec.events) {
    if (ev.type === 'title') {
      if (typeof ev.data === 'string' && (ev.data.includes('⠂') || ev.data.includes('⠐'))) {
        if (!inSpinner) {
          inSpinner = true;
          spinnerStart = ev.time;
        }
      } else if (inSpinner && typeof ev.data === 'string' && ev.data.includes('✳')) {
        ranges.push({ start: spinnerStart, end: ev.time });
        inSpinner = false;
      }
    }
  }

  // Apply speed-up from last to first to avoid timestamp shift issues
  for (let r = ranges.length - 1; r >= 0; r--) {
    const { start, end } = ranges[r];
    const duration = end - start;
    const savedTime = duration - duration / factor;
    saved += savedTime;

    for (const ev of rec.events) {
      if (ev.time > start && ev.time <= end) {
        ev.time = start + (ev.time - start) / factor;
      } else if (ev.time > end) {
        ev.time -= savedTime;
      }
    }
  }

  return saved;
}

/**
 * Insert raw terminal output at a timestamp.
 */
export function insertOutput(rec: Recording, timeMs: number, data: string): void {
  rec.events.push({ time: timeMs, type: 'o', data });
  rec.events.sort((a, b) => a.time - b.time);
}

/**
 * Replace text in rendered frames (post-render operation).
 * Materializes each frame, searches for text in the visible output,
 * and patches cells wherever it appears — across full frames and diffs,
 * regardless of scrolling or redraws. Handles shorter replacements
 * by blanking leftover cells.
 */
export function replaceCells(rec: Recording, oldText: string, newText: string): number {
  let count = 0;

  // We need to track the materialized state to search it,
  // but modify the actual event data
  const width = rec.header.width;
  const height = rec.header.height;
  let snap: any[][] = Array.from({length: height}, () =>
    Array.from({length: width}, () => ['', 0, 0, 0])
  );

  for (const ev of rec.events) {
    if (ev.type === 'full') {
      snap = ev.data.map((row: any) => row.map((c: any) => [...c]));
    } else if (ev.type === 'diff') {
      snap = snap.map((row: any) => row.map((c: any) => [...c]));
      for (const run of ev.data) {
        const [row, col, ...cells] = run;
        if (!snap[row]) continue;
        for (let i = 0; i < cells.length; i++) {
          snap[row][col + i] = [...cells[i]];
        }
      }
    } else {
      continue;
    }

    // Search the materialized frame for the text
    for (let r = 0; r < snap.length; r++) {
      const rowText = snap[r].map((c: any) => c[0] || ' ').join('');
      let idx = rowText.indexOf(oldText);
      while (idx >= 0) {
        // Found it — now patch the ACTUAL event data
        if (ev.type === 'full') {
          for (let i = 0; i < oldText.length; i++) {
            if (i < newText.length) {
              ev.data[r][idx + i] = [newText[i], ev.data[r][idx + i][1], ev.data[r][idx + i][2], ev.data[r][idx + i][3]];
            } else {
              ev.data[r][idx + i] = ['', 0, 0, 0];
            }
          }
        } else if (ev.type === 'diff') {
          // Add a new diff run that patches these cells
          const patchCells: any[] = [];
          for (let i = 0; i < oldText.length; i++) {
            if (i < newText.length) {
              patchCells.push([newText[i], snap[r][idx + i][1], snap[r][idx + i][2], snap[r][idx + i][3]]);
            } else {
              patchCells.push(['', 0, 0, 0]);
            }
          }
          ev.data.push([r, idx, ...patchCells]);
        }

        // Also update our materialized state
        for (let i = 0; i < oldText.length; i++) {
          if (i < newText.length) {
            snap[r][idx + i] = [newText[i], snap[r][idx + i][1], snap[r][idx + i][2], snap[r][idx + i][3]];
          } else {
            snap[r][idx + i] = ['', 0, 0, 0];
          }
        }

        count++;
        // Search for more occurrences on the same row
        idx = rowText.indexOf(oldText, idx + oldText.length);
      }
    }
  }

  return count;
}

/**
 * Info: return a text summary of the recording content.
 * Shows a timeline of what's happening, with copyable timestamps.
 */
export function info(rec: Recording): string {
  const lines: string[] = [];
  lines.push(`Duration: ${(rec.duration / 1000).toFixed(1)}s`);

  const counts: Record<string, number> = {};
  for (const ev of rec.events) {
    counts[ev.type] = (counts[ev.type] || 0) + 1;
  }
  lines.push(`Events: ${rec.events.length} (${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(', ')})`);
  lines.push('');

  // Build a content timeline from output events
  // Accumulate text, detect meaningful changes
  lines.push('Timeline:');
  lines.push('─'.repeat(70));

  let accumulatedText = '';
  let lastPrinted = '';
  let lastPrintTime = -5000;

  for (const ev of rec.events) {
    if (ev.type === 'title') {
      const title = ev.data as string;
      // Only show non-spinner title changes
      if (!title.includes('⠂') && !title.includes('⠐')) {
        const ts = formatTs(ev.time);
        lines.push(`${ts}  [title] ${title}`);
      }
      continue;
    }

    if (ev.type !== 'o') continue;

    // Clean the output data for display
    const raw = ev.data as string;
    const clean = raw
      .replace(/\x1b\[[^a-zA-Z]*[a-zA-Z]/g, '') // strip CSI sequences
      .replace(/\x1b\][^\x07]*\x07/g, '')         // strip OSC sequences
      .replace(/\x1b[()][0-9A-Z]/g, '')           // strip charset sequences
      .replace(/[\x00-\x08\x0e-\x1f]/g, '')       // strip control chars (keep \t \n \r)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n');

    accumulatedText += clean;

    // Extract meaningful lines (skip empty, skip duplicates)
    const textLines = accumulatedText.split('\n').map(l => l.trim()).filter(l => l.length > 3);
    const summary = textLines.slice(-2).join(' | ').slice(0, 65);

    // Only print when content changes meaningfully and enough time has passed
    if (summary !== lastPrinted && (ev.time - lastPrintTime > 1000 || summary.length > lastPrinted.length + 20)) {
      const ts = formatTs(ev.time);
      lines.push(`${ts}  ${summary}`);
      lastPrinted = summary;
      lastPrintTime = ev.time;

      // Reset accumulator periodically to avoid unbounded growth
      if (accumulatedText.length > 5000) {
        accumulatedText = accumulatedText.slice(-1000);
      }
    }
  }

  lines.push('─'.repeat(70));
  return lines.join('\n');
}

function formatTs(ms: number): string {
  const totalSec = ms / 1000;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min > 0) {
    return `${min}m${sec.toFixed(1).padStart(5, '0')}s`.padStart(10);
  }
  return `${sec.toFixed(1)}s`.padStart(10);
}

/**
 * Grep: find frames containing a text pattern, returns timestamps.
 */
export function grep(rec: Recording, pattern: string): Array<{ time: number; context: string }> {
  const results: Array<{ time: number; context: string }> = [];
  for (const ev of rec.events) {
    if (ev.type === 'o' && typeof ev.data === 'string' && ev.data.includes(pattern)) {
      // Clean control codes for readable context
      const clean = ev.data.replace(/\x1b\[[^m]*m/g, '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
      results.push({ time: ev.time, context: clean });
    }
  }
  return results;
}
