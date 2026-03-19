/**
 * Standard ANSI 256-color palette as 0xRRGGBB values.
 * Colors 0-15 are theme-dependent (resolved from ThemeConfig.palette).
 * Colors 16-231 are a 6×6×6 color cube.
 * Colors 232-255 are a grayscale ramp.
 */
export const ANSI_256_PALETTE: number[] = new Array(256);

// Colors 0-15: placeholder (resolved from theme at runtime)
for (let i = 0; i < 16; i++) {
  ANSI_256_PALETTE[i] = 0;
}

// Colors 16-231: 6×6×6 color cube
for (let r = 0; r < 6; r++) {
  for (let g = 0; g < 6; g++) {
    for (let b = 0; b < 6; b++) {
      const idx = 16 + r * 36 + g * 6 + b;
      const rv = r === 0 ? 0 : 55 + r * 40;
      const gv = g === 0 ? 0 : 55 + g * 40;
      const bv = b === 0 ? 0 : 55 + b * 40;
      ANSI_256_PALETTE[idx] = (rv << 16) | (gv << 8) | bv;
    }
  }
}

// Colors 232-255: grayscale ramp
for (let i = 0; i < 24; i++) {
  const v = 8 + i * 10;
  ANSI_256_PALETTE[232 + i] = (v << 16) | (v << 8) | v;
}

/**
 * Convert a hex color string (#RRGGBB or #RGB) to a 0xRRGGBB number.
 */
export function hexToRgb(hex: string): number {
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  if (h.length === 3) {
    const r = parseInt(h[0] + h[0], 16);
    const g = parseInt(h[1] + h[1], 16);
    const b = parseInt(h[2] + h[2], 16);
    return (r << 16) | (g << 8) | b;
  }
  return parseInt(h, 16);
}

/**
 * Convert a 0xRRGGBB number to a #RRGGBB hex string.
 */
export function rgbToHex(rgb: number): string {
  return '#' + (rgb & 0xffffff).toString(16).padStart(6, '0');
}
