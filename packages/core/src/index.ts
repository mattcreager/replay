export type {
  ThemeConfig,
  RecordingHeader,
  CellData,
  FrameSnapshot,
  DiffRun,
  CursorState,
  FullFrameEvent,
  DiffFrameEvent,
  CursorEvent,
  ResizeEvent,
  RecordingEvent,
} from './types.js';

export {
  ATTR_BOLD,
  ATTR_ITALIC,
  ATTR_DIM,
  ATTR_UNDERLINE,
  ATTR_BLINK,
  ATTR_INVERSE,
  ATTR_STRIKETHROUGH,
  ATTR_OVERLINE,
  ATTR_WIDE,
  COLOR_DEFAULT,
  COLOR_RGB_FLAG,
} from './types.js';

export { serializeCell, cellsEqual, emptyCell, emptySnapshot } from './cell.js';
export type { IBufferCellLike } from './cell.js';
export { computeDiff, applyDiff, diffCellCount, shouldUseFull } from './diff.js';
export { ANSI_256_PALETTE, hexToRgb, rgbToHex } from './palette.js';
export { DARK_THEME, LIGHT_THEME } from './themes.js';
