/**
 * Measures monospace font cell dimensions using an offscreen canvas.
 */
export class FontMetrics {
  cellWidth = 0;
  cellHeight = 0;
  baseline = 0;

  constructor(
    public fontFamily: string,
    public fontSize: number,
  ) {}

  /**
   * Wait for a font to be loaded via the CSS Font Loading API.
   * Resolves immediately in non-browser environments or if the API is unavailable.
   */
  static async ensureLoaded(fontFamily: string, fontSize: number): Promise<void> {
    if (typeof document === 'undefined' || !document.fonts) return;
    try {
      await document.fonts.load(`${fontSize}px ${fontFamily}`);
    } catch {
      // Font not available, will use fallback — that's fine
    }
  }

  /**
   * Measure the font. Must be called after fonts are loaded.
   */
  measure(): void {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;

    const fontStr = `${this.fontSize}px ${this.fontFamily}`;
    ctx.font = fontStr;

    // Measure cell width from a reference character
    const metrics = ctx.measureText('W');
    this.cellWidth = metrics.width;

    // Measure cell height using bounding box
    const ascent = metrics.actualBoundingBoxAscent;
    const descent = metrics.actualBoundingBoxDescent;

    // Use line height = fontSize * 1.2 for comfortable spacing
    this.cellHeight = Math.ceil(this.fontSize * 1.2);
    this.baseline = Math.ceil(ascent + (this.cellHeight - ascent - descent) / 2);
  }

  /**
   * Build a CSS font string, optionally with bold/italic.
   */
  fontString(bold: boolean, italic: boolean): string {
    const style = italic ? 'italic ' : '';
    const weight = bold ? 'bold ' : '';
    return `${style}${weight}${this.fontSize}px ${this.fontFamily}`;
  }
}
