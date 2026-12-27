/** Every number that shapes how the bike rides. */
export const TICK_RATE = 120;
export const DT = 1 / TICK_RATE;

export const TUNING = Object.freeze({
  // Speed (m/s)
  maxSpeed: 36,
  accelLow: 22,
  accelHigh: 5,
  coast: 3,
  brake: 30,
  offroad: 0.92,
  hills: 0.6,

  // Boost (0..1 tank)
  boostSpeed: 50,
  boostAccel: 20,
  boostUse: 0.4,
  flipBoost: 0.4,
  flipKick: 5,

  // Turning
  turnScale: 1,
  turnResponse: 9,
  grip: 9,
  driftGrip: 2.4,
  driftTurn: 1.75,
  driftKeep: 0.9,
  driftMin: 8,
  airSteer: 0.45,

  // Jumps and flips
  jumpHeight: 3.6,
  gravityUp: 18,
  gravityDown: 22,
  jumpBuffer: 0.15,
  coyoteTime: 0.12,
  spinAccel: 32,
  spinMax: 8.6,
  levelRate: 3.2,

  // Landings (radians off level)
  cleanLanding: 0.6,
  crashLanding: 0.95,
  crashSpeed: 13,
});

/** Highest yaw rate (rad/s) by speed. */
export const TURN_CURVE = [0, 1.6, 3, 2.6, 10, 2.3, 20, 1.75, 36, 1.15, 50, 0.85];
