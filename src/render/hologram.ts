import * as THREE from 'three';

const kept = new Map<string, THREE.BufferAttribute>();
/**
 * Adds the distance to every real edge of a flat-shaded shape, for the lines of the hologram. Edges between nearly flat
 * neighbours don't count. A shape that comes back often has a `name` and is only worked out once.
 */
export function edges(g: THREE.BufferGeometry, name = ''): void {
  const have = kept.get(name);
  if (have) return void g.setAttribute('edge', have);
  const pos = g.getAttribute('position');
  const tris = pos.count / 3;
  const key = (i: number): string => `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const normals: THREE.Vector3[] = [];
  const owners = new Map<string, number[]>();
  const names: string[] = [];
  for (let t = 0; t < tris; t++) {
    a.fromBufferAttribute(pos, t * 3);
    b.fromBufferAttribute(pos, t * 3 + 1).sub(a);
    c.fromBufferAttribute(pos, t * 3 + 2).sub(a);
    normals.push(b.clone().cross(c).normalize());
    const k = [0, 1, 2].map((i) => key(t * 3 + i));
    for (let e = 0; e < 3; e++) {
      const edge = [k[e], k[(e + 1) % 3]].sort().join('|');
      names.push(edge);
      const l = owners.get(edge);
      if (l) l.push(t);
      else owners.set(edge, [t]);
    }
  }
  const edge = new Float32Array(tris * 9);
  for (let t = 0; t < tris; t++) {
    for (let e = 0; e < 3; e++) {
      const l = owners.get(names[t * 3 + e])!;
      const hard = l.length !== 2 || normals[l[0]].dot(normals[l[1]]) < 0.93;
      const across = (e + 2) % 3; // the corner facing this edge
      for (let v = 0; v < 3; v++) edge[(t * 3 + v) * 3 + e] = (v === across ? 1 : 0) + (hard ? 0 : 9);
    }
  }
  const lines = new THREE.BufferAttribute(edge, 3);
  if (name) kept.set(name, lines);
  g.setAttribute('edge', lines);
}

const made = new Set<THREE.Material>();
let marked = true;
/**
 * A hologram moves along with you, so like your bike it wipes the alpha channel to stay out of the motion blur. Without motion
 * blur the picture goes straight to the page, and wiped spots would let the page shine through.
 */
export function markHolograms(on: boolean): void {
  if (on === marked) return;
  marked = on;
  for (const m of made) m.blendDstAlpha = on ? THREE.ZeroFactor : THREE.OneFactor;
}

/**
 * The same material as a hologram: its own colours and patterns, see-through and in blue light, with bright lines along the edges
 * if the shape has them. `seen` is how much of it can be seen, 0..1.
 */
export function hologram<M extends THREE.Material>(from: M, seen: { value: number }, lines = true): M {
  const mat = from.clone();
  made.add(mat);
  // It is drawn a hair nearer than it is: a ghost right inside you shows as a glow over the bike instead of flickering.
  mat.setValues({ transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: marked ? THREE.ZeroFactor : THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  Object.assign(mat, { fog: false });
  mat.onBeforeCompile = (shader, renderer) => {
    from.onBeforeCompile(shader, renderer);
    shader.uniforms.uSeen = seen;
    if (lines) shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 edge;\nvarying vec3 vEdge;').replace('#include <project_vertex>', '#include <project_vertex>\nvEdge = edge;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSeen;${lines ? '\nvarying vec3 vEdge;' : ''}`)
      .replace('#include <opaque_fragment>', `
        float ink = 0.0;
        ${lines ? `{
          vec3 w = fwidth(vEdge);
          vec3 l = smoothstep(w * 1.5, w * 0.5, vEdge);
          // Far away the triangles shrink to a few pixels: thin the lines out, or it all goes white.
          l *= mix(vec3(0.1), vec3(1.0), 1.0 - smoothstep(vec3(0.03), vec3(0.2), w));
          ink = max(l.x, max(l.y, l.z));
        }` : ''}
        // It shines by itself, so it never gets as dark as real things do.
        vec3 own = outgoingLight * 0.6 + diffuseColor.rgb * 0.32;
        float light = dot(own, vec3(0.3, 0.55, 0.15));
        own = mix(own, light * vec3(0.3, 0.8, 1.6), 0.24) + vec3(0.0, 0.022, 0.085);
        outgoingLight = mix(own, vec3(0.22, 0.6, 1.0), ink * 0.45);
        float there = (0.88 + 0.12 * ink) * uSeen;
        #include <opaque_fragment>`)
      .replace('gl_FragColor.a = uSolid;', 'gl_FragColor.a = there;');
  };
  mat.customProgramCacheKey = () => `hologram ${lines} ${from.customProgramCacheKey()}`;
  return mat;
}
