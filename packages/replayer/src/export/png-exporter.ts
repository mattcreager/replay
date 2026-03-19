import type { RecordingHeader } from '@replay/core';
import { CanvasRenderer, type RenderOptions } from '../canvas-renderer.js';
import { FrameStore } from '../frame-store.js';

export interface PngExportOptions extends RenderOptions {
  onProgress?: (current: number, total: number) => void;
}

/**
 * Exports recording frames as PNG images.
 */
export class PngExporter {
  constructor(
    private store: FrameStore,
    private options: PngExportOptions = {},
  ) {}

  /**
   * Export a single frame as a PNG blob.
   */
  async exportFrame(frameIndex: number): Promise<Blob> {
    const canvas = new OffscreenCanvas(1, 1);
    const renderer = new CanvasRenderer(
      canvas,
      this.store.header,
      { ...this.options, devicePixelRatio: 2 },
    );

    const frame = this.store.getFrameAtIndex(frameIndex);
    renderer.renderFrame(frame.snapshot, frame.cursor);

    return canvas.convertToBlob({ type: 'image/png' });
  }

  /**
   * Export all unique visual frames as PNGs.
   */
  async exportAll(): Promise<Blob[]> {
    const total = this.store.frameCount;
    const blobs: Blob[] = [];

    const canvas = new OffscreenCanvas(1, 1);
    const renderer = new CanvasRenderer(
      canvas,
      this.store.header,
      { ...this.options, devicePixelRatio: 2 },
    );

    for (let i = 0; i < total; i++) {
      const frame = this.store.getFrameAtIndex(i);
      renderer.renderFrame(frame.snapshot, frame.cursor);

      const blob = await canvas.convertToBlob({ type: 'image/png' });
      blobs.push(blob);

      this.options.onProgress?.(i + 1, total);
    }

    return blobs;
  }

  /**
   * Export frames at a fixed FPS within a time range.
   */
  async exportRange(
    startMs: number,
    endMs: number,
    fps: number = 30,
  ): Promise<Blob[]> {
    const frameInterval = 1000 / fps;
    const blobs: Blob[] = [];
    const total = Math.ceil((endMs - startMs) / frameInterval);

    const canvas = new OffscreenCanvas(1, 1);
    const renderer = new CanvasRenderer(
      canvas,
      this.store.header,
      { ...this.options, devicePixelRatio: 2 },
    );

    for (let t = startMs, i = 0; t <= endMs; t += frameInterval, i++) {
      const frame = this.store.getFrameAtTime(t);
      renderer.renderFrame(frame.snapshot, frame.cursor);

      const blob = await canvas.convertToBlob({ type: 'image/png' });
      blobs.push(blob);

      this.options.onProgress?.(i + 1, total);
    }

    return blobs;
  }
}
