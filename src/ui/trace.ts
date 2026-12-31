import { HALF } from '../gen/map';

/** A line over the land, x and z in turn, and how long the ride takes, in seconds. */
export interface Line { at: Float32Array; secs: number }
const FAST = 5; // times quicker than the ride was
const REST = 1.1; // seconds at the goal before going again

/** A tiny bike that rides the map picture in the menu, over and over, until the picture is gone. `whole` also shows the way it goes from the start. */
export function trace(el: HTMLCanvasElement, line: Line, whole = false): void {
  const g = el.getContext('2d')!;
  const n = line.at.length / 2;
  if (n < 2) return;
  const k = el.width / (HALF * 2);
  const px = (i: number): [number, number] => {
    const a = Math.max(0, Math.min(n - 1.001, i));
    const j = Math.floor(a);
    const t = a - j;
    const mix = (o: number): number => line.at[j * 2 + o] * (1 - t) + line.at[j * 2 + 2 + o] * t;
    return [(HALF - mix(0)) * k, (HALF - mix(1)) * k];
  };
  let way: Path2D | null = null;
  if (whole) {
    way = new Path2D();
    for (let i = 0; i < n; i++) way.lineTo(...px(i));
  }
  const path = (): void => {
    if (!way) return;
    g.lineCap = g.lineJoin = 'round';
    for (const [colour, wide] of [['#241a2a', 13], ['#ffb534', 7]] as const) {
      g.strokeStyle = colour;
      g.lineWidth = wide;
      g.stroke(way);
    }
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return path();
  const secs = Math.max(3.5, line.secs / FAST);
  const born = performance.now();
  const draw = (now: number): void => {
    if (!el.isConnected) return;
    requestAnimationFrame(draw);
    const t = ((now - born) / 1000) % (secs + REST);
    const u = Math.min(1, t / secs) * (n - 1);
    const fade = Math.min(1, t * 4, (secs + REST - t) * 3);
    g.clearRect(0, 0, el.width, el.height);
    path();
    // The dust behind it
    const tail = (n - 1) * 0.13;
    g.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const [a, b] = [u - (tail * (i + 1)) / 18, u - (tail * i) / 18];
      if (b <= 0) break;
      g.globalAlpha = fade * (1 - i / 18) * 0.95;
      g.strokeStyle = '#ff6a2b';
      g.lineWidth = 11 - i * 0.45;
      g.beginPath();
      g.moveTo(...px(Math.max(0, a)));
      g.lineTo(...px(b));
      g.stroke();
    }
    const [x, y] = px(u);
    const [bx, by] = px(u - 1.5);
    const [ax, ay] = px(u + 1.5);
    g.globalAlpha = fade;
    g.save();
    g.translate(x, y);
    g.rotate(Math.atan2(ay - by, ax - bx));
    g.scale(1.55, 1.55);
    // From above: two wheels, the bike and a helmet
    g.strokeStyle = '#241a2a';
    g.lineWidth = 11;
    g.beginPath();
    g.moveTo(-15, 0);
    g.lineTo(15, 0);
    g.stroke();
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(8, -11);
    g.lineTo(8, 11);
    g.stroke();
    g.strokeStyle = '#ffb534';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-10, 0);
    g.lineTo(11, 0);
    g.stroke();
    g.fillStyle = '#fff3dc';
    g.strokeStyle = '#241a2a';
    g.lineWidth = 3.5;
    g.beginPath();
    g.arc(-2, 0, 7, 0, 7);
    g.fill();
    g.stroke();
    g.restore();
    g.globalAlpha = 1;
  };
  requestAnimationFrame(draw);
}
