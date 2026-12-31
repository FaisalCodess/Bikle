import * as THREE from 'three';
import { solid } from './post';

/** What the little pictures in the air can be. The order is the number the shader uses. */
const KINDS = ['glow', 'spark', 'petal', 'blossom', 'flake', 'bubble', 'coin', 'paper', 'star', 'heart', 'ring', 'bolt', 'fire', 'jet'] as const;
type Kind = (typeof KINDS)[number];
const K = Object.fromEntries(KINDS.map((k, i) => [k, i])) as Record<Kind, number>;

const MAX = 1200;
const F = 26; // numbers per bit

const VERT = `
  attribute vec4 aPos, aLook, aCol, aAxis;
  varying vec2 vP;
  varying vec4 vLook, vCol;
  void main() {
    vP = position.xy;
    vLook = aLook;
    vCol = aCol;
    vec4 at = viewMatrix * vec4(aPos.xyz, 1.0);
    if (aAxis.w > 0.0) {
      // Streaks and jets lie along the way they fly, and turn round it to face you.
      vec3 ax = (viewMatrix * vec4(aAxis.xyz, 0.0)).xyz;
      vec3 side = normalize(cross(ax, -at.xyz) + vec3(1e-5));
      bool jet = aLook.x > 12.5;
      at.xyz += side * position.x * aPos.w + ax * aAxis.w * (jet ? position.y * 0.5 + 0.5 : position.y);
    } else {
      float s = sin(aLook.y), c = cos(aLook.y);
      vec2 p = vec2(position.x * max(0.12, abs(aLook.w)), position.y);
      at.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c) * aPos.w;
    }
    gl_Position = projectionMatrix * at;
    // Light has no hard edge where it meets the ground.
    if (aLook.x < 0.5 || abs(aLook.x - 10.0) < 0.5) {
      vec4 near = projectionMatrix * vec4(at.xy, min(at.z + 1.2, -0.3), 1.0);
      gl_Position.z = near.z / near.w * gl_Position.w;
    }
  }`;

const FRAG = `
  varying vec2 vP;
  varying vec4 vLook, vCol;
  uniform float uTime, uFlat, uSolid, uPlain;
  uniform vec3 uHot, uCool;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float cut(float at, float v) { float w = fwidth(v) + 1e-5; return smoothstep(at + w, at - w, v); }
  void main() {
    int kind = int(vLook.x + 0.5);
    vec2 p = vP;
    float r = length(p), a = 0.0, glow = vCol.a, turn = vLook.w;
    vec3 c = vCol.rgb;
    if (kind == 0) a = pow(max(0.0, 1.0 - r), 2.2);
    else if (kind == 1) {
      float w = abs(p.x) / max(0.02, 1.0 - abs(p.y));
      a = cut(0.9, w);
      c = mix(c, vec3(1.0), cut(0.45, w) * 0.85);
    } else if (kind == 2) {
      // One cherry petal: pointed at the stalk, a notch at the end, pale in the middle
      float y = p.y * 0.5 + 0.5;
      float wide = 0.78 * pow(y, 0.6) * sqrt(max(0.0, 1.0 - y * y * y * y));
      float notch = 0.86 + abs(p.x) * 0.42;
      a = cut(wide, abs(p.x)) * cut(notch, y);
      c = mix(vec3(1.0, 0.93, 0.95), c, smoothstep(-0.1, 1.0, y + abs(p.x) * 0.35));
      c *= mix(0.8, 1.1, turn * 0.5 + 0.5) * (1.0 - 0.12 * cut(0.03, abs(p.x)));
    } else if (kind == 3) {
      float an = atan(p.y, p.x) * 5.0 / 6.2832;
      float s = abs(fract(an) - 0.5) * 2.0;
      float edge = 0.42 + 0.56 * sqrt(max(0.0, 1.0 - s * s)) - 0.13 * smoothstep(0.32, 0.0, s);
      a = cut(edge, r);
      c = mix(vec3(1.0, 0.95, 0.97), c, smoothstep(0.05, 0.85, r));
      c = mix(c, vec3(0.92, 0.12, 0.3), cut(0.26, r));
      c = mix(c, vec3(1.0, 0.83, 0.25), cut(0.13, r));
    } else if (kind == 4) {
      // Six arms with two pairs of twigs
      float an = mod(atan(p.y, p.x) + 0.5236, 1.0472) - 0.5236;
      vec2 q = vec2(cos(an), abs(sin(an))) * r;
      float d = max(q.y, q.x - 0.95);
      for (int i = 0; i < 2; i++) {
        vec2 t = q - vec2(0.4 + float(i) * 0.27, 0.0);
        float on = clamp(dot(t, vec2(0.6, 0.8)), 0.0, 0.3 - float(i) * 0.09);
        d = min(d, length(t - vec2(0.6, 0.8) * on));
      }
      a = cut(0.075, d);
      a = max(a, pow(max(0.0, 1.0 - r), 2.0) * 0.45);
    } else if (kind == 5) {
      float rim = smoothstep(0.55, 0.97, r);
      vec3 film = 0.6 + 0.4 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + r * 1.2 + p.y * 0.45 + p.x * 0.3 + turn * 0.3 + uTime * 0.15));
      a = cut(0.97, r) * (0.1 + 0.75 * rim * rim);
      float shine = cut(0.17, length((p - vec2(-0.42, 0.46)) * vec2(1.0, 1.35))) + cut(0.08, length(p - vec2(0.46, -0.5)));
      c = mix(film, vec3(1.0), 0.25);
      c = mix(c, vec3(1.0), min(1.0, shine));
      a = max(a, min(1.0, shine) * 0.95);
    } else if (kind == 6) {
      // A golden nut, turning over
      vec2 q = abs(p);
      float hex = max(q.x * 0.866 + q.y * 0.5, q.y);
      a = cut(0.86, hex) * cut(-0.3, -r);
      float edge = cut(-0.68, -hex);
      float side = clamp(0.5 + turn * 0.5 + p.y * 0.25, 0.0, 1.0);
      c = mix(vec3(0.72, 0.25, 0.01), c * vec3(1.0, 0.88, 0.62), 0.3 + side * 0.7);
      c = mix(vec3(0.5, 0.16, 0.0), c, cut(0.8, hex) * cut(-0.36, -r));
      c = mix(c, vec3(1.0, 0.95, 0.6), edge * (0.3 + 0.5 * side));
      // Light runs over the face when it comes round
      float gleam = cut(0.16, abs(p.x * 0.7 + p.y * 0.7 + (turn - 0.55) * 3.0));
      c += vec3(1.0, 0.9, 0.6) * gleam * 0.9;
      glow = 0.0;
    } else if (kind == 7) {
      vec2 q = abs(p * vec2(1.0, 1.6));
      a = cut(0.9, max(q.x, q.y));
      c *= mix(0.62, 1.15, turn * 0.5 + 0.5);
    } else if (kind == 8) {
      vec2 q = abs(p);
      float s = pow(q.x, 0.55) + pow(q.y, 0.55);
      a = max(cut(0.93, s), 0.7 * pow(max(0.0, 1.0 - r), 3.0));
      c = mix(c, vec3(1.0), smoothstep(0.75, 0.2, s));
    } else if (kind == 9) {
      vec2 q = vec2(abs(p.x), p.y + 0.12) * 1.18;
      float d = q.x * q.x + pow(q.y - 0.62 * sqrt(q.x), 2.0);
      a = cut(0.82, d);
      c = mix(c, vec3(1.0), cut(0.13, length(p - vec2(-0.4, 0.38))) * 0.85);
    } else if (kind == 10) {
      float w = 0.05 + 0.2 * vLook.z;
      a = smoothstep(w, 0.0, abs(r - 0.82 + w * 0.5));
    } else if (kind == 11) {
      // A bolt: a crooked line that is never the same twice
      float seg = floor(p.y * 4.0 + uTime * 24.0) , f = fract(p.y * 4.0 + uTime * 24.0);
      float x = mix(hash(vec2(seg, vLook.y)), hash(vec2(seg + 1.0, vLook.y)), f) * 1.2 - 0.6;
      float d = abs(p.x - x * (1.0 - p.y * p.y));
      a = max(cut(0.12 * (1.1 - abs(p.y)), d), 0.5 * smoothstep(0.42, 0.0, d) * (1.0 - abs(p.y)));
      c = mix(c, vec3(1.0), cut(0.075, d));
    } else if (kind == 12) {
      // A tongue of fire: it glows where tongues lie over each other, and is eaten away from the edges as it cools
      float n = 0.42;
      if (uPlain < 0.5) n = noise(p * vec2(1.7, 1.2) + vec2(vLook.y * 7.0, -uTime * 7.0)) * 0.7 + noise(p * vec2(3.6, 2.4) + vec2(vLook.y * 11.0, -uTime * 12.0)) * 0.3;
      float d = r + (n - 0.42) * 0.95 + (1.0 - vLook.z) * 0.55;
      float body = smoothstep(0.86, 0.5, d);
      a = body * 0.8;
      c = mix(c, mix(c, uHot, 0.75), smoothstep(0.55, 0.2, d));
      c *= 1.0 + smoothstep(0.35, 0.0, d) * 0.35;
      a = a / max(vLook.z, 0.05) * smoothstep(0.0, 0.35, vLook.z);
    } else {
      float t = p.y * 0.5 + 0.5;
      float n = 0.42 + sin(uTime * 40.0 - t * 9.0) * 0.05;
      if (uPlain < 0.5) n = noise(vec2(p.x * 2.1 + vLook.y, t * 4.2 - uTime * 11.0)) * 0.62 + noise(vec2(p.x * 4.6, t * 9.0 - uTime * 17.0 + vLook.y)) * 0.38;
      float w = mix(0.5, 0.94, smoothstep(0.0, 0.2, t)) * pow(max(0.0, 1.0 - t), 0.62);
      float d = abs(p.x) / max(w, 1e-3) + (n - 0.42) * (0.35 + t * 1.5);
      a = cut(0.95, d) * 0.96;
      c = uCool;
      c = mix(c, mix(uCool, uHot, 0.62), cut(0.72, d + t * 0.2));
      c = mix(c, uHot, cut(0.5, d + t * 0.55));
      c = mix(c, vec3(1.0, 1.0, 0.98), cut(0.28, d + t * 0.75));
      a *= smoothstep(0.98, 0.9, t);
      a = max(a, 0.42 * exp(-pow(abs(p.x) * 2.3, 2.0)) * (1.0 - t) * smoothstep(0.0, 0.12, t));
    }
    a = clamp(a * vLook.z, 0.0, 1.0);
    if (a < 0.004) discard;
    c = linearToOutputTexel(vec4(max(c, 0.0), 1.0)).rgb;
    // Light adds to what is behind it, solid things cover it.
    gl_FragColor = vec4(c * a, a * (1.0 - glow * (1.0 - uFlat)));
  }`;

const RIBBON_VERT = `
  attribute vec3 aAt; // across, along, how much is left
  varying vec3 vAt;
  void main() { vAt = aAt; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const RIBBON_FRAG = `
  varying vec3 vAt;
  uniform float uTime, uFlat, uBands;
  uniform vec3 uColours[6];
  void main() {
    float u = vAt.x, v = vAt.y;
    vec3 c;
    float a;
    if (uBands > 2.5) {
      float at = clamp(u, 0.0, 0.9999) * uBands;
      int i = int(at);
      c = uColours[i];
      float f = fract(at), w = fwidth(at) + 1e-5;
      // A thin light line between the colours, and waves of light running to the end
      c = mix(c, vec3(1.0), smoothstep(0.1 + w, 0.1, min(f, 1.0 - f)) * 0.3);
      c += (0.5 + 0.5 * c) * pow(0.5 + 0.5 * sin(v * 22.0 - uTime * 26.0), 6.0) * 0.55;
      a = 0.94 * smoothstep(1.0, 0.45, v + (sin(at * 9.0 + uTime * 13.0) * 0.5 + 0.5) * 0.16);
    } else {
      c = mix(uColours[1], uColours[0], sin(v * 9.0 - uTime * 9.0) * 0.5 + 0.5);
      float mid = 1.0 - abs(u * 2.0 - 1.0);
      c = mix(c, vec3(1.0), smoothstep(0.55, 1.0, mid) * 0.8);
      a = smoothstep(0.0, 0.5, mid) * smoothstep(1.0, 0.3, v);
    }
    a *= vAt.z;
    if (a < 0.004) discard;
    c = linearToOutputTexel(vec4(c, 1.0)).rgb;
    gl_FragColor = vec4(c * a, a * mix(uBands > 2.5 ? 0.8 : 0.45, 1.0, uFlat));
  }`;

const blend = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

const POINTS = 44;
/** A ribbon through where the bike has been: a rainbow bent like a roof, or two bands of silk winding round each other. */
class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly at: THREE.Vector3[] = Array.from({ length: POINTS }, () => new THREE.Vector3());
  private n = 0;
  private left = 0; // 1 while the boost runs, then fading
  private readonly pos: THREE.BufferAttribute;
  private readonly info: THREE.BufferAttribute;

  constructor(private readonly strands: number, private readonly across: number, time: { value: number }, flat: { value: number }, private readonly place: (out: THREE.Vector3, u: number, along: number, strand: number, side: THREE.Vector3, up: THREE.Vector3, time: number) => void) {
    const count = strands * POINTS * across;
    this.pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.info = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.info.setUsage(THREE.DynamicDrawUsage);
    const index: number[] = [];
    for (let s = 0; s < strands; s++) for (let i = 0; i < POINTS - 1; i++) for (let k = 0; k < across - 1; k++) {
      const o = (s * POINTS + i) * across + k;
      index.push(o, o + 1, o + across, o + across, o + 1, o + across + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.pos);
    g.setAttribute('aAt', this.info);
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...blend, side: THREE.DoubleSide, forceSinglePass: true, vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, uniforms: { uTime: time, uFlat: flat, uBands: { value: 1 }, uColours: { value: Array.from({ length: 6 }, () => new THREE.Color()) } } }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  dye(colours: THREE.Color[]): void {
    this.mesh.material.uniforms.uBands.value = colours.length;
    (this.mesh.material.uniforms.uColours.value as THREE.Color[]).forEach((c, i) => c.copy(colours[i % colours.length]));
  }
  /** Draws only this many of its strands. */
  show(strands: number): void {
    this.mesh.geometry.setDrawRange(0, strands * (POINTS - 1) * (this.across - 1) * 6);
  }
  clear(): void {
    this.n = this.left = 0;
    this.mesh.visible = false;
  }
  /** `head` is where the ribbon starts now; `drift` carries everything that is already out. */
  update(dt: number, on: boolean, head: THREE.Vector3, drift: THREE.Vector3, long: number, time: number): void {
    const { at } = this;
    if (on && this.left < 0.05) this.n = 0;
    this.left = on ? Math.min(1, this.left + dt * 7) : Math.max(0, this.left - dt * 3.2);
    this.mesh.visible = this.left > 0 && (this.n > 1 || on);
    if (!this.mesh.visible) return void (this.n = 0);
    for (let i = 0; i < this.n; i++) at[i].addScaledVector(drift, dt);
    if (on) {
      // The first point sticks to the bike; a new one is left behind every few centimetres.
      if (this.n < 2 || at[1].distanceTo(head) > long / (POINTS * 0.8)) {
        const last = at[POINTS - 1];
        for (let i = POINTS - 1; i > 0; i--) at[i] = at[i - 1];
        at[0] = last;
        this.n = Math.min(POINTS, this.n + 1);
        if (this.n === 1) this.n = 2, at[1].copy(head);
      }
      at[0].copy(head);
    }
    let gone = 0;
    for (let i = 0; i < POINTS; i++) {
      const k = Math.min(i, this.n - 1);
      if (i > 0 && i < this.n) gone += at[i].distanceTo(at[i - 1]);
      const a = at[Math.max(0, k - 1)];
      const b = at[Math.min(this.n - 1, k + 1)];
      go.subVectors(b, a);
      if (go.lengthSq() < 1e-8) go.set(0, 0, -1);
      go.normalize();
      side.crossVectors(UP, go);
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
      side.normalize();
      over.crossVectors(go, side);
      const along = i < this.n ? gone : long;
      for (let s = 0; s < this.strands; s++) for (let q = 0; q < this.across; q++) {
        const u = q / (this.across - 1);
        this.place(spot, u, along, s, side, over, time);
        const o = (s * POINTS + i) * this.across + q;
        this.pos.setXYZ(o, at[k].x + spot.x, at[k].y + spot.y, at[k].z + spot.z);
        this.info.setXYZ(o, u, Math.min(1, along / long), this.left);
      }
    }
    this.pos.needsUpdate = this.info.needsUpdate = true;
  }
}
const UP = new THREE.Vector3(0, 1, 0);
const go = new THREE.Vector3();
const side = new THREE.Vector3();
const over = new THREE.Vector3();
const spot = new THREE.Vector3();

interface Bit {
  kind: Kind;
  size: number;
  life: number;
  colour: THREE.Color;
  /** The colour it ends in. */
  to?: THREE.Color;
  /** Metres a second out of the back, seen from the bike, and how far off to the sides it may go. */
  push: number;
  wide: number;
  lift?: number;
  gravity?: number;
  drag?: number;
  grow?: number;
  spin?: number;
  tumble?: number;
  glow?: number;
  alpha?: number;
  /** Length of a streak, for every metre a second it flies. */
  streak?: number;
}
/** Where the boost comes out: the place, straight back from there, and how fast the bike goes. */
export interface Nozzle { at: THREE.Vector3; back: THREE.Vector3; v: THREE.Vector3 }

interface Look {
  /** The flame itself: length and width in metres. */
  jet: [long: number, wide: number];
  /** Bits a second, and what they are. */
  rate: number;
  bit(fx: BoostFx): Bit;
  /** The bang when it is lit. */
  bang: number;
  ribbon?: 'rainbow' | 'silk';
  /** Bits come out on a spiral this wide. */
  swirl?: number;
}
const WHITE = new THREE.Color(1, 1, 1);
const PALE = new THREE.Color('#fff2f6');

const LOOKS: Record<string, Look> = {
  flame: {
    jet: [1.35, 0.29], rate: 105, bang: 8,
    bit: (f) => f.rnd() < 0.55
      ? { kind: 'fire', size: 0.13 + f.rnd() * 0.08, life: 0.15 + f.rnd() * 0.2, colour: f.hue(1), push: 5 + f.rnd() * 6, wide: 1.1, lift: 0.7, grow: 0.35, drag: 0.15, streak: 0.034, glow: 0.62 }
      : { kind: 'spark', size: 0.016, life: 0.25 + f.rnd() * 0.3, colour: f.hue(0), push: 8 + f.rnd() * 9, wide: 4, lift: 1.5, gravity: 7, streak: 0.014, glow: 0.5 },
  },
  hearts: {
    jet: [1.55, 0.31], rate: 105, bang: 14,
    bit: (f) => f.rnd() < 0.5
      ? { kind: 'heart', size: 0.06 + f.rnd() * 0.07, life: 0.5 + f.rnd() * 0.5, colour: f.hue(1), push: 4 + f.rnd() * 7, wide: 3.8, lift: 1.6, gravity: -1.8, drag: 0.8, spin: 1.4, grow: 0.35, alpha: 1 }
      : { kind: 'fire', size: 0.13 + f.rnd() * 0.08, life: 0.15 + f.rnd() * 0.2, colour: f.hue(1), push: 5 + f.rnd() * 6, wide: 1.1, lift: 0.7, grow: 0.35, drag: 0.15, streak: 0.034, glow: 0.62 },
  },
  bolts: {
    jet: [1.55, 0.31], rate: 110, bang: 14,
    bit: (f) => f.rnd() < 0.42
      ? { kind: 'bolt', size: 0.13 + f.rnd() * 0.08, life: 0.09 + f.rnd() * 0.12, colour: f.hue(1), push: 6 + f.rnd() * 8, wide: 9, lift: 1, streak: 0.045, glow: 0.45 }
      : f.rnd() < 0.5
        ? { kind: 'star', size: 0.05 + f.rnd() * 0.06, life: 0.25 + f.rnd() * 0.35, colour: f.hue(0), push: 7 + f.rnd() * 7, wide: 4, lift: 1, spin: 5, glow: 0.5 }
        : { kind: 'fire', size: 0.13 + f.rnd() * 0.08, life: 0.15 + f.rnd() * 0.2, colour: f.hue(1), push: 5 + f.rnd() * 6, wide: 1.1, lift: 0.7, grow: 0.35, drag: 0.15, streak: 0.034, glow: 0.62 },
  },
  bubbles: {
    jet: [1.15, 0.25], rate: 85, bang: 22,
    bit: (f) => f.rnd() < 0.72
      ? { kind: 'bubble', size: 0.05 + f.rnd() ** 2 * 0.19, life: 0.6 + f.rnd() * 0.9, colour: WHITE, push: 4 + f.rnd() * 7, wide: 4.4, lift: 1.3, gravity: -2.2, drag: 1.1, tumble: 0.6, grow: 0.5 }
      : { kind: 'star', size: 0.04 + f.rnd() * 0.05, life: 0.25 + f.rnd() * 0.3, colour: f.hue(f.rnd() < 0.5 ? 1 : 2), push: 8 + f.rnd() * 5, wide: 4, lift: 1, spin: 2, glow: 0.3 },
  },
  snow: {
    jet: [1.45, 0.28], rate: 135, bang: 26,
    bit: (f) => f.rnd() < 0.5
      ? { kind: 'flake', size: 0.07 + f.rnd() * 0.11, life: 0.7 + f.rnd() * 0.8, colour: f.rnd() < 0.5 ? f.hue(0) : f.hue(1), push: 4 + f.rnd() * 8, wide: 4.8, lift: 2.2, gravity: 2.4, drag: 1, spin: 2.6 }
      : f.rnd() < 0.5
        ? { kind: 'star', size: 0.04 + f.rnd() * 0.05, life: 0.3 + f.rnd() * 0.4, colour: f.hue(1), push: 9 + f.rnd() * 6, wide: 4, lift: 1.4, gravity: 3, glow: 0.4 }
        : { kind: 'glow', size: 0.22 + f.rnd() * 0.2, life: 0.3 + f.rnd() * 0.3, colour: f.hue(1), push: 9, wide: 2, lift: 0.6, grow: 1.2, alpha: 0.4 },
  },
  party: {
    jet: [1.35, 0.28], rate: 190, bang: 60,
    bit: (f) => f.rnd() < 0.8
      ? { kind: 'paper', size: 0.05 + f.rnd() * 0.055, life: 0.8 + f.rnd() * 0.9, colour: f.hue(), push: 3 + f.rnd() * 9, wide: 6.5, lift: 3.8, gravity: 6, drag: 1, spin: 5, tumble: 9 }
      : f.rnd() < 0.5
        ? { kind: 'star', size: 0.07 + f.rnd() * 0.08, life: 0.3 + f.rnd() * 0.4, colour: f.hue(), push: 9 + f.rnd() * 6, wide: 5, lift: 2.5, spin: 6, glow: 0.4 }
        : { kind: 'spark', size: 0.02, life: 0.3 + f.rnd() * 0.3, colour: f.hue(), push: 9 + f.rnd() * 9, wide: 7, lift: 3, gravity: 7, streak: 0.022, glow: 0.4 },
  },
  gold: {
    jet: [1.75, 0.34], rate: 190, bang: 46,
    bit: (f) => f.rnd() < 0.44
      ? { kind: 'coin', size: 0.07 + f.rnd() * 0.065, life: 0.8 + f.rnd() * 0.7, colour: f.hue(f.rnd() < 0.5 ? 0 : 1), push: 3 + f.rnd() * 8, wide: 5, lift: 4.2, gravity: 9, drag: 0.5, spin: 2, tumble: 10, alpha: 1 }
      : f.rnd() < 0.6
        ? { kind: 'star', size: 0.05 + f.rnd() * 0.1, life: 0.2 + f.rnd() * 0.45, colour: f.hue(0), push: 7 + f.rnd() * 9, wide: 4.6, lift: 1.8, spin: 1.5, glow: 0.45 }
        : { kind: 'spark', size: 0.018, life: 0.3 + f.rnd() * 0.35, colour: f.hue(1), push: 9 + f.rnd() * 10, wide: 5, lift: 2, gravity: 8, streak: 0.018, glow: 0.5 },
  },
  rainbow: {
    jet: [1.7, 0.34], rate: 110, bang: 60, ribbon: 'rainbow',
    bit: (f) => f.rnd() < 0.6
      ? { kind: 'star', size: 0.05 + f.rnd() * 0.12, life: 0.35 + f.rnd() * 0.65, colour: f.hue(), push: 10 + f.rnd() * 9, wide: 4.4, lift: 2, drag: 1.4, spin: 3, glow: 0.5 }
      : f.rnd() < 0.5
        ? { kind: 'glow', size: 0.13 + f.rnd() * 0.12, life: 0.4 + f.rnd() * 0.4, colour: f.hue(), push: 11, wide: 4, lift: 1.6, glow: 0.8, alpha: 0.7 }
        : { kind: 'spark', size: 0.02, life: 0.3 + f.rnd() * 0.3, colour: f.hue(), push: 11 + f.rnd() * 9, wide: 5, lift: 1.5, streak: 0.024, glow: 0.4 },
  },
  petals: {
    jet: [1.55, 0.31], rate: 185, bang: 80, ribbon: 'silk', swirl: 0.42,
    bit: (f) => f.rnd() < 0.62
      ? { kind: 'petal', size: 0.07 + f.rnd() * 0.075, life: 0.9 + f.rnd() * 1.1, colour: f.hue(f.rnd() < 0.62 ? 1 : 0), push: 8 + f.rnd() * 6, wide: 1.6, lift: 0.9, gravity: 1.1, drag: 1.7, spin: 4, tumble: 6, alpha: 1 }
      : f.rnd() < 0.4
        ? { kind: 'blossom', size: 0.085 + f.rnd() * 0.075, life: 0.8 + f.rnd() * 0.8, colour: f.hue(1), push: 8 + f.rnd() * 5, wide: 1.6, lift: 1.1, gravity: 1, drag: 1.7, spin: 3.4, alpha: 1 }
        : f.rnd() < 0.6
          ? { kind: 'star', size: 0.05 + f.rnd() * 0.08, life: 0.3 + f.rnd() * 0.5, colour: PALE, push: 9 + f.rnd() * 6, wide: 2.4, lift: 0.8, spin: 2, glow: 0.45 }
          : { kind: 'glow', size: 0.25 + f.rnd() * 0.2, life: 0.35 + f.rnd() * 0.3, colour: f.hue(1), push: 9, wide: 1.5, glow: 0.6, alpha: 0.38, grow: 0.8 },
  },
};

/** Everything that comes out of a boost. One draw for the bits, one for a ribbon, and nothing is made while riding. */
export class BoostFx {
  readonly group = new THREE.Group();
  private readonly bits: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly ribbons: Record<'rainbow' | 'silk', Ribbon>;
  private readonly d = new Float32Array(MAX * F);
  private readonly out: THREE.InstancedBufferAttribute[];
  private next = 0;
  private live = 0;
  private due = 0;
  private wound = 0;
  private lit = 0; // how far the flame is out
  private colours: THREE.Color[] = [new THREE.Color('#ffd04a'), new THREE.Color('#ff6a2b')];
  private look = LOOKS.flame;
  private readonly time = { value: 0 };
  private readonly flat = { value: 0 };
  private readonly plain = { value: 0 };
  private much = 1;
  private readonly head: Nozzle = { at: new THREE.Vector3(), back: new THREE.Vector3(0, 0, -1), v: new THREE.Vector3() };

  /** `rnd` is only given for pictures, which should come out the same every time. */
  constructor(readonly rnd: () => number = Math.random) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.out = ['aPos', 'aLook', 'aCol', 'aAxis'].map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array((MAX + 4) * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    g.instanceCount = 0;
    this.bits = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...blend, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, forceSinglePass: true, uniforms: { uTime: this.time, uFlat: this.flat, uSolid: solid, uPlain: this.plain, uHot: { value: new THREE.Color() }, uCool: { value: new THREE.Color() } } }));
    this.bits.frustumCulled = false;
    this.bits.renderOrder = 2;
    this.ribbons = {
      // Bent like a real one, seen from behind
      rainbow: new Ribbon(1, 13, this.time, this.flat, (p, u, along, _s, w, up, t) => {
        const a = (u - 0.5) * 2.5;
        const r = 0.52 * Math.min(1, 0.3 + along * 0.75);
        const wave = Math.sin(along * 1.9 - t * 10) * 0.07 * Math.min(1, along * 0.6);
        p.copy(w).multiplyScalar(Math.sin(a) * r).addScaledVector(up, (Math.cos(a) - 0.72) * r + wave);
      }),
      silk: new Ribbon(3, 3, this.time, this.flat, (p, u, along, s, w, up, t) => {
        const a = along * 2.3 - t * 9 + (s * Math.PI * 2) / 3;
        const r = 0.1 + Math.min(0.5, along * 0.22);
        const [q, h] = [Math.cos(a), Math.sin(a)];
        const thick = (u - 0.5) * 0.17;
        // As wide across the spiral as along it, so it shows from everywhere
        p.copy(w).multiplyScalar(q * r - h * thick).addScaledVector(up, h * r + q * thick);
      }),
    };
    this.group.add(this.bits, this.ribbons.rainbow.mesh, this.ribbons.silk.mesh);
  }

  /**
   * How much there is to see, 0..1, from the graphics setting: fewer bits, a smaller bang, a shorter ribbon, and low down a plain
   * flame without its halo, which is also much less work to draw.
   */
  set detail(k: number) {
    this.much = k;
    this.plain.value = k < 0.3 ? 1 : 0;
    this.ribbons.silk.show(k < 0.3 ? 1 : 3);
  }
  /** For pictures on a see-through background: light can't add to nothing. */
  set still(on: boolean) {
    this.flat.value = on ? 1 : 0;
  }
  /** Drawn for the motion blur, solid bits count as part of the bike and stay sharp. */
  set marks(on: boolean) {
    for (const m of [this.bits.material, this.ribbons.rainbow.mesh.material, this.ribbons.silk.mesh.material]) {
      m.blendSrcAlpha = on ? THREE.ZeroFactor : THREE.OneFactor;
      m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    }
  }

  wear(shape: string, colours: THREE.Color[]): void {
    this.look = LOOKS[shape] ?? LOOKS.flame;
    this.colours = colours;
    const [hot, cool] = shape === 'rainbow' ? [WHITE, new THREE.Color('#ff7ad9')] : shape === 'petals' ? [PALE, new THREE.Color('#ff5f9e')] : shape === 'party' ? [new THREE.Color('#fff0a0'), new THREE.Color('#ff4b6a')] : shape === 'gold' ? [colours[0], colours[2]] : shape === 'bubbles' ? [WHITE, new THREE.Color('#7fd4ff')] : shape === 'snow' ? [WHITE, new THREE.Color('#6fb6ff')] : [colours[0], colours[1]];
    const u = this.bits.material.uniforms;
    (u.uHot.value as THREE.Color).copy(hot);
    (u.uCool.value as THREE.Color).copy(cool);
    if (this.look.ribbon) this.ribbons[this.look.ribbon].dye(shape === 'petals' ? [new THREE.Color('#ffd3e4'), new THREE.Color('#ff4f94')] : colours);
    this.clear();
  }
  /** One of its colours, or any of them. */
  hue(i = Math.floor(this.rnd() * this.colours.length)): THREE.Color {
    return this.colours[Math.min(i, this.colours.length - 1)];
  }

  clear(): void {
    this.d.fill(0);
    this.live = this.lit = this.due = 0;
    this.bits.geometry.instanceCount = 0;
    this.ribbons.rainbow.clear();
    this.ribbons.silk.clear();
  }

  dispose(): void {
    for (const m of [this.bits, this.ribbons.rainbow.mesh, this.ribbons.silk.mesh]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }

  private emit(b: Bit, at: THREE.Vector3, vx: number, vy: number, vz: number): void {
    const o = this.next * F;
    this.next = (this.next + 1) % MAX;
    const { d } = this;
    const to = b.to ?? b.colour;
    d.set([at.x, at.y, at.z, vx, vy, vz, b.life, b.life, b.size, b.gravity ?? 0, b.drag ?? 1.6, b.grow ?? 0, K[b.kind], this.rnd() * 6.283, (this.rnd() - 0.5) * 2 * (b.spin ?? 0), this.rnd() * 6.283, (b.tumble ?? 0) * (0.6 + this.rnd() * 0.8), b.glow ?? 0, b.colour.r, b.colour.g, b.colour.b, to.r, to.g, to.b, b.alpha ?? 0.95, b.streak ?? 0], o);
    this.live = 1;
  }
  private throwOut(b: Bit, n: Nozzle, from: number, bang: number): void {
    const r = (k: number): number => (this.rnd() - 0.5) * k;
    at.copy(n.at).addScaledVector(n.back, from);
    let [ox, oy, oz] = [r(b.wide), (b.lift ?? 0) * this.rnd() + r(b.wide * 0.4), r(b.wide)];
    const { swirl } = this.look;
    if (swirl) {
      // On a spiral: out from the middle and round at the same time
      this.wound += 0.41;
      const a = this.wound + (Math.floor(this.rnd() * 3) * Math.PI * 2) / 3;
      across.crossVectors(UP, n.back).normalize();
      top.crossVectors(n.back, across);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      at.addScaledVector(across, c * swirl * 0.55).addScaledVector(top, s * swirl * 0.55);
      const [out, round] = [1.4 + this.rnd() * 1.2, 3.4];
      ox += across.x * (c * out - s * round) + top.x * (s * out + c * round);
      oy += across.y * (c * out - s * round) + top.y * (s * out + c * round);
      oz += across.z * (c * out - s * round) + top.z * (s * out + c * round);
    }
    const push = b.push * (1 - bang * this.rnd() * 0.8);
    const m = 1 + bang * 1.1;
    this.emit(b, at, n.v.x + n.back.x * push + ox * m, n.v.y + n.back.y * push + oy * m, n.v.z + n.back.z * push + oz * m);
  }

  /** Fire from somewhere else on the bike, such as a dragon's mouth. */
  breath(at: THREE.Vector3, vx: number, vy: number, vz: number): void {
    if (this.much < 1 && this.rnd() > this.much) return;
    this.emit({ kind: 'fire', size: 0.13 + this.rnd() * 0.12, life: 0.22 + this.rnd() * 0.2, colour: this.hue(), push: 0, wide: 0, grow: 1.4, gravity: -3, alpha: 1, streak: 0.02, glow: 0.55 }, at, vx, vy, vz);
  }

  /** `n` is where it comes out right now, or null while there is no boost. */
  update(dt: number, n: Nozzle | null): void {
    this.time.value = (this.time.value + dt) % 1000;
    const { head, look, much } = this;
    if (n) {
      head.at.copy(n.at);
      head.back.copy(n.back);
      head.v.copy(n.v);
      if (this.lit === 0) {
        // Lit: a ring of light and a handful of everything at once
        for (const [size, life] of much < 0.5 ? [[0.3, 0.3]] : [[0.34, 0.3], [0.2, 0.42]]) this.emit({ kind: 'ring', size, life, colour: this.hue(1), push: 0, wide: 0, grow: 1.8 + look.bang * 0.03, glow: 0.6, alpha: 0.9 }, head.at, n.v.x * 0.92, n.v.y * 0.92, n.v.z * 0.92);
        for (let i = 0; i < look.bang * much; i++) this.throwOut(look.bit(this), head, 0, 1);
      }
      this.lit = Math.min(1, this.lit + dt * 9);
      this.due += dt * look.rate * much;
      while (this.due >= 1) {
        this.due--;
        this.throwOut(look.bit(this), head, this.rnd() * 0.5, 0);
      }
    } else this.lit = Math.max(0, this.lit - dt * 6);
    if (look.ribbon) {
      // Standing still, the wind has to carry the ribbon off.
      const slow = Math.max(0, 1 - head.v.length() / 9) * 9;
      this.ribbons[look.ribbon].update(dt, n !== null, head.at, drift.copy(head.back).multiplyScalar(slow), (look.ribbon === 'rainbow' ? 4.6 : 4.2) * (0.5 + 0.5 * much), this.time.value);
    }
    if (this.live === 0 && this.lit === 0) return void (this.bits.geometry.instanceCount = 0);
    this.write(dt);
  }

  private write(dt: number): void {
    const { d, head, look, lit } = this;
    const [pos, look4, col, axis] = this.out.map((a) => a.array as Float32Array);
    let n = 0;
    const put = (x: number, y: number, z: number, size: number, kind: number, rot: number, alpha: number, turn: number, r: number, g: number, b: number, glow: number, ax: number, ay: number, az: number, long: number): void => {
      const o = n++ * 4;
      (pos[o] = x), (pos[o + 1] = y), (pos[o + 2] = z), (pos[o + 3] = size);
      (look4[o] = kind), (look4[o + 1] = rot), (look4[o + 2] = alpha), (look4[o + 3] = turn);
      (col[o] = r), (col[o + 1] = g), (col[o + 2] = b), (col[o + 3] = glow);
      (axis[o] = ax), (axis[o + 1] = ay), (axis[o + 2] = az), (axis[o + 3] = long);
    };
    const flame = (): void => {
      const { at: p, back: k } = head;
      const c = this.bits.material.uniforms.uCool.value as THREE.Color;
      const beat = 1 + Math.sin(this.time.value * 61) * 0.06 + Math.sin(this.time.value * 37) * 0.05;
      const [long, wide] = look.jet;
      if (this.much >= 0.3) put(p.x + k.x * 0.15, p.y + k.y * 0.15, p.z + k.z * 0.15, wide * 3.6 * lit, K.glow, 0, 0.62 * lit, 1, c.r, c.g, c.b, 0.75, 0, 0, 0, 0);
      put(p.x, p.y, p.z, wide * (0.6 + 0.4 * lit), K.jet, 1.7, 1, 1, 1, 1, 1, 0.12, k.x, k.y, k.z, long * lit * beat);
    };
    this.live = 0;
    for (let i = 0; i < MAX; i++) {
      const o = i * F;
      if (d[o + 6] <= 0) continue;
      this.live++;
      d[o + 6] -= dt;
      const t = Math.max(0, d[o + 6] / d[o + 7]); // 1 new .. 0 gone
      const slow = Math.max(0, 1 - d[o + 10] * dt);
      d[o + 3] *= slow;
      d[o + 4] = d[o + 4] * (d[o + 9] === 0 ? slow : 1 - (1 - slow) * 0.35) - d[o + 9] * dt;
      d[o + 5] *= slow;
      d[o] += d[o + 3] * dt;
      d[o + 1] += d[o + 4] * dt;
      d[o + 2] += d[o + 5] * dt;
      d[o + 13] += d[o + 14] * dt;
      d[o + 15] += d[o + 16] * dt;
      const kind = d[o + 12];
      const size = d[o + 8] * (1 + d[o + 11] * (1 - t)) * Math.min(1, (1 - t) * 8 + 0.35);
      const shown = d[o + 24] * (kind === K.fire ? 0.35 + 0.65 * t : Math.min(1, t * 3.2));
      const turn = d[o + 16] === 0 && kind !== K.bubble ? 1 : Math.cos(d[o + 15]);
      let long = 0;
      let [ax, ay, az] = [0, 0, 0];
      if (d[o + 25] > 0) {
        // Seen from the bike: that is how long a streak looks from the camera behind it
        const [vx, vy, vz] = [d[o + 3] - head.v.x, d[o + 4] - head.v.y, d[o + 5] - head.v.z];
        const v = Math.max(0.01, Math.hypot(vx, vy, vz));
        (ax = vx / v), (ay = vy / v), (az = vz / v);
        long = Math.min(0.6, v * d[o + 25]);
      }
      const q = 1 - t;
      put(d[o], d[o + 1], d[o + 2], size, kind, d[o + 13], shown, turn, d[o + 18] + (d[o + 21] - d[o + 18]) * q, d[o + 19] + (d[o + 22] - d[o + 19]) * q, d[o + 20] + (d[o + 23] - d[o + 20]) * q, d[o + 17], ax, ay, az, long);
    }
    if (lit > 0) flame();
    this.bits.geometry.instanceCount = n;
    for (const a of this.out) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4);
      a.needsUpdate = true;
    }
  }
}
const at = new THREE.Vector3();
const across = new THREE.Vector3();
const top = new THREE.Vector3();
const drift = new THREE.Vector3();
