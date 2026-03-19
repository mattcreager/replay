import type { FrameSnapshot, CursorState, DiffRun } from '@replay/core';
import { applyDiff, emptySnapshot } from '@replay/core';
import type { Recording } from '../recording.js';
import type { TuiFrame } from './state.js';

/**
 * Pre-materialize all visual frames from a Recording.
 * Walks through events, applies diffs, and stores each unique frame.
 */
export function materializeAllFrames(rec: Recording): TuiFrame[] {
  const frames: TuiFrame[] = [];
  let currentSnapshot: FrameSnapshot = emptySnapshot(rec.header.height, rec.header.width);
  let currentCursor: CursorState = [0, 0, true];
  let currentTitle: string | undefined;

  for (const event of rec.events) {
    switch (event.type) {
      case 'full':
        currentSnapshot = event.data as FrameSnapshot;
        break;
      case 'diff':
        currentSnapshot = applyDiff(currentSnapshot, event.data as DiffRun[]);
        break;
      case 'cursor':
        currentCursor = event.data as CursorState;
        continue;
      case 'title':
        currentTitle = event.data as string;
        continue;
      default:
        continue;
    }

    // Deduplicate same-timestamp frames
    if (frames.length > 0 && frames[frames.length - 1].timeMs === event.time) {
      frames[frames.length - 1].snapshot = currentSnapshot;
      frames[frames.length - 1].cursor = currentCursor;
      if (currentTitle !== undefined) frames[frames.length - 1].title = currentTitle;
    } else {
      frames.push({
        timeMs: event.time,
        snapshot: currentSnapshot,
        cursor: currentCursor,
        title: currentTitle,
      });
    }
  }

  return frames;
}

/** Binary search: find the last frame at or before timeMs */
export function findFrameAtTime(frames: TuiFrame[], timeMs: number): number {
  if (frames.length === 0) return 0;
  let lo = 0;
  let hi = frames.length - 1;
  let result = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (frames[mid].timeMs <= timeMs) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result;
}
