import { EventEmitter } from 'events';
import { createRequire } from 'module';
import type { IPty } from 'node-pty';
import type { Terminal as TerminalType } from '@xterm/headless';

const require = createRequire(import.meta.url);
const { Terminal } = require('@xterm/headless') as { Terminal: typeof TerminalType };

export interface PtySessionOptions {
  shell?: string;
  args?: string[];
  cols?: number;
  rows?: number;
  cwd?: string;
  env?: Record<string, string>;
}

/**
 * Wraps node-pty and @xterm/headless together.
 * PTY output is piped through the headless terminal emulator,
 * so the buffer always contains the pre-rendered screen state.
 *
 * Events:
 *   'data' - raw data written to terminal (for debugging)
 *   'writeParsed' - terminal has finished parsing a write batch
 *   'exit' - PTY process exited
 *   'resize' - terminal was resized
 */
export class PtySession extends EventEmitter {
  private pty!: IPty;
  readonly term: TerminalType;
  private _exited = false;

  constructor(private options: PtySessionOptions = {}) {
    super();
    const cols = options.cols ?? 80;
    const rows = options.rows ?? 24;

    this.term = new Terminal({
      cols,
      rows,
      allowProposedApi: true,
      scrollback: 0, // We only care about the visible viewport
    });

    // Emit title changes (OSC 0/2 sequences)
    this.term.onTitleChange((title: string) => {
      this.emit('title', title);
    });
  }

  /**
   * Spawn the PTY and start piping data to the headless terminal.
   * Separated from constructor so we can do async import of node-pty.
   */
  async start(): Promise<void> {
    // Dynamic import because node-pty is a native module
    const nodePty = await import('node-pty');

    const shell = this.options.shell ?? process.env.SHELL ?? '/bin/bash';
    const args = this.options.args ?? [];
    const cols = this.options.cols ?? 80;
    const rows = this.options.rows ?? 24;

    // Sanitize env: node-pty's posix_spawnp fails on undefined/non-string values
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (typeof value === 'string') {
        env[key] = value;
      }
    }
    if (this.options.env) {
      Object.assign(env, this.options.env);
    }
    env.TERM = 'xterm-256color';
    env.COLORTERM = 'truecolor';

    this.pty = nodePty.spawn(shell, args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: this.options.cwd ?? process.cwd(),
      env,
    });

    this.pty.onData((data: string) => {
      // Echo to the real terminal so the user can see and interact
      process.stdout.write(data);
      // Emit raw output for stream capture
      this.emit('output', data);
      this.term.write(data, () => {
        this.emit('writeParsed');
      });
    });

    this.pty.onExit(({ exitCode, signal }) => {
      this._exited = true;
      this.emit('exit', exitCode, signal);
    });
  }

  /** Write user input to the PTY. */
  write(data: string): void {
    if (!this._exited) {
      this.pty.write(data);
    }
  }

  /** Resize the PTY and terminal. */
  resize(cols: number, rows: number): void {
    if (!this._exited) {
      this.pty.resize(cols, rows);
      this.term.resize(cols, rows);
      this.emit('resize', cols, rows);
    }
  }

  /** Get the active buffer for snapshot reading. */
  getBuffer() {
    return this.term.buffer.active;
  }

  /** Get cursor position and visibility. */
  getCursor(): { x: number; y: number; hidden: boolean } {
    const buf = this.term.buffer.active;
    // Access xterm's internal cursor visibility state (DECTCEM mode 25)
    const hidden = (this.term as any)._core?.coreService?.isCursorHidden ?? false;
    return { x: buf.cursorX, y: buf.cursorY, hidden };
  }

  get cols(): number {
    return this.term.cols;
  }

  get rows(): number {
    return this.term.rows;
  }

  get exited(): boolean {
    return this._exited;
  }

  dispose(): void {
    try {
      if (!this._exited) {
        this.pty.kill();
      }
    } catch {
      // ignore
    }
    this.term.dispose();
  }
}
