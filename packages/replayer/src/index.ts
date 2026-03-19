// Core components
export { Player, type PlayerOptions, type PlayerState } from './player.js';
export { CanvasRenderer, type RenderOptions } from './canvas-renderer.js';
export { FrameStore, type MaterializedFrame } from './frame-store.js';
export { FontMetrics } from './font-metrics.js';
export { ColorResolver } from './color-resolver.js';
export { WindowChrome, type WindowChromeStyle } from './window-chrome.js';

// Export
export { PngExporter, type PngExportOptions } from './export/png-exporter.js';
export { VideoExporter, type VideoExportOptions } from './export/video-exporter.js';

// Editor
export { Editor, type CellEdit } from './editor.js';

// UI
export { Controls } from './ui/controls.js';
export { ReplayPlayerElement } from './ui/player-element.js';

// Register web component
import { ReplayPlayerElement } from './ui/player-element.js';

if (typeof customElements !== 'undefined' && !customElements.get('replay-player')) {
  customElements.define('replay-player', ReplayPlayerElement);
}

// Import styles
import './styles/player.css';
