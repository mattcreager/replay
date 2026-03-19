export type Action =
  | { type: 'play_pause' }
  | { type: 'step_forward' }
  | { type: 'step_backward' }
  | { type: 'seek_forward_5s' }
  | { type: 'seek_backward_5s' }
  | { type: 'go_start' }
  | { type: 'go_end' }
  | { type: 'set_speed'; speed: number }
  | { type: 'mark_in' }
  | { type: 'mark_out' }
  | { type: 'cut' }
  | { type: 'delete_region' }
  | { type: 'speed_region' }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'seek_forward_30s' }
  | { type: 'seek_backward_30s' }
  | { type: 'search_start' }
  | { type: 'search_next' }
  | { type: 'search_prev' }
  | { type: 'save' }
  | { type: 'quit' }
  | { type: 'char'; char: string }
  | { type: 'backspace' }
  | { type: 'enter' }
  | { type: 'escape' };

/**
 * Parse raw stdin bytes into a semantic action in normal mode.
 */
export function parseKeypress(data: Buffer): Action | null {
  const s = data.toString('utf-8');

  // Ctrl+C
  if (s === '\x03') return { type: 'quit' };

  // Arrow keys, shift+arrows, up/down for bigger jumps
  if (s === '\x1b[D') return { type: 'step_backward' };
  if (s === '\x1b[C') return { type: 'step_forward' };
  if (s === '\x1b[A') return { type: 'seek_forward_30s' };
  if (s === '\x1b[B') return { type: 'seek_backward_30s' };
  if (s === '\x1b[1;2D') return { type: 'seek_backward_5s' };
  if (s === '\x1b[1;2C') return { type: 'seek_forward_5s' };

  // Home / End (multiple terminal conventions)
  if (s === '\x1b[H' || s === '\x1b[1~' || s === '\x1bOH') return { type: 'go_start' };
  if (s === '\x1b[F' || s === '\x1b[4~' || s === '\x1bOF') return { type: 'go_end' };

  // Backspace
  if (s === '\x7f' || s === '\x08') return { type: 'backspace' };

  // Enter
  if (s === '\r' || s === '\n') return { type: 'enter' };

  // Escape
  if (s === '\x1b') return { type: 'escape' };

  // Single printable chars
  if (s.length === 1) {
    if (s === ' ') return { type: 'play_pause' };
    if (s === '[') return { type: 'mark_in' };
    if (s === ']') return { type: 'mark_out' };
    if (s === 'x') return { type: 'cut' };
    if (s === 'd') return { type: 'delete_region' };
    if (s === 's') return { type: 'speed_region' };
    if (s === 'u') return { type: 'undo' };
    if (s === 'r') return { type: 'redo' };
    if (s === '/') return { type: 'search_start' };
    if (s === 'n') return { type: 'search_next' };
    if (s === 'N') return { type: 'search_prev' };
    if (s === 'w') return { type: 'save' };
    if (s === 'q') return { type: 'quit' };
    if (s === '1') return { type: 'set_speed', speed: 1 };
    if (s === '2') return { type: 'set_speed', speed: 2 };
    if (s === '4') return { type: 'set_speed', speed: 4 };
    if (s === '8') return { type: 'set_speed', speed: 8 };

    // Any other printable char (passthrough for modes)
    return { type: 'char', char: s };
  }

  return null;
}

/**
 * Parse raw stdin bytes when in search or prompt mode.
 * Most keys become char input; only control keys are special.
 */
export function parseKeypressForInput(data: Buffer): Action | null {
  const s = data.toString('utf-8');

  if (s === '\x03') return { type: 'quit' };
  if (s === '\x1b') return { type: 'escape' };
  if (s === '\x7f' || s === '\x08') return { type: 'backspace' };
  if (s === '\r' || s === '\n') return { type: 'enter' };

  // Printable characters (including multi-byte UTF-8)
  if (s.length >= 1 && s.charCodeAt(0) >= 32) {
    return { type: 'char', char: s };
  }

  return null;
}
