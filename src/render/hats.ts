import * as THREE from 'three';
import { edges } from './hologram';
import { Mesher } from './mesher';
import { wind } from './plants';
import { keepSharp, solid } from './post';

/** One hat: a solid part, a part that glows, and a part that spins or flickers. All stand on (0, 0, 0), the crown of the helmet. */
interface Parts { solid: Mesher; glow: Mesher; live: Mesher }
const TAU = Math.PI * 2;

/** A ring of short boxes, for brims, haloes and headbands. */
function ring(m: Mesher, y: number, r: number, thick: number, h: number, sides = 14): void {
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU;
    m.box(Math.sin(a) * r, y, Math.cos(a) * r, (TAU * r * 1.12) / sides, h, thick, a);
  }
}
/** A horn or ear: cones chained along a bending path. */
function horn(m: Mesher, path: number[][], r0: number): void {
  for (let i = 0; i < path.length - 1; i++) {
    const [a, b] = [path[i], path[i + 1]];
    const t = 2 * r0 * (1 - (i + 0.35) / (path.length - 0.6));
    m.beam(a[0], a[1], a[2], b[0], b[1], b[2], t);
  }
}

const HATS: Record<string, (p: Parts) => void> = {
  none: () => {},
  cone: ({ solid: m }) => {
    m.paint('#ff6a2b').box(0, 0.012, 0, 0.36, 0.03, 0.36).cyl(0, 0.02, 0, 0.135, 0.1, 0.12, 10, false);
    m.paint('#fff6e2').cyl(0, 0.14, 0, 0.1, 0.074, 0.09, 10, false);
    m.paint('#ff6a2b').cyl(0, 0.23, 0, 0.074, 0.03, 0.15, 10);
  },
  beanie: ({ solid: m }) => {
    m.paint('#fff6e2').cyl(0, -0.05, 0, 0.158, 0.16, 0.07, 12, false);
    m.paint('#c9473f').cyl(0, 0.02, 0, 0.152, 0.125, 0.09, 12, false).cyl(0, 0.11, 0, 0.125, 0.04, 0.07, 12);
    m.paint('#fff6e2', 0.09).rock(0, 0.215, 0, 0.062, 0.06, 0.062, 0, 3, 0.1);
  },
  straw: ({ solid: m }) => {
    m.paint('#e8c878', 0.08).cyl(0, -0.02, 0, 0.3, 0.28, 0.022, 14).cyl(0, 0, 0, 0.135, 0.115, 0.13, 12);
    m.paint('#b8483a').cyl(0, 0.005, 0, 0.14, 0.136, 0.04, 12, false);
  },
  party: ({ solid: m }) => {
    const c = ['#ff4f81', '#ffd24a', '#22b8d8', '#ff4f81', '#ffd24a'];
    c.forEach((k, i) => m.paint(k).cyl(0, -0.02 + i * 0.07, 0, 0.125 * (1 - i / 5), 0.125 * (1 - (i + 1) / 5), 0.07, 10, false));
    m.paint('#fff6e2', 0.1).rock(0, 0.34, 0, 0.045, 0.045, 0.045, 0, 5, 0.1);
  },
  chef: ({ solid: m }) => {
    m.paint('#ffffff', 0.03).cyl(0, -0.03, 0, 0.13, 0.135, 0.14, 12, false);
    for (let i = 0; i < 6; i++) m.rock(Math.sin((i / 6) * TAU) * 0.095, 0.17, Math.cos((i / 6) * TAU) * 0.095, 0.095, 0.095, 0.095, i, i + 1, 0.1);
    m.rock(0, 0.22, 0, 0.12, 0.09, 0.12, 0, 9, 0.1);
  },
  mohawk: ({ solid: m }) => {
    for (let i = 0; i < 8; i++) {
      const a = -0.95 + i * 0.3;
      const h = 0.15 + Math.sin((i / 7) * Math.PI) * 0.09;
      m.paint(i % 2 ? '#ff3f8f' : '#ff66a8').box(0, Math.cos(a) * (0.09 + h / 2) - 0.09, -Math.sin(a) * (0.14 + h / 2), 0.05, h, 0.075, 0, -a);
    }
  },
  prop: ({ solid: m, live }) => {
    const c = ['#e5383f', '#ffc224', '#3a6fe0', '#5fae3e'];
    for (let i = 0; i < 12; i++) {
      const [a, b] = [(i / 12) * TAU, ((i + 1) / 12) * TAU];
      m.paint(c[Math.floor(i / 3)]);
      const p = (t: number, r: number, y: number): number[] => [Math.sin(t) * r, y, Math.cos(t) * r];
      m.quad(p(a, 0.155, -0.03), p(b, 0.155, -0.03), p(b, 0.12, 0.05), p(a, 0.12, 0.05));
      const [u, v] = [p(a, 0.12, 0.05), p(b, 0.12, 0.05)];
      m.tri(u[0], u[1], u[2], v[0], v[1], v[2], 0, 0.085, 0);
    }
    m.paint('#ffc224').box(0, -0.025, 0.2, 0.2, 0.018, 0.13);
    m.paint('#2c2433').cyl(0, 0.08, 0, 0.012, 0.012, 0.08, 6);
    live.paint('#e5383f').box(0.105, 0.165, 0, 0.2, 0.012, 0.055, 0, 0.35).paint('#ffc224').box(-0.105, 0.165, 0, 0.2, 0.012, 0.055, 0, -0.35).paint('#2c2433').cyl(0, 0.15, 0, 0.022, 0.018, 0.03, 6);
  },
  viking: ({ solid: m }) => {
    m.paint('#8d8794').cyl(0, -0.05, 0, 0.165, 0.16, 0.055, 12, false);
    m.paint('#b9b4bf').cyl(0, 0, 0, 0.155, 0.11, 0.07, 12, false).cyl(0, 0.07, 0, 0.11, 0.02, 0.04, 12);
    for (const s of [1, -1]) {
      m.paint('#c98a3a').cyl(s * 0.165, -0.045, 0, 0.045, 0.045, 0.07, 8);
      m.paint('#f7ead0');
      horn(m, [[s * 0.15, 0, 0], [s * 0.25, 0.02, 0], [s * 0.32, 0.09, 0], [s * 0.345, 0.18, 0], [s * 0.33, 0.27, 0]], 0.045);
    }
  },
  shark: ({ solid: m }) => {
    m.paint('#5f8bab');
    const side = [[0.17, -0.03], [0.09, 0.13], [-0.13, 0.27], [-0.1, 0.1], [-0.16, -0.06]];
    const T = 0.045;
    for (const s of [1, -1]) for (let i = 1; i < side.length - 1; i++) {
      const [a, b, c] = s > 0 ? [side[0], side[i + 1], side[i]] : [side[0], side[i], side[i + 1]];
      m.tri(s * T, a[1], a[0], s * T * (b === side[2] ? 0.3 : 1), b[1], b[0], s * T * (c === side[2] ? 0.3 : 1), c[1], c[0]);
    }
    for (let i = 0; i < side.length; i++) {
      const [a, b] = [side[i], side[(i + 1) % side.length]];
      const ta = T * (i === 2 ? 0.3 : 1);
      const tb = T * ((i + 1) % side.length === 2 ? 0.3 : 1);
      m.quad([ta, a[1], a[0]], [-ta, a[1], a[0]], [-tb, b[1], b[0]], [tb, b[1], b[0]]);
      m.quad([-ta, a[1], a[0]], [ta, a[1], a[0]], [tb, b[1], b[0]], [-tb, b[1], b[0]]);
    }
  },
  top: ({ solid: m }) => {
    m.paint('#2c2433', 0.1).cyl(0, -0.02, 0, 0.235, 0.235, 0.022, 14).cyl(0, 0, 0, 0.13, 0.15, 0.3, 14);
    m.paint('#c93a4a').cyl(0, 0.004, 0, 0.137, 0.14, 0.055, 14, false);
  },
  bunny: ({ solid: m }) => {
    m.paint('#ffffff', 0.03).cyl(0, -0.05, 0, 0.158, 0.155, 0.04, 12, false);
    for (const s of [1, -1]) {
      m.paint('#ffffff', 0.03).box(s * 0.08, 0.17, -0.02, 0.085, 0.34, 0.045, 0, -0.1, -s * 0.16).box(s * 0.11, 0.35, -0.04, 0.055, 0.07, 0.04, 0, -0.1, -s * 0.16);
      m.paint('#ff9dbd').box(s * 0.081, 0.17, 0.004, 0.045, 0.26, 0.02, 0, -0.1, -s * 0.16);
    }
  },
  crown: ({ solid: m, glow }) => {
    m.paint('#ffbe2e', 0.12).cyl(0, -0.03, 0, 0.148, 0.156, 0.085, 10, false).cyl(0, -0.03, 0, 0.152, 0.152, 0.02, 10);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const [s, c] = [Math.sin(a), Math.cos(a)];
      m.paint('#ffcf55', 0.1).cyl(s * 0.142, 0.05, c * 0.142, 0.042, 0, 0.13, 4, false, a);
      glow.paint(['#ff4b6a', '#38c8ff', '#4fe08a', '#ff8fe0', '#b98aff'][i]).rock(s * 0.142, 0.185, c * 0.142, 0.022, 0.022, 0.022, 0, i, 0.1);
      glow.box(s * 0.153, 0.01, c * 0.153, 0.036, 0.036, 0.016, a);
    }
  },
  unicorn: ({ solid: m }) => {
    const c = ['#ffc23a', '#ff8fc7', '#ffe08a'];
    for (let i = 0; i < 7; i++) m.paint(c[i % 3]).cyl(0, 0.0 + i * 0.058, 0.09 + i * 0.024, 0.05 * (1 - i / 7.4), 0.05 * (1 - (i + 1) / 7.4) + 0.004, 0.062, 7, true, i * 0.4);
    const mane = ['#ff7ab8', '#b98aff', '#6fd6ff', '#ff7ab8', '#b98aff'];
    mane.forEach((k, i) => m.paint(k).rock(0, 0.045 - i * i * 0.017, -0.03 - i * 0.045, 0.045, 0.06, 0.05, i, i + 2, 0.3));
  },
  wizard: ({ solid: m, glow }) => {
    m.paint('#4a35a8', 0.09).cyl(0, -0.02, 0, 0.27, 0.25, 0.022, 12).cyl(0, 0, 0, 0.14, 0.095, 0.15, 10, false).cyl(0, 0.15, -0.012, 0.095, 0.055, 0.13, 10).cyl(0, 0.27, -0.035, 0.052, 0, 0.14, 8);
    m.paint('#ffc23a').cyl(0, 0.002, 0, 0.147, 0.142, 0.035, 10, false);
    for (const [a, y, r] of [[0.3, 0.09, 0.118], [1.6, 0.12, 0.108], [2.9, 0.08, 0.121], [4.1, 0.13, 0.105], [5.3, 0.08, 0.121], [0.9, 0.21, 0.08], [3.6, 0.22, 0.078]]) glow.paint('#ffe27a').box(Math.sin(a) * r, y, Math.cos(a) * r, 0.03, 0.03, 0.014, a, 0, 0.78);
  },
  halo: ({ live }) => {
    live.paint('#ffe25e', 0.04);
    ring(live, 0.19, 0.16, 0.034, 0.03, 16);
  },
  flame: ({ live }) => {
    const tongues = [[0, -0.04, 0.16, 0.42], [0.075, -0.05, 0.11, 0.3], [-0.075, -0.05, 0.11, 0.32], [0, -0.05, 0.11, 0.27, 0.09], [0, -0.05, 0.12, 0.34, -0.09]];
    for (const [x, y, r, h, z = 0] of tongues) live.paint('#ff5a1c', 0.12).cyl(x, y + h * 0.28, z, r, 0, h * 0.72, 7, false, x * 9).cyl(x, y, z, r * 0.7, r, h * 0.28, 7, false, x * 9);
    for (const [x, y, r, h, z = 0] of tongues) live.paint('#ffd23f', 0.05).cyl(x * 1.35, y, z * 1.35 + (z ? 0 : 0.035), r * 0.85, 0, h * 0.62, 6, false, 1);
  },
  // Crystals growing out of a band, the tallest in front, with loose ones going round above them
  prism: ({ solid: m, live }) => {
    m.paint('#ffffff', 0).cyl(0, -0.035, 0, 0.15, 0.158, 0.05, 12, false);
    const shard = (to: Mesher, x: number, y: number, z: number, r: number, h: number, lean: number, away: number): void => {
      // Six sides, wider half way up, a sharp point at the top
      const at = (a: number, w: number, up: number): number[] => {
        const [px, pz] = [Math.sin(a) * w, Math.cos(a) * w];
        const out = up * lean;
        return [x + px + Math.sin(away) * out, y + up, z + pz + Math.cos(away) * out];
      };
      for (let i = 0; i < 6; i++) {
        const [a, b] = [(i / 6) * TAU, ((i + 1) / 6) * TAU];
        to.quad(at(a, r * 0.72, 0), at(b, r * 0.72, 0), at(b, r, h * 0.62), at(a, r, h * 0.62));
        const [p, q, t, s] = [at(a, r, h * 0.62), at(b, r, h * 0.62), at(0, 0, h), at(0, 0, 0)];
        to.tri(p[0], p[1], p[2], q[0], q[1], q[2], t[0], t[1], t[2]);
        const [u, v] = [at(b, r * 0.72, 0), at(a, r * 0.72, 0)];
        to.tri(u[0], u[1], u[2], v[0], v[1], v[2], s[0], s[1] - r * 0.4, s[2]);
      }
    };
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      const front = Math.cos(a) * 0.5 + 0.5;
      shard(m, Math.sin(a) * 0.137, -0.01, Math.cos(a) * 0.137, i % 2 ? 0.026 : 0.034, (i % 2 ? 0.1 : 0.15) + front * front * 0.13, 0.22, a);
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.3;
      shard(live, Math.sin(a) * 0.21, 0.24 + (i % 2) * 0.05, Math.cos(a) * 0.21, 0.02, 0.085, 0, a);
    }
  },
};
export const HAT_SHAPES = Object.keys(HATS);

const lit = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const bright = new THREE.MeshBasicMaterial({ vertexColors: true });
/** The same rainbow glass as the prism paint. */
const crystal = new THREE.MeshLambertMaterial({ flatShading: true });
crystal.onBeforeCompile = (shader) => {
  Object.assign(shader.uniforms, { uSolid: solid, uTime: wind });
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uSolid, uTime;\nvarying vec3 vAt;')
    .replace('#include <color_fragment>', `
      vec3 n = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      float h = abs(dot(n, normalize(vViewPosition))) * 0.9 + vAt.z * 1.1 + vAt.y * 1.6 + uTime * 0.12;
      vec3 k = 0.55 + 0.45 * cos(6.2832 * (h + vec3(0.0, 0.33, 0.67)));
      // Bright at the points
      float tip = smoothstep(0.08, 0.3, vAt.y);
      totalEmissiveRadiance += k * (0.24 + tip * 0.3) + tip * 0.08;
      diffuseColor.rgb = mix(k, vec3(0.81, 0.78, 1.0), 0.18);`)
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = uSolid;');
};
crystal.customProgramCacheKey = () => 'crystal';
keepSharp(lit);
keepSharp(bright);

/** What is on top of the helmet. Hangs from the head bone, so it leans with the rider. */
export class Hat {
  private readonly group = new THREE.Group();
  private live: THREE.Mesh | null = null;
  private shape = '';

  /** How far it stands up from the helmet, in metres. */
  top = 0;

  /** `rest` is where the head bone sits before anybody moves. `as` turns the materials into those of a hologram. */
  constructor(head: THREE.Object3D, rest: readonly number[], private readonly as?: (m: THREE.Material) => THREE.Material) {
    this.group.position.set(0 - rest[0], 2.02 - rest[1], 0.045 - rest[2]);
    this.group.rotation.x = -0.06;
    head.add(this.group);
  }

  wear(shape: string): void {
    if (shape === this.shape) return;
    this.shape = shape;
    for (const c of [...this.group.children] as THREE.Mesh[]) {
      c.geometry.dispose();
      c.removeFromParent();
    }
    this.live = null;
    this.top = 0;
    const parts: Parts = { solid: new Mesher(), glow: new Mesher(), live: new Mesher() };
    (HATS[shape] ?? HATS.none)(parts);
    const put = (m: Mesher, mat: THREE.Material): THREE.Mesh | null => {
      if (m.empty) return null;
      const g = new THREE.Mesh(m.geometry(), this.as?.(mat) ?? mat);
      if (this.as) {
        edges(g.geometry);
        g.renderOrder = 5;
      }
      g.geometry.computeBoundingBox();
      this.top = Math.max(this.top, g.geometry.boundingBox!.max.y);
      g.castShadow = !this.as;
      g.frustumCulled = false;
      this.group.add(g);
      return g;
    };
    put(parts.solid, shape === 'prism' ? crystal : lit);
    put(parts.glow, bright);
    this.live = put(parts.live, shape === 'prism' ? crystal : shape === 'prop' ? lit : bright);
  }

  /** `speed` is metres a second: propellers like speed. */
  update(time: number, dt: number, speed: number): void {
    const l = this.live;
    if (!l) return;
    if (this.shape === 'prop') l.rotation.y += dt * (2 + Math.abs(speed) * 1.2);
    else if (this.shape === 'prism') {
      l.rotation.y += dt * (0.9 + Math.abs(speed) * 0.05);
      l.position.y = Math.sin(time * 1.7) * 0.016;
    } else if (this.shape === 'halo') l.position.y = Math.sin(time * 2) * 0.012;
    else {
      l.scale.set(1 + Math.sin(time * 17) * 0.05, 1 + Math.sin(time * 13) * 0.11 + Math.sin(time * 29) * 0.05, 1 + Math.sin(time * 19 + 1) * 0.05);
      l.rotation.x = -Math.min(0.5, Math.abs(speed) * 0.014);
    }
  }
}
/** Every material a hat can have. */
export const HAT_LOOKS: readonly THREE.Material[] = [lit, bright, crystal];
