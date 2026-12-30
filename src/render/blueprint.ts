import * as THREE from 'three';

/**
 * Turns a flat-shaded skinned mesh into a technical drawing of itself: see-through blue,
 * with bright lines along every real edge.
 */
export function blueprint(mesh: THREE.Mesh): { opacity: { value: number } } {
  const g = mesh.geometry;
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
      const name = [k[e], k[(e + 1) % 3]].sort().join('|');
      names.push(name);
      const l = owners.get(name);
      if (l) l.push(t);
      else owners.set(name, [t]);
    }
  }
  // Distance to each edge, for the pixel shader. Edges between nearly flat neighbours are pushed out of reach.
  const edge = new Float32Array(tris * 9);
  for (let t = 0; t < tris; t++) {
    for (let e = 0; e < 3; e++) {
      const l = owners.get(names[t * 3 + e])!;
      const hard = l.length !== 2 || normals[l[0]].dot(normals[l[1]]) < 0.93;
      const across = (e + 2) % 3; // the corner facing this edge
      for (let v = 0; v < 3; v++) edge[(t * 3 + v) * 3 + e] = (v === across ? 1 : 0) + (hard ? 0 : 9);
    }
  }
  g.setAttribute('edge', new THREE.BufferAttribute(edge, 3));
  const opacity = { value: 1 };
  // It moves along with you, so like your bike it wipes the alpha channel to stay out of the motion blur.
  // And it is drawn a hair nearer than it is: a ghost right inside you shows as a glow over the bike instead of flickering.
  const mat = new THREE.MeshBasicMaterial({ transparent: true, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.ZeroFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSeen = opacity;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 edge;\nvarying vec3 vEdge;\nvarying vec3 vHere;').replace('#include <project_vertex>', '#include <project_vertex>\nvEdge = edge;\nvHere = transformed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEdge;\nvarying vec3 vHere;\nuniform float uSeen;')
      .replace(
        '#include <color_fragment>',
        `vec3 w = fwidth(vEdge);
        vec3 l = smoothstep(w * 1.5, w * 0.5, vEdge);
        // Far away the triangles shrink to a few pixels: thin the lines out, or it all goes white.
        vec3 room = 1.0 - smoothstep(vec3(0.05), vec3(0.3), w);
        l *= mix(vec3(0.12), vec3(1.0), room);
        float ink = max(l.x, max(l.y, l.z));
        // The faint squares of drafting paper
        vec2 q = abs(fract(vHere.zy * 6.0) - 0.5);
        float grid = smoothstep(0.44, 0.49, max(q.x, q.y)) * 0.3 * min(room.x, min(room.y, room.z));
        vec3 paper = mix(vec3(0.0, 0.07, 0.62), vec3(0.0, 0.2, 1.0), clamp(vHere.y * 0.5, 0.0, 1.0));
        diffuseColor.rgb = mix(paper + grid * vec3(0.2, 0.45, 0.9), vec3(0.5, 0.82, 1.0), ink);
        diffuseColor.a = (0.8 + 0.2 * ink) * uSeen;`,
      );
  };
  (mesh.material as THREE.Material).dispose();
  mesh.material = mat;
  mesh.castShadow = false;
  mesh.renderOrder = 5;
  return { opacity };
}
