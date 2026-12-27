import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Look } from '../gen/looks';
import { noise2 } from '../sim/rng';
import { coloured } from './plants';

/** Something enormous beside the goal, so you always know which way to go. About 45 m tall, standing on y = 0. */
export function landmarkGeometry(kind: number, look: Look): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: string, shade = 0.05): void => void parts.push(coloured(g, hex, shade, parts.length + 1));
  if (kind === 0) {
    // A motocross wheel, half sunk in the ground
    const R = 21;
    const y = 17;
    add(new THREE.TorusGeometry(R, 3.6, 7, 28).translate(0, y, 0), '#2c2433');
    for (let i = 0; i < 28; i++) add(new THREE.BoxGeometry(2.2, 2, 7.4).translate(0, R + 3.3, 0).rotateZ((i / 28) * Math.PI * 2).translate(0, y, 0), '#3a3044');
    add(new THREE.TorusGeometry(R - 4.4, 1, 5, 28).translate(0, y, 0), '#ffb534');
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.9, (R - 4.4) * 2, 0.9).rotateZ((i / 6) * Math.PI).translate(0, y, 0), '#fff3dc');
    add(new THREE.CylinderGeometry(3, 3, 5, 10).rotateX(Math.PI / 2).translate(0, y, 0), '#ff6a2b');
  } else if (kind === 1) {
    // A winner's cup
    add(new THREE.CylinderGeometry(9, 10.5, 5, 8).translate(0, 1.5, 0), '#2c2433');
    add(new THREE.CylinderGeometry(6.5, 7.5, 3, 8).translate(0, 5.5, 0), '#463453');
    add(new THREE.LatheGeometry([[0, 7], [5, 7], [5.4, 8], [2, 10.5], [1.6, 15], [3.2, 17.5], [9, 21], [12.4, 28], [13.6, 38], [14.8, 39], [14.4, 40.2], [12.6, 39.4], [10.6, 28], [0, 23]].map(([x, y]) => new THREE.Vector2(x, y)), 12), '#ffb534', 0.08);
    for (const s of [1, -1]) add(new THREE.TorusGeometry(6.6, 1.2, 6, 14, Math.PI * 1.1).rotateZ(-Math.PI * 0.55).scale(s, 1, 1).translate(s * 13, 30, 0), '#e89a1f');
  } else if (kind === 2) {
    // A spanner somebody dropped from the sky
    const s = new THREE.Shape();
    s.moveTo(-2.4, -8).lineTo(-3, 27).lineTo(-8, 32).lineTo(-8, 40).lineTo(-3.6, 45).lineTo(-3.6, 36.5).lineTo(0, 34).lineTo(3.6, 36.5).lineTo(3.6, 45).lineTo(8, 40).lineTo(8, 32).lineTo(3, 27).lineTo(2.4, -8).closePath();
    add(new THREE.ExtrudeGeometry(s, { depth: 3.4, bevelEnabled: false }).translate(0, 0, -1.7).rotateZ(-0.2), '#c9c4d0', 0.06);
    add(new THREE.BoxGeometry(2.4, 20, 4).translate(0, 15, 0).rotateZ(-0.2), '#ff6a2b');
    for (let i = 0; i < 7; i++) add(new THREE.DodecahedronGeometry(2.6 + (i % 3)).translate(Math.cos(i * 0.9) * 5.5, 0, Math.sin(i * 0.9) * 5.5), look.rock[i % 3], 0.1);
  } else {
    // A natural arch
    const n = 15;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI;
      const thick = 6.2 + Math.abs(Math.cos(a)) * 3.5 + noise2(i * 0.9, 3, 4) * 2.4;
      const g = new THREE.DodecahedronGeometry(thick, 0).rotateX(i * 1.3).rotateY(i * 0.8).translate(Math.cos(a) * 19, Math.sin(a) * 31 + 1, Math.sin(i * 1.9) * 1.6);
      add(g, look.rock[i % 3], 0.09);
    }
    add(new THREE.CylinderGeometry(0.35, 0.35, 15, 5).translate(0, 43, 0), '#fff3dc');
    add(new THREE.BoxGeometry(9, 5, 0.4).translate(4.6, 48, 0), '#ff6a2b');
  }
  return mergeGeometries(parts);
}
