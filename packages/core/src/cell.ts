import type { CellData, ThemeConfig } from './types.js';
import {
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

/**
 * Minimal interface matching xterm.js IBufferCell.
 * We define our own to avoid depending on xterm types in core.
 */
export interface IBufferCellLike {
  getChars(): string;
  getWidth(): number;
  getFgColor(): number;
  getBgColor(): number;
  isFgRGB(): boolean;
  isFgPalette(): boolean;
  isFgDefault(): boolean;
  isBgRGB(): boolean;
  isBgPalette(): boolean;
  isBgDefault(): boolean;
  isBold(): number;
  isItalic(): number;
  isDim(): number;
  isUnderline(): number;
  isBlink(): number;
  isInverse(): number;
  isStrikethrough(): number;
  isOverline(): number;
}

/**
 * Encode a foreground/background color from an xterm buffer cell.
 */
function encodeColor(
  color: number,
  isRGB: boolean,
  isPalette: boolean,
  isDefault: boolean,
): number {
  if (isDefault) return COLOR_DEFAULT;
  if (isRGB) return COLOR_RGB_FLAG | color;
  if (isPalette) return color + 1; // 1-indexed to distinguish from default
  return COLOR_DEFAULT;
}

/**
 * Serialize an xterm.js IBufferCell into our compact CellData tuple.
 */
export function serializeCell(cell: IBufferCellLike): CellData {
  const char = cell.getChars();
  const fg = encodeColor(cell.getFgColor(), cell.isFgRGB(), cell.isFgPalette(), cell.isFgDefault());
  const bg = encodeColor(cell.getBgColor(), cell.isBgRGB(), cell.isBgPalette(), cell.isBgDefault());

  let attrs = 0;
  if (cell.isBold()) attrs |= ATTR_BOLD;
  if (cell.isItalic()) attrs |= ATTR_ITALIC;
  if (cell.isDim()) attrs |= ATTR_DIM;
  if (cell.isUnderline()) attrs |= ATTR_UNDERLINE;
  if (cell.isBlink()) attrs |= ATTR_BLINK;
  if (cell.isInverse()) attrs |= ATTR_INVERSE;
  if (cell.isStrikethrough()) attrs |= ATTR_STRIKETHROUGH;
  if (cell.isOverline()) attrs |= ATTR_OVERLINE;
  if (cell.getWidth() === 2) attrs |= ATTR_WIDE;

  return [char, fg, bg, attrs];
}

/**
 * Check if two cells are equal.
 */
export function cellsEqual(a: CellData, b: CellData): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

/**
 * Create an empty cell (space, default colors, no attributes).
 */
export function emptyCell(): CellData {
  return ['', COLOR_DEFAULT, COLOR_DEFAULT, 0];
}

/**
 * Create an empty frame snapshot.
 */
export function emptySnapshot(rows: number, cols: number): CellData[][] {
  const snapshot: CellData[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: CellData[] = [];
    for (let c = 0; c < cols; c++) {
      row.push(emptyCell());
    }
    snapshot.push(row);
  }
  return snapshot;
}
