import type { FrameSnapshot, CursorState, RecordingHeader } from '@replay/core';

/** A pre-materialized frame for instant access */
export interface TuiFrame {
  timeMs: number;
  snapshot: FrameSnapshot;
  cursor: CursorState;
  title?: string;
}

export type PlaybackState = 'playing' | 'paused';

/** Prompt purposes — determines what happens on Enter */
export type PromptAction = 'speed' | 'save';

export type UiMode =
  | { kind: 'normal' }
  | { kind: 'search'; query: string }
  | { kind: 'prompt'; label: string; value: string; action: PromptAction }
  | { kind: 'rerendering'; progress: number; total: number };

export interface Markers {
  inPoint: number | null;   // frame index
  outPoint: number | null;  // frame index
}

export interface UndoEntry {
  label: string;
  events: string;  // JSON-serialized events array
}

export interface TuiState {
  // Source
  filePath: string;
  header: RecordingHeader;
  frames: TuiFrame[];
  duration: number;

  // Playback
  playback: PlaybackState;
  currentFrameIndex: number;
  currentTimeMs: number;
  speed: number;

  // Editing
  markers: Markers;
  undoStack: UndoEntry[];
  redoStack: UndoEntry[];
  editCount: number;
  unsavedChanges: boolean;

  // Search
  searchResults: Array<{ time: number; context: string }>;
  searchIndex: number;
  searchQuery: string;

  // UI
  mode: UiMode;
  termCols: number;
  termRows: number;
  dirty: boolean;
  message: string | null;
  messageExpiry: number;
  lastRenderFrameIndex: number;
  quitPending: boolean;
}

export function createInitialState(
  filePath: string,
  header: RecordingHeader,
  frames: TuiFrame[],
): TuiState {
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;

  // Skip to first frame with visible content
  let startFrame = 0;
  outer: for (let i = 0; i < frames.length; i++) {
    for (const row of frames[i].snapshot) {
      for (const cell of row) {
        if (cell[0] && cell[0] !== '' && cell[0] !== ' ') {
          startFrame = i;
          break outer;
        }
      }
    }
  }

  return {
    filePath,
    header,
    frames,
    duration: frames.length > 0 ? frames[frames.length - 1].timeMs : 0,
    playback: 'paused',
    currentFrameIndex: startFrame,
    currentTimeMs: frames[startFrame]?.timeMs ?? 0,
    speed: 1,
    markers: { inPoint: null, outPoint: null },
    undoStack: [],
    redoStack: [],
    editCount: 0,
    unsavedChanges: false,
    searchResults: [],
    searchIndex: -1,
    searchQuery: '',
    mode: { kind: 'normal' },
    termCols: cols,
    termRows: rows,
    dirty: true,
    message: null,
    messageExpiry: 0,
    lastRenderFrameIndex: -1,
    quitPending: false,
  };
}
