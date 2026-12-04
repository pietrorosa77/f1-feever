/** The render resolution is never lowered below this fraction of native. */
export const MIN_QUALITY = 0.6;

const STEP = 0.8;
/** A window counts as slow below this frame rate with at least this share of frames over budget. */
const SLOW_FPS = 42;
const SLOW_SHARE = 0.35;
/** After a reduction the frame rate must improve by this factor (or reach 55 fps), otherwise the cause was not load. */
const MIN_GAIN = 1.12;
const GOOD_FPS = 55;

/**
 * Lowers the render resolution when frames stay slow and undoes it when that does not help (a throttled tab or a
 * 30 Hz display is slow whatever the resolution). It only ever steps down; a normal machine stays at 100%.
 */
export class QualityGovernor {
  /** Fraction of native resolution to render at. */
  quality = 1;

  private state: 'watch' | 'probe' | 'off' = 'watch';
  private slowWindows = 0;
  private wait = 0;
  private fpsBefore = 0;
  private qualityBefore = 1;

  /** Feed the statistics of one second of frames. Returns the new quality when it changed. */
  update(fps: number, slowShare: number): number | null {
    if (this.state === 'off') return null;
    if (this.wait > 0) {
      this.wait--;
      return null;
    }
    if (this.state === 'probe') {
      if (fps < this.fpsBefore * MIN_GAIN && fps < GOOD_FPS) {
        this.quality = this.qualityBefore;
        this.state = 'off';
        return this.quality;
      }
      this.state = 'watch';
    }
    this.slowWindows = fps < SLOW_FPS && slowShare > SLOW_SHARE ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2 && this.quality > MIN_QUALITY) {
      this.slowWindows = 0;
      this.fpsBefore = fps;
      this.qualityBefore = this.quality;
      this.state = 'probe';
      // Skip a second so the new size settles (tiles are rebuilt) before judging it.
      this.wait = 1;
      this.quality = Math.max(MIN_QUALITY, this.quality * STEP);
      return this.quality;
    }
    return null;
  }

  /** The window was resized, so earlier conclusions no longer apply. */
  reset(): void {
    this.state = 'watch';
    this.slowWindows = 0;
    this.wait = 0;
  }
}
