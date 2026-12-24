/* ShotRef weather: snow that settles on things (roofs, bonnets, trees, lamps, walls). Every upward side in the open turns white and rises by the snow's
   depth. A part never changes: while a picture is drawn it borrows a snowy version of its material (makeCaps().dress), and gets its own back after. So
   without snow nothing here runs, and parts that share a material never catch each other's snow. Which items: wxCaps in main.js */
import { BufferAttribute, Matrix4, MeshBasicMaterial, Vector3, Vector4 } from 'three';
import { NOISE, SHARED, CLOTHS } from './weather-ground.js';

/* what the page knows about a shape. Not notes on the shape itself: a model file can bring its own. DOORS: a vehicle's door parts, shut; FIGURES: shapes that came with a skeleton */
export const DOORS = new WeakMap(), FIGURES = new WeakSet();
const MOST = 6e4; /* corners: a more detailed shape turns white but does not rise (working out its edges would hold the page up) */
const CAP = `
uniform vec4 uCapK; /* how much stays (0..1), where in the pattern this item is, its size, whether it rises */
varying vec4 vCap; varying vec3 vCapP, vCapN, vCapW; uniform highp sampler2D tCap;
/* how open the sky is above p by the shelter picture (see weather-draw.js): 1 nothing above it, 0 covered. Never a yes or no: the four dots around p
   count by how near they are, and something just above counts in part, so the snow's edge glides when a tree sways or a car rolls and never jumps */
float capOpen(vec3 p) {
  vec3 q = (uShelter * vec4(p, 1.0)).xyz * 0.5 + 0.5; if (uUnder < 0.5 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  ivec2 most = textureSize(tCap, 0) - 1; vec2 s = q.xy * vec2(most + 1) - 0.5, f = fract(s); ivec2 i = ivec2(floor(s)); vec4 o;
  for (int k = 0; k < 4; k++) o[k] = 1.0 - smoothstep(0.00015, 0.00035, q.z - texelFetch(tCap, clamp(i + ivec2(k & 1, k >> 1), ivec2(0), most), 0).r); /* (2.7 to 6.3 cm) */
  return mix(mix(o.x, o.y, f.x), mix(o.z, o.w, f.x), f.y);
}
`;
const CAP_VERT = `
attribute vec4 aCap; /* the way its corner points (the mean of the sides that meet there), and how wide the piece is */
uniform mat4 uCapItem;
`;
/* where a side meets a top its corners rise with the top, so nothing gapes, and lean out a little, a lip that also keeps two flush sides from flickering.
   vCap: how far this corner rises (0..1), the depth here, in the open. vCapP: the place on the item, in metres (a car's snow goes with it) */
const CAP_MOVE = `#include <project_vertex>
{
  vec4 at = modelMatrix * vec4(transformed, 1.0); vec3 d = at.xyz - uCapItem[3].xyz; vCap = vec4(0.0);
  vCapP = vec3(dot(d, normalize(uCapItem[0].xyz)), dot(d, normalize(uCapItem[1].xyz)), dot(d, normalize(uCapItem[2].xyz))) + vec3(uCapK.y, 0.0, uCapK.y * 1.7);
  vCapN = transpose(inverse(mat3(modelMatrix))) * objectNormal;
  /* (turned, not stretched: a tall box's top edge is still its top edge) */
  vec3 corner = normalize(mat3(normalize(modelMatrix[0].xyz), normalize(modelMatrix[1].xyz), normalize(modelMatrix[2].xyz)) * aCap.xyz + 1e-6);
  float rise = smoothstep(0.2, 0.55, corner.y), deep = min(0.17 * smoothstep(0.25, 1.0, uGround.x) * uCapK.x, aCap.w * uCapK.z * pow(abs(determinant(mat3(modelMatrix))) / max(abs(determinant(mat3(uCapItem))), 1e-12), 1.0 / 3.0) * 0.3) * uCapK.w * (0.75 + 0.5 * gNoise(vCapP.xz * 1.3));
  if (CAP_FLOOR && at.y < 0.35) deep = 0.0;
  float open = deep > 0.0 ? capOpen(at.xyz + vec3(-0.04 * corner.x, 0.05, -0.04 * corner.z)) : 0.0; /* (a little inward: a base flush with the cushion on it is covered; only asked where something rises) */
  vCap = vec4(rise * open, deep, open, 1.0); at.y += deep * rise * open; at.xz += corner.xz * min(0.018, deep * 0.2) * rise * open;
  vCapW = at.xyz; mvPosition = viewMatrix * at; gl_Position = projectionMatrix * mvPosition;
}`;
const CAP_COLOUR = `#include <roughnessmap_fragment>
float cap = 0.0, capRound = 0.0; vec3 capN = vec3(0.0, 1.0, 0.0);
/* everything measured from one dot of the picture to the next, before any branch (inside one a graphics card may answer anything) and never one from another */
vec2 capP = vCapP.xz, capWide = fwidth(capP), capFall = vec2(dFdx(vCap.x), dFdy(vCap.x)); vec3 capX = dFdx(vCapW), capY = dFdy(vCapW);
float capBig = gNoise(capP * 2.1) * 0.42 + gNoise(capP * 6.3 + 3.0) * 0.3, capFine = fwidth(capBig);
if (!(CAP_FLOOR && vCapW.y < 0.35)) {
  capN = dot(vCapN, vCapN) > 0.0 ? normalize(vCapN) : normalize(cross(capX, capY)); /* (a model without directions of its own) */
  float up = capN.y; vec2 p = capP; float far = max(smoothstep(0.01, 0.04, max(capWide.x, capWide.y)), 1.0 - smoothstep(0.6, 0.9, up)); /* the finest grain only up close and on what lies flat: down a slope it stretches into thin stripes that flicker as the camera passes */
  float n = capBig + mix(gNoise(p * 24.0 + 7.0), 0.5, far) * 0.28;
  float top = smoothstep(0.44, 0.56, up + (n - 0.5) * 0.36);
  if (top > 0.0) {
    top *= smoothstep(n - 0.05 - capFine, n + 0.09 + capFine, uGround.x * mix(0.68, 1.0, uCapK.x) * 1.35 - 0.12);
    float steep = sqrt(max(0.0, 1.0 - up * up)) / max(up, 0.2); /* (one dot of the shelter picture is 5 cm wide: a slope must not shade itself) */
    top *= capOpen(vCapW + vec3((n - 0.5) * 0.12, 0.06 + 0.11 * steep, (n - 0.5) * 0.12));
  }
  /* the rim that hangs over a side: how far below the raised top this place is, against how far the rim comes down here. Measured along the side
     itself, straight down it, so it is the same from wherever the camera looks (across the picture, it crept as the camera moved) */
  vec3 ax = capX, ay = capY; vec2 fall = capFall; float xx = dot(ax, ax), xy = dot(ax, ay), yy = dot(ay, ay), flatness = xx * yy - xy * xy;
  vec2 down = vec2(yy * ax.y - xy * ay.y, xx * ay.y - xy * ax.y); float high = dot(down, vec2(ax.y, ay.y)), slope = dot(down, fall), under = vCap.x > 0.99 ? 0.0 : flatness > 0.0 && slope > 1e-4 * high ? (1.0 - vCap.x) * high / slope : 1e3;
  float hang = vCap.y * (0.95 + 0.55 * gNoise(p * 3.1 + vCapP.y) + 0.3 * gNoise(p * 11.0)), rim = vCap.y > 0.004 ? (1.0 - smoothstep(hang * 0.9, hang * 1.08, under)) * vCap.z * (1.0 - smoothstep(0.15, 0.4, up)) : 0.0; /* (on upright sides: a round crown has no edge for it to hang from) */
  cap = max(top, rim); capRound = rim > top ? clamp(under / max(hang, 1e-4), 0.0, 1.0) : 0.0;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.86, 0.92) * (0.93 + 0.12 * n) * (1.0 - 0.2 * capRound * capRound), cap); roughnessFactor = mix(roughnessFactor, 0.96, cap);
}`;
/* soft and lumpy on top; the rim is lit as if it were round: like the top where it starts, like the side where it ends */
const CAP_NORMAL = `#include <normal_fragment_maps>
if (cap > 0.0) { vec2 l = vec2(gNoise(vCapP.xz * 5.0), gNoise(vCapP.xz * 5.0 + 9.7)) - 0.5; float t = capN.y > 0.6 ? 1.0 : 1.0 - capRound; normal = normalize(mix(normal, normalize(mat3(viewMatrix) * normalize(capN + vec3(l.x * 0.3, 1.5 * t - 0.15, l.y * 0.3))), cap)); }`;

/* the mean direction of the sides that meet at each corner, and the narrower width, seen from above, of the piece it belongs to (a car's parts are one mesh
   of many pieces). Once per shape. rel: from the shape to its item. A door is measured shut, whatever it does when the first snow comes */
const _v = new Vector3();
function corners(geo, rel) {
  if (geo.getAttribute('aCap')) return true;
  const p = geo.getAttribute('position'), n = geo.getAttribute('normal'), ix = geo.index, N = p ? p.count : 0; if (!N) return false;
  const size = Math.cbrt(Math.abs(rel.determinant())), flat = !n || N > MOST || geo.userData.noRise || (geo.morphAttributes && geo.morphAttributes.position) || !(size > 1e-6);
  const out = flat ? new Int8Array(N * 4) : new Float32Array(N * 4), done = () => { geo.setAttribute('aCap', new BufferAttribute(out, 4)); return true; };
  if (flat) { for (let i = 0; i < N; i++) out[i * 4 + 1] = 1; return done(); }
  if (!geo.boundingSphere) geo.computeBoundingSphere(); geo.boundingSphere.radius += 0.25 / size; /* its snow is drawn also when only that is in the picture */
  const P = new Float32Array(N * 3), D = new Float32Array(N * 3); for (let i = 0; i < N; i++) { P.set([p.getX(i), p.getY(i), p.getZ(i)], i * 3); D.set([n.getX(i), n.getY(i), n.getZ(i)], i * 3); }
  for (const r of DOORS.get(geo) || []) { P.set(r.P, r.from * 3); D.set(r.N, r.from * 3); }
  const lo = [1 / 0, 1 / 0, 1 / 0], hi = [-1 / 0, -1 / 0, -1 / 0]; for (let i = 0; i < N * 3; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  const g = 16000 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9), ids = new Map(), id = new Int32Array(N), sides = [], up = [];
  for (let i = 0; i < N; i++) {
    const j = i * 3, k = (Math.round((P[j] - lo[0]) * g) * 32768 + Math.round((P[j + 1] - lo[1]) * g)) * 32768 + Math.round((P[j + 2] - lo[2]) * g), x = D[j], y = D[j + 1], z = D[j + 2];
    let a = ids.get(k); if (a === undefined) { ids.set(k, a = up.length); sides.push([]); up.push(a); } id[i] = a; const s = sides[a];
    let q = 0; while (q < s.length && s[q] * x + s[q + 1] * y + s[q + 2] * z <= 0.98) q += 3; if (q >= s.length) s.push(x, y, z); /* (each side once, however many triangles it has) */
  }
  const root = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }, m = ix ? ix.count : N, V = i => id[ix ? ix.getX(i) : i];
  for (let i = 0; i + 2 < m; i += 3) { const a = root(V(i)); up[root(V(i + 1))] = a; up[root(V(i + 2))] = root(a); }
  const box = new Map();
  for (let i = 0; i < N; i++) { const r = root(id[i]); _v.fromArray(P, i * 3).applyMatrix4(rel); let b = box.get(r); if (!b) box.set(r, b = [_v.x, _v.z, _v.x, _v.z]); b[0] = Math.min(b[0], _v.x); b[1] = Math.min(b[1], _v.z); b[2] = Math.max(b[2], _v.x); b[3] = Math.max(b[3], _v.z); }
  for (let i = 0; i < N; i++) {
    const s = sides[id[i]], b = box.get(root(id[i])); let x = 0, y = 0, z = 0; for (let q = 0; q < s.length; q += 3) { x += s[q]; y += s[q + 1]; z += s[q + 2]; }
    const l = Math.hypot(x, y, z), j = i * 3; out.set(l > 1e-3 ? [x / l, y / l, z / l] : [D[j], D[j + 1], D[j + 2]], i * 4); out[i * 4 + 3] = Math.min(b[2] - b[0], b[3] - b[1]) / size; /* (in the shape's own units: two parts may share it at two sizes) */
  }
  return done();
}

/* the snowy version of a material: everything it does not say itself it reads from the original, live (a colour being dragged, a police light) */
function snowy(src, gu, own) {
  const m = Object.create(src), floor = CLOTHS.has(src), key = src.customProgramCacheKey(), was = src.onBeforeCompile, id = new MeshBasicMaterial(), F = x => x.replaceAll('CAP_FLOOR', String(floor));
  Object.defineProperty(m, 'id', { value: id.id }); m.uuid = id.uuid; m._listeners = undefined; if (floor) CLOTHS.add(m);
  m.onBeforeCompile = (s, rd) => {
    was.call(src, s, rd); Object.assign(s.uniforms, gu, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + SHARED + CAP + CAP_VERT).replace('#include <project_vertex>', F(CAP_MOVE));
    s.fragmentShader = s.fragmentShader.replace('void main() {', (floor ? '' : SHARED) + CAP + 'void main() {').replace('#include <roughnessmap_fragment>', F(CAP_COLOUR)).replace('#include <normal_fragment_maps>', CAP_NORMAL)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - cap;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = max(totalEmissiveRadiance * (1.0 - cap), gSnowGlow(diffuseColor.rgb, cap));')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= 1.0 - cap;\n#endif\n#ifdef USE_SHEEN\nmaterial.sheenColor *= 1.0 - cap;\n#endif\n#ifdef USE_IRIDESCENCE\nmaterial.iridescence *= 1.0 - cap;\n#endif');
  };
  m.customProgramCacheKey = () => 'cap|' + key; m.capOwn = null; m.capOwn = new Set(Object.keys(m)); return m;
}

const takes = m => !!m && m.isMeshStandardMaterial && !m.transparent && !(m.transmission > 0) && !m.userData.noSnow;
/* gu: the ground's uniforms, with the shelter picture for this moment (tCap) */
export function makeCaps(gu) {
  const rel = new Matrix4(), inv = new Matrix4();
  return {
    /* items: [{ v: its view, keep: how much stays (0..1), seed, rise: false for white only, skip: Set of what turns }]. Returns what gives every part its own material back */
    dress(items) {
      const put = [], off = () => {
        for (const [m, src, mine] of put) { if (m.material === mine) m.material = src;
          /* what was set on it while it was worn (a police light, at each moment of a blurred frame) belongs to the original */
          for (const s of Array.isArray(mine) ? mine : [mine]) if (s.capOwn) for (const k of Object.keys(s)) if (!s.capOwn.has(k)) { Object.getPrototypeOf(s)[k] = s[k]; delete s[k]; } }
      };
      try {
      for (const { v, keep, seed, rise, skip } of items) {
        if (!v.group.scale.x || !v.group.scale.y || !v.group.scale.z) continue;
        const c = v.caps || (v.caps = { of: new Map(), n: 0, own: { uCapK: { value: new Vector4(1, 0, 1, 1) }, uCapItem: { value: null } } }), no = ++c.n, S = v.group.scale;
        c.own.uCapItem.value = v.group.matrixWorld; c.own.uCapK.value.set(keep, seed, Math.min(Math.abs(S.x), Math.abs(S.z)), rise ? 1 : 0); let ready = false;
        const swap = src => { if (!takes(src)) return src; let e = c.of.get(src); if (!e) c.of.set(src, e = { m: snowy(src, gu, c.own) }); e.no = no; return e.m; };
        const walk = m => {
          if (skip.has(m) || !m.visible) return;
          if (m.isMesh && !m.isInstancedMesh && !m.isSkinnedMesh && !m.userData.windscreen && !FIGURES.has(m.geometry)) {
            const src = m.material, l = Array.isArray(src) ? src : [src];
            if (l.some(takes)) {
              if (!m.geometry.getAttribute('aCap')) { if (!ready) { v.group.updateWorldMatrix(true, true); inv.copy(v.group.matrixWorld).invert(); ready = true; } rel.multiplyMatrices(inv, m.matrixWorld); }
              if (corners(m.geometry, rel)) { put.push([m, src, m.material = Array.isArray(src) ? src.map(swap) : swap(src)]); }
            }
          }
          for (const k of m.children) walk(k);
        };
        walk(v.group);
        for (const [src, e] of c.of) if (e.no !== no) { e.m.dispose(); c.of.delete(src); } /* repainted, or its model came in */
      }
      } catch (e) { off(); throw e; }
      return off;
    },
    drop(v) { if (v.caps) for (const e of v.caps.of.values()) e.m.dispose(); v.caps = null; },
  };
}
