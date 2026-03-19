import type {
  FrameSnapshot,
  CursorState,
  RecordingHeader,
} from '@replay/core';
import { CanvasRenderer, type RenderOptions } from './canvas-renderer.js';
import { FontMetrics } from './font-metrics.js';
import { FrameStore, type MaterializedFrame } from './frame-store.js';

export type PlayerState = 'idle' | 'playing' | 'paused';

export interface PlayerOptions extends RenderOptions {
  /** Playback speed multiplier (default: 1) */
  speed?: number;
  /** Loop playback when it reaches the end (default: false) */
  loop?: boolean;
}

interface PlayerEventMap {
  play: Event;
  pause: Event;
  ended: Event;
  loaded: Event;
  timeupdate: CustomEvent<{ time: number; frame: number }>;
}

/**
 * Core playback engine. Loads a recording, manages playback state,
 * and renders frames to a canvas.
 */
export class Player extends EventTarget {
  private store = new FrameStore();
  /** @internal exposed for Editor */
  renderer!: CanvasRenderer;
  private canvas!: HTMLCanvasElement;
  /** Raw NDJSON text for baking edits */
  private rawNdjson: string = '';
  private state: PlayerState = 'idle';
  private currentTime = 0;
  private currentFrameIndex = 0;
  private speed = 1;
  private loop: boolean;
  private rafId: number | null = null;
  private lastTickTime: number | null = null;
  private renderOptions: RenderOptions;
  private _currentFrame: MaterializedFrame | null = null;

  constructor(
    private container: HTMLElement,
    private options: PlayerOptions = {},
  ) {
    super();
    this.speed = options.speed ?? 1;
    this.loop = options.loop ?? false;
    this.renderOptions = options;
  }

  // --- Loading ---

  /**
   * Load a recording from NDJSON text.
   */
  async load(ndjson: string): Promise<void> {
    this.rawNdjson = ndjson;
    this.store.load(ndjson);
    await this.init();
  }

  /**
   * Load a recording from a URL.
   */
  async loadUrl(url: string): Promise<void> {
    await this.store.loadUrl(url);
    await this.init();
  }

  private async init(): Promise<void> {
    const header = this.store.header;

    // Wait for the recording's font to be available before measuring
    await FontMetrics.ensureLoaded(header.fontFamily, header.fontSize);

    this.canvas = document.createElement('canvas');
    this.container.innerHTML = '';
    this.container.appendChild(this.canvas);

    this.renderer = new CanvasRenderer(this.canvas, header, this.renderOptions);

    // Skip to first frame with actual content instead of an empty terminal
    const firstContentTime = this.findFirstContentFrame();
    this.state = 'paused';
    this.currentTime = firstContentTime;
    this.currentFrameIndex = 0;
    this.renderCurrentFrame();

    this.dispatchEvent(new Event('loaded'));
  }

  /**
   * Scan frames to find the first one with visible content.
   * Returns its timestamp, or 0 if no content is found.
   */
  private findFirstContentFrame(): number {
    for (let i = 0; i < this.store.frameCount; i++) {
      const frame = this.store.getFrameAtIndex(i);
      for (const row of frame.snapshot) {
        for (const cell of row) {
          if (cell[0] && cell[0] !== '' && cell[0] !== ' ') {
            return frame.timeMs;
          }
        }
      }
    }
    return 0;
  }

  // --- Playback controls ---

  play(): void {
    if (this.state === 'playing') return;
    if (this.state === 'idle') return;

    // If at end, restart
    if (this.currentTime >= this.store.duration) {
      this.currentTime = 0;
      this.currentFrameIndex = 0;
    }

    this.state = 'playing';
    this.lastTickTime = null;
    this.rafId = requestAnimationFrame(this.tick);
    this.dispatchEvent(new Event('play'));
  }

  pause(): void {
    if (this.state !== 'playing') return;

    this.state = 'paused';
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTickTime = null;
    this.dispatchEvent(new Event('pause'));
  }

  toggle(): void {
    if (this.state === 'playing') {
      this.pause();
    } else {
      this.play();
    }
  }

  /**
   * Seek to a specific time in milliseconds.
   */
  seek(timeMs: number): void {
    this.currentTime = Math.max(0, Math.min(timeMs, this.store.duration));
    this.renderCurrentFrame();
    this.emitTimeUpdate();
  }

  /**
   * Seek to a specific visual frame index.
   */
  seekToFrame(index: number): void {
    const frame = this.store.getFrameAtIndex(index);
    this.currentFrameIndex = frame.frameIndex;
    this.currentTime = frame.timeMs;
    this._currentFrame = frame;
    this.renderer.renderFrame(frame.snapshot, frame.cursor, frame.title);
    this.emitTimeUpdate();
  }

  /**
   * Step forward one visual frame.
   */
  stepForward(): void {
    this.pause();
    this.seekToFrame(this.currentFrameIndex + 1);
  }

  /**
   * Step backward one visual frame.
   */
  stepBackward(): void {
    this.pause();
    this.seekToFrame(this.currentFrameIndex - 1);
  }

  /**
   * Set playback speed multiplier.
   */
  setSpeed(multiplier: number): void {
    this.speed = multiplier;
  }

  // --- Public state ---

  getState(): PlayerState {
    return this.state;
  }

  getCurrentTime(): number {
    return this.currentTime;
  }

  getDuration(): number {
    return this.store.duration;
  }

  getFrameCount(): number {
    return this.store.frameCount;
  }

  getCurrentFrameIndex(): number {
    return this.currentFrameIndex;
  }

  getHeader(): RecordingHeader {
    return this.store.header;
  }

  /**
   * Get the current frame snapshot for external compositing.
   */
  getCurrentFrame(): MaterializedFrame | null {
    return this._currentFrame;
  }

  /**
   * Get the canvas element for external rendering.
   */
  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  /** Get the raw NDJSON for baking edits. */
  getRawNdjson(): string {
    return this.rawNdjson;
  }

  // --- Internal ---

  private tick = (now: DOMHighResTimeStamp): void => {
    if (this.state !== 'playing') return;

    if (this.lastTickTime !== null) {
      const elapsed = (now - this.lastTickTime) * this.speed;
      this.currentTime += elapsed;

      if (this.currentTime >= this.store.duration) {
        if (this.loop) {
          this.currentTime = 0;
          this.currentFrameIndex = 0;
          this.renderCurrentFrame();
          this.emitTimeUpdate();
          // Continue playing — fall through to schedule next tick
        } else {
          this.currentTime = this.store.duration;
          this.renderCurrentFrame();
          this.emitTimeUpdate();
          this.pause();
          this.dispatchEvent(new Event('ended'));
          return;
        }
      }
    }

    this.lastTickTime = now;
    this.renderCurrentFrame();
    this.emitTimeUpdate();
    this.rafId = requestAnimationFrame(this.tick);
  };

  private renderCurrentFrame(): void {
    const frame = this.store.getFrameAtTime(this.currentTime);
    this._currentFrame = frame;
    this.currentFrameIndex = frame.frameIndex;
    this.renderer.renderFrame(frame.snapshot, frame.cursor, frame.title);
  }

  private emitTimeUpdate(): void {
    this.dispatchEvent(
      new CustomEvent('timeupdate', {
        detail: { time: this.currentTime, frame: this.currentFrameIndex },
      }),
    );
  }

  /**
   * Clean up resources.
   */
  dispose(): void {
    this.pause();
    this.container.innerHTML = '';
  }
}
