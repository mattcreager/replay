# Replay

Record terminal sessions, edit them, and play them back in the browser — pixel-perfect, with a macOS-native look.

Replay captures raw terminal output alongside pre-rendered screen snapshots, so playback is a faithful frame-by-frame reproduction of exactly what appeared on screen. Editing operations (cut, speed change, text replacement) work on the raw byte stream and re-render through xterm, preserving full terminal fidelity.

## Why not asciinema?

asciinema records raw terminal bytes and re-interprets them through a virtual terminal emulator in the browser. That's fine for sharing quick clips, but it falls apart when you need to *edit* recordings or care about visual fidelity.

Replay takes a different approach: **pre-render every frame during recording**, store both the raw bytes and the rendered snapshots, and play back the snapshots directly to canvas. This unlocks things asciinema can't do:

- **Pixel-perfect playback.** Frames are rendered once by xterm.js at record time and replayed exactly. No emulator mismatch, no rendering differences across browsers.
- **Instant seeking.** Keyframe indexes and frame diffs mean jumping to any point is a binary search, not replaying minutes of terminal output from the start.
- **Real editing.** Cut sections, speed up segments, find-and-replace text in raw output or rendered frames, all from a CLI pipeline or interactive TUI. Edits re-render through xterm-headless, so the output is always correct. asciinema has no editor — cutting events from the middle of a recording corrupts terminal state.
- **Canvas rendering with window chrome.** The `<replay-player>` web component renders to `<canvas>` with proper font metrics, Retina scaling, and macOS-style window chrome. It looks like a native terminal screenshot that moves.
- **No WASM in the browser.** Replay's player is pure JS. asciinema ships a Rust terminal emulator compiled to WebAssembly.

The tradeoff is file size — pre-rendered frames are larger than raw bytes. But if you're producing polished terminal demos for docs, marketing, or presentations, that's a trade worth making.

## Packages

| Package | Description |
|---------|-------------|
| `@replay/core` | Shared types, cell format, diff algorithm |
| `@replay/recorder` | CLI to record terminal sessions → `.replay` files |
| `@replay/pipeline` | CLI to edit recordings (cut, speed, replace, etc.) |
| `@replay/replayer` | `<replay-player>` web component + canvas renderer |
| `@replay/demo` | Dev server for previewing recordings |

## Quick Start

```bash
pnpm install
pnpm -r build
```

### Record

```bash
npx replay-record -o session.replay -t "My Session"
# ... use the terminal, then exit
```

### Edit

```bash
npx replay-edit session.replay edited.replay \
  --cut 0s-5s \
  --speed 30s-60s 3x \
  --max-idle 2s \
  --replace-cells "secret" --with "xxxxx"
```

Or use the interactive TUI editor:

```bash
npx replay-tui session.replay
```

### Play Back

```html
<script src="replay-player.umd.cjs"></script>
<replay-player
  src="recording.replay"
  chrome="macos"
  autoplay
  loop
  controls="hover"
></replay-player>
```

For development, drop a `.replay` file into `packages/demo/public/` and run:

```bash
cd packages/demo && pnpm dev
```

## Recording Format

NDJSON (`.replay`): one header line followed by event lines.

```
{"version":1,"width":80,"height":24,"theme":{...},"fontFamily":"...","fontSize":14}
[timestamp_ms, "o",      "raw terminal output bytes"]
[timestamp_ms, "full",   [[["char",fg,bg,attrs], ...], ...]]
[timestamp_ms, "diff",   [[row, col, ["char",fg,bg,attrs], ...], ...]]
[timestamp_ms, "cursor", [x, y, visible]]
[timestamp_ms, "title",  "terminal title"]
```

- **`o`** — raw terminal output (for editing/re-rendering)
- **`full`** / **`diff`** — pre-rendered screen snapshots (for playback)
- **`cursor`** — cursor position and visibility
- **`title`** — terminal title changes (shown in macOS chrome bar)

## Pipeline Operations

**Structural** (modify byte stream, triggers re-render):
- `--cut <start>-<end>` — remove a time range
- `--speed <start>-<end> <factor>` — speed up a section with natural jitter
- `--skip-between <startPattern> <endPattern>` — remove events between content markers
- `--replace <text> --with <replacement>` — find/replace in raw output
- `--delete <text>` — remove text from output
- `--insert-at <time> --text <text>` — insert raw output at a timestamp

**Timing:**
- `--max-idle <ms>` — cap gaps between events
- `--speed-up-spinners [factor]` — compress spinner/thinking animations

**Visual** (post-render frame editing):
- `--replace-cells <text> --with <replacement>` — find/replace in rendered frames

**Info:**
- `info <file>` — show recording timeline
- `grep <pattern> <file>` — search output events

## Player Controls

| Key | Action |
|-----|--------|
| Space | Play / pause |
| ← → | Step one frame |
| Shift+← → | Seek ±5 seconds |
| 1 / 2 / 4 | Playback speed |
| Click timestamp | Copy timestamp |

## License

MIT
