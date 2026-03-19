import type { Recording, TimedEvent } from '../recording.js';
import { cut, speedRange } from '../operations.js';
import { rerender } from '../rerender.js';
import type { TuiState, UndoEntry } from './state.js';
import { materializeAllFrames } from './frame-cache.js';
import { formatTime } from './renderer.js';

const MAX_HISTORY = 20;

/** Snapshot current events onto the undo stack; clears redo stack. */
function pushUndo(state: TuiState, rec: Recording, label: string): void {
  state.undoStack.push({
    label,
    events: JSON.stringify(rec.events),
  });
  if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();
  // New edit invalidates the redo future
  state.redoStack.length = 0;
}

/** Undo: pop undo stack, push current state onto redo stack. Returns true if performed. */
export function performUndo(state: TuiState, rec: Recording): boolean {
  const entry = state.undoStack.pop();
  if (!entry) return false;

  // Save current state to redo before restoring
  state.redoStack.push({
    label: entry.label,
    events: JSON.stringify(rec.events),
  });
  if (state.redoStack.length > MAX_HISTORY) state.redoStack.shift();

  rec.events = JSON.parse(entry.events) as TimedEvent[];
  (rec as any)._muteRanges = [];
  return true;
}

/** Redo: pop redo stack, push current state onto undo stack. Returns true if performed. */
export function performRedo(state: TuiState, rec: Recording): boolean {
  const entry = state.redoStack.pop();
  if (!entry) return false;

  // Save current state to undo before restoring
  state.undoStack.push({
    label: entry.label,
    events: JSON.stringify(rec.events),
  });
  if (state.undoStack.length > MAX_HISTORY) state.undoStack.shift();

  rec.events = JSON.parse(entry.events) as TimedEvent[];
  (rec as any)._muteRanges = [];
  return true;
}

/** Rebuild frames and update state after an undo/redo/edit. */
export function rebuildFrames(state: TuiState, rec: Recording): TuiState {
  const newFrames = materializeAllFrames(rec);
  const newDuration = newFrames.length > 0 ? newFrames[newFrames.length - 1].timeMs : 0;

  return {
    ...state,
    frames: newFrames,
    duration: newDuration,
    currentFrameIndex: Math.min(state.currentFrameIndex, Math.max(0, newFrames.length - 1)),
    currentTimeMs: Math.min(state.currentTimeMs, newDuration),
    dirty: true,
    lastRenderFrameIndex: -1,
  };
}

/**
 * Cut the marked region. Mute-based cut preserves terminal state through the gap.
 */
export async function executeCut(
  state: TuiState,
  rec: Recording,
  onProgress: (current: number, total: number) => void,
): Promise<TuiState> {
  const { inPoint, outPoint } = state.markers;
  if (inPoint === null || outPoint === null) {
    return { ...state, message: 'Set both [ in and ] out markers first',
      messageExpiry: Date.now() + 3000, dirty: true };
  }

  const lo = Math.min(inPoint, outPoint);
  const hi = Math.max(inPoint, outPoint);
  const startMs = state.frames[lo].timeMs;
  const endMs = state.frames[hi].timeMs;
  if (endMs <= startMs) return state;

  pushUndo(state, rec, `cut ${formatTime(startMs)}-${formatTime(endMs)}`);

  cut(rec, startMs, endMs);

  const muteRanges = (rec as any)._muteRanges ?? [];
  const rerendered = await rerender(rec, { muteRanges, onProgress });

  if (muteRanges.length > 0) {
    rerendered.events = rerendered.events.filter(ev =>
      !muteRanges.some((r: any) => ev.time >= r.start && ev.time < r.end && ev.type === 'o')
    );
    const sorted = [...muteRanges].sort((a: any, b: any) => b.start - a.start);
    for (const range of sorted as Array<{ start: number; end: number }>) {
      const gap = range.end - range.start;
      for (const ev of rerendered.events) {
        if (ev.time >= range.end) ev.time -= gap;
      }
    }
  }

  rec.header = rerendered.header;
  rec.events = rerendered.events;
  (rec as any)._muteRanges = [];

  const newState = rebuildFrames(state, rec);

  return { ...newState,
    markers: { inPoint: null, outPoint: null },
    editCount: state.editCount + 1,
    unsavedChanges: true,
    mode: { kind: 'normal' },
    message: `Cut ${formatTime(startMs)} \u2192 ${formatTime(endMs)}: removed ${formatTime(endMs - startMs)}`,
    messageExpiry: Date.now() + 4000 };
}

/**
 * Speed up the marked region by a factor.
 */
export async function executeSpeedRegion(
  state: TuiState,
  rec: Recording,
  factor: number,
  onProgress: (current: number, total: number) => void,
): Promise<TuiState> {
  const { inPoint, outPoint } = state.markers;
  if (inPoint === null || outPoint === null) {
    return { ...state, message: 'Set both [ in and ] out markers first',
      messageExpiry: Date.now() + 3000, dirty: true };
  }

  const lo = Math.min(inPoint, outPoint);
  const hi = Math.max(inPoint, outPoint);
  const startMs = state.frames[lo].timeMs;
  const endMs = state.frames[hi].timeMs;
  if (endMs <= startMs) return state;

  pushUndo(state, rec, `speed ${factor}x ${formatTime(startMs)}-${formatTime(endMs)}`);

  const saved = speedRange(rec, startMs, endMs, factor);

  const rerendered = await rerender(rec, { onProgress });
  rec.header = rerendered.header;
  rec.events = rerendered.events;

  const newState = rebuildFrames(state, rec);

  return { ...newState,
    markers: { inPoint: null, outPoint: null },
    editCount: state.editCount + 1,
    unsavedChanges: true,
    mode: { kind: 'normal' },
    message: `Speed ${factor}x: saved ${formatTime(saved)}`,
    messageExpiry: Date.now() + 4000 };
}
