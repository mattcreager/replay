import { Recording } from '../recording.js';
import type { TuiState } from './state.js';
import { createInitialState } from './state.js';
import { materializeAllFrames, findFrameAtTime } from './frame-cache.js';
import { renderFrame, renderStatusBar, clearScreen, resetRenderState, formatTime } from './renderer.js';
import { parseKeypress, parseKeypressForInput, type Action } from './input.js';
import { executeSearch, searchNext, searchPrev } from './search.js';
import { executeCut, executeSpeedRegion, performUndo, performRedo, rebuildFrames } from './edit-engine.js';

export async function run(filePath: string): Promise<void> {
  // 1. Load
  const rec = Recording.loadFile(filePath);

  // 2. Materialize all frames
  process.stderr.write(`Loading ${filePath}... `);
  const frames = materializeAllFrames(rec);
  process.stderr.write(`${frames.length} frames, ${formatTime(rec.duration)}\n`);

  if (frames.length === 0) {
    process.stderr.write('Recording has no visual frames.\n');
    process.exit(1);
  }

  // 3. Check terminal size
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  if (cols < rec.header.width || rows < rec.header.height + 3) {
    process.stderr.write(
      `Warning: terminal (${cols}x${rows}) smaller than recording (${rec.header.width}x${rec.header.height + 3}). Content will be cropped.\n`
    );
  }

  // 4. Build initial state
  let state = createInitialState(filePath, rec.header, frames);
  let running = true;

  // 5. Setup terminal
  process.stdout.write('\x1b[?1049h'); // alternate screen
  process.stdin.setRawMode(true);
  process.stdin.resume();
  clearScreen();

  // 6. Handle resize
  process.stdout.on('resize', () => {
    state.termCols = process.stdout.columns ?? 80;
    state.termRows = process.stdout.rows ?? 24;
    state.dirty = true;
    state.lastRenderFrameIndex = -1;
    resetRenderState();
    clearScreen();
  });

  // 7. Input queue
  const actionQueue: Action[] = [];
  process.stdin.on('data', (data: Buffer) => {
    const isInputMode = state.mode.kind === 'search' || state.mode.kind === 'prompt';
    const action = isInputMode ? parseKeypressForInput(data) : parseKeypress(data);
    if (action) actionQueue.push(action);
  });

  // 8. Main loop
  let lastTick = Date.now();
  let busy = false; // prevents re-entrance during async edits

  const tick = async () => {
    if (!running || busy) return;

    const now = Date.now();
    const dt = now - lastTick;
    lastTick = now;

    // Process all queued actions
    while (actionQueue.length > 0 && !busy) {
      const action = actionQueue.shift()!;
      const result = handleAction(state, action);

      if (result instanceof Promise) {
        busy = true;
        state = await result;
        busy = false;
      } else {
        state = result;
      }

      if (!running) return;
    }

    // Advance playback
    if (state.playback === 'playing') {
      state.currentTimeMs += dt * state.speed;
      if (state.currentTimeMs >= state.duration) {
        state.currentTimeMs = state.duration;
        state.playback = 'paused';
      }
      state.currentFrameIndex = findFrameAtTime(state.frames, state.currentTimeMs);
      state.dirty = true;
    }

    // Clear expired messages
    if (state.message && Date.now() >= state.messageExpiry) {
      state.message = null;
      state.dirty = true;
    }

    // Render
    if (state.dirty) {
      renderFrame(state);
      renderStatusBar(state);
      state.lastRenderFrameIndex = state.currentFrameIndex;
      state.dirty = false;
    }
  };

  const interval = setInterval(tick, 16);

  // Wait until done
  await new Promise<void>((resolve) => {
    const check = setInterval(() => {
      if (!running) { clearInterval(check); resolve(); }
    }, 50);
  });

  // 9. Cleanup
  clearInterval(interval);
  process.stdin.setRawMode(false);
  process.stdin.pause();
  process.stdout.write('\x1b[?25h');
  process.stdout.write('\x1b[?1049l');

  // ───── Action handler ─────

  function handleAction(s: TuiState, action: Action): TuiState | Promise<TuiState> {
    // Search mode
    if (s.mode.kind === 'search') return handleSearchMode(s, action);

    // Prompt mode
    if (s.mode.kind === 'prompt') return handlePromptMode(s, action);

    // Re-rendering — only quit
    if (s.mode.kind === 'rerendering') {
      if (action.type === 'quit') running = false;
      return s;
    }

    // Normal mode
    return handleNormalMode(s, action);
  }

  function handleNormalMode(s: TuiState, action: Action): TuiState | Promise<TuiState> {
    switch (action.type) {
      case 'quit':
        if (s.unsavedChanges && !s.quitPending) {
          return { ...s, quitPending: true,
            message: 'Unsaved changes! q again to quit, w to save.',
            messageExpiry: Date.now() + 5000, dirty: true };
        }
        running = false;
        return s;

      case 'play_pause':
        return { ...s, playback: s.playback === 'playing' ? 'paused' : 'playing',
          quitPending: false, dirty: true };

      case 'step_forward':
        return stepFrame(s, 1);
      case 'step_backward':
        return stepFrame(s, -1);
      case 'seek_forward_5s':
        return seekByMs(s, 5000);
      case 'seek_backward_5s':
        return seekByMs(s, -5000);
      case 'seek_forward_30s':
        return seekByMs(s, 30000);
      case 'seek_backward_30s':
        return seekByMs(s, -30000);

      case 'go_start':
        return { ...s, currentFrameIndex: 0, currentTimeMs: s.frames[0]?.timeMs ?? 0,
          playback: 'paused', quitPending: false, dirty: true };
      case 'go_end':
        return { ...s, currentFrameIndex: Math.max(0, s.frames.length - 1),
          currentTimeMs: s.duration, playback: 'paused', quitPending: false, dirty: true };

      case 'set_speed':
        return { ...s, speed: action.speed,
          message: `Speed: ${action.speed}x`, messageExpiry: Date.now() + 1500,
          quitPending: false, dirty: true };

      case 'mark_in':
        return { ...s, markers: { ...s.markers, inPoint: s.currentFrameIndex },
          message: `In: ${formatTime(s.frames[s.currentFrameIndex]?.timeMs ?? 0)}`,
          messageExpiry: Date.now() + 2000, quitPending: false, dirty: true };
      case 'mark_out':
        return { ...s, markers: { ...s.markers, outPoint: s.currentFrameIndex },
          message: `Out: ${formatTime(s.frames[s.currentFrameIndex]?.timeMs ?? 0)}`,
          messageExpiry: Date.now() + 2000, quitPending: false, dirty: true };

      case 'cut':
      case 'delete_region':
        return performCutAction(s);

      case 'speed_region':
        if (s.markers.inPoint === null || s.markers.outPoint === null) {
          return { ...s, message: 'Set [ in and ] out markers first',
            messageExpiry: Date.now() + 3000, dirty: true };
        }
        return { ...s, mode: { kind: 'prompt', label: 'Speed factor', value: '2', action: 'speed' },
          playback: 'paused', quitPending: false, dirty: true };

      case 'undo':
        return performUndoAction(s);
      case 'redo':
        return performRedoAction(s);

      case 'search_start':
        return { ...s, mode: { kind: 'search', query: s.searchQuery },
          playback: 'paused', quitPending: false, dirty: true };
      case 'search_next':
        return searchNext(s);
      case 'search_prev':
        return searchPrev(s);

      case 'save': {
        const def = s.filePath.replace(/\.replay$/, '-edited.replay');
        return { ...s, mode: { kind: 'prompt', label: 'Save to', value: def, action: 'save' },
          quitPending: false, dirty: true };
      }

      default:
        return { ...s, quitPending: false };
    }
  }

  // ───── Search mode ─────

  function handleSearchMode(s: TuiState, action: Action): TuiState {
    if (s.mode.kind !== 'search') return s;
    switch (action.type) {
      case 'char':
        return { ...s, mode: { ...s.mode, query: s.mode.query + action.char }, dirty: true };
      case 'backspace':
        return s.mode.query.length > 0
          ? { ...s, mode: { ...s.mode, query: s.mode.query.slice(0, -1) }, dirty: true }
          : s;
      case 'enter': {
        const q = s.mode.query;
        return executeSearch({ ...s, mode: { kind: 'normal' } }, rec, q);
      }
      case 'escape':
        return { ...s, mode: { kind: 'normal' }, dirty: true };
      case 'quit':
        running = false;
        return s;
      default:
        return s;
    }
  }

  // ───── Prompt mode ─────

  function handlePromptMode(s: TuiState, action: Action): TuiState | Promise<TuiState> {
    if (s.mode.kind !== 'prompt') return s;
    switch (action.type) {
      case 'char':
        return { ...s, mode: { ...s.mode, value: s.mode.value + action.char }, dirty: true };
      case 'backspace':
        return s.mode.value.length > 0
          ? { ...s, mode: { ...s.mode, value: s.mode.value.slice(0, -1) }, dirty: true }
          : s;
      case 'enter':
        return completePrompt(s, s.mode.value, s.mode.action);
      case 'escape':
        return { ...s, mode: { kind: 'normal' }, dirty: true };
      case 'quit':
        running = false;
        return s;
      default:
        return s;
    }
  }

  function completePrompt(s: TuiState, value: string, action: string): TuiState | Promise<TuiState> {
    if (action === 'save') {
      if (!value) return { ...s, mode: { kind: 'normal' }, dirty: true };
      try {
        rec.save(value);
        return { ...s, mode: { kind: 'normal' }, unsavedChanges: false,
          message: `Saved: ${value}`, messageExpiry: Date.now() + 3000, dirty: true };
      } catch (err: any) {
        return { ...s, mode: { kind: 'normal' },
          message: `Save failed: ${err.message}`, messageExpiry: Date.now() + 4000, dirty: true };
      }
    }

    if (action === 'speed') {
      const factor = parseFloat(value);
      if (isNaN(factor) || factor <= 0) {
        return { ...s, mode: { kind: 'normal' },
          message: 'Invalid speed factor', messageExpiry: Date.now() + 2000, dirty: true };
      }
      return performSpeedAction(s, factor);
    }

    return { ...s, mode: { kind: 'normal' }, dirty: true };
  }

  // ───── Async edit operations ─────

  function setRerendering(total: number): void {
    state = { ...state, mode: { kind: 'rerendering', progress: 0, total } };
    renderStatusBar(state);
  }

  function onProgress(cur: number, total: number): void {
    if (state.mode.kind === 'rerendering') {
      (state.mode as any).progress = cur;
      (state.mode as any).total = total;
    }
    // Render progress inline — don't wait for tick
    if (cur % 200 === 0) renderStatusBar(state);
  }

  async function performCutAction(s: TuiState): Promise<TuiState> {
    if (s.markers.inPoint === null || s.markers.outPoint === null) {
      return { ...s, message: 'Set [ in and ] out markers first',
        messageExpiry: Date.now() + 3000, dirty: true };
    }

    setRerendering(rec.outputEvents.length);

    const result = await executeCut(s, rec, onProgress);
    resetRenderState();
    clearScreen();
    return result;
  }

  async function performSpeedAction(s: TuiState, factor: number): Promise<TuiState> {
    setRerendering(rec.outputEvents.length);

    const result = await executeSpeedRegion(s, rec, factor, onProgress);
    resetRenderState();
    clearScreen();
    return result;
  }

  async function performUndoAction(s: TuiState): Promise<TuiState> {
    const undone = performUndo(s, rec);
    if (!undone) {
      return { ...s, message: 'Nothing to undo', messageExpiry: Date.now() + 2000, dirty: true };
    }

    setRerendering(rec.outputEvents.length);

    const { rerender } = await import('../rerender.js');
    const rerendered = await rerender(rec, { onProgress });
    rec.header = rerendered.header;
    rec.events = rerendered.events;

    const result = rebuildFrames(s, rec);
    resetRenderState();
    clearScreen();

    return { ...result,
      editCount: Math.max(0, s.editCount - 1),
      unsavedChanges: s.editCount > 1,
      mode: { kind: 'normal' },
      message: 'Undone', messageExpiry: Date.now() + 3000 };
  }

  async function performRedoAction(s: TuiState): Promise<TuiState> {
    const redone = performRedo(s, rec);
    if (!redone) {
      return { ...s, message: 'Nothing to redo', messageExpiry: Date.now() + 2000, dirty: true };
    }

    setRerendering(rec.outputEvents.length);

    const { rerender } = await import('../rerender.js');
    const rerendered = await rerender(rec, { onProgress });
    rec.header = rerendered.header;
    rec.events = rerendered.events;

    const result = rebuildFrames(s, rec);
    resetRenderState();
    clearScreen();

    return { ...result,
      editCount: s.editCount + 1,
      unsavedChanges: true,
      mode: { kind: 'normal' },
      message: 'Redone', messageExpiry: Date.now() + 3000 };
  }

  // ───── Helpers ─────

  function stepFrame(s: TuiState, delta: number): TuiState {
    const idx = Math.max(0, Math.min(s.frames.length - 1, s.currentFrameIndex + delta));
    return { ...s, currentFrameIndex: idx, currentTimeMs: s.frames[idx]?.timeMs ?? 0,
      playback: 'paused', quitPending: false, dirty: true };
  }

  function seekByMs(s: TuiState, deltaMs: number): TuiState {
    const t = Math.max(0, Math.min(s.duration, s.currentTimeMs + deltaMs));
    const idx = findFrameAtTime(s.frames, t);
    return { ...s, currentFrameIndex: idx, currentTimeMs: s.frames[idx]?.timeMs ?? t,
      quitPending: false, dirty: true };
  }
}
