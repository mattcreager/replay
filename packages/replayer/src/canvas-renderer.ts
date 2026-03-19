import {
  type FrameSnapshot,
  type CursorState,
  type RecordingHeader,
  type DiffRun,
  COLOR_DEFAULT,
  ATTR_BOLD,
  ATTR_ITALIC,
  ATTR_DIM,
  ATTR_UNDERLINE,
  ATTR_INVERSE,
  ATTR_STRIKETHROUGH,
  ATTR_OVERLINE,
} from '@replay/core';
import { FontMetrics } from './font-metrics.js';
import { ColorResolver } from './color-resolver.js';
import { WindowChrome, type WindowChromeStyle } from './window-chrome.js';

export interface RenderOptions {
  padding?: number;
  borderRadius?: number;
  backgroundColor?: string;
  windowChrome?: WindowChromeStyle;
  windowTitle?: string;
  devicePixelRatio?: number;
}

/**
 * Renders cell data to a <canvas> element with pixel-perfect fidelity.
 */
export class CanvasRenderer {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  private metrics: FontMetrics;
  private colors: ColorResolver;
  private padding: number;
  private chromeHeight: number;
  private bgColor: string;
  private dpr: number;
  private header: RecordingHeader;
  private options: RenderOptions;

  constructor(
    canvas: HTMLCanvasElement | OffscreenCanvas,
    header: RecordingHeader,
    options: RenderOptions = {},
  ) {
    this.canvas = canvas;
    this.header = header;
    this.options = options;
    this.ctx = canvas.getContext('2d')! as CanvasRenderingContext2D;
    this.padding = options.padding ?? 16;
    this.bgColor = options.backgroundColor ?? header.theme.background;
    this.dpr = options.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
    this.chromeHeight = options.windowChrome ? WindowChrome.height(options.windowChrome) : 0;

    this.metrics = new FontMetrics(header.fontFamily, header.fontSize);
    this.metrics.measure();

    this.colors = new ColorResolver(header.theme);

    // Size canvas
    const width = header.width * this.metrics.cellWidth + this.padding * 2;
    const height = header.height * this.metrics.cellHeight + this.padding * 2 + this.chromeHeight;

    canvas.width = Math.ceil(width * this.dpr);
    canvas.height = Math.ceil(height * this.dpr);

    if (canvas instanceof HTMLCanvasElement) {
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    this.ctx.scale(this.dpr, this.dpr);
  }

  get width(): number {
    return this.canvas.width / this.dpr;
  }

  get height(): number {
    return this.canvas.height / this.dpr;
  }

  /**
   * Render a complete frame snapshot.
   */
  renderFrame(snapshot: FrameSnapshot, cursor?: CursorState, title?: string): void {
    const { ctx, metrics, padding, chromeHeight } = this;

    // Clear and fill background
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (this.options.borderRadius) {
      this.roundRect(0, 0, this.width, this.height, this.options.borderRadius);
      ctx.clip();
    }

    ctx.fillStyle = this.bgColor;
    ctx.fillRect(0, 0, this.width, this.height);

    // Draw window chrome
    if (this.options.windowChrome) {
      WindowChrome.draw(ctx, this.width, this.options.windowChrome, title ?? this.options.windowTitle);
    }

    // Render cells
    const offsetX = padding;
    const offsetY = padding + chromeHeight;

    for (let r = 0; r < snapshot.length; r++) {
      const row = snapshot[r];
      for (let c = 0; c < row.length; c++) {
        this.renderCell(row[c], r, c, offsetX, offsetY);
      }
    }

    // Render cursor
    if (cursor && cursor[2]) {
      this.renderCursor(cursor, snapshot, offsetX, offsetY);
    }

    ctx.restore();
  }

  /**
   * Render only the changed cells from a diff.
   */
  renderDiff(diff: DiffRun[], snapshot: FrameSnapshot, cursor?: CursorState): void {
    const { ctx, padding, chromeHeight } = this;
    const offsetX = padding;
    const offsetY = padding + chromeHeight;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    for (const run of diff) {
      const [row, startCol, ...cells] = run;
      for (let i = 0; i < cells.length; i++) {
        const col = startCol + i;
        // Clear the cell area first
        const x = offsetX + col * this.metrics.cellWidth;
        const y = offsetY + row * this.metrics.cellHeight;
        ctx.fillStyle = this.bgColor;
        ctx.fillRect(x, y, this.metrics.cellWidth, this.metrics.cellHeight);
        // Render the new cell
        this.renderCell(cells[i], row, col, offsetX, offsetY);
      }
    }

    // Render cursor
    if (cursor && cursor[2]) {
      this.renderCursor(cursor, snapshot, offsetX, offsetY);
    }

    ctx.restore();
  }

  /**
   * Render a single cell.
   */
  private renderCell(
    cell: [string, number, number, number],
    row: number,
    col: number,
    offsetX: number,
    offsetY: number,
  ): void {
    const { ctx, metrics } = this;
    const [char, fgEncoded, bgEncoded, attrs] = cell;

    const x = offsetX + col * metrics.cellWidth;
    const y = offsetY + row * metrics.cellHeight;

    const bold = !!(attrs & ATTR_BOLD);
    const italic = !!(attrs & ATTR_ITALIC);
    const dim = !!(attrs & ATTR_DIM);
    const underline = !!(attrs & ATTR_UNDERLINE);
    const inverse = !!(attrs & ATTR_INVERSE);
    const strikethrough = !!(attrs & ATTR_STRIKETHROUGH);
    const overline = !!(attrs & ATTR_OVERLINE);

    let fg = this.colors.resolve(fgEncoded, true);
    let bg = this.colors.resolve(bgEncoded, false);

    if (inverse) {
      [fg, bg] = [bg, fg];
    }

    // Draw background (skip if default and not inverse)
    if (bgEncoded !== COLOR_DEFAULT || inverse) {
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, metrics.cellWidth, metrics.cellHeight);
    }

    // Draw character
    if (char && char !== ' ') {
      ctx.font = metrics.fontString(bold, italic);
      ctx.fillStyle = fg;

      if (dim) {
        ctx.globalAlpha = 0.5;
      }

      ctx.fillText(char, x, y + metrics.baseline);

      if (dim) {
        ctx.globalAlpha = 1;
      }
    }

    // Draw text decorations
    ctx.strokeStyle = fg;
    ctx.lineWidth = 1;

    if (underline) {
      const uy = y + metrics.cellHeight - 1;
      ctx.beginPath();
      ctx.moveTo(x, uy);
      ctx.lineTo(x + metrics.cellWidth, uy);
      ctx.stroke();
    }

    if (strikethrough) {
      const sy = y + metrics.cellHeight / 2;
      ctx.beginPath();
      ctx.moveTo(x, sy);
      ctx.lineTo(x + metrics.cellWidth, sy);
      ctx.stroke();
    }

    if (overline) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + metrics.cellWidth, y);
      ctx.stroke();
    }
  }

  /**
   * Render the cursor as an inverse block: cursor-colored background with the
   * underlying character redrawn in the terminal background color, producing
   * the classic terminal block-cursor look.
   */
  private renderCursor(
    cursor: CursorState,
    snapshot: FrameSnapshot,
    offsetX: number,
    offsetY: number,
  ): void {
    const { ctx, metrics } = this;
    const col = cursor[0];
    const row = cursor[1];
    const x = offsetX + col * metrics.cellWidth;
    const y = offsetY + row * metrics.cellHeight;

    // Draw cursor block background
    ctx.fillStyle = this.header.theme.cursor;
    ctx.fillRect(x, y, metrics.cellWidth, metrics.cellHeight);

    // Re-draw the character underneath in the terminal background color
    const cellRow = snapshot[row];
    if (cellRow) {
      const cell = cellRow[col];
      if (cell) {
        const [char, , , attrs] = cell;
        if (char && char !== ' ') {
          const bold = !!(attrs & ATTR_BOLD);
          const italic = !!(attrs & ATTR_ITALIC);
          ctx.font = metrics.fontString(bold, italic);
          ctx.fillStyle = this.bgColor;
          ctx.fillText(char, x, y + metrics.baseline);
        }
      }
    }
  }

  /**
   * Helper: draw a rounded rectangle path.
   */
  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
