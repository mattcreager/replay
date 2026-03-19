import { CanvasRenderer, type RenderOptions } from '../canvas-renderer.js';
import { FrameStore } from '../frame-store.js';

export interface VideoExportOptions extends RenderOptions {
  /** Output format */
  format?: 'mp4' | 'webm';
  /** Video codec */
  codec?: 'avc1.42001E' | 'vp8' | 'vp09.00.10.08' | 'av01.0.04M.08';
  /** Target bitrate in bits per second (default: 5Mbps) */
  bitrate?: number;
  /** Frames per second (default: 30) */
  fps?: number;
  /** Progress callback */
  onProgress?: (current: number, total: number) => void;
}

/**
 * Exports recording as MP4/WebM video using the WebCodecs API.
 * Requires a browser with WebCodecs support (Chromium-based).
 */
export class VideoExporter {
  constructor(
    private store: FrameStore,
    private options: VideoExportOptions = {},
  ) {}

  /**
   * Check if WebCodecs is available.
   */
  static isSupported(): boolean {
    return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  }

  /**
   * Export the recording as a video blob.
   */
  async export(): Promise<Blob> {
    if (!VideoExporter.isSupported()) {
      throw new Error(
        'WebCodecs API is not supported in this browser. Use a Chromium-based browser.',
      );
    }

    const fps = this.options.fps ?? 30;
    const bitrate = this.options.bitrate ?? 5_000_000;
    const codec = this.options.codec ?? 'avc1.42001E';
    const format = this.options.format ?? 'mp4';
    const duration = this.store.duration;
    const frameInterval = 1000 / fps;
    const totalFrames = Math.ceil(duration / frameInterval);

    // Create offscreen canvas and renderer
    const canvas = new OffscreenCanvas(1, 1);
    const renderer = new CanvasRenderer(canvas, this.store.header, {
      ...this.options,
      devicePixelRatio: 2,
    });

    const width = canvas.width;
    const height = canvas.height;

    // Collect encoded chunks
    const chunks: EncodedVideoChunk[] = [];

    const encoder = new VideoEncoder({
      output: (chunk) => {
        chunks.push(chunk);
      },
      error: (e) => {
        throw e;
      },
    });

    encoder.configure({
      codec,
      width,
      height,
      bitrate,
      framerate: fps,
    });

    // Encode each frame
    for (let i = 0; i < totalFrames; i++) {
      const timeMs = i * frameInterval;
      const frame = this.store.getFrameAtTime(timeMs);
      renderer.renderFrame(frame.snapshot, frame.cursor);

      const videoFrame = new VideoFrame(canvas, {
        timestamp: i * frameInterval * 1000, // microseconds
        duration: frameInterval * 1000,
      });

      const keyFrame = i % (fps * 2) === 0; // Keyframe every 2 seconds
      encoder.encode(videoFrame, { keyFrame });
      videoFrame.close();

      this.options.onProgress?.(i + 1, totalFrames);
    }

    await encoder.flush();
    encoder.close();

    // Package chunks into a blob
    // Note: This produces raw encoded chunks. For proper MP4/WebM muxing,
    // you'd need a muxer library. For now, return raw video data.
    const totalSize = chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const buffer = new Uint8Array(totalSize);
    let offset = 0;
    for (const chunk of chunks) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      buffer.set(data, offset);
      offset += data.byteLength;
    }

    const mimeType = format === 'mp4' ? 'video/mp4' : 'video/webm';
    return new Blob([buffer], { type: mimeType });
  }
}
