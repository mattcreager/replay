import { parseArgs } from 'util';
import { PtySession } from './pty-session.js';
import { FrameCapturer } from './frame-capturer.js';
import { RecordingWriter } from './writer.js';
import { DARK_THEME, type RecordingHeader } from '@replay/core';

async function main() {
  const { values } = parseArgs({
    options: {
      output: { type: 'string', short: 'o', default: 'recording.replay' },
      shell: { type: 'string', short: 's' },
      cols: { type: 'string' },
      rows: { type: 'string' },
      title: { type: 'string', short: 't' },
      font: { type: 'string', default: 'Geist Mono, Menlo, Monaco, monospace' },
      'font-size': { type: 'string', default: '14' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help) {
    console.log(`
replay-record — Record terminal sessions as pre-rendered frames

Usage: replay-record [options]

Options:
  -o, --output <path>    Output file (default: recording.replay)
  -s, --shell <shell>    Shell to use (default: $SHELL)
  -t, --title <title>    Recording title
  --cols <n>             Terminal columns (default: auto-detect)
  --rows <n>             Terminal rows (default: auto-detect)
  --font <family>        Font family (default: Geist Mono, Menlo, Monaco, monospace)
  --font-size <n>        Font size in px (default: 14)
  -h, --help             Show this help
`);
    process.exit(0);
  }

  const cols = values.cols ? parseInt(values.cols) : process.stdout.columns ?? 80;
  const rows = values.rows ? parseInt(values.rows) : process.stdout.rows ?? 24;
  const outputPath = values.output!;

  const writer = new RecordingWriter(outputPath);
  const startTime = Date.now();

  const header: RecordingHeader = {
    version: 1,
    width: cols,
    height: rows,
    timestamp: startTime,
    title: values.title,
    command: values.shell ?? process.env.SHELL ?? '/bin/bash',
    theme: DARK_THEME,
    fontFamily: values.font!,
    fontSize: parseInt(values['font-size']!),
  };

  writer.writeHeader(header);

  const session = new PtySession({
    shell: values.shell,
    cols,
    rows,
  });

  const capturer = new FrameCapturer(cols, rows);

  // Capture raw output events for the byte stream
  session.on('output', (data: string) => {
    const elapsed = Date.now() - startTime;
    writer.writeEvent([elapsed, 'o', data]);
  });

  // Capture terminal title changes
  session.on('title', (title: string) => {
    const elapsed = Date.now() - startTime;
    writer.writeEvent([elapsed, 'title', title]);
  });

  // Debounce captures: batch rapid writes within 16ms
  let captureTimer: ReturnType<typeof setTimeout> | null = null;

  const doCapture = () => {
    captureTimer = null;
    const elapsed = Date.now() - startTime;
    const events = capturer.capture(session.getBuffer(), elapsed, session.getCursor().hidden);
    writer.writeEvents(events);
  };

  // Graceful cleanup: restore terminal state
  let exiting = false;
  const cleanup = async () => {
    if (exiting) return;
    exiting = true;

    // Restore terminal
    if (process.stdin.isTTY) {
      process.stdin.setRawMode(false);
    }
    process.stdin.pause();

    // Final capture
    if (captureTimer !== null) {
      clearTimeout(captureTimer);
    }
    doCapture();
    await writer.finalize();

    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    process.stdout.write(`\r\nRecording saved to ${outputPath} (${duration}s)\r\n`);

    session.dispose();
    process.exit(0);
  };

  session.on('writeParsed', () => {
    if (captureTimer === null) {
      captureTimer = setTimeout(doCapture, 16);
    }
  });

  session.on('resize', (newCols: number, newRows: number) => {
    const elapsed = Date.now() - startTime;
    writer.writeEvent([elapsed, 'resize', [newCols, newRows]]);
    capturer.updateDimensions(newCols, newRows);
  });

  session.on('exit', () => {
    cleanup();
  });

  // Spawn the PTY first, before touching stdin
  try {
    await session.start();
  } catch (err: any) {
    console.error(`Failed to spawn shell: ${err.message}`);
    console.error(`Shell: ${values.shell ?? process.env.SHELL ?? '/bin/bash'}`);
    console.error('Make sure node-pty can access /dev/ptmx (not available in some sandboxed environments).');
    process.exit(1);
  }

  // Handle terminal resize
  process.stdout.on('resize', () => {
    const newCols = process.stdout.columns ?? cols;
    const newRows = process.stdout.rows ?? rows;
    session.resize(newCols, newRows);
  });

  // Now put stdin in raw mode and pipe to PTY
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
  }
  process.stdin.resume();
  process.stdin.on('data', (data: Buffer) => {
    session.write(data.toString());
  });

  // Handle signals — cleanup and exit
  process.on('SIGINT', () => cleanup());
  process.on('SIGTERM', () => cleanup());
}

main().catch((err) => {
  // Restore terminal in case of crash
  if (process.stdin.isTTY) {
    try { process.stdin.setRawMode(false); } catch {}
  }
  console.error('Fatal error:', err);
  process.exit(1);
});
