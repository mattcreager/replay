export type WindowChromeStyle = 'macos' | 'minimal' | 'none';

const MAC_CHROME_HEIGHT = 38;
const MINIMAL_CHROME_HEIGHT = 8;

const TRAFFIC_LIGHT_COLORS = ['#ff5f57', '#febc2e', '#28c840'];
const TRAFFIC_LIGHT_RADIUS = 6;
const TRAFFIC_LIGHT_SPACING = 20;
const TRAFFIC_LIGHT_LEFT = 20;
const TRAFFIC_LIGHT_Y = MAC_CHROME_HEIGHT / 2;

/**
 * Draws decorative window chrome (title bar) on the canvas.
 */
export class WindowChrome {
  static height(style: WindowChromeStyle): number {
    switch (style) {
      case 'macos':
        return MAC_CHROME_HEIGHT;
      case 'minimal':
        return MINIMAL_CHROME_HEIGHT;
      case 'none':
        return 0;
    }
  }

  static draw(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    width: number,
    style: WindowChromeStyle,
    title?: string,
  ): void {
    switch (style) {
      case 'macos':
        return this.drawMac(ctx, width, title);
      case 'minimal':
        return this.drawMinimal(ctx, width);
      case 'none':
        return;
    }
  }

  private static drawMac(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    width: number,
    title?: string,
  ): void {
    // Title bar background
    ctx.fillStyle = '#2d2d2d';
    ctx.fillRect(0, 0, width, MAC_CHROME_HEIGHT);

    // Bottom border
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, MAC_CHROME_HEIGHT - 1, width, 1);

    // Traffic light buttons
    for (let i = 0; i < 3; i++) {
      const x = TRAFFIC_LIGHT_LEFT + i * TRAFFIC_LIGHT_SPACING;
      ctx.beginPath();
      ctx.arc(x, TRAFFIC_LIGHT_Y, TRAFFIC_LIGHT_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = TRAFFIC_LIGHT_COLORS[i];
      ctx.fill();
    }

    // Title text
    if (title) {
      ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = '#999999';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(title, width / 2, TRAFFIC_LIGHT_Y);
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    }
  }

  private static drawMinimal(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    width: number,
  ): void {
    ctx.fillStyle = '#333333';
    ctx.fillRect(0, 0, width, MINIMAL_CHROME_HEIGHT);
  }
}
