/**
 * Theme configuration for terminal colors.
 */
export interface ThemeConfig {
  foreground: string;
  background: string;
  cursor: string;
  selectionBackground?: string;
  /** 16 ANSI colors (0-15) as hex strings */
  palette: string[];
}

/**
 * Recording file header (first line of NDJSON).
 */
export interface RecordingHeader {
  version: 1;
  width: number;
  height: number;
  timestamp: number;
  title?: string;
  command?: string;
  env?: Record<string, string>;
  theme: ThemeConfig;
  fontFamily: string;
  fontSize: number;
}

/**
 * Compact cell representation: [char, fg, bg, attrs]
 *
 * fg/bg encoding:
 *   0 = default color
 *   1-256 = palette index (1-indexed so 0 means default)
 *   0x1RRGGBB = RGB color (bit 24 set)
 *
 * attrs bitmask:
 *   bit 0: bold
 *   bit 1: italic
 *   bit 2: dim
 *   bit 3: underline
 *   bit 4: blink
 *   bit 5: inverse
 *   bit 6: strikethrough
 *   bit 7: overline
 *   bit 8-9: underline style (0=none, 1=single, 2=double, 3=curly)
 *   bit 10: wide char (width=2)
 */
export type CellData = [char: string, fg: number, bg: number, attrs: number];

/** Full screen snapshot: rows × cols of CellData */
export type FrameSnapshot = CellData[][];

/** A run of changed cells: [row, startCol, ...cells] */
export type DiffRun = [row: number, col: number, ...cells: CellData[]];

/** Cursor state: [x, y, visible] */
export type CursorState = [x: number, y: number, visible: boolean];

// Event types
export type FullFrameEvent = [timestamp: number, type: 'full', payload: FrameSnapshot];
export type DiffFrameEvent = [timestamp: number, type: 'diff', payload: DiffRun[]];
export type CursorEvent = [timestamp: number, type: 'cursor', payload: CursorState];
export type ResizeEvent = [timestamp: number, type: 'resize', payload: [cols: number, rows: number]];
/** Raw terminal output bytes — stored for editing, ignored during playback */
export type OutputEvent = [timestamp: number, type: 'o', payload: string];
/** Terminal title change (OSC 0/2) — rendered in window chrome */
export type TitleEvent = [timestamp: number, type: 'title', payload: string];

export type RecordingEvent = FullFrameEvent | DiffFrameEvent | CursorEvent | ResizeEvent | OutputEvent | TitleEvent;

// Attribute bitmask constants
export const ATTR_BOLD = 1 << 0;
export const ATTR_ITALIC = 1 << 1;
export const ATTR_DIM = 1 << 2;
export const ATTR_UNDERLINE = 1 << 3;
export const ATTR_BLINK = 1 << 4;
export const ATTR_INVERSE = 1 << 5;
export const ATTR_STRIKETHROUGH = 1 << 6;
export const ATTR_OVERLINE = 1 << 7;
export const ATTR_WIDE = 1 << 10;

// Color encoding constants
export const COLOR_DEFAULT = 0;
export const COLOR_RGB_FLAG = 0x1000000; // bit 24
