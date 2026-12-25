/* The tree kinds' shapes (main.js draws them: TREE_KINDS, BUILD.tree). Pure geometry in metres, foot at the origin, the same every time.
   treeParts(kind) -> [{ geo, leaf, foot }]: leaf parts take the item's colour, the others are bark (a bare tree is all bark, in the item's
   colour). foot: what keeps people away, measured by aiFootprint: the trunk, and a pine's lowest boughs, which hang at chest height. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
/* a fixed row of numbers from 0 to 1, so a tree never changes shape between two drawings of it */
const numbers = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/* userData.solids: the pieces a merged shape is made of, each { m, box } (its own box, and where that box stands): the shot scan measures those,
   since one box round a whole crown is mostly air */
const solidOf = g => { if (g.userData.solids) return g.userData.solids; g.computeBoundingBox(); return [{ m: new THREE.Matrix4(), box: g.boundingBox.clone() }]; };
const merged = list => { const g = mergeGeometries(list); g.userData.solids = list.flatMap(solidOf); for (const x of list) x.dispose(); return g; };
/* a tapering piece of wood from a to b */
function limb(a, b, r0, r1, sides) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())); const m = a.clone().addScaledVector(d, 0.5); g.translate(m.x, m.y, m.z);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()), r = (r0 + r1) / 2, h = d.length() / 2; g.userData.solids = [{ m: new THREE.Matrix4().compose(m, q, V(1, 1, 1)), box: new THREE.Box3(V(-r, -h, -r), V(r, h, r)) }]; return g;
}
/* triangles (three points each) as a shape with the same fields as three's own, so they can be merged */
function facets(points) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(p => [p.x, p.y, p.z]), 3)); g.computeVertexNormals(); return g;
}

/* a pine: skirts of boughs one over the other, each a cone whose rim goes in and out */
function pine() {
  const rnd = numbers(7), tiers = 6, skirts = [];
  for (let i = 0; i < tiers; i++) {
    const pts = [], u = i / (tiers - 1), y = 1.0 + 4.35 * Math.pow(u, 0.92), r = 1.65 - 1.2 * u, tall = 1.95 - 0.7 * u, n = 18 - 2 * i, turn = rnd() * 6.3, top = V(0, y + tall, 0), under = V(0, y + 0.3, 0), rim = [];
    for (let k = 0; k < n; k++) { const a = turn + k / n * Math.PI * 2, out = k % 2 ? 0.74 : 0.94 + rnd() * 0.14; rim.push(V(Math.cos(a) * r * out, y + (k % 2 ? 0.16 : -0.06 - rnd() * 0.1), Math.sin(a) * r * out)); }
    for (let k = 0; k < n; k++) { const p = rim[k], q = rim[(k + 1) % n]; pts.push(top, q, p, under, p, q); }
    skirts.push(facets(pts));
  }
  return [{ geo: limb(V(0, 0, 0), V(0, 2.2, 0), 0.2, 0.12, 9), foot: true }, { geo: skirts.shift(), leaf: true, foot: true }, { geo: merged(skirts), leaf: true }];
}

/* a palm: a leaning trunk of rings, and fronds that arch out and hang */
function palm() {
  const rnd = numbers(21), H = 5.6, rings = 14, at = u => V(1.05 * Math.pow(u, 1.9), H * u, 0.12 * Math.sin(u * 2.6)), wide = u => 0.145 + 0.13 * Math.pow(1 - u, 4) - 0.03 * u, trunk = [];
  for (let i = 0; i < rings; i++) { const a = at(i / rings), b = at((i + 1) / rings); trunk.push(limb(a, b.clone().addScaledVector(b.clone().sub(a), 0.04), wide(i / rings) * 0.93, wide((i + 1) / rings) * 1.12, 9)); }
  const top = at(1).add(V(0.02, 0.05, 0)), pts = [], N = 13, S = 10;
  for (let f = 0; f < N; f++) {
    const high = f % 2 === 0, a = f / N * Math.PI * 2 * 1 + (rnd() - 0.5) * 0.22, out = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), len = (high ? 2.5 : 2.3) * (0.92 + rnd() * 0.16);
    let e = (high ? 58 : 22) + rnd() * 8; const bend = high ? 118 : 96, spine = [top.clone()];
    for (let s = 0; s < S; s++) { const r = e * Math.PI / 180, p = spine[s].clone().addScaledVector(out, Math.cos(r) * len / S); p.y += Math.sin(r) * len / S; spine.push(p); e -= bend / S; }
    for (let s = 0; s < S; s++) {
      const p = spine[s], q = spine[s + 1], u = (s + 0.5) / S, along = q.clone().sub(p).normalize(), w = 0.62 * Math.pow(Math.sin(Math.PI * (0.1 + 0.82 * u)), 0.75);
      for (const k of [1, -1]) { const tip = p.clone().lerp(q, 0.5).addScaledVector(side, k * w).addScaledVector(along, 0.55 * w); tip.y -= 0.38 * w; if (k > 0) pts.push(q, p, tip); else pts.push(p, q, tip); }
    }
  }
  for (let i = 0, n = pts.length; i < n; i += 3) pts.push(...[pts[i], pts[i + 2], pts[i + 1]].map(p => V(p.x, p.y - 0.008, p.z))); /* the undersides: a frond is seen from below in every render style */
  return [{ geo: merged(trunk.slice(0, 3)), foot: true }, { geo: merged(trunk.slice(3)) }, { geo: facets(pts), leaf: true }];
}

/* a tree without leaves: a trunk that forks, and forks again, always reaching up */
function bare() {
  const rnd = numbers(12), wood = [], sides = [6, 5, 4, 3], foot = V(0, 0, 0), fork = V(0.07, 1.55, 0.03);
  const grow = (from, dir, len, r, depth, turn) => {
    const mid = from.clone().addScaledVector(dir, len * 0.5), bend = dir.clone().add(V((rnd() - 0.5) * 0.35, 0.16, (rnd() - 0.5) * 0.35)).normalize(), end = mid.clone().addScaledVector(bend, len * 0.5), n = sides[Math.min(depth, 3)];
    wood.push(limb(from, mid, r, r * 0.82, n), limb(mid, end, r * 0.82, r * 0.62, n)); if (depth >= 3) return;
    const kids = depth === 0 ? 3 : 2 + (rnd() < 0.45 ? 1 : 0), ax = Math.abs(bend.y) > 0.95 ? V(1, 0, 0) : UP, x = bend.clone().cross(ax).normalize(), z = bend.clone().cross(x).normalize();
    for (let k = 0; k < kids; k++) { const a = turn + k / kids * Math.PI * 2 + rnd() * 0.7, s = 0.42 + rnd() * 0.28; const d = bend.clone().multiplyScalar(Math.cos(s)).addScaledVector(x, Math.sin(s) * Math.cos(a)).addScaledVector(z, Math.sin(s) * Math.sin(a)); d.y += 0.12; grow(k ? mid.clone().lerp(end, 0.55 + 0.45 * k / kids) : end, d.normalize(), len * (0.66 + rnd() * 0.16), r * (k ? 0.5 : 0.6), depth + 1, turn + 1.9); }
  };
  for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + rnd() * 0.5, lean = k === 0 ? 0.12 : 0.55 + rnd() * 0.25; grow(fork.clone().addScaledVector(UP, k ? -0.28 * (k % 3) / 2 : -0.03), V(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean)), k ? 1.25 + rnd() * 0.25 : 1.5, k ? 0.085 : 0.115, 0, a); }
  return [{ geo: merged([limb(foot, V(0.03, 0.3, 0.01), 0.24, 0.17, 8), limb(V(0.03, 0.3, 0.01), fork, 0.17, 0.125, 8)]), leaf: true, foot: true }, { geo: merged(wood), leaf: true }];
}

const SHAPES = { pine, palm, bare };
const kept = {}; /* worked out once; every tree gets its own copy, since a view throws its shapes away with it */
export const treeParts = kind => (kept[kind] || (kept[kind] = SHAPES[kind]())).map(x => ({ ...x, geo: x.geo.clone() }));
