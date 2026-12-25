/* ShotRef sky: cloud settings. Pure and import-free, so project.js can use cleanClouds. */
export const COVER = [['clear', 0, 'Clear'], ['few', 0.2, 'Few'], ['scattered', 0.42, 'Scattered'], ['mostly', 0.68, 'Mostly cloudy'], ['overcast', 1, 'Overcast']];
export const LOOKS = [['fluffy', 'Fluffy'], ['wispy', 'Wispy'], ['flat', 'Flat layer'], ['storm', 'Stormy']];
export const DRIFTS = [['still', 'Still'], ['slow', 'Slow'], ['breezy', 'Breezy'], ['fast', 'Fast']];
export const CLOUDS_NEW = { cover: 0.2, look: 'fluffy', drift: 'slow', dir: 90, soft: 0.5, seed: 1 };
export const CLOUDS_NONE = { ...CLOUDS_NEW, cover: 0 };

/* the COVER key closest to a stored value */
export function nearestCover(cover) {
  const c = typeof cover === 'number' && Number.isFinite(cover) ? cover : 0;
  let best = COVER[0];
  for (const e of COVER) if (Math.abs(e[1] - c) < Math.abs(best[1] - c)) best = e;
  return best[0];
}

/* a repaired copy; anything missing or bad falls back field by field to CLOUDS_NONE */
export function cleanClouds(raw) {
  const r = raw && typeof raw === 'object' ? raw : {}, D = CLOUDS_NONE;
  const num = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
  const dir = typeof r.dir === 'number' && Number.isFinite(r.dir) ? ((r.dir % 360) + 360) % 360 : D.dir;
  return {
    cover: num(r.cover, 0, 1, D.cover),
    look: LOOKS.some(l => l[0] === r.look) ? r.look : D.look,
    drift: DRIFTS.some(d => d[0] === r.drift) ? r.drift : D.drift,
    dir,
    soft: num(r.soft, 0, 1, D.soft),
    seed: Math.round(num(r.seed, 1, 9999, D.seed)),
  };
}

/* the light that cloud cover leaves: weaker sun, more fill, softer shadows. A layer over the saved settings, never written back;
   at cover 0 it returns them unchanged */
export function cloudLight(s) {
  const c = s.clouds && typeof s.clouds.cover === 'number' ? s.clouds.cover : 0, c2 = c * c;
  const soft = typeof s.shadowSoft === 'number' ? s.shadowSoft : 0.3;
  return { sunInt: s.sunInt * (1 - 0.8 * c2), ambInt: s.ambInt + 0.6 * c2, shadowSoft: c ? Math.min(1, soft + 0.7 * c) : soft };
}

/* one plain line for the Sky panel: what the sky is and what that does to the shadows, worked out from the light clouds really leave */
export function skyWording(clouds, settings) {
  const c = cleanClouds(clouds), key = nearestCover(c.cover), L = cloudLight({ ...settings, clouds: c });
  const sun = typeof settings.sunInt === 'number' ? settings.sunInt : 1;
  let sky = { clear: 'Clear sky', few: 'A few clouds', scattered: 'Partly cloudy', mostly: 'Mostly cloudy', overcast: 'Overcast' }[key];
  if (key !== 'clear') {
    if (c.look === 'storm') sky = key === 'overcast' ? 'Storm clouds everywhere' : 'Storm clouds';
    else if (c.look === 'wispy') sky = key === 'overcast' ? 'Thin cloud everywhere' : 'Wispy high clouds';
    else if (c.look === 'flat' && key !== 'overcast') sky = 'A flat layer of cloud';
  }
  const shadows = settings.shadows === false ? 'shadows off'
    : sun <= 0.05 || L.sunInt <= sun * 0.3 ? 'no hard shadows'
    : L.shadowSoft >= 0.75 ? 'soft shadows' : L.shadowSoft >= 0.55 ? 'softer shadows' : 'crisp shadows';
  return sky + ' · ' + shadows;
}

/* ---- the sky dome: gradient, clouds, sun glow and drift, painted by one shader ----
   A unit sphere drawn at the far plane around whichever camera renders it (rotation only), so it never clips,
   ignores where the camera stands and reads as background (depth 1) in the depth of field pass.
   Clouds sit on a plane above the camera: a view direction d meets it at d.xz / d.y. */
/* how far the cloud plane slides per second of shot time, in cloud-plane units (one unit = the cloud height) */
const DRIFT_SPEED = { still: 0, slow: 0.012, breezy: 0.045, fast: 0.13 };
const LOOK_ID = { fluffy: 0, wispy: 1, flat: 2, storm: 3 };

const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

/* the open sky in a direction, without its clouds and its sun: the dome paints it, and fog fades things into it (fogIntoSky).
   By degrees above the horizon: a frame at eye level only reaches 15 to 18 degrees up, so the colours change quickly
   (horizon to mid by 6, mid to top by 35) and that frame still reads light at the horizon, darker toward the top.
   storm 1: the open sky is darker overhead, and the low sun burns a warm band along the horizon, strongest on its own side */
const OPEN_SKY = `
vec3 openSky(vec3 d, vec3 top, vec3 mid, vec3 hor, vec3 sunCol, vec3 sunDir, float storm) {
  float el = degrees(asin(clamp(d.y, -1.0, 1.0)));
  vec3 col = el < 6.0 ? mix(hor, mid, smoothstep(0.0, 6.0, el)) : mix(mid, top, smoothstep(6.0, 35.0, el));
  if (storm > 0.5) {
    float side = 0.35 + 0.65 * pow(max(dot(normalize(d.xz + vec2(1e-5)), normalize(sunDir.xz + vec2(1e-4))), 0.0), 2.0);
    col *= mix(1.0, 0.62, smoothstep(4.0, 40.0, el));
    col = mix(col, sunCol, side * 0.62 * (1.0 - smoothstep(0.0, 13.0, el)) * smoothstep(-2.0, 0.5, el));
  }
  return col;
}`;

/* fog fades a thing into the sky right behind it, not into one colour: with one (the horizon's), a tree against a darker or warmer sky stood out as a
   pale cut-out (Ali, 2026-12-24). The clouds count by their mean colour; the sun's glow shines through, its disc does not. Below the horizon it goes on
   as the horizon looks there, glow and all, or the ground would end in a line. FOG: plain objects on purpose. three.js copies its own kinds (Color, Vector3) for every material but keeps these, so
   all materials share them; makeSkyDome fills them in. Call it once, before any material is drawn */
const rgb0 = () => ({ r: 0, g: 0, b: 0 });
const FOG = { fogTop: { value: rgb0() }, fogMid: { value: rgb0() }, fogHor: { value: rgb0() }, fogSun: { value: rgb0() }, fogCloud: { value: rgb0() }, fogSunDir: { value: { x: 0, y: 1, z: 0 } }, fogSky: { value: { x: 0, y: 0, z: 0 } } }; /* fogSky: how much of the sky the clouds hide, storm light, the sun's glow (less than 0: a moon's) */
export function fogIntoSky(ShaderChunk, ShaderLib) {
  const at = (k, a, b) => { if (!ShaderChunk[k].includes(a)) throw new Error('fog: ' + k + ' of three.js has changed'); ShaderChunk[k] = ShaderChunk[k].replace(a, b); };
  at('fog_pars_vertex', 'varying float vFogDepth;', 'varying float vFogDepth; varying vec3 vFogDir;');
  at('fog_vertex', 'vFogDepth = - mvPosition.z;', 'vFogDepth = - mvPosition.z; vFogDir = mvPosition.xyz * mat3( viewMatrix );');
  at('fog_pars_fragment', 'varying float vFogDepth;', `varying float vFogDepth; varying vec3 vFogDir;
uniform vec3 fogTop, fogMid, fogHor, fogSun, fogCloud, fogSunDir, fogSky;` + OPEN_SKY + `
vec3 fogBehind() {
  vec3 d = normalize(vFogDir), col = openSky(d, fogTop, fogMid, fogHor, fogSun, fogSunDir, fogSky.y);
  float hid = fogSky.x * smoothstep(0.0, 0.07, d.y), sd = max(dot(d, fogSunDir), 0.0); col = mix(col, fogCloud, hid);
  col += fogSun * (fogSky.z < 0.0 ? pow(sd, 160.0) * 0.18 * -fogSky.z : (pow(sd, 12.0) * 0.35 + pow(sd, 300.0) * 0.4) * fogSky.z) * (1.0 - hid * 0.9);
  return linearToOutputTexel(vec4(col, 1.0)).rgb;
}`);
  at('fog_fragment', 'fogColor, fogFactor', 'fogBehind(), fogFactor');
  for (const L of Object.values(ShaderLib)) if (L.uniforms && L.uniforms.fogColor) Object.assign(L.uniforms, FOG);
}

const SKY_FRAG = OPEN_SKY + `
uniform vec3 uTop, uMid, uHor, uLit, uShade, uSunCol, uSunDir;
uniform vec2 uWind, uDrift, uSeed;
uniform float uCover, uSoft, uLook, uNight, uGlow;
varying vec3 vDir;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
const mat2 ROT = mat2(1.6, 1.2, -1.2, 1.6); /* turns and doubles each octave, so the grid never lines up */
float fbm(vec2 p, int n) {
  float s = 0.0, a = 0.5, w = 0.0;
  for (int i = 0; i < 5; i++) { if (i >= n) break; s += a * vnoise(p); w += a; p = ROT * p + 17.0; a *= 0.5; }
  return s / w;
}
/* cloud density at a point of the cloud plane; spread so a threshold of 1 - cover covers about that much sky */
float density(vec2 q, int n) {
  if (uLook > 0.5 && uLook < 1.5) { vec2 side = vec2(-uWind.y, uWind.x); q = vec2(dot(q, uWind) * 0.25, dot(q, side) * 1.4); } /* wispy: long streaks along the wind */
  return clamp((fbm(q, n) - 0.5) * 2.3 + 0.5, 0.0, 1.0);
}
/* stormy: the same cloud with much bigger masses laid over it, so it gathers into heavy banks with ragged edges */
float stormDensity(vec2 q, int n) { return clamp(density(q, n) * 0.5 + density(q * 0.42 + 7.3, 4) * 0.8 - 0.13, 0.0, 1.0); }

void main() {
  vec3 d = normalize(vDir);
  float alpha = 0.0, storm = uLook > 2.5 ? 1.0 : 0.0;
  vec3 col = openSky(d, uTop, uMid, uHor, uSunCol, uSunDir, uNight < 0.5 && uCover > 0.0 ? storm : 0.0); /* (a clear sky stays clear, as the panel and the prompt say) */
  vec2 sunXZ = normalize(uSunDir.xz + vec2(1e-4));
  if (uCover > 0.0 && d.y > 0.0) {
    vec2 plane = d.xz / (d.y + 0.08) - uDrift;
    vec2 q = plane * 0.75 + uSeed;
    float dn = density(q, 5), a, thick;
    if (storm > 0.5) { /* stormy: big heavy masses with ragged edges */
      dn = stormDensity(q, 5);
      float s = 0.02 + uSoft * 0.16, th = mix(1.0 + s, -s, uCover);
      a = smoothstep(th - s, th + s, dn);
      thick = smoothstep(th, th + 0.3, dn);
    } else if (uLook > 1.5) { /* flat layer: a near-continuous sheet, thicker as cover grows */
      a = mix(0.82, 1.0, dn) * smoothstep(0.0, 0.15, uCover) * mix(0.45, 1.0, uCover);
      thick = 0.35 + 0.45 * uCover * dn;
    } else {
      float s = 0.03 + uSoft * 0.25, th = mix(1.0 + s, -s, uCover);
      a = smoothstep(th - s, th + s, dn);
      thick = smoothstep(th, th + 0.45, dn);
      if (uLook > 0.5) { a *= 0.78; thick *= 0.5; }
    }
    /* light: denser toward the sun means this side is in the cloud's own shade */
    vec2 toSun = normalize(uSunDir.xz + vec2(1e-4));
    float lit = storm > 0.5 ? clamp(0.5 + (dn - stormDensity(q + toSun * 0.16, 3)) * 4.2, 0.0, 1.0) : clamp(0.62 + (dn - density(q + toSun * 0.12, 3)) * 3.2, 0.0, 1.0);
    vec3 cc = mix(uShade, uLit, lit);
    cc = mix(cc, uShade, thick * 0.55);
    if (storm > 0.5) { /* near-black bases; only the thin edges catch the sun, and they catch its colour, more so low down on the sun's side */
      float low = 1.0 - smoothstep(0.02, 0.5, d.y), toward = pow(max(dot(normalize(d.xz + vec2(1e-5)), sunXZ), 0.0), 1.5);
      vec3 fire = mix(vec3(1.0), uSunCol, uNight > 0.5 ? 0.0 : 0.82) * (uNight > 0.5 ? 0.45 : 1.08);
      float rim = pow(lit, 1.7) * (1.0 - thick * 0.85) + (uNight > 0.5 ? 0.0 : 0.45 * low * (0.35 + 0.65 * toward) * (1.0 - thick * 0.5));
      cc = mix(uShade * 0.42, fire, clamp(rim, 0.0, 1.0));
    }
    alpha = a * smoothstep(0.0, 0.07, d.y);
    col = mix(col, cc, alpha);
  }
  float sd = dot(d, uSunDir);
  if (uNight > 0.5) col += uSunCol * pow(max(sd, 0.0), 160.0) * 0.18 * uGlow * (1.0 - alpha * 0.9); /* a faint moon glow */
  else {
    float disc = uSunDir.y < -0.02 ? 0.0 : smoothstep(0.9995, 0.9999, sd) * 3.0;
    float halo = pow(max(sd, 0.0), 12.0) * 0.35 + pow(max(sd, 0.0), 300.0) * 0.4;
    col += uSunCol * (disc + halo) * uGlow * (1.0 - alpha * 0.9); /* uGlow 0 in the studio: an indoor backdrop has no sun */
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeSkyDome(THREE) {
  const C = v => new THREE.Color(v);
  const u = {
    uTop: { value: C() }, uMid: { value: C() }, uHor: { value: C() }, uLit: { value: C() }, uShade: { value: C() }, uSunCol: { value: C() },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uWind: { value: new THREE.Vector2(1, 0) }, uDrift: { value: new THREE.Vector2() }, uSeed: { value: new THREE.Vector2() },
    uCover: { value: 0 }, uSoft: { value: 0.5 }, uLook: { value: 0 }, uNight: { value: 0 }, uGlow: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -1; mesh.raycast = () => {}; mesh.name = 'skyDome';
  let clouds = cleanClouds(null), time = 0, speed = null;
  const drift = () => { const k = (speed ?? DRIFT_SPEED[clouds.drift] ?? 0) * time; u.uDrift.value.copy(u.uWind.value).multiplyScalar(k); };
  /* what fog needs to know of the sky (fogIntoSky): the clouds' mean colour, worked out as the shader does with average clouds */
  const mean = C(), copy = (to, c) => { to.r = c.r; to.g = c.g; to.b = c.b; };
  const tellFog = () => {
    const c = u.uCover.value, look = u.uLook.value, night = u.uNight.value > 0.5, storm = look === 3; let hid, thick;
    if (look === 2) { hid = 0.92 * Math.min(1, c / 0.15) * (0.45 + 0.55 * c); thick = 0.35 + 0.22 * c; } else { hid = look === 1 ? c * 0.78 : c; thick = 0.4 * c * (look === 1 ? 0.5 : 1); }
    mean.copy(u.uShade.value);
    if (storm) { const sunny = C('#ffffff').lerp(u.uSunCol.value, night ? 0 : 0.82).multiplyScalar(night ? 0.45 : 1.08); mean.multiplyScalar(0.42).lerp(sunny, 0.18); } else mean.lerp(u.uLit.value, 0.62).lerp(u.uShade.value, thick * 0.55);
    copy(FOG.fogTop.value, u.uTop.value); copy(FOG.fogMid.value, u.uMid.value); copy(FOG.fogHor.value, u.uHor.value); copy(FOG.fogSun.value, u.uSunCol.value); copy(FOG.fogCloud.value, mean);
    const d = u.uSunDir.value, s = FOG.fogSunDir.value, k = FOG.fogSky.value; s.x = d.x; s.y = d.y; s.z = d.z; k.x = hid; k.y = storm && !night && c > 0 ? 1 : 0; k.z = u.uGlow.value * (night ? -1 : 1);
  };
  return {
    mesh,
    uniforms: u,
    /* any subset of { sky, clouds, speed, sunDir, sunColor, night, glow } (speed: the wind's, how fast the clouds slide; dull 1: a rain sky, one even grey with hardly a cloud's edge in it; glow 0 hides the sun disc and halo) */
    update(o) {
      if (o.speed != null) speed = o.speed;
      if (o.sky != null) {
        const base = C(o.sky);
        u.uMid.value.copy(base); u.uTop.value.copy(base).multiplyScalar(0.72); u.uHor.value.copy(base).lerp(C('#ffffff'), 0.32);
      }
      if (o.night != null) u.uNight.value = o.night ? 1 : 0;
      if (o.glow != null) u.uGlow.value = o.glow ? 1 : 0;
      if (o.sunColor != null || o.night != null || o.sky != null) {
        const night = u.uNight.value > 0.5;
        if (o.sunColor != null) u.uSunCol.value.set(o.sunColor);
        u.uLit.value.copy(night ? C('#2a3142').multiplyScalar(1.5) : C('#ffffff').lerp(u.uSunCol.value, 0.35));
        u.uShade.value.copy(night ? C('#2a3142') : u.uMid.value.clone().multiplyScalar(0.75));
        if (o.dull && !night) { u.uLit.value.lerp(u.uMid.value, 0.8 * o.dull); u.uShade.value.lerp(u.uMid.value, 0.6 * o.dull); u.uTop.value.lerp(u.uMid.value, 0.7 * o.dull); }
      }
      if (o.sunDir) u.uSunDir.value.copy(o.sunDir).normalize();
      if (o.clouds) {
        clouds = cleanClouds(o.clouds);
        const a = clouds.dir * Math.PI / 180, s = clouds.seed;
        u.uWind.value.set(Math.sin(a), Math.cos(a)); /* the compass bearing the clouds drift toward, like the sun's direction */
        u.uSeed.value.set((s * 17.13) % 251, (s * 9.71) % 241);
        u.uCover.value = clouds.cover; u.uSoft.value = clouds.soft; u.uLook.value = LOOK_ID[clouds.look] || 0;
        drift();
      }
      tellFog();
    },
    setTime(t) { time = Number.isFinite(t) ? t : 0; drift(); },
    get time() { return time; },
  };
}

/* the sky as the prompt says it; '' when clear */
export function skyPhrase(clouds) {
  const c = cleanClouds(clouds), key = nearestCover(c.cover);
  if (key === 'clear') return '';
  let s = c.look === 'storm' ? 'Dark storm clouds'
    : key === 'overcast' ? 'Overcast grey sky'
    : c.look === 'wispy' ? 'Wispy high clouds'
    : c.look === 'flat' ? 'A thin grey cloud layer'
    : key === 'few' ? 'A few clouds' : key === 'scattered' ? 'Partly cloudy sky' : 'Mostly cloudy sky';
  if (c.drift === 'breezy' || c.drift === 'fast') s += ', clouds drifting';
  return s;
}
