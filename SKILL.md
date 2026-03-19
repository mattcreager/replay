---
name: replay
description: Terminal session recording, editing, and replay. Use this skill when working with .replay files, editing terminal recordings, using replay-record/replay-edit CLI tools, or when the user wants to record, edit, trim, speed up, or export terminal sessions. Also use when the user mentions the replay project at /Users/creager/Code/replay.
---

# Replay — Terminal Recording Editor

Record terminal sessions as pre-rendered screen frames, edit them, and replay in the browser.

## Architecture

Two-layer recording: raw terminal output ("o" events) + pre-rendered screen snapshots.

- **Playback** uses screen snapshots — pixel-perfect, no re-interpretation
- **Structural editing** (cut, speed, skip) modifies the byte stream, then re-renders through xterm-headless
- **Visual editing** (replace text, dim rows) modifies the rendered frames directly

## Project Layout

```
/Users/creager/Code/replay/
  packages/
    core/          — Shared types, cell format, diff algorithm
    recorder/      — CLI: replay-record (node-pty + xterm-headless)
    replayer/      — Browser: <replay-player> web component + canvas renderer
    pipeline/      — CLI: replay-edit (editing operations + re-render)
  scripts/         — One-off editing scripts (legacy, prefer pipeline CLI)
```

## Recording

```bash
node packages/recorder/dist/cli.js -o recording.replay -t "Title"
```

The recorder captures:
- `"o"` events — raw terminal output bytes (for editing)
- `"full"` / `"diff"` events — pre-rendered screen snapshots (for playback)
- `"cursor"` events — cursor position + visibility (reads xterm's internal DECTCEM state)
- `"title"` events — terminal title changes (rendered in macOS chrome)

**Known issue**: node-pty@1.1.0 ships spawn-helper without execute permission. The postinstall script fixes this: `chmod +x node_modules/.pnpm/node-pty@*/node_modules/node-pty/prebuilds/*/spawn-helper`

## Editing — The Pipeline CLI

```bash
node packages/pipeline/dist/cli.js <input> <output> [operations...]
```

### Golden Rules

1. **ALWAYS work from the original recording.** Never do incremental edits on an already-processed file. Each edit shifts timestamps, and errors compound.

2. **Keep the full command as a script.** All operations in one invocation, always re-rendering from source.

3. **Operations run in order.** Some operations modify timestamps (speed, cut), which affects subsequent operations. Put structural operations first, cosmetic operations last.

4. **Player timestamps ≠ original timestamps** after speed-ups. When the user gives you a timestamp from the player, it may not correspond to the original file's timestamps. Use `grep` on the original to find content markers instead.

5. **For beginning cuts (`--cut 0s-Xs`)**: all events before the cut point are REMOVED entirely. The terminal starts from a blank screen. This is correct — don't try to "preserve state" for beginning cuts.

6. **For mid-recording cuts**: use `--speed Xs-Ys 10x` instead of `--cut`. Mid-stream cuts break terminal state because subsequent events assume specific screen content. Speeding up to 10x makes the section fly by in ~1 second without corrupting state.

7. **`--replace-cells` is a post-render operation.** It runs AFTER re-rendering and searches the materialized (visible) frame content. It tracks text across frames as it scrolls. Use it for cleaning up output text. It CANNOT reflow layout — blanking text leaves empty space, rows don't move up.

8. **You cannot reliably edit typed input.** Keystroke echoes are individual "o" events with escape sequences containing hardcoded cursor positions. Changing what was typed requires re-recording. Accept this limitation.

### Available Operations

**Structural** (modify byte stream, require re-render):
- `--cut <start>-<end>` — Remove time range. For start-of-recording: removes all events. For mid-recording: prefer `--speed` instead.
- `--speed <start>-<end> <factor>` — Speed up a section. Adds natural jitter for human feel.
- `--skip-between <startPattern> <endPattern>` — Remove events between content markers (keeps start event).
- `--replace <text> --with <replacement>` — Find/replace in raw output chunks. Works for bulk output (Claude responses). Does NOT work for individual keystrokes.
- `--delete <text>` — Remove text from output. WARNING: can corrupt output if the text is in the same "o" event as other important content.
- `--insert-at <time> --text <text>` — Insert raw terminal output at a timestamp.

**Timing** (adjust timestamps only, no re-render needed):
- `--max-idle <ms>` — Cap gaps between events (default: 2000ms = 2s).
- `--speed-up-spinners [factor]` — Detect title spinner patterns (⠂/⠐) and compress those sections.

**Visual** (post-render frame editing):
- `--replace-cells <text> --with <replacement>` — Find/replace text in the rendered frame grid. Searches materialized frames, tracks text across scrolling. Shorter replacements blank leftover cells. CANNOT add text or reflow layout.

**Info**:
- `info <file>` — Show timeline with timestamps.
- `grep <pattern> <file>` — Search output events for text, show timestamps.

### Typical Edit Script

```bash
#!/bin/bash
# Always rebuild from original source
node packages/pipeline/dist/cli.js \
  original.replay \
  output.replay \
  --cut 0s-88.6s \
  --speed 88.6s-117s 2x \
  --speed 161s-258s 3x \
  --speed 325s-425s 10x \
  --max-idle 2s \
  --speed-up-spinners 2x \
  --replace-cells "text to remove" --with ""
```

Then trim to exact length afterward:
```javascript
const { Recording } = require("packages/pipeline/dist/index.js");
const rec = Recording.loadFile("output.replay");
rec.events = rec.events.filter(e => e.time <= 71500);
rec.save("output.replay");
```

## Playback

### Dev server
```bash
cd packages/demo && pnpm dev
```
Place `.replay` files in `packages/demo/public/` as `test.replay` for auto-loading.

### Embed
```html
<script src="replay-player.umd.cjs"></script>
<replay-player src="recording.replay" chrome="macos" autoplay loop controls="hover"></replay-player>
```

Attributes: `src`, `speed`, `autoplay`, `loop`, `chrome` (macos/minimal/none), `padding`, `title`, `controls` (true/false/hover).

### Player Features
- Click timestamp in controls to copy (for giving cut points)
- Step forward/backward with ‹ › buttons
- Keyboard: Space=play/pause, arrows=step, shift+arrows=seek 5s, 1/2/4=speed

## What Works Well

- **Cuts from the beginning** — clean, terminal starts fresh
- **Speed-up sections** — including natural jitter for human feel
- **Skip-between content markers** — great for removing whole scenes
- **Compress idle time** — removes dead air
- **Speed up spinners** — detects Claude's thinking spinners by title changes
- **Replace text in rendered frames** — tracks across scrolling, works for output cleanup
- **Title capture** — terminal title changes render in the macOS chrome bar

## What Doesn't Work

- **Editing typed input** — keystrokes are escape-sequence-laden echo events. Can't reconstruct them.
- **Mid-recording cuts** — break terminal state. Use speed 10x instead.
- **Deleting output text from byte stream** — can corrupt neighboring content in the same "o" event.
- **Reflowing layout** — blanking cells doesn't move content up. The grid is spatial, not reflowable.
- **Replacing text that spans multiple rows** — `--replace-cells` works per-row. Multi-row replacements need multiple operations.

## Building

```bash
pnpm install
pnpm -r build
# Fix node-pty if needed:
chmod +x node_modules/.pnpm/node-pty@*/node_modules/node-pty/prebuilds/*/spawn-helper
```

## Format

NDJSON (.replay): header line + event lines.

```
{"version":1,"width":80,"height":24,"theme":{...},"fontFamily":"...","fontSize":14}
[timestamp_ms, "full", [[["char",fg,bg,attrs], ...], ...]]
[timestamp_ms, "diff", [[row, col, ["char",fg,bg,attrs], ...], ...]]
[timestamp_ms, "cursor", [x, y, visible]]
[timestamp_ms, "title", "terminal title"]
[timestamp_ms, "o", "raw terminal output bytes"]
```
