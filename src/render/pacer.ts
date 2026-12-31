/** 'screen' draws as often as the screen shows, 'none' as often as the machine can, a number that many times a second. */
export type FrameLimit = 'screen' | 'none' | number;

/** Most frames the graphics card may still be busy with. More would only make the bike answer later. */
const AHEAD = 2;

/**
 * Decides when a frame is drawn. The browser calls once for every picture the screen shows; for more than
 * that the game has to call itself, and for less it lets some of those calls go by.
 */
export class Pacer {
  limit: FrameLimit = 'screen';
  /** A menu is open. Nobody needs a thousand frames a second of that. */
  calm = true;
  /** How often the screen shows a new picture, measured. */
  hz = 60;
  private next = 0;
  private last = 0;
  private running = false;
  private readonly gaps: number[] = [];
  private readonly loop = new MessageChannel();
  private readonly busy: WebGLSync[] = [];

  constructor(private readonly gl: WebGL2RenderingContext, private readonly draw: (now: number) => void) {
    this.loop.port1.onmessage = () => this.free();
  }

  start(): void {
    requestAnimationFrame(this.beat);
  }

  /** More frames than the screen shows are wanted. */
  private get fast(): boolean {
    return !this.calm && !document.hidden && this.limit !== 'screen' && (this.limit === 'none' || this.limit > this.hz * 1.03);
  }

  private readonly beat = (now: number): void => {
    requestAnimationFrame(this.beat);
    this.measure(now - this.last);
    this.last = now;
    if (this.fast) {
      if (!this.running) {
        this.running = true;
        this.next = performance.now();
        this.loop.port2.postMessage(0);
      }
      return;
    }
    if (typeof this.limit === 'number' && this.limit < this.hz * 0.97) {
      // Half a picture early is as close as it gets.
      if (now < this.next - 500 / this.hz) return;
      this.next = Math.max(this.next + 1000 / this.limit, now - 500 / this.hz);
    }
    this.draw(now);
  };

  /** The usual gap between two pictures. A machine that is struggling only makes gaps longer, so the best measurement counts. */
  private measure(gap: number): void {
    if (gap <= 0 || gap > 100) return;
    this.gaps.push(gap);
    if (this.gaps.length < 90) return;
    const middle = this.gaps.sort((a, b) => a - b)[45];
    this.gaps.length = 0;
    this.hz = Math.max(this.hz, Math.round(1000 / middle));
  }

  private free(): void {
    if (!this.fast) return void (this.running = false);
    const now = performance.now();
    if (now >= this.next - 0.15 && this.ready()) {
      this.next = this.limit === 'none' ? now : Math.max(this.next + 1000 / (this.limit as number), now);
      this.draw(now);
      const mark = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      this.gl.flush();
      if (mark) this.busy.push(mark);
    }
    const wait = this.next - performance.now();
    if (wait > 6) setTimeout(() => this.loop.port2.postMessage(0), wait - 5);
    else this.loop.port2.postMessage(0);
  }

  /** Has the graphics card nearly caught up? */
  private ready(): boolean {
    const { gl, busy } = this;
    while (busy.length && gl.getSyncParameter(busy[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(busy.shift()!);
    return busy.length < AHEAD;
  }
}
