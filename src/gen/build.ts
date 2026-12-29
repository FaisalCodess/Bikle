import { noise2 } from '../sim/rng';
import { LOOKS } from './looks';
import { CELL, CELLS, HALF, SEA, type MapData } from './map';

/** One square of ground at three levels of detail: positions and normals, ready for the graphics card. */
export interface Chunk { x: number; z: number; y0: number; y1: number; levels: { pos: Float32Array; nor: Int8Array }[] }
export interface Built {
  chunks: Chunk[];
  /** The land over the caves, three corners after three. */
  roof: { pos: Float32Array; nor: Int8Array };
  preview: Uint8ClampedArray;
  /** Ground height near sea level, for drawing shallows and foam. */
  depth: Uint8Array;
  /** Four things per grid point: distance to the road's edge, wet sand, paving, and how hollow the ground is. */
  paint: Uint8Array;
}

export const CHUNK = 52;
export const LOD_STEPS = [1, 2, 4];
/** Width of the map picture in lists. The one for the map being ridden is twice that. */
export const PREVIEW = 384;
const ROW = CELLS + 1;

/** Triangles for one chunk. Every chunk of the same detail shares them. */
export function chunkIndex(step: number): Uint16Array {
  const n = CHUNK / step;
  const row = n + 1;
  const out: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * row + i;
    out.push(a, a + row, a + 1, a + row + 1, a + 1, a + row);
  }
  // A skirt hangs from the rim, so no light shows between neighbours of different detail.
  const rim = rimOf(n);
  for (let k = 0; k < rim.length; k++) {
    const a = rim[k];
    const b = rim[(k + 1) % rim.length];
    const c = row * row + k;
    const d = row * row + ((k + 1) % rim.length);
    out.push(a, b, c, b, d, c);
  }
  return Uint16Array.from(out);
}
function rimOf(n: number): number[] {
  const row = n + 1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(i);
  for (let j = 0; j < n; j++) out.push(j * row + n);
  for (let i = n; i > 0; i--) out.push(n * row + i);
  for (let j = n; j > 0; j--) out.push(j * row);
  return out;
}

export function build(map: MapData): Built {
  const { heights } = map;
  const key = (i: number, j: number): number => (j < 0 ? 0 : j > CELLS ? CELLS : j) * ROW + (i < 0 ? 0 : i > CELLS ? CELLS : i);
  const roof = map.roof!;
  /** The land with its caves closed, and as it is. Where the two meet they are lit alike, so no seam shows. */
  const hill = Float32Array.from(heights, (y, k) => Math.max(y, roof.top[k]));
  const slope = (a: Float32Array, i: number, j: number): [number, number] => [(a[key(i - 1, j)] - a[key(i + 1, j)]) / (2 * CELL), (a[key(i, j - 1)] - a[key(i, j + 1)]) / (2 * CELL)];
  const chunks: Chunk[] = [];
  for (let cz = 0; cz < CELLS; cz += CHUNK) {
    for (let cx = 0; cx < CELLS; cx += CHUNK) {
      let y0 = 1e9;
      let y1 = -1e9;
      const levels = LOD_STEPS.map((step) => {
        const n = CHUNK / step;
        const row = n + 1;
        const rim = rimOf(n);
        const pos = new Float32Array((row * row + rim.length) * 3);
        const nor = new Int8Array((row * row + rim.length) * 4);
        for (let j = 0; j < row; j++) {
          for (let i = 0; i < row; i++) {
            const gx = cx + i * step;
            const gz = cz + j * step;
            // From afar every cave is closed: ground this coarse can't show a road cut into a hill.
            const land = step === 1 ? heights : hill;
            const y = land[gz * ROW + gx];
            const o = j * row + i;
            pos[o * 3] = gx * CELL - HALF;
            pos[o * 3 + 1] = y;
            pos[o * 3 + 2] = gz * CELL - HALF;
            const [nx, nz] = slope(roof.top[gz * ROW + gx] > y - 0.05 && roof.top[gz * ROW + gx] < y + 0.05 ? hill : land, gx, gz);
            const l = 127 / Math.sqrt(nx * nx + nz * nz + 1);
            nor[o * 4] = nx * l;
            nor[o * 4 + 1] = l;
            nor[o * 4 + 2] = nz * l;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
        rim.forEach((a, k) => {
          const o = row * row + k;
          pos.set([pos[a * 3], pos[a * 3 + 1] - step * 2.5, pos[a * 3 + 2]], o * 3);
          nor.set([nor[a * 4], nor[a * 4 + 1], nor[a * 4 + 2], 0], o * 4);
        });
        return { pos, nor };
      });
      chunks.push({ x: (cx + CHUNK / 2) * CELL - HALF, z: (cz + CHUNK / 2) * CELL - HALF, y0, y1, levels });
    }
  }

  const depth = new Uint8Array(ROW * ROW);
  const paint = new Uint8Array(ROW * ROW * 4);
  // Height of the ground around each point, by summed areas, to tell hollows from humps.
  const sum = new Float64Array((ROW + 1) * (ROW + 1));
  for (let j = 0; j < ROW; j++) for (let i = 0, run = 0; i < ROW; i++) {
    run += hill[j * ROW + i];
    sum[(j + 1) * (ROW + 1) + i + 1] = sum[j * (ROW + 1) + i + 1] + run;
  }
  const level = new Float32Array(ROW * ROW).fill(SEA);
  for (const p of map.ponds) for (let j = 0; j < ROW; j++) for (let i = 0; i < ROW; i++) if ((i * CELL - HALF - p.x) ** 2 + (j * CELL - HALF - p.z) ** 2 < p.r * p.r) level[j * ROW + i] = p.level;
  for (let j = 0; j < ROW; j++) {
    for (let i = 0; i < ROW; i++) {
      const k = j * ROW + i;
      const y = heights[k];
      depth[k] = Math.max(0, Math.min(255, (y + 6) * 32));
      const i0 = Math.max(0, i - 2);
      const j0 = Math.max(0, j - 2);
      const i1 = Math.min(ROW, i + 3);
      const j1 = Math.min(ROW, j + 3);
      const mean = (sum[j1 * (ROW + 1) + i1] - sum[j0 * (ROW + 1) + i1] - sum[j1 * (ROW + 1) + i0] + sum[j0 * (ROW + 1) + i0]) / ((i1 - i0) * (j1 - j0));
      paint[k * 4] = Math.max(0, Math.min(255, (map.edge[k] + 8) * 16));
      paint[k * 4 + 1] = Math.max(0, Math.min(255, (1 - (y - level[k]) / 2.4) * 255));
      paint[k * 4 + 2] = map.paved[k] * 255;
      paint[k * 4 + 3] = Math.max(0, Math.min(255, 128 + (y - mean) * 42));
    }
  }
  // Roofs, cut off straight at the mouths
  const pos: number[] = [];
  const nor: number[] = [];
  type Corner = [number, number, number, number, number];
  const corner = (i: number, j: number): Corner => [i * CELL - HALF, hill[j * ROW + i], j * CELL - HALF, ...slope(hill, i, j)];
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const id = roof.cell[j * CELLS + i];
    if (!id) continue;
    const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i, j + 1), corner(i + 1, j + 1)];
    for (const tri of [[a, c, b], [d, b, c]]) {
      let shape = tri;
      for (const m of [(id - 1) * 8, (id - 1) * 8 + 4]) {
        const [x, z, dx, dz] = roof.mouths.subarray(m, m + 4);
        const side = (p: Corner): number => (p[0] - x) * dx + (p[2] - z) * dz;
        const kept: Corner[] = [];
        shape.forEach((p, k) => {
          const q = shape[(k + 1) % shape.length];
          const [u, v] = [side(p), side(q)];
          if (u >= 0) kept.push(p);
          if (u >= 0 !== v >= 0) kept.push(p.map((w, e) => w + (q[e] - w) * (u / (u - v))) as Corner);
        });
        shape = kept;
      }
      for (let k = 1; k + 1 < shape.length; k++) for (const p of [shape[0], shape[k], shape[k + 1]]) {
        const l = 127 / Math.sqrt(p[3] * p[3] + p[4] * p[4] + 1);
        pos.push(p[0], p[1], p[2]);
        nor.push(p[3] * l, l, p[4] * l, 0);
      }
    }
  }
  return { chunks, roof: { pos: Float32Array.from(pos), nor: Int8Array.from(nor) }, preview: paintMap(map, PREVIEW * 2), depth, paint };
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** The little map: seen from above with the goal at the top, the way you ride it. */
const PALE = [1, 0.93, 0.78];

export function paintMap(map: MapData, size = PREVIEW): Uint8ClampedArray {
  const look = LOOKS[map.theme];
  const { edge, roof: caves } = map;
  // From above a cave is a hill like any other, and the road goes under it.
  const heights = Float32Array.from(map.heights, (y, k) => Math.max(y, caves!.top[k]));
  const out = new Uint8ClampedArray(size * size * 4);
  const grass = look.grass.map(rgb);
  const [dirt, rock, sand, deep, shallow, foam] = [look.dirt[2], look.rock[1], look.sand[0], look.water, look.shallow, look.foam].map(rgb);
  const leaves = look.leaves.map(rgb);
  const roof = rgb(look.homes.roof[0]);
  const wood = rgb('#c98a55');
  const stone = rgb(look.homes.stone);
  const k = size / (HALF * 2);
  const m = PREVIEW / (HALF * 2); // marks are sized for the small picture
  const u = (x: number): number => (HALF - x) * k; // mirrored: the camera looks along +Z with +X on its left
  const read = (a: Float32Array, gx: number, gz: number): number => {
    const i = Math.min(CELLS - 1, Math.floor(gx));
    const j = Math.min(CELLS - 1, Math.floor(gz));
    const fx = gx - i;
    const fz = gz - j;
    const q = j * ROW + i;
    return (a[q] * (1 - fx) + a[q + 1] * fx) * (1 - fz) + (a[q + ROW] * (1 - fx) + a[q + ROW + 1] * fx) * fz;
  };
  const c = [0, 0, 0];
  for (let v = 0; v < size; v++) {
    for (let w = 0; w < size; w++) {
      const gx = ((size - w - 0.5) / size) * CELLS;
      const gz = ((size - v - 0.5) / size) * CELLS;
      const h = read(heights, gx, gz);
      const x = gx * CELL - HALF;
      const z = gz * CELL - HALF;
      let level = 0;
      for (const p of map.ponds) if ((x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r) level = p.level;
      if (h < level) {
        const t = Math.min(1, (level - h) / 3.2);
        const edgeFoam = level - h < 0.35 ? 0.75 : 0;
        for (let q = 0; q < 3; q++) c[q] = (shallow[q] + (deep[q] - shallow[q]) * t) * (1 - edgeFoam) + foam[q] * edgeFoam;
      } else {
        // Lit from the top left, where maps are always lit from.
        const sx = read(heights, Math.min(CELLS, gx + 1), gz) - read(heights, Math.max(0, gx - 1), gz);
        const sz = read(heights, gx, Math.min(CELLS, gz + 1)) - read(heights, gx, Math.max(0, gz - 1));
        const steep = Math.sqrt(sx * sx + sz * sz) / (2 * CELL);
        const m = Math.max(0, Math.min(0.999, noise2(gx / 11, gz / 11, 5) * 0.75 + (h - 5) * 0.008)) * (grass.length - 1);
        const g0 = grass[Math.floor(m)];
        const g1 = grass[Math.floor(m) + 1];
        const cliff = Math.max(0, Math.min(1, (steep - 0.62) / 0.3));
        const shore = Math.max(0, Math.min(1, (level + 1.6 - h) / 0.8));
        // The road is drawn a little wide and pale with a dark rim, so it reads at the size of a stamp.
        const e = caves!.cell[Math.min(CELLS - 1, Math.floor(gz)) * CELLS + Math.min(CELLS - 1, Math.floor(gx))] ? 99 : read(edge, gx, gz);
        const road = Math.max(0, Math.min(1, 0.5 - (e - 1.4) / 2.2));
        const rim = Math.max(0, Math.min(1, 0.5 - (e - 4) / 2.2)) * 0.38;
        const light = Math.max(0.5, Math.min(1.45, 1 - (sx * 0.075 + sz * 0.055) + (h - 14) * 0.006));
        for (let q = 0; q < 3; q++) {
          let y = g0[q] + (g1[q] - g0[q]) * (m % 1);
          y += (sand[q] - y) * shore;
          y += (rock[q] - y) * cliff;
          y *= 1 - rim;
          y += (dirt[q] * 0.45 + PALE[q] * 0.55 - y) * road;
          c[q] = y * (light + (1 - light) * road * 0.6);
        }
      }
      const o = (v * size + w) * 4;
      for (let q = 0; q < 3; q++) out[o + q] = c[q] * 255;
      out[o + 3] = 255;
    }
  }
  const dot = (x: number, z: number, r: number, colour: readonly number[], fade = 1): void => {
    const px = u(x);
    const pz = u(z);
    r *= size / PREVIEW;
    for (let b = Math.floor(pz - r); b <= pz + r; b++) for (let a = Math.floor(px - r); a <= px + r; a++) {
      const d = Math.sqrt((a + 0.5 - px) ** 2 + (b + 0.5 - pz) ** 2);
      const t = Math.max(0, Math.min(1, r - d + 0.5)) * fade;
      if (t <= 0 || a < 0 || b < 0 || a >= size || b >= size) continue;
      const o = (b * size + a) * 4;
      for (let q = 0; q < 3; q++) out[o + q] += (colour[q] * 255 - out[o + q]) * t;
    }
  };
  for (const t of map.trees) if (t.kind !== 9) dot(t.x - 1.5, t.z - 1.5, 1.5, [0.1, 0.09, 0.12], 0.3);
  map.trees.forEach((t, i) => t.kind !== 9 && dot(t.x, t.z, 0.9 + t.scale * 0.45, leaves[i % 3]));
  for (const o of map.obstacles) {
    if (o.look === 'bridge') for (let f = -1; f <= 1; f++) dot(o.x + Math.sin(o.yaw) * f * 1.5, o.z + Math.cos(o.yaw) * f * 1.5, o.hx * m, wood, 0.8);
    else if (o.look === 'ramp') dot(o.x, o.z, 2.6, wood);
    else if (o.kind === 'rock' && o.hx > 3.5) dot(o.x, o.z, o.hx * m, rock);
  }
  // Tunnels, trunks and ruins that make a shortcut are left out: they are for you to find.
  for (const p of map.props) {
    if (p.kind === 'skyisle' || p.kind === 'galleon' || p.kind === 'rig' || p.kind === 'hall' || p.kind === 'barn') {
      const [s, c] = [Math.sin(p.yaw), Math.cos(p.yaw)];
      const colour = p.kind === 'skyisle' ? grass[1] : p.kind === 'rig' ? rock : p.kind === 'galleon' ? wood : roof;
      for (let f = -p.d / 2 + p.w / 3; f <= p.d / 2 - p.w / 3; f += 2) dot(p.x + s * f, p.z + c * f, (p.w / 2) * m, colour);
    } else if (p.kind === 'house' || p.kind === 'hut' || p.kind === 'tower' || p.kind === 'windmill') {
      dot(p.x - 2.5, p.z - 2.5, 2.4, [0.1, 0.09, 0.12], 0.4);
      dot(p.x, p.z, 2.3, roof);
    } else if (p.kind === 'pyramid' || p.kind === 'temple' || p.kind === 'bigtree') dot(p.x, p.z, p.w * 0.45 * m + 1.5, p.kind === 'bigtree' ? leaves[0] : roof);
    else if (p.kind === 'aqueduct' || p.kind === 'rampart') {
      // A wall is a thin unbroken line with a shadow
      const across = p.kind === 'rampart';
      const [s, c, from, long] = across ? [Math.cos(p.yaw), -Math.sin(p.yaw), -p.w / 2, p.w] : [Math.sin(p.yaw), Math.cos(p.yaw), 0, p.d];
      for (const [off, colour, r, fade] of [[-1.6, [0.1, 0.09, 0.12], 0.8, 0.12], [0, stone, 0.75, 0.5]] as const) for (let f = 0; f <= long; f += 1) dot(p.x + s * (from + f) + off, p.z + c * (from + f) + off, r, colour, fade);
    }
  }
  return out;
}
