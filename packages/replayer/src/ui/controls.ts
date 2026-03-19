import type { Player } from '../player.js';

/**
 * Playback control bar: play/pause, timeline scrubber, speed selector, frame step buttons.
 */
export class Controls {
  readonly element: HTMLDivElement;
  private playBtn!: HTMLButtonElement;
  private timeDisplay!: HTMLSpanElement;
  private timeline!: HTMLInputElement;
  private speedSelect!: HTMLSelectElement;

  constructor(private player: Player) {
    this.element = document.createElement('div');
    this.element.className = 'replay-controls';
    this.build();
    this.bind();
  }

  private build(): void {
    this.element.innerHTML = `
      <div class="replay-controls-bar">
        <button class="replay-btn replay-btn-step" data-action="step-back" title="Step backward">&lsaquo;</button>
        <button class="replay-btn replay-btn-play" data-action="toggle" title="Play/Pause">&#9654;</button>
        <button class="replay-btn replay-btn-step" data-action="step-forward" title="Step forward">&rsaquo;</button>
        <input type="range" class="replay-timeline" min="0" max="10000" value="0" />
        <span class="replay-time">0:00 / 0:00</span>
        <select class="replay-speed">
          <option value="0.5">0.5x</option>
          <option value="1" selected>1x</option>
          <option value="2">2x</option>
          <option value="4">4x</option>
        </select>
      </div>
    `;

    this.playBtn = this.element.querySelector('[data-action="toggle"]')!;
    this.timeDisplay = this.element.querySelector('.replay-time')!;
    this.timeline = this.element.querySelector('.replay-timeline')!;
    this.speedSelect = this.element.querySelector('.replay-speed')!;
  }

  private bind(): void {
    this.element.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const action = target.dataset.action ?? target.closest('[data-action]')?.getAttribute('data-action');
      switch (action) {
        case 'toggle':
          this.player.toggle();
          break;
        case 'step-back':
          this.player.stepBackward();
          break;
        case 'step-forward':
          this.player.stepForward();
          break;
      }
    });

    // Pause during scrub, seek on input
    this.timeline.addEventListener('mousedown', () => {
      this.player.pause();
    });
    this.timeline.addEventListener('input', () => {
      const ratio = parseFloat(this.timeline.value) / 10000;
      const target = ratio * this.player.getDuration();
      this.player.seek(target);
    });

    this.speedSelect.addEventListener('change', () => {
      this.player.setSpeed(parseFloat(this.speedSelect.value));
    });

    // Click timestamp to copy for CLI use
    this.timeDisplay.addEventListener('click', () => {
      const ts = this.timeDisplay.dataset.ts;
      if (ts) {
        navigator.clipboard.writeText(ts).then(() => {
          const orig = this.timeDisplay.textContent;
          this.timeDisplay.textContent = `Copied: ${ts}`;
          setTimeout(() => { this.timeDisplay.textContent = orig; }, 1000);
        });
      }
    });
    this.timeDisplay.style.cursor = 'pointer';

    this.player.addEventListener('timeupdate', () => {
      this.update();
    });

    this.player.addEventListener('play', () => {
      this.playBtn.innerHTML = '&#9646;&#9646;';
    });

    this.player.addEventListener('pause', () => {
      this.playBtn.innerHTML = '&#9654;';
    });

    this.player.addEventListener('ended', () => {
      this.playBtn.innerHTML = '&#9654;';
    });
  }

  setPlayer(player: Player): void {
    this.player = player;
    this.bind();
  }

  private update(): void {
    const time = this.player.getCurrentTime();
    const duration = this.player.getDuration();

    if (duration > 0) {
      const pct = (time / duration) * 100;
      this.timeline.value = String(Math.round((time / duration) * 10000));
      this.timeline.style.background = `linear-gradient(to right, #666 0%, #666 ${pct}%, #333 ${pct}%, #333 100%)`;
    }

    this.timeDisplay.textContent = `${formatTime(time)} / ${formatTime(duration)}`;
    // Store raw timestamp for copy
    this.timeDisplay.dataset.ts = `${(time / 1000).toFixed(1)}s`;
    this.timeDisplay.title = `Click to copy: ${(time / 1000).toFixed(1)}s`;
  }
}

function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}
