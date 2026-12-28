/* ShotRef depth of field: the lens maths (pure) and the GPU passes (createDofKit(THREE)).

   Lens: a thin lens on a 36 mm sensor (its long side). A point at depth d, with focus at S, blurs into a disc of
   RADIUS  k * |d - S| / d  pixels, k = 0.5 * f^2 / (N * (S - f)) / 36 * longPx (mm inside the brackets), times the blur strength.
   The disc has the iris's shape: 9 rounded blades, round when wide open, a soft nonagon when stopped down; behind the focus it
   stands upright, in front of it it is turned over (as a real lens shows it). Anamorphic squeezes it into a tall oval.

   Live view (post(): one sharp render in, the blurred picture out), in two layers so nothing sharp leaks into the blur:
     prep   half size: colour and signed blur radius (negative = in front of the focus) per texel, from the 2x2 pixels under it,
            a blurred foreground pixel wins the block (a thin railing must still spread), else the radius nearest the focus;
            only the colours that share it are kept (a sharp edge never feeds a blurred one)
     tile   the largest foreground radius in each 16x16-pixel tile; dilate spreads it to every tile its discs can reach
     far    the background: each sample counts only if its own disc reaches this pixel, and never if it is in front of the
            focus, so a sharp subject cannot bleed into the blur behind it (no glow) and a blurred foreground edge is filled
            from the background beside it
     near   the foreground, gathered as discs spreading out (also past its own outline), with how much it covers this pixel
     smooth 3x3 taps spread with the blur's size over both layers (the gathers' grain); the far layer mixes only similar blurs
     comp   full size: sharp pixels stay sharp, small blurs are gathered at full size, large ones come from the far layer
            (upsampled from texels of a matching blur), the near layer goes over the top; then tone mapping, as the shot render would.
   Exact lens (exports and pictures): the scene is drawn from many points across the iris (lensPoints) with the frustum
   sheared so the focus plane stays put; each view also gets the live pass at a small size (fillScale) and they are added
   in linear light (accBegin, post with weight, accEnd), so foreground edges, what hides behind them and the bokeh are real. */

export const SENSOR_MM = 36;
export const BLADES = 9;
export const IRIS_ROT = 0.2; /* the iris's turn, radians */
export const ANAMORPHIC = [0.75, 1.35]; /* the oval's width and height against a round disc (about the same area) */

/* the iris's roundness for an f-number: wide open the blades pull back into a circle; from about f/4 the nonagon shows */
export const irisRound = N => Math.min(1, Math.max(0.25, (4.5 - N) / 2.4));
/* how far the iris reaches at angle a (radians), against the circle round it (1 = circle) */
export function irisR(a, blades = BLADES, round = 1, rot = IRIS_ROT) {
  const seg = 2 * Math.PI / blades, x = (((a + rot) % seg) + seg) % seg - seg / 2;
  return round + (1 - round) * Math.cos(seg / 2) / Math.cos(x);
}

/* the blur for a lens: k (radius in px for a point at infinity; a point at d blurs k * (d - S) / d), max (the live view's cap,
   px), aperture (metres: the pinhole offset at the iris's edge that blurs a point at infinity by exactly k), S (focus, metres) */
export function lensBlur({ f, N, S, longPx, strength = 1 }) {
  N = Math.max(0.7, N); const Smm = Math.max(S * 1000, f * 1.05);
  const k = 0.5 * f * f / (N * (Smm - f)) / SENSOR_MM * longPx * strength;
  const max = longPx * Math.min(0.06, 0.03 * Math.max(1, strength * 0.7));
  const aperture = f / (2 * N) * (Smm / (Smm - f)) / 1000 * strength;
  return { k, max, aperture, S: Smm / 1000, round: irisRound(N), longPx };
}
/* the blur radius in px at depth d (signed: negative in front of the focus) */
export const cocPx = (L, d) => L.k * (d - L.S) / Math.max(d, 1e-3);

/* how many views across the iris: enough that the gaps between them stay small (each view's own pass fills them) */
export function lensSamples(k, still) {
  const n = Math.ceil(Math.pow(Math.max(k, 1) / (still ? 3 : 4), 2));
  return still ? Math.min(160, Math.max(32, n)) : Math.min(64, Math.max(16, n));
}
/* how big each view's own pass is, against the whole blur: the piece of the iris one view stands for */
export const fillScale = n => 1.15 / Math.sqrt(n);

/* n points spread evenly over the iris (x right, y up, the iris's edge at 1), in a fixed shuffled order (seeded by n) so the
   k-th moment of a motion-blurred frame has no link to where on the iris its view stands */
const orders = new Map(); /* n -> the shuffle used (found once) */
/* how strongly the points' x or y follow their order (0 = not at all) */
function link(pts) {
  const n = pts.length, mt = (n - 1) / 2; let worst = 0;
  for (const ax of [0, 1]) {
    let m = 0; for (const q of pts) m += q[ax]; m /= n;
    let c = 0, va = 0, vb = 0; pts.forEach((q, i) => { c += (q[ax] - m) * (i - mt); va += (q[ax] - m) ** 2; vb += (i - mt) ** 2; });
    worst = Math.max(worst, Math.abs(c / Math.sqrt(va * vb || 1)));
  }
  return worst;
}
export function lensPoints(n, round = 1, oval = null) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n), a = i * 2.39996323 + 0.5, s = r * irisR(a, BLADES, round);
    pts.push([Math.cos(a) * s * (oval ? oval[0] : 1), Math.sin(a) * s * (oval ? oval[1] : 1)]);
  }
  /* a fixed shuffle: of 48 seeded ones, the one whose x and y least follow the order, so the k-th moment of a motion-blurred
     frame has no link to where on the iris its view stands */
  if (!orders.has(n)) {
    let best = null, bestLink = 2;
    for (let k = 0; k < 48 && bestLink > 0.02; k++) {
      let seed = (0x9e3779b9 ^ (n * 7919 + k * 104729)) | 0;
      const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const ord = pts.map((_, i) => i);
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ord[i], ord[j]] = [ord[j], ord[i]]; }
      const l = link(ord.map(i => pts[i]));
      if (l < bestLink) { bestLink = l; best = ord; }
    }
    orders.set(n, best);
  }
  return orders.get(n).map(i => pts[i]);
}

/* ---------------------------------- GPU ---------------------------------- */
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const COMMON = `
  #include <packing>
  uniform float uNear; uniform float uFar; uniform float uFocus; uniform float uK; uniform float uMax;
  uniform float uRound; uniform vec2 uOval; uniform float uBgRaw;
  float viewD(float z){ return -perspectiveDepthToViewZ(z, uNear, uFar); }
  float cocOf(float d){ return clamp(uK * (d - uFocus) / max(d, 1e-3), -uMax, uMax); }
  bool isBg(float z){ return uBgRaw > 0.5 && z >= 0.99999; }
  /* the iris at angle a: 1 on its circle, less between the blade tips */
  float irisR(float a){ float seg = 6.2831853 / ${BLADES}.0; float x = mod(a + ${IRIS_ROT}, seg) - 0.5 * seg; return mix(cos(0.5 * seg) / cos(x), 1.0, uRound); }
  /* does a disc of radius rs, centred o pixels away, reach here? (1 inside, 0 outside, a 1 px soft edge). up: the disc stands
     upright (behind the focus) or is turned over (in front) */
  float reach(vec2 o, float rs, bool up){ vec2 v = (up ? -o : o) / uOval; return clamp(rs * irisR(atan(v.y, v.x)) - length(v) + 1.0, 0.0, 1.0); }
  /* a per-pixel turn for the sample pattern: an integer hash, so the leftover grain has no regular pattern for the smoothing to show */
  float ign(vec2 p){ uvec2 q = uvec2(ivec2(p)); uint h = q.x * 1973u + q.y * 9277u + 26699u; h = (h ^ (h >> 15u)) * 0x2c1b3c6du; h = (h ^ (h >> 12u)) * 0x297a2d39u; h ^= h >> 15u; return float(h & 0xffffffu) / 16777216.0; }
  /* the i-th of n sample offsets over a disc of radius R (an oval for anamorphic), turned by rot */
  vec2 tap(int i, int n, float R, float rot){ float fi = float(i) + 0.5; float a = fi * 2.39996323 + rot; return vec2(cos(a), sin(a)) * sqrt(fi / float(n)) * R * uOval; }
`;

const PREP = COMMON + `
  uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uFull;
  void main(){
    ivec2 b = ivec2(gl_FragCoord.xy) * 2, mx = ivec2(uFull) - 1;
    vec3 col[4]; float c[4]; float best = 1e9;
    for (int i = 0; i < 4; i++) {
      ivec2 q = min(b + ivec2(i & 1, i >> 1), mx);
      float z = texelFetch(tDepth, q, 0).x;
      col[i] = texelFetch(tColor, q, 0).rgb; c[i] = isBg(z) ? 0.0 : cocOf(viewD(z));
      if (abs(c[i]) < abs(best)) best = c[i];
    }
    /* a blurred foreground sample wins its block (a one-pixel railing must still spread); otherwise the radius nearest the focus,
       so a sharp edge never feeds a blurred one */
    for (int i = 0; i < 4; i++) if (c[i] < -1.0 && c[i] < best) best = c[i];
    vec3 acc = vec3(0.0); float ws = 0.0;
    for (int i = 0; i < 4; i++) { float w = 1.0 - smoothstep(0.5, 2.0, abs(c[i] - best)); acc += col[i] * w; ws += w; }
    gl_FragColor = vec4(acc / ws, best);
  }`;

const TILE = `
  uniform sampler2D tPrep; uniform vec2 uHalf;
  void main(){
    ivec2 b = ivec2(gl_FragCoord.xy) * 8, mx = ivec2(uHalf) - 1; float m = 0.0;
    for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) m = max(m, -texelFetch(tPrep, min(b + ivec2(x, y), mx), 0).a);
    gl_FragColor = vec4(m, 0.0, 0.0, 1.0);
  }`;

const DILATE = `
  uniform sampler2D tTile; uniform vec2 uTiles; uniform float uMax; uniform vec2 uOval;
  void main(){
    ivec2 b = ivec2(gl_FragCoord.xy), mx = ivec2(uTiles) - 1; float m = 0.0;
    int R = min(int(ceil(uMax * max(uOval.x, uOval.y) / 16.0)), 32);
    for (int y = max(-R, -b.y); y <= min(R, mx.y - b.y); y++) for (int x = max(-R, -b.x); x <= min(R, mx.x - b.x); x++) {
      ivec2 q = b + ivec2(x, y);
      float v = texelFetch(tTile, q, 0).r;
      if (v * max(uOval.x, uOval.y) >= (length(vec2(x, y)) - 1.5) * 16.0) m = max(m, v);
    }
    gl_FragColor = vec4(m, 0.0, 0.0, 1.0);
  }`;

const FAR = COMMON + `
  uniform sampler2D tPrep; uniform vec2 uHalf;
  const int FT = 64;
  void main(){
    ivec2 p = ivec2(gl_FragCoord.xy), mx = ivec2(uHalf) - 1;
    vec4 c0 = texelFetch(tPrep, p, 0);
    float R = abs(c0.a);
    if (R < 1.0) { gl_FragColor = c0; return; }
    /* a foreground pixel keeps a trace of itself, used only when no background is near (deep inside a blurred foreground) */
    float self = c0.a > -0.5 ? 1.0 : 1e-3;
    vec3 acc = c0.rgb * self; float ws = self, rot = 6.2831853 * ign(gl_FragCoord.xy);
    for (int i = 0; i < FT; i++) {
      vec2 o = tap(i, FT, R, rot);
      vec4 s = texelFetch(tPrep, clamp(p + ivec2(round(o * 0.5)), ivec2(0), mx), 0);
      if (s.a < -0.5) continue;
      /* behind a foreground pixel the background is hidden: borrow what shows nearby (closer counts more), whatever its blur */
      float w = c0.a < -0.5 ? 1.0 - 0.6 * length(o / uOval) / R : reach(o, s.a, true);
      acc += s.rgb * w; ws += w;
    }
    gl_FragColor = vec4(acc / ws, c0.a);
  }`;

const NEAR = COMMON + `
  uniform sampler2D tPrep; uniform sampler2D tTileD; uniform vec2 uHalf;
  const int NT = 64;
  void main(){
    ivec2 p = ivec2(gl_FragCoord.xy), mx = ivec2(uHalf) - 1;
    float R = texelFetch(tTileD, p / 8, 0).r;
    if (R < 1.0) { gl_FragColor = vec4(0.0); return; }
    /* each tap stands for an even share of the disc searched; a foreground disc of radius n spreads its pixel over its area */
    float cell = R * R / float(NT), rot = 6.2831853 * ign(gl_FragCoord.xy + 17.0), cov = 0.0; vec3 acc = vec3(0.0);
    vec4 s0 = texelFetch(tPrep, p, 0); /* the texel itself always counts: a small foreground beside a big one is not lost between taps */
    if (-s0.a >= 0.5) { float w = cell / max(s0.a * s0.a, 1.0); acc += s0.rgb * w; cov += w; }
    for (int i = 0; i < NT; i++) {
      vec2 o = tap(i, NT, R, rot);
      vec4 s = texelFetch(tPrep, clamp(p + ivec2(round(o * 0.5)), ivec2(0), mx), 0);
      float n = -s.a; if (n < 0.5) continue;
      float w = reach(o, n, false) * cell / max(n * n, 1.0);
      acc += s.rgb * w; cov += w;
    }
    float al = min(cov, 1.0);
    gl_FragColor = cov > 0.0 ? vec4(acc / cov * al, al) : vec4(0.0); /* premultiplied, so it filters cleanly */
  }`;

/* the two layers smoothed (3x3 taps spread with the blur's size): the gathers' sample pattern leaves a fine grain in large blurs.
   The far layer only mixes texels of a similar blur (never a sharp one into a blurred one); the near layer is premultiplied */
const SMOOTH = COMMON + `
  uniform sampler2D tFar; uniform sampler2D tNear; uniform sampler2D tTileD; uniform vec2 uHalf; uniform float uNearPass;
  void main(){
    ivec2 p = ivec2(gl_FragCoord.xy), mx = ivec2(uHalf) - 1;
    if (uNearPass > 0.5) {
      float R = texelFetch(tTileD, p / 8, 0).r; vec4 c0 = texelFetch(tNear, p, 0);
      if (R < 6.0) { gl_FragColor = c0; return; }
      vec2 st = R * 0.07 * uOval / uHalf, uv = (vec2(p) + 0.5) / uHalf; vec4 acc = vec4(0.0); float ws = 0.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        float w = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
        acc += textureLod(tNear, uv + vec2(x, y) * st, 0.0) * w; ws += w;
      }
      gl_FragColor = acc / ws; return;
    }
    vec4 c0 = texelFetch(tFar, p, 0); float a = abs(c0.a);
    if (a < 6.0) { gl_FragColor = c0; return; }
    vec2 st = a * 0.07 * uOval * 0.5; vec3 acc = c0.rgb * 4.0; float ws = 4.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      if (x == 0 && y == 0) continue;
      vec4 s = texelFetch(tFar, clamp(p + ivec2(round(vec2(x, y) * st)), ivec2(0), mx), 0); /* whole texels: tested before mixed in */
      float w = (x == 0 || y == 0 ? 2.0 : 1.0) * clamp(1.0 - abs(s.a - c0.a) / (0.35 * a), 0.0, 1.0);
      acc += s.rgb * w; ws += w;
    }
    gl_FragColor = vec4(acc / ws, c0.a);
  }`;

const COMP = COMMON + `
  uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tFar; uniform sampler2D tNear;
  uniform vec2 uFull; uniform vec2 uHalf; uniform float uWeight;
  varying vec2 vUv;
  const int ST = 16;
  void main(){
    vec2 fp = vUv * uFull; ivec2 q = min(ivec2(fp), ivec2(uFull) - 1), mx = ivec2(uFull) - 1;
    float z = texelFetch(tDepth, q, 0).x; bool bg = isBg(z);
    float c = bg ? 0.0 : cocOf(viewD(z)), a = abs(c);
    vec3 sharp = texelFetch(tColor, q, 0).rgb, base = sharp;
    if (a > 0.5) {
      vec3 fine = sharp;
      if (a < 4.0) { /* a small blur, gathered at full size so the edge of the focus stays crisp */
        float ws = 1.0, rot = 6.2831853 * ign(gl_FragCoord.xy); fine = sharp;
        for (int i = 0; i < ST; i++) {
          vec2 o = tap(i, ST, a, rot); ivec2 sq = clamp(q + ivec2(round(o)), ivec2(0), mx);
          float sz = texelFetch(tDepth, sq, 0).x, cs = isBg(sz) ? 0.0 : cocOf(viewD(sz));
          if (cs < -0.5 && c >= -0.5) continue;
          float w = reach(o, abs(cs), cs >= 0.0);
          fine += texelFetch(tColor, sq, 0).rgb * w; ws += w;
        }
        fine /= ws;
      }
      /* the far layer at full size: the four half-size texels round here, weighted by how close their blur is to this pixel's */
      vec2 h = fp * 0.5 - 0.5; ivec2 h0 = ivec2(floor(h)); vec2 t = fract(h); ivec2 hx = ivec2(uHalf) - 1;
      vec3 far = vec3(0.0), close = vec3(0.0); float fw = 0.0, cd = 1e9;
      for (int i = 0; i < 4; i++) {
        ivec2 o = ivec2(i & 1, i >> 1); vec4 s = texelFetch(tFar, clamp(h0 + o, ivec2(0), hx), 0);
        float d = abs(s.a - c), w = (o.x == 1 ? t.x : 1.0 - t.x) * (o.y == 1 ? t.y : 1.0 - t.y) * clamp(1.0 - d / (0.35 * max(a, 2.0)), 0.0, 1.0);
        far += s.rgb * w; fw += w; if (d < cd) { cd = d; close = s.rgb; }
      }
      base = mix(fine, fw > 1e-4 ? far / fw : close, smoothstep(2.5, 4.0, a));
    }
    /* the near layer, softened over its neighbours (a small tent) */
    vec2 hs = 1.0 / uHalf, nu = fp * 0.5 / uHalf; /* the half-size picture is ceil(full / 2) wide: map by pixels, not by 0..1 */
    vec4 nr = textureLod(tNear, nu, 0.0) * 0.4 + (textureLod(tNear, nu + vec2(hs.x, hs.y), 0.0) + textureLod(tNear, nu + vec2(-hs.x, hs.y), 0.0)
      + textureLod(tNear, nu + vec2(hs.x, -hs.y), 0.0) + textureLod(tNear, nu - hs, 0.0)) * 0.15;
    float na = clamp(nr.a, 0.0, 1.0);
    /* the location photo is not tone mapped (it is already a picture): only the foreground over it is, then laid on once */
    gl_FragColor = vec4(bg ? (na > 0.0 ? nr.rgb / max(nr.a, 1e-4) : vec3(0.0)) : base * (1.0 - na) + nr.rgb, 1.0);
    #include <tonemapping_fragment>
    if (bg) gl_FragColor.rgb = mix(sharp, gl_FragColor.rgb, na);
    #include <colorspace_fragment>
    gl_FragColor.rgb *= uWeight;
  }`;

const OUT = `
  uniform sampler2D tAcc; varying vec2 vUv;
  void main(){
    gl_FragColor = vec4(textureLod(tAcc, vUv, 0.0).rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createDofKit(THREE) {
  const U = {
    tColor: { value: null }, tDepth: { value: null }, tPrep: { value: null }, tTile: { value: null }, tTileD: { value: null },
    tFar: { value: null }, tNear: { value: null }, tAcc: { value: null }, uNearPass: { value: 0 },
    uFull: { value: new THREE.Vector2(1, 1) }, uHalf: { value: new THREE.Vector2(1, 1) }, uTiles: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.05 }, uFar: { value: 2000 }, uFocus: { value: 5 }, uK: { value: 0 }, uMax: { value: 30 },
    uRound: { value: 1 }, uOval: { value: new THREE.Vector2(1, 1) }, uBgRaw: { value: 0 }, uWeight: { value: 1 },
  };
  const mat = (fs, o = {}) => new THREE.ShaderMaterial({ uniforms: U, vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: false, ...o });
  const M = { prep: mat(PREP), tile: mat(TILE), dilate: mat(DILATE), far: mat(FAR), near: mat(NEAR), smooth: mat(SMOOTH), comp: mat(COMP, { toneMapped: true }), out: mat(OUT, { toneMapped: true }) };
  /* adding a view into the sum: plain one-plus-one, the weight is in the colour */
  const add = mat(COMP, { toneMapped: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), M.prep); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sets = new WeakMap(), sums = new WeakMap(), draws = new WeakMap(); /* per renderer: its buffers; can it add half-float colour; can it draw the blur at all */
  const rtOpts = (filter) => ({ type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: filter, magFilter: filter });

  /* the target a shot is drawn into: smoothed edges, linear half-float colour, a depth texture */
  const shotTarget = (w, h) => {
    const t = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    t.depthTexture = new THREE.DepthTexture(w, h); t.depthTexture.type = THREE.UnsignedIntType; return t;
  };
  /* does the driver really take this target? Bound once and asked (a multisampled one is two framebuffers: the one drawn into and the one it is copied to) */
  const whole = (rd, t) => {
    const gl = rd.getContext(), keep = rd.getRenderTarget(), ok = () => gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    try { rd.setRenderTarget(t); if (!ok()) return false; const p = rd.properties.get(t); if (p.__webglMultisampledFramebuffer) { rd.state.bindFramebuffer(gl.FRAMEBUFFER, p.__webglFramebuffer); return ok(); } return true; }
    catch (x) { return false; } finally { rd.setRenderTarget(keep); if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); }
  };

  /* the buffers for one renderer at one size (kept, resized when the size changes) */
  function buffers(rd, w, h) {
    let s = sets.get(rd);
    const hw = Math.max(1, Math.ceil(w / 2)), hh = Math.max(1, Math.ceil(h / 2)), tw = Math.max(1, Math.ceil(hw / 8)), th = Math.max(1, Math.ceil(hh / 8));
    if (!s) {
      s = { shot: shotTarget(w, h), prep: new THREE.WebGLRenderTarget(hw, hh, rtOpts(THREE.NearestFilter)), far: new THREE.WebGLRenderTarget(hw, hh, rtOpts(THREE.NearestFilter)),
        near: new THREE.WebGLRenderTarget(hw, hh, rtOpts(THREE.LinearFilter)), farS: new THREE.WebGLRenderTarget(hw, hh, rtOpts(THREE.NearestFilter)),
        nearS: new THREE.WebGLRenderTarget(hw, hh, rtOpts(THREE.LinearFilter)), tile: new THREE.WebGLRenderTarget(tw, th, rtOpts(THREE.NearestFilter)),
        tileD: new THREE.WebGLRenderTarget(tw, th, rtOpts(THREE.NearestFilter)), acc: null, w: 0, h: 0 };
      sets.set(rd, s);
    }
    if (s.w !== w || s.h !== h) {
      s.shot.setSize(w, h); for (const k of ['prep', 'far', 'near', 'farS', 'nearS']) s[k].setSize(hw, hh); s.tile.setSize(tw, th); s.tileD.setSize(tw, th);
      if (s.acc) s.acc.setSize(w, h);
      s.w = w; s.h = h;
    }
    U.uFull.value.set(w, h); U.uHalf.value.set(hw, hh); U.uTiles.value.set(tw, th);
    return s;
  }
  const pass = (rd, m, target) => { quad.material = m; rd.setRenderTarget(target); rd.render(scene, cam); };

  /* the lens for the passes: L from lensBlur, scale (1 live; fillScale(n) for one view of the exact lens), near/far planes,
     bg (the location photo stays sharp), oval (anamorphic) */
  function setLens(L, o) {
    const sc = o.scale == null ? 1 : o.scale;
    U.uK.value = L.k * sc; U.uFocus.value = L.S;
    U.uMax.value = (o.scale == null ? L.max : Math.max(L.max, Math.min(L.k * 8, (L.longPx || 2000) * 0.25))) * sc; /* one exact-lens view: its own piece of the lens's blur, bounded */
    U.uNear.value = o.near; U.uFar.value = o.far; U.uRound.value = L.round; U.uBgRaw.value = o.bg ? 1 : 0;
    U.uOval.value.set(o.oval ? o.oval[0] : 1, o.oval ? o.oval[1] : 1);
  }

  return {
    /* the target a shot is drawn into before post(): linear half-float colour with a depth texture */
    target(rd, w, h) { return buffers(rd, w, h).shot; },
    /* the blur from the shot target onto the renderer's current target (null: the canvas, in its viewport), or added into the
       exact-lens sum with o.weight. Leaves the renderer on the target it was on. */
    post(rd, w, h, L, o) {
      const s = buffers(rd, w, h), keep = rd.getRenderTarget();
      setLens(L, o);
      U.tColor.value = s.shot.texture; U.tDepth.value = s.shot.depthTexture;
      try {
        pass(rd, M.prep, s.prep); U.tPrep.value = s.prep.texture;
        pass(rd, M.tile, s.tile); U.tTile.value = s.tile.texture;
        pass(rd, M.dilate, s.tileD); U.tTileD.value = s.tileD.texture;
        pass(rd, M.far, s.far); U.tFar.value = s.far.texture;
        pass(rd, M.near, s.near); U.tNear.value = s.near.texture;
        U.uNearPass.value = 0; pass(rd, M.smooth, s.farS); U.uNearPass.value = 1; pass(rd, M.smooth, s.nearS);
        U.tFar.value = s.farS.texture; U.tNear.value = s.nearS.texture;
        if (o.weight != null) { U.uWeight.value = o.weight; const ac = rd.autoClear; rd.autoClear = false; try { pass(rd, add, s.acc); } finally { rd.autoClear = ac; } }
        else { U.uWeight.value = 1; pass(rd, M.comp, keep); }
      } finally { U.uWeight.value = 1; quad.material = M.prep; rd.setRenderTarget(keep); }
    },
    /* the exact lens's sum: cleared here, filled by post(..., { weight }), shown by accEnd onto the canvas (its viewport) */
    accBegin(rd, w, h) {
      const s = buffers(rd, w, h);
      if (!s.acc) s.acc = new THREE.WebGLRenderTarget(w, h, rtOpts(THREE.NearestFilter));
      if (s.acc.width !== w || s.acc.height !== h) s.acc.setSize(w, h);
      const keep = rd.getRenderTarget(), kc = rd.getClearColor(new THREE.Color()), ka = rd.getClearAlpha();
      rd.setRenderTarget(s.acc); rd.setClearColor(0x000000, 0); rd.clear(true, false, false); rd.setClearColor(kc, ka); rd.setRenderTarget(keep);
    },
    accEnd(rd, w, h) {
      const s = buffers(rd, w, h); U.tAcc.value = s.acc.texture;
      try { pass(rd, M.out, null); } finally { U.tAcc.value = null; quad.material = M.prep; }
    },
    /* can this renderer add half-float colour? (the exact lens needs it; without it the live pass is used) */
    canSum(rd) {
      if (sums.has(rd)) return sums.get(rd);
      /* the extension alone is not trusted: bind a small half-float target once and ask the driver */
      const e = rd.extensions; let ok = e.has('EXT_color_buffer_float') || e.has('EXT_color_buffer_half_float');
      if (ok) ok = whole(rd, new THREE.WebGLRenderTarget(4, 4, rtOpts(THREE.NearestFilter)));
      sums.set(rd, ok); return ok;
    },
    /* can this renderer make the buffers of the blur at all? Asked once, with small ones of the same kinds (without them every picture would be blank) */
    canDraw(rd) {
      if (rd.getContext().isContextLost()) return true; /* (nobody can tell now) */
      if (!draws.has(rd)) draws.set(rd, whole(rd, shotTarget(4, 4)) && whole(rd, new THREE.WebGLRenderTarget(4, 4, rtOpts(THREE.LinearFilter))));
      return draws.get(rd);
    },
    has(rd) { return sets.has(rd); }, /* tests: are this renderer's buffers held? */
    /* frees one renderer's buffers (the export renderer's, when its memory is let go) */
    release(rd) { const s = sets.get(rd); if (!s) return; for (const k of ['shot', 'prep', 'far', 'near', 'farS', 'nearS', 'tile', 'tileD', 'acc']) if (s[k]) { if (k === 'shot' && s.shot.depthTexture) s.shot.depthTexture.dispose(); s[k].dispose(); } sets.delete(rd); },
  };
}
