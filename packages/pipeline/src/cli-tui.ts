import { parseArgs } from 'util';
import { run } from './tui/index.js';

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });

  if (values.help || positionals.length === 0) {
    console.log(`
replay-tui — Interactive terminal editor for .replay recordings

Usage: replay-tui <file.replay>

Controls:
  Space           Play / pause
  Left / Right    Step one frame backward / forward
  Up / Down       Seek +/- 30 seconds
  Shift+L / R     Seek +/- 5 seconds
  Home / End      Go to start / end
  1 / 2 / 4 / 8  Set playback speed
  [               Mark in-point
  ]               Mark out-point
  x               Cut marked region
  s               Speed up marked region (prompts for factor)
  u               Undo last edit
  r               Redo
  /               Search output text
  n / N           Next / previous search result
  w               Save edited recording
  q               Quit
`);
    process.exit(0);
  }

  await run(positionals[0]);
}

main().catch((err) => {
  // Restore terminal in case of crash
  process.stdout.write('\x1b[?25h');
  process.stdout.write('\x1b[?1049l');
  if (process.stdin.isTTY) {
    try { process.stdin.setRawMode(false); } catch {}
  }
  console.error('Fatal error:', err);
  process.exit(1);
});
