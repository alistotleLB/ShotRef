/* Custom models ("kits"): a recipe of simple parts, made by the AI assistant (or anyone), drawn by BUILD.kit in main.js.
 * Pure and import-free. Design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 *
 * kit  = { id, name, cat, parts: [part] }
 * part = { shape, size: [x, y, z] metres, p: [x, y, z] centre in item space (+Y up, front +Z), r: [x, y, z] degrees, color: '#rrggbb', glass?: true }
 * Every size is the part's full extent along its own axes before the turn (a sphere of size [1, 1, 1] is 1 m across; a cylinder's
 * height is size[1]). normalizeKit() checks and repairs a recipe and stands it on the floor (its lowest point at y 0).
 */
export const KIT_SHAPES = ['box', 'sphere', 'cylinder', 'cone', 'capsule', 'torus', 'wedge'];
export const KIT_CATS = ['Props', 'Furniture', 'Vehicles', 'Nature', 'Buildings', 'Shapes'];
export const KIT_MAX_PARTS = 80;
export const KIT_SIZE_MIN = 0.01, KIT_SIZE_MAX = 60, KIT_REACH = 60;

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const fin = v => typeof v === 'number' && Number.isFinite(v);
const r4 = v => Math.round(v * 1e4) / 1e4;
const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
const vec = (v, d) => (Array.isArray(v) && v.length === 3 && v.every(fin) ? v.slice() : d.slice());
const HEX = /^#[0-9a-f]{6}$/i;
const cleanColor = (c, d) => {
  if (typeof c !== 'string') return d;
  const s = c.trim();
  if (HEX.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
  return d;
};
export const cleanName = (n, d) => (typeof n === 'string' && n.trim() ? n.trim().replace(/\s+/g, ' ').slice(0, 60) : d);

/* one part, or null when it can't be used */
/* stored: a recipe read back is already grounded, so its heights may reach as high as grounding can lift a part (reading it back changes nothing) */
const STORED_TOP = 2 * KIT_REACH + KIT_SIZE_MAX;
export function normalizePart(raw, stored = false) {
  if (!isObj(raw) || !KIT_SHAPES.includes(raw.shape)) return null;
  const size = vec(raw.size, [1, 1, 1]).map(v => r4(clampN(Math.abs(v), KIT_SIZE_MIN, KIT_SIZE_MAX)));
  const p = vec(raw.p, [0, 0, 0]).map((v, i) => r4(clampN(v, -KIT_REACH, i === 1 && stored ? STORED_TOP : KIT_REACH)));
  const r = vec(raw.r, [0, 0, 0]).map(v => r4(((v % 360) + 540) % 360 - 180));
  const out = { shape: raw.shape, size, p, r, color: cleanColor(raw.color, '#b8b2a7') };
  if (raw.glass === true) out.glass = true;
  return out;
}

/* the lowest point of a part, after its turn (its box's corners: round shapes sit a little high when turned, never low) */
const partBottom = pt => Math.min(...partCorners(pt).map(c => c[1]));

/* a whole recipe: { id, name, cat, parts } with 1 to KIT_MAX_PARTS good parts, standing on the floor; null when nothing usable is left.
   ground=false keeps the parts where they are (a recipe read back from a file is already grounded). */
export function normalizeKit(raw, { id, ground = true } = {}) {
  if (!isObj(raw)) return null;
  const parts = (Array.isArray(raw.parts) ? raw.parts : []).slice(0, KIT_MAX_PARTS).map(q => normalizePart(q, !ground)).filter(Boolean);
  if (!parts.length) return null;
  if (ground) {
    const low = Math.min(...parts.map(partBottom));
    if (Number.isFinite(low) && Math.abs(low) > 1e-4) for (const pt of parts) pt.p[1] = r4(pt.p[1] - low);
  }
  return {
    id: typeof raw.id === 'string' && /^[\w-]{1,40}$/.test(raw.id) ? raw.id : (id || null),
    name: cleanName(raw.name, 'Custom model'),
    cat: KIT_CATS.includes(raw.cat) ? raw.cat : 'Props',
    parts,
    ...(raw.deleted === true ? { deleted: true } : {}), /* a project's recipe deleted from This project but kept for a take or picture (main.js ownKits) */
  };
}

/* the corners of a part's box after its turn (YXZ, as the app's items), around its centre */
function partCorners(pt) {
  const [hx, hy, hz] = pt.size.map(v => v / 2), [ax, ay, az] = pt.r.map(v => v * Math.PI / 180);
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay), cz = Math.cos(az), sz = Math.sin(az), out = [];
  for (const x of [-hx, hx]) for (const y of [-hy, hy]) for (const z of [-hz, hz]) {
    const x1 = x * cz - y * sz, y1 = x * sz + y * cz; /* Rz */
    const y2 = y1 * cx - z * sx, z2 = y1 * sx + z * cx; /* Rx */
    out.push([pt.p[0] + x1 * cy + z2 * sy, pt.p[1] + y2, pt.p[2] - x1 * sy + z2 * cy]); /* Ry */
  }
  return out;
}

/* the recipe's own size: { w, h, d } in metres (from the turned part boxes; for the panel and the scene text) */
export function kitSize(kit) {
  let x0 = Infinity, x1 = -Infinity, y1 = 0, z0 = Infinity, z1 = -Infinity;
  for (const pt of kit.parts) for (const [x, y, z] of partCorners(pt)) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  return { w: r4(x1 - x0), h: r4(y1), d: r4(z1 - z0) };
}

/* a recipe's content key (two recipes with the same parts draw the same) */
export const kitSig = kit => JSON.stringify(kit ? kit.parts : null);

/* state.kits from a project file: a list of good recipes with unique ids (only called when the field is present) */
export function normalizeKitList(list) {
  const out = [], seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const k = normalizeKit(raw, { ground: false });
    if (!k || !k.id || seen.has(k.id)) continue;
    seen.add(k.id); out.push(k);
  }
  return out;
}
