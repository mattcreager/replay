import {
  type ThemeConfig,
  COLOR_DEFAULT,
  COLOR_RGB_FLAG,
  ANSI_256_PALETTE,
  rgbToHex,
} from '@replay/core';

/**
 * Resolves encoded color numbers back to CSS color strings.
 */
export class ColorResolver {
  private cache = new Map<number, string>();

  constructor(private theme: ThemeConfig) {}

  /**
   * Resolve an encoded color number to a CSS color string.
   * @param encoded - The encoded color from CellData
   * @param isForeground - Whether this is a foreground or background color
   */
  resolve(encoded: number, isForeground: boolean): string {
    if (encoded === COLOR_DEFAULT) {
      return isForeground ? this.theme.foreground : this.theme.background;
    }

    const cached = this.cache.get(encoded);
    if (cached) return cached;

    let result: string;

    if (encoded & COLOR_RGB_FLAG) {
      // RGB color — extract 24-bit value
      result = rgbToHex(encoded & 0xffffff);
    } else {
      // Palette index (1-indexed)
      const idx = encoded - 1;
      if (idx < 16) {
        // Use theme palette for first 16 colors
        result = this.theme.palette[idx] ?? rgbToHex(ANSI_256_PALETTE[idx]);
      } else {
        result = rgbToHex(ANSI_256_PALETTE[idx]);
      }
    }

    this.cache.set(encoded, result);
    return result;
  }

  /**
   * Update the theme (clears color cache).
   */
  setTheme(theme: ThemeConfig): void {
    this.theme = theme;
    this.cache.clear();
  }
}
