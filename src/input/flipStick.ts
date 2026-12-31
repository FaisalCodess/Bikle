const PUSH = 0.6; // how far the stick goes before a flip starts
const KEEP = 0.38; // and how far back before it stops
const BUMP = 0.2; // seconds

/**
 * Flips on the steering stick: push it forward in the air for a front flip, pull it back for a backflip.
 * Steering uses the same stick, so only a push that is mostly up or down counts.
 */
export class FlipStick {
  private dir = 0;
  /** Pushed since before the bike left the ground, so perhaps without meaning it. */
  private stale = false;

  /** `y` is positive towards you. `air` is how long the bike has been off the ground, below zero while it is on it; `jump` is the jump button. Returns 1 for a backflip, -1 for a front flip, 0 for neither. */
  read(x: number, y: number, air: number, jump: boolean): number {
    const far = Math.abs(y);
    const now = Math.sign(y);
    if (this.dir !== 0 && (far < KEEP || now !== this.dir)) this.dir = 0;
    if (this.dir === 0 && far > PUSH && far > Math.abs(x)) this.dir = now;
    if (this.dir === 0) this.stale = false;
    else if (air < 0) this.stale = true;
    if (jump && air >= 0) this.stale = false; // stick and jump together: meant
    // Holding it over a ramp works, but a bump in the road is over before it counts.
    return air < 0 || this.dir === 0 || (this.stale && air < BUMP) ? 0 : this.dir;
  }

  reset(): void {
    this.dir = 0;
    this.stale = false;
  }
}
