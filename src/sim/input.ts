import { clamp } from './dmath';

/** One tick of player intent. Quantised so a recorded run replays bit for bit. */
export interface SimInput {
  steer: number; // -1 left .. 1 right
  throttle: number; // 0..1
  brake: number; // 0..1; in the air this flips forwards
  boost: boolean; // held
  drift: boolean; // held
  jump: boolean; // a press jumps; pressed again in the air and held, it flips backwards
  flip: number; // the stick, in the air only: 1 flips backwards, -1 forwards, 0 neither
}

export function quantise(input: SimInput): void {
  input.steer = Math.round(clamp(input.steer, -1, 1) * 127) / 127;
  input.throttle = Math.round(clamp(input.throttle, 0, 1) * 15) / 15;
  input.brake = Math.round(clamp(input.brake, 0, 1) * 15) / 15;
  input.flip = input.flip > 0 ? 1 : input.flip < 0 ? -1 : 0;
}
