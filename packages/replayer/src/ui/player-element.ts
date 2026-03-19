import { Player, type PlayerOptions } from '../player.js';
import { Controls } from './controls.js';
import type { WindowChromeStyle } from '../window-chrome.js';

/**
 * <replay-player> web component.
 *
 * Attributes:
 *   src      - URL to the .replay file
 *   speed    - Playback speed (default: 1)
 *   autoplay - Auto-start playback
 *   loop     - Loop playback when it reaches the end
 *   chrome   - Window chrome style: "macos", "minimal", "none"
 *   padding  - Canvas padding in px
 *   title    - Window title (shown in chrome)
 *   controls - Show/hide controls: "true" (default), "false", "hover"
 */
export class ReplayPlayerElement extends HTMLElement {
  private player!: Player;
  private controls!: Controls;
  private wrapper!: HTMLDivElement;

  static get observedAttributes(): string[] {
    return ['src', 'speed', 'loop', 'controls'];
  }

  connectedCallback(): void {
    this.wrapper = document.createElement('div');
    this.wrapper.className = 'replay-player-wrapper';

    // Apply controls mode to wrapper for CSS-driven hover behavior
    this.applyControlsMode();

    const canvasContainer = document.createElement('div');
    canvasContainer.className = 'replay-canvas-container';

    this.wrapper.appendChild(canvasContainer);
    this.appendChild(this.wrapper);

    const options: PlayerOptions = {
      speed: parseFloat(this.getAttribute('speed') ?? '1'),
      loop: this.hasAttribute('loop'),
      padding: parseInt(this.getAttribute('padding') ?? '16'),
      windowChrome: (this.getAttribute('chrome') as WindowChromeStyle) ?? undefined,
      windowTitle: this.getAttribute('title') ?? undefined,
    };

    this.player = new Player(canvasContainer, options);

    // Only add controls if not explicitly hidden
    const controlsAttr = this.getAttribute('controls');
    if (controlsAttr !== 'false') {
      this.controls = new Controls(this.player);
      this.wrapper.appendChild(this.controls.element);
    }

    const src = this.getAttribute('src');
    if (src) {
      this.loadSource(src);
    }
  }

  attributeChangedCallback(name: string, _old: string, value: string): void {
    if (!this.player) return;

    switch (name) {
      case 'src':
        if (value) this.loadSource(value);
        break;
      case 'speed':
        this.player.setSpeed(parseFloat(value));
        break;
      case 'controls':
        this.applyControlsMode();
        break;
    }
  }

  private applyControlsMode(): void {
    if (!this.wrapper) return;
    const mode = this.getAttribute('controls') ?? 'true';
    this.wrapper.setAttribute('data-controls', mode);
  }

  private async loadSource(src: string): Promise<void> {
    await this.player.loadUrl(src);

    if (this.hasAttribute('autoplay')) {
      this.player.play();
    }
  }

  /** Access the underlying Player instance for programmatic control. */
  getPlayer(): Player {
    return this.player;
  }

  disconnectedCallback(): void {
    this.player?.dispose();
  }
}
