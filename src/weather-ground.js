/* ShotRef weather on the ground: wet and shining, or white and deep (weather-draw.js draws what falls and owns the shelter picture used here).
   - groundCloth(material): the floor, roads, tiles and low boxes go dark and wet, or white, in patches that stay put in the world.
   - the mirror: the scene drawn once more from under the floor, which the wet shows, blurred on damp ground and clear in puddles.
   - rings, splashes and wheel spray, footprints and tyre tracks: every one a pure function of shot time, worked out from where the drops land and from
     the whole shot's steps and wheel tracks (main.js wxTrails), never simulated from frame to frame: any frame looks the same however it is reached.
   - deep snow: a real surface over the ground, so feet and wheels stand in it. */
import { Box3, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, CustomBlending, DepthTexture, DoubleSide, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Matrix4, MaxEquation, Mesh, MeshStandardMaterial, OneFactor, OrthographicCamera, PerspectiveCamera, Scene, ShaderMaterial, Sphere, UnsignedByteType, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget } from 'three';

export const STAMP_HALF = 20, STAMP_PX = 2048, BASE_HALF = 42, BASE_PX = 1024; /* metres to each side of the camera's patch of ground, and pixels */
export const CARS = 12; /* vehicles near the camera whose bodies press the snow down */
const BASE_UP = 2, BASE_FAR = 2.2, LAYER = 5;
export const LOW = 6; /* the layer that takes what is flat on the floor out of the mirror (the sun's shadow camera keeps it) */

export const NOISE = `
float gHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float gNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y); }
float gPatch(vec2 g) { return gNoise(g * 0.31) * 0.55 + gNoise(g * 1.13 + 7.0) * 0.3 + gNoise(g * 4.7 + 3.0) * 0.15; }
`;
/* the materials that take the weather (cloth()): kept here, not as a note on them, which a model file could bring along */
export const CLOTHS = new WeakSet();
export const SHARED = `
uniform vec3 uGround, uGroundSky; uniform mat4 uShelter; uniform highp sampler2D tShelter; uniform float uUnder, uWxT;
uniform sampler2D tStamp; uniform vec3 uStamp;
` + NOISE + `
/* snow scatters the whole sky's light: without this it was brown as mud under a low sun (uGround.z: how much of that light the scene leaves out, 0 under a bright or grey sky) */
vec3 gSnowGlow(vec3 white, float s) { return white * mix(uGroundSky, vec3(dot(uGroundSky, vec3(0.3, 0.59, 0.11))), 0.35) * uGround.z * s; }
float gRoof(vec3 p) { vec3 q = (uShelter * vec4(p, 1.0)).xyz * 0.5 + 0.5; return q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0 && texture2D(tShelter, q.xy).r < q.z - 0.0128 ? 1.0 : 0.0; }
float gOpen(vec3 p) { /* 1 in the open, 0 under anything more than 2.3 m up */
  if (uUnder < 0.5) return 1.0;
  float n = 0.0, snow = step(0.5, uGround.y); if (snow > 0.5) p.xz += (vec2(gNoise(p.xz * 3.0), gNoise(p.xz * 3.0 + 4.3)) - 0.5) * 0.7;
  for (int i = 0; i < 4; i++) n += 0.25 * gRoof(p + mix(0.2, 0.45, snow) * vec3(i < 2 ? -1.0 : 1.0, 0.0, i == 0 || i == 2 ? -1.0 : 1.0));
  if (snow > 0.5) { float far = 0.0; for (int i = 0; i < 4; i++) far += 0.25 * gRoof(p + 1.1 * vec3(i == 0 ? -1.0 : i == 1 ? 1.0 : 0.0, 0.0, i == 2 ? -1.0 : i == 3 ? 1.0 : 0.0)); n *= 0.25 + 0.75 * far; } /* snow drifts in a metre: a tree is no roof with a sharp edge */
  return 1.0 - n;
}
vec4 gStamp(vec2 g) { vec2 q = (g - uStamp.xy) / uStamp.z * 0.5 + 0.5; return uStamp.z > 0.0 && q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 ? texture2D(tStamp, q) : vec4(0.0); }
`;
/* the height of what lies on the floor at a place: 0 the floor itself, -1 nothing there at all (no floor is drawn, or a location photo stands in for it) */
const BASE = `
uniform highp sampler2D tBase; uniform vec3 uBase; uniform float uFloor;
float sBase(vec2 g) { vec2 q = (g - uBase.xy) / uBase.z * 0.5 + 0.5; float h = -1.0; if (uBase.z > 0.0 && q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) h = ${BASE_UP.toFixed(1)} - texture2D(tBase, vec2(q.x, 1.0 - q.y)).r * ${BASE_FAR.toFixed(1)}; return h < -0.001 || h > 0.35 ? (uFloor > 0.5 ? 0.0 : -1.0) : max(h, 0.0); }
bool touches(vec3 p) { return p.y < max(0.0, sBase(p.xz)) + 0.07; } /* a foot or a wheel on the ground, not above it */
`;
const CLOTH = 'varying vec3 vGW, vGN;\n' + SHARED + `
uniform sampler2D tMirror; uniform mat4 uMirror; uniform vec4 uMirrorK; /* on, blur steps to take off for its size, how hard it rains, how wide the picture is for its height */
vec2 gRings(vec2 g, float cell, float seed) { /* the slope of one ring to a cell, each on its own clock */
  vec2 i = floor(g / cell), c = (g / cell - i); float h = gHash(i + seed), clock = uWxT * (1.3 + h) + h * 17.0, k = floor(clock), u = clock - k;
  if (gHash(i * 1.7 + seed + k * 0.37) > 0.25 + 0.75 * uMirrorK.z) return vec2(0.0);
  vec2 at = c - (0.32 + 0.36 * vec2(gHash(i + k * 1.31 + seed), gHash(i.yx + k * 2.17 + seed))); float r = length(at), front = u * 0.32;
  float x = (r - front) / 0.045, wave = -x * exp(-x * x) * (1.0 - u) * (1.0 - u) * smoothstep(0.0, 0.03, r);
  return at / max(r, 1e-3) * wave;
}`;
const SURFACE = `
#include <roughnessmap_fragment>
float gWet = 0.0, gPud = 0.0, gSnow = 0.0; vec2 gSlope = vec2(0.0);
if (uGround.x > 0.0 && vGN.y > 0.7 * length(vGN) && vGW.y < 0.35) {
  vec2 g = vGW.xz; float n = gPatch(g), open = gOpen(vGW), px = max(fwidth(g.x), fwidth(g.y));
  if (uGround.y < 0.5) { /* rain: damp patches join up, then water stands in the low ones */
    gWet = smoothstep(n - 0.3, n + 0.15, uGround.x * 1.15) * open;
    gPud = smoothstep(-0.055, 0.075, uGround.x * 0.48 - n) * open;
    vec4 st = gStamp(g); gWet *= 1.0 - 0.35 * st.b * (1.0 - gPud); /* wheels press the film out for a moment */
    diffuseColor.rgb *= mix(1.0, 0.5, gWet) * mix(1.0, 0.55, gPud);
    roughnessFactor = mix(roughnessFactor, mix(0.36, 0.08, gPud), gWet);
    /* the water's slope: rings where drops land, a slow shiver, the grain of the ground through a thin film. What is too small to see fades out */
    float near = 1.0 - smoothstep(0.012, 0.05, px);
    if (near > 0.0) gSlope += near * (gRings(g, 0.23, 0.0) + gRings(g + 5.3, 0.31, 3.0) + 0.8 * gRings(g + 1.7, 0.17, 9.0)) * mix(0.09, 0.62, gPud) * (0.4 + 0.6 * uMirrorK.z);
    vec2 w = g * 8.0 + uWxT * vec2(1.3, 0.9), v = g.yx * 10.3 - uWxT * vec2(1.0, 1.6); float far = 1.0 - smoothstep(0.03, 0.2, px);
    gSlope += far * (vec2(gNoise(w), gNoise(w + 31.7)) - vec2(gNoise(v + 11.1), gNoise(v + 57.3))) * mix(0.018, 0.014, gPud);
    vec2 q = g * 70.0; gSlope += (1.0 - smoothstep(0.004, 0.02, px)) * (vec2(gNoise(q), gNoise(q + 19.3)) - 0.5) * 0.22 * (1.0 - gPud);
    if (uStamp.z > 0.0) { float e = 0.03; vec4 a = gStamp(g + vec2(e, 0.0)), b = gStamp(g + vec2(0.0, e)); gSlope += vec2((a.r - a.g) - (st.r - st.g), (b.r - b.g) - (st.r - st.g)) * mix(0.15, 0.38, gPud); }
    gSlope *= gWet;
  } else {
    /* a thin, even dusting first, then patches that close up; what lies under it (a kerb, a road) keeps showing through a little */
    vec2 q = g * 21.0; float far = smoothstep(0.25, 0.9, px * 21.0), dust = clamp(uGround.x * 1.7, 0.0, 0.42) * smoothstep(0.15, 0.7, n) * mix(0.75 + 0.5 * gNoise(q), 1.0, far);
    float s = max(smoothstep(n - 0.1, n + 0.1, uGround.x * 1.3 - 0.2) * 0.9, dust) * open;
    vec4 st = gStamp(g); s *= 1.0 - 0.6 * st.r; gSnow = s;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.89) * (0.94 + 0.1 * n), s); roughnessFactor = mix(roughnessFactor, 1.0, s);
  }
}`;
const NORMAL = `
#include <normal_fragment_maps>
if (gWet > 0.0) normal = normalize(normal - mat3(viewMatrix) * vec3(gSlope.x, 0.0, gSlope.y));`;
const SHEEN = `
#include <opaque_fragment>
if (gWet > 0.0) { /* what the wet shows: more of it the flatter you look at it */
  float up = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), f = 0.02 + 0.98 * pow(1.0 - up, 4.0);
  if (uMirrorK.x > 0.5) {
    /* raised ground (a pavement) mirrors about its own height: what stands on it meets its reflection. down: which way that runs in the picture (a rolled camera) */
    vec3 at = vGW - vec3(0.0, 2.0 * max(vGW.y, 0.0), 0.0); vec4 q = uMirror * vec4(at, 1.0), q2 = uMirror * vec4(at - vec3(0.0, 0.05 * distance(at, cameraPosition), 0.0), 1.0);
    vec2 uv = q.xy / q.w, asp = vec2(1.0 / uMirrorK.w, 1.0), down = (q2.xy / q2.w - uv) / asp, to = normalize(vGW.xz - cameraPosition.xz + 1e-5); down = length(down) > 1e-5 ? normalize(down) : vec2(0.0, 1.0);
    uv += (vec2(down.y, -down.x) * dot(gSlope, vec2(-to.y, to.x)) + down * dot(gSlope, to) * 1.6) * 0.16 * asp;
    /* damp ground smears it, mostly up and down, as rough ground does; standing water keeps it clear */
    float lod = max(0.0, mix(4.4, 1.2, gPud) - uMirrorK.y), tall = mix(0.085, 0.004, gPud); vec3 sum = vec3(0.0); float all = 0.0;
    for (int i = -3; i <= 3; i++) { float x = float(i) / 3.0, w = 1.0 - 0.7 * x * x; sum += w * min(textureLod(tMirror, clamp(uv + down * asp * x * tall, 0.002, 0.998), lod).rgb, vec3(12.0)); all += w; }
    gl_FragColor.rgb = mix(gl_FragColor.rgb, sum / all, gWet * f * mix(0.72, 0.94, gPud));
  } else gl_FragColor.rgb = mix(gl_FragColor.rgb, uGroundSky * mix(1.0, 0.45, smoothstep(0.0, 0.45, up)), gWet * f * mix(0.3, 0.75, gPud));
}`;

/* the snow's surface: how high it stands at a place. Fresh snow lies in soft mounds, thins out under a roof, and is pressed down where someone
   walked or drove. A low camera is never buried */
const SNOW = SHARED + BASE + `
varying vec3 vSW; varying float vOpen, vHigh, vLow;
float sDeep(vec2 g, float low, vec4 st) {
  float k = uGround.x, most = 0.3 * smoothstep(0.3, 1.0, k), d = most * smoothstep(0.0, 0.4, k * 1.3 - 0.2 - gPatch(g)) * (0.34 + 0.72 * gNoise(g * 0.55 + 4.0) + 0.32 * gNoise(g * 1.7) + 0.09 * gNoise(g * 5.1));
  d = d * (1.0 - 0.78 * st.r) + 0.2 * most * st.g * step(0.02, d);
  float away = distance(g, cameraPosition.xz); return min(d, mix(max(0.0, cameraPosition.y - 0.16 - low), 1.0, smoothstep(1.0, 3.5, away)));
}
vec4 sSoft(vec2 g) { float e = 0.032; return 0.25 * (gStamp(g + vec2(e, e)) + gStamp(g + vec2(-e, e)) + gStamp(g + vec2(e, -e)) + gStamp(g - vec2(e, e))); } /* (the sheet's squares are coarser than a shoe's edge: they take it softened, the light on it stays sharp) */
`;

/* (only the surface's shape needs this: nobody sees the snow under a car) */
const UNDER = `uniform vec4 uCar[${CARS}], uCarB[${CARS}];
float under(vec2 g, float d) {
  for (int i = 0; i < ${CARS}; i++) { if (uCarB[i].x <= 0.0) break; vec2 r = g - uCar[i].xy, q = abs(vec2(r.x * uCar[i].z - r.y * uCar[i].w, r.x * uCar[i].w + r.y * uCar[i].z)) - uCarB[i].xy; d = min(d, uCarB[i].z + 3.0 * max(0.0, max(q.x, q.y))); }
  return d;
}`;

const RAIN_COL = `uniform vec3 uCol, uFogCol; varying float vA, vFog;`;
/* one splash: a few droplets thrown up from where a drop lands, and the little crown they leave */
const splash = (many, least, more, wide) => RAIN_COL + `
varying vec2 vQ; varying float vU, vSeed; float h1(float x) { return fract(sin(x * 91.7 + vSeed * 57.3) * 4731.31); }
void main() {
  float a = 0.0, r = 0.25 + 0.75 * vU;
  for (int i = 0; i < ${many}; i++) { float x = float(i); vec2 v = vec2((h1(x + 1.0) - 0.5) * ${wide}, 1.5 + 1.5 * h1(x + 7.0)), at = vec2(v.x * vU, v.y * vU - 2.3 * vU * vU); a = max(a, (0.4 + 0.6 * h1(x + 3.0)) * (1.0 - smoothstep(0.0, ${least} + ${more} * h1(x + 5.0), length(vQ - at)))); }
  a = max(a, 0.35 * (1.0 - smoothstep(0.0, 0.16, abs(length(vQ / vec2(r, r * 0.3)) - 1.0))) * (1.0 - vU));
  a *= vA * (1.0 - vU * vU); if (a < 0.01) discard;
  gl_FragColor = vec4(mix(uCol, uFogCol, vFog * 0.7), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SPLASH_FRAG = splash(5, '0.07', '0.09', '2.6'), STEP_FRAG = splash(16, '0.022', '0.035', '3.4');
const PLACE = BASE + `
uniform mat4 uShelter, uShelterInv; uniform highp sampler2D tShelter; uniform vec3 uCentre; uniform float uWxT, uFogK, uStrength; uniform vec2 uRes;
void quad(vec3 at, vec2 size, vec2 corner, float lift, float least) { /* a card facing the camera, standing on its place; one smaller than a pixel can show gets fainter */
  vec4 v = modelViewMatrix * vec4(at, 1.0); float d = -v.z; if (d < 0.2) return;
  float px = size.x * projectionMatrix[1][1] * 0.5 * uRes.y / d, k = max(1.0, least / max(px, 1e-3)); vA *= 1.0 / (k * k);
  v.xy += corner * size * min(k, 3.0) + vec2(0.0, lift * size.y); v.z += 0.02; gl_Position = projectionMatrix * v; vFog = 1.0 - exp(-uFogK * uFogK * d * d); vA *= 1.0 - smoothstep(30.0, 60.0, d);
}
bool roofed(vec3 p) { vec3 q = (uShelter * vec4(p, 1.0)).xyz * 0.5 + 0.5; return q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0 && texture2D(tShelter, q.xy).r < q.z - 0.0128; }
`;
const SPLASH_VERT = RAIN_COL + PLACE + NOISE + `
attribute vec4 seed; varying vec2 vQ; varying float vU, vSeed;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vA = uStrength; vFog = 0.0;
  float clock = uWxT / (0.24 + 0.16 * seed.w) + seed.z * 13.0, k = floor(clock); vU = clock - k; vSeed = seed.w + mod(k, 61.0) * 0.137;
  vec2 b = vec2(gHash(seed.xy * 91.0 + mod(k, 997.0)), gHash(seed.yx * 77.0 + mod(k, 991.0) * 1.3)) * 22.0, g = uCentre.xz + mod(b - uCentre.xz, 22.0) - 11.0;
  /* along the way it falls, the first thing it meets: the ground, or a roof, a bonnet, a table */
  vec3 at = vec3(g.x, 0.02, g.y); vec4 q = uShelter * vec4(at, 1.0); vec2 uv = q.xy * 0.5 + 0.5; float z = texture2D(tShelter, uv).r;
  if (z < q.z * 0.5 + 0.5 - 0.00006) at = (uShelterInv * vec4(q.xy, z * 2.0 - 1.0, 1.0)).xyz;
  float edge = max(abs(g.x - uCentre.x), abs(g.y - uCentre.z)) / 11.0; vA *= 1.0 - smoothstep(0.8, 1.0, edge);
  float s = 0.018 + 0.034 * seed.y * seed.y; vA *= 0.45 + 0.55 * seed.x; vQ = position.xy * vec2(1.6, 1.0) + vec2(0.0, 0.7); quad(at, vec2(s * 1.6, s), position.xy, 0.7, 1.4);
}`;
/* feet: a bigger splash at each step on wet ground */
const STEP_VERT = RAIN_COL + PLACE + `
attribute vec4 at, more; varying vec2 vQ; varying float vU, vSeed;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vA = 0.0; vFog = 0.0; vSeed = more.w; vU = (uWxT - at.w) / 0.34; if (vU < 0.0 || vU > 1.0 || roofed(at.xyz) || !touches(at.xyz)) return;
  vA = uStrength * clamp(0.35 + more.z * 0.2, 0.0, 1.0); float s = 0.075 + 0.03 * min(more.z, 4.0); vQ = position.xy * vec2(1.6, 1.0) + vec2(0.0, 0.7); quad(at.xyz, vec2(s * 1.6, s), position.xy, 0.7, 1.4);
}`;
/* wheels: puffs of fine spray (or snow dust) left behind them, more the faster they go */
const SPRAY_VERT = RAIN_COL + PLACE + `
attribute vec4 at, more; varying vec2 vQ; varying float vU, vSeed;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = position.xy; vA = 0.0; vFog = 0.0; vSeed = more.w; float life = 0.45 + 0.35 * more.w, age = uWxT - at.w; vU = age / life; if (vU < 0.0 || vU > 1.0 || roofed(at.xyz) || !touches(at.xyz)) return;
  float go = smoothstep(2.5, 16.0, more.z); if (go <= 0.0) return;
  vec3 p = at.xyz + vec3(more.x, 0.0, more.y) * more.z * 0.22 * (1.0 - exp(-3.0 * age)) / 3.0 + vec3(-more.y, 0.0, more.x) * (fract(more.w * 7.31) - 0.5) * (0.8 + 1.6 * go) * age + vec3(0.0, 0.05 + (0.5 + 0.9 * go) * age - 1.2 * age * age, 0.0);
  float s = mix(0.09, 0.24 + 0.3 * go, sqrt(vU)); vA = uStrength * go * 0.17 * (1.0 - vU) * smoothstep(0.0, 0.08, vU); quad(p, vec2(s), position.xy, 0.0, 1.0);
}`;
const SPRAY_FRAG = RAIN_COL + NOISE + `
varying vec2 vQ; varying float vU, vSeed;
void main() {
  /* fine drops thrown apart, in a thin mist */
  float r = length(vQ), a = 0.6 * vA * (1.0 - smoothstep(0.0, 1.0, r)) * (0.2 + 1.3 * gNoise(vQ * 4.2 + vSeed * 40.0)) * (0.5 + gNoise(vQ * 13.0 + vSeed * 90.0)), drops = 0.0;
  for (int i = 0; i < 12; i++) { vec2 h = vec2(gHash(vec2(float(i) * 3.7, vSeed * 91.0)), gHash(vec2(vSeed * 53.0, float(i) * 5.1))) * 2.0 - 1.0, q = vQ - h * (0.3 + 0.6 * vU); drops = max(drops, 1.0 - smoothstep(0.0, 0.012 + 0.016 * fract(h.x * 7.0), length(q * vec2(1.0, 0.55)))); }
  a = max(a, drops * min(0.4, vA * 2.4) * (1.0 - vU));  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(uCol * 0.8, uFogCol, vFog * 0.7), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/* what feet and wheels leave, seen from above: in snow r is how far it is pressed and g the ridge beside it; in rain r and g are the crest and the trough
   of the water, b the film pushed aside */
const STAMP_VERT = BASE + `
attribute vec4 a0, a1, a2; uniform vec3 uStamp; uniform float uWxT, uSnow; varying vec2 vQ, vG; varying vec4 vM; /* a2: height, the moment a stretch begins */
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vM = vec4(0.0); vG = vec2(0.0); vec2 at;
  if (!touches(vec3(a0.x, a2.x, a0.y))) return;
  if (a1.w < 0.5) { /* a step: place, heading, moment */
    float age = uWxT - a0.w; if (age < 0.0 || (uSnow < 0.5 && age > 1.1)) return;
    float s = uSnow > 0.5 ? 0.24 : 0.75; vec2 f = vec2(sin(a0.z), cos(a0.z)); vQ = position.xy * s; at = a0.xy + vec2(f.y, -f.x) * vQ.x + f * vQ.y; vM = vec4(0.0, age, a1.x, 0.0);
  } else { /* a stretch of wheel track: from, to, moment, width and distance so far */
    float age = max(0.0, uWxT - a1.x), so = clamp((uWxT - a2.y) / max(1e-5, a1.x - a2.y), 0.0, 1.0); if (so <= 0.0 || (uSnow < 0.5 && (a1.w > 1.5 || age > 1.6))) return; /* (as far as the wheel has come) */
    vec2 d = a0.zw - a0.xy; float len = max(length(d), 1e-4), wide = a1.y * 2.8; d /= len; len *= so; vQ = vec2(position.x * wide, (position.y * 0.5 + 0.5) * len); at = a0.xy + d * (vQ.y + position.y * 0.02) + vec2(d.y, -d.x) * vQ.x; vM = vec4(a1.w, age, a1.y, a1.z + vQ.y);
  }
  vG = at; gl_Position = vec4((at - uStamp.xy) / uStamp.z, 0.0, 1.0);
}`;
const STAMP_FRAG = NOISE + `
uniform float uSnow; varying vec2 vQ, vG; varying vec4 vM;
void main() {
  vec4 o = vec4(0.0);
  if (vM.x < 0.5) {
    if (uSnow > 0.5) { float a = length((vQ - vec2(0.0, 0.055)) / vec2(0.058, 0.1)), b = length((vQ + vec2(0.0, 0.085)) / vec2(0.047, 0.062)), d = min(a, b); d += (gNoise(vG * 34.0) - 0.5) * 0.3; o.r = 1.0 - smoothstep(0.7, 1.4, d); o.g = smoothstep(1.0, 1.5, d) * (1.0 - smoothstep(1.5, 2.3, d)); }
    else { float r = length(vQ), u = vM.y / 1.1, x = (r - 0.05 - 0.62 * u) / 0.05, w = cos(x * 2.2) * exp(-x * x * 0.35) * (1.0 - u) * (1.0 - u); o.r = max(0.0, w); o.g = max(0.0, -w); }
  } else {
    float x = abs(vQ.x) / vM.z; if (uSnow > 0.5) x += (gNoise(vG * 5.0) - 0.5) * 0.4 + (gNoise(vG * 17.0) - 0.5) * 0.22; /* (snow crumbles in along the edge) */
    if (uSnow > 0.5 && vM.x > 1.5) o.r = 0.3 * (1.0 - smoothstep(0.55, 1.05, x));
    else if (uSnow > 0.5) { o.r = (1.0 - smoothstep(0.7, 1.5, x)) * (0.92 + 0.08 * step(0.5, fract(vM.w * 9.0 + x * 0.6))); o.g = smoothstep(1.0, 1.6, x) * (1.0 - smoothstep(1.7, 2.7, x)) * (0.4 + 0.9 * gNoise(vG * 7.0)); }
    else o.b = (1.0 - smoothstep(0.8, 1.2, x)) * (1.0 - vM.y / 1.6);
  }
  gl_FragColor = o;
}`;

const CORNERS = () => new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3);
const cards = attrs => { const g = new InstancedBufferGeometry(); g.setAttribute('position', CORNERS()); g.setIndex([0, 1, 2, 0, 2, 3]); let n = 0; for (const [k, a] of Object.entries(attrs)) { g.setAttribute(k, new InstancedBufferAttribute(a, 4)); n = a.length / 4; } g.instanceCount = n; return g; };
const MOST_SPLASHES = 5200, CHUNK = 4096;
/* long shots leave many marks: they are kept in pieces that know their place and time, so a picture draws only those it can show */
function pieces(attrs, when, xz) {
  const first = Object.values(attrs)[0], n = first.length / 4, out = [];
  for (let i = 0; i < n; i += CHUNK) {
    const part = {}, e = Math.min(n, i + CHUNK), box = [1e9, 1e9, -1e9, -1e9]; let t0 = 1e9, t1 = -1e9; for (const k in attrs) part[k] = attrs[k].slice(i * 4, e * 4);
    for (let q = i; q < e; q++) { const [a, b] = when(q); t0 = Math.min(t0, a); t1 = Math.max(t1, b); const [x, z] = xz(q); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z); }
    out.push({ geo: cards(part), t0, t1, box });
  }
  return out;
}
const nearBy = (p, c, r) => p.box[0] < c.x + r && p.box[2] > c.x - r && p.box[1] < c.z + r && p.box[3] > c.z - r;

/* u: the falling weather's uniforms (the shelter is shared); hideForMirror(), hideForBase(): hide what a puddle must not show, and all but what lies on the floor, and return what puts it back */
export function makeGround({ scene, u, hideForMirror, hideForBase }) {
  const V = v => ({ value: v }), gu = { uGround: V(new Vector3()), uGroundSky: V(new Color()), uShelter: u.uShelter, tShelter: u.tShelter, uUnder: V(0), uWxT: V(0), uFloor: V(1), tMirror: V(null), uMirror: V(new Matrix4()), uMirrorK: V(new Vector4(0, 0, 0, 1)) /* (a new Vector4 starts with w at 1) */, tStamp: V(null), uStamp: V(new Vector3()), tBase: V(null), uCar: V(Array.from({ length: CARS }, () => new Vector4())), uCarB: V(Array.from({ length: CARS }, () => new Vector4())), uBase: V(new Vector3()) };
  const fx = { uShelter: u.uShelter, uShelterInv: V(new Matrix4()), tShelter: u.tShelter, uCentre: u.uCentre, uWxT: gu.uWxT, tBase: gu.tBase, uBase: gu.uBase, uFloor: gu.uFloor, uFogK: u.uFogK, uRes: u.uRes, uCol: u.uCol, uFogCol: u.uFogCol };
  const card = (vertexShader, fragmentShader) => new ShaderMaterial({ uniforms: { ...fx, uStrength: V(1) }, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: DoubleSide });
  const mats = { splash: card(SPLASH_VERT, SPLASH_FRAG), step: card(STEP_VERT, STEP_FRAG), spray: card(SPRAY_VERT, SPRAY_FRAG) }, meshes = {}, snow = [];
  const stampMat = new ShaderMaterial({ uniforms: { uStamp: gu.uStamp, uWxT: gu.uWxT, uSnow: V(0), tBase: gu.tBase, uBase: gu.uBase, uFloor: gu.uFloor }, vertexShader: STAMP_VERT, fragmentShader: STAMP_FRAG, depthTest: false, depthWrite: false, side: DoubleSide, blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor });
  const stampScene = new Scene(), none = new OrthographicCamera(), baseCam = new OrthographicCamera(-BASE_HALF, BASE_HALF, BASE_HALF, -BASE_HALF, 0, BASE_FAR), mc = new PerspectiveCamera();
  const sets = new Map(), mirrors = new WeakMap(), kits = new WeakMap(), stats = { mirrors: 0, stamps: 0 }, TB = new Box3();
  let set = null, on = false, cloths = []; /* sets: the marks of the last few scenes drawn (a preview may draw another in turn) */
  mc.matrixAutoUpdate = mc.matrixWorldAutoUpdate = false; baseCam.up.set(0, 0, -1);
  const size = rd => { const t = rd.getRenderTarget(); if (t) u.uRes.value.set(t.width, t.height); else { rd.getCurrentViewport(vp4); u.uRes.value.set(vp4.z, vp4.w); } }, vp4 = new Vector4();
  const add = (name, mesh) => { mesh.onBeforeRender = size; mesh.name = 'weather'; mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.visible = false; scene.add(mesh); meshes[name] = mesh; return mesh; };
  const quiet = (rd, fn) => { const T = rd.getRenderTarget(), clear = rd.autoClear, bg = scene.background, fog = scene.fog, auto = rd.shadowMap.autoUpdate, need = rd.shadowMap.needsUpdate; try { rd.autoClear = true; return fn(); } finally { rd.setRenderTarget(T); rd.autoClear = clear; scene.background = bg; scene.fog = fog; rd.shadowMap.autoUpdate = auto; rd.shadowMap.needsUpdate = need; } };
  const kit = (rd, slot) => { let l = kits.get(rd); if (!l) kits.set(rd, l = {}); return l[slot] || (l[slot] = {}); };
  function snowMesh(cell, n, inner) { /* a sheet of squares that follows the camera in whole steps, so its corners stand still in the world */
    const p = new Float32Array((n + 1) * (n + 1) * 3), pos = new BufferAttribute(p, 3); let a = 0;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { p[a++] = (i - n / 2) * cell; p[a++] = 0; p[a++] = (j - n / 2) * cell; }
    const own = { uAt: V(new Vector4(0, 0, inner, n * cell / 2)) }, m = new MeshStandardMaterial({ color: '#e3eaf1', roughness: 0.92 });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, gu, own);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uAt;\n' + SNOW + UNDER).replace('#include <begin_vertex>', `
        vec2 g = position.xz + uAt.xy; float low = sBase(g), h = 0.0; vOpen = 0.0; if (low >= 0.0) { vOpen = gOpen(vec3(g.x, low, g.y)); h = under(g, sDeep(g, low, sSoft(g))) * vOpen; } else low = 0.0;
        vec3 transformed = vec3(g.x, low + h, g.y); vSW = transformed; vHigh = h; vLow = low;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uAt;\n' + SNOW).replace('#include <map_fragment>', `
        if (vHigh < 0.006) discard;
        vec2 g = vSW.xz; if (uAt.z > 0.0 && max(abs(g.x - uAt.x), abs(g.y - uAt.y)) < uAt.z) discard;
        
        float e = clamp(max(fwidth(g.x), fwidth(g.y)), 0.015, 0.4), h0 = sDeep(g, vLow, gStamp(g)); vec2 sl = vec2(sDeep(g + vec2(e, 0.0), vLow, gStamp(g + vec2(e, 0.0))) - h0, sDeep(g + vec2(0.0, e), vLow, gStamp(g + vec2(0.0, e))) - h0) / e * vOpen;
        /* under a grey sky the light hardly says which way a slope faces: hollows are a little darker and bluer, crests lighter */
        vec4 st = gStamp(g); float low = clamp(1.0 - h0 / (0.3 * smoothstep(0.3, 1.0, uGround.x) + 0.01), 0.0, 1.0), dim = clamp(max(st.r * 0.8, low * 0.4) + min(0.35, length(sl) * 0.32) * (0.6 + 0.4 * dot(normalize(sl + 1e-5), vec2(0.6, 0.8))), 0.0, 1.0);
        diffuseColor.rgb *= mix(vec3(1.05), vec3(0.6, 0.69, 0.82), dim);`).replace('#include <normal_fragment_maps>', `
        sl += (1.0 - smoothstep(0.01, 0.06, e)) * (vec2(gNoise(g * 28.0), gNoise(g * 28.0 + 9.7)) - 0.5) * 0.16;
        normal = normalize(mat3(viewMatrix) * vec3(-sl.x, 1.0, -sl.y));`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gSnowGlow(diffuseColor.rgb, 1.0);').replace('#include <opaque_fragment>', `
        #include <opaque_fragment>
        { vec2 q = floor(g * 160.0); float s = gHash(q); vec3 v = normalize(cameraPosition - vSW); /* a few grains catch the light as the camera moves */
          if (s > 0.985 && fwidth(g.x) < 0.006) gl_FragColor.rgb += 0.5 * pow(max(0.0, sin(s * 4000.0 + dot(v, vec3(31.0, 17.0, 23.0)))), 24.0); }`);
    };
    m.customProgramCacheKey = () => 'snow'; const P = 4, w = n / P; /* in pieces, so those behind the camera cost nothing; the coarse sheet has none where the fine one lies */
    for (let pj = 0; pj < P; pj++) for (let pi = 0; pi < P; pi++) {
      const ix = []; for (let j = pj * w; j < (pj + 1) * w; j++) for (let i = pi * w; i < (pi + 1) * w; i++) { if (inner && Math.max(Math.abs(i - n / 2), Math.abs(i + 1 - n / 2), Math.abs(j - n / 2), Math.abs(j + 1 - n / 2)) * cell < inner - 0.05) continue; const q = j * (n + 1) + i; ix.push(q, q + n + 1, q + 1, q + 1, q + n + 1, q + n + 2); }
      const g = new BufferGeometry(), at = [(pi + 0.5 - P / 2) * w * cell, (pj + 0.5 - P / 2) * w * cell]; g.setAttribute('position', pos); g.setIndex(ix); g.boundingSphere = new Sphere(new Vector3(), w * cell * 0.71 + 0.8);
      const mesh = add('snow' + cell + pj + pi, new Mesh(g, m)); mesh.receiveShadow = true; mesh.frustumCulled = true; snow.push({ mesh, at, own });
    }
  }
  function build(seed) {
    add('splash', new Mesh(cards({ seed: seed.slice(0, MOST_SPLASHES * 4) }), mats.splash)).renderOrder = 49;
    snowMesh(0.045, 320, 0); snowMesh(0.18, 320, 6.9);
  }
  const take = T => { /* the marks of trail T, made once */
    let s = sets.get(T.key); if (s) sets.delete(T.key); else {
      const at4 = (a, w) => q => [a[q * 4 + w], a[q * 4 + w]], put = (l, m, order) => l.map(p => { const mesh = new Mesh(p.geo, m); mesh.onBeforeRender = size; mesh.name = 'weather'; mesh.frustumCulled = false; mesh.raycast = () => {}; mesh.visible = false; mesh.renderOrder = order; scene.add(mesh); return { ...p, mesh }; });
      const a0 = T.marks.a0, a1 = T.marks.a1, a2 = T.marks.a2, step = q => a1[q * 4 + 3] < 0.5;
      s = { step: put(pieces(T.steps, at4(T.steps.at, 3), q => [T.steps.at[q * 4], T.steps.at[q * 4 + 2]]), mats.step, 49), spray: put(pieces(T.spray, at4(T.spray.at, 3), q => [T.spray.at[q * 4], T.spray.at[q * 4 + 2]]), mats.spray, 51),
        marks: pieces(T.marks, q => (step(q) ? [a0[q * 4 + 3], a0[q * 4 + 3]] : [a2[q * 4 + 1], a1[q * 4]]), q => [a0[q * 4], a0[q * 4 + 1]]).map(p => { const mesh = new Mesh(p.geo, stampMat); mesh.frustumCulled = false; mesh.visible = false; stampScene.add(mesh); return { ...p, mesh }; }) };
    }
    sets.set(T.key, s); if (sets.size > 3) { const [k, old] = sets.entries().next().value; sets.delete(k); for (const p of [...old.step, ...old.spray, ...old.marks]) { p.mesh.removeFromParent(); p.geo.dispose(); } }
    return s;
  };
  const standing = () => [...Object.values(meshes), ...[...sets.values()].flatMap(s => [...s.step, ...s.spray].map(p => p.mesh))];
  return {
    gu, stats,
    cloth(m) {
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, gu);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGW, vGN;').replace('#include <project_vertex>', '#include <project_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xyz; vGN = transpose(inverse(mat3(modelMatrix))) * objectNormal;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + CLOTH).replace('#include <roughnessmap_fragment>', SURFACE).replace('#include <normal_fragment_maps>', NORMAL).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance = max(totalEmissiveRadiance, gSnowGlow(diffuseColor.rgb, gSnow));').replace('#include <opaque_fragment>', SHEEN);
      };
      m.customProgramCacheKey = () => 'ground'; CLOTHS.add(m); return m;
    },
    /* gives back what renderer rd holds on the graphics card (after a big export, or when its context was lost) */
    release(rd) { const l = mirrors.get(rd), k = kits.get(rd); if (l) for (const T of l.values()) T.dispose(); if (k) for (const K of Object.values(k)) { if (K.stamp) K.stamp.dispose(); if (K.base) { K.base.depthTexture.dispose(); K.base.dispose(); } } mirrors.delete(rd); kits.delete(rd); gu.tMirror.value = gu.tStamp.value = gu.tBase.value = null; },
    get held() { return rd => (mirrors.get(rd) || { size: 0 }).size; }, /* tests */
    clock(t, amount) { gu.uWxT.value = t; gu.uMirrorK.value.z = amount; },
    /* show: what stands on the ground is drawn (splashes, spray, deep snow) */
    show(v) {
      on = !!v; const rain = gu.uGround.value.y < 0.5, k = gu.uGround.value.x; if (!meshes.splash) return;
      meshes.splash.visible = on && rain; const t = gu.uWxT.value, c = u.uCentre.value;
      for (const s of sets.values()) { const mine = on && k > 0 && s === set; for (const p of s.step) p.mesh.visible = mine && rain && t >= p.t0 && t < p.t1 + 0.35 && nearBy(p, c, 62); for (const p of s.spray) p.mesh.visible = mine && t >= p.t0 && t < p.t1 + 0.85 && nearBy(p, c, 62); }
      for (const s of snow) s.mesh.visible = on && !rain && k > 0.3;
      if (!v) { gu.uMirrorK.value.x = 0; gu.uStamp.value.z = 0; }
    },
    /* o.amount 0..1, o.trails(): { key, steps, spray, marks } of the whole shot, o.key: changes when the scene does, o.slot */
    prep(rd, cam, t, o, seed, flat) {
      if (!meshes.splash) build(seed);
      const rain = gu.uGround.value.y < 0.5, k = gu.uGround.value.x; fx.uShelterInv.value.copy(u.uShelter.value).invert();
      meshes.splash.geometry.instanceCount = Math.round(MOST_SPLASHES * (0.12 + 0.88 * o.amount)); mats.splash.uniforms.uStrength.value = 0.62 + 0.25 * o.amount; mats.step.uniforms.uStrength.value = 0.9 * Math.min(1, k * 1.4); mats.spray.uniforms.uStrength.value = rain ? Math.min(1, k * 1.3) : 0.8 * k;
      { const e = cam.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, snap = (x, s) => Math.round(x / s) * s, x = snap(e[12] - (e[8] / l) * 4.5, 0.72), z = snap(e[14] - (e[10] / l) * 4.5, 0.72); for (const s of snow) { s.own.uAt.value.x = x; s.own.uAt.value.y = z; s.mesh.geometry.boundingSphere.center.set(x + s.at[0], 0.15, z + s.at[1]); } } /* the fine sheet reaches from just behind the camera to 11 m ahead */
      this.moment(rd, t, o, flat);
    },
    /* the ground at another moment of the same picture (motion blur, the exact lens): the marks so far, where the vehicles are, what lies on the floor */
    moment(rd, t, o, flat) {
      this.clock(t, o.amount); gu.uFloor.value = o.floor === false ? 0 : 1; set = null; gu.uStamp.value.z = 0;
      const rain = gu.uGround.value.y < 0.5, k = gu.uGround.value.x; if (k <= 0 || o.marks === false) return;
      const K = kit(rd, o.slot), c = u.uCentre.value, S = 2 * STAMP_HALF / STAMP_PX, snap = (x, s) => Math.round(x / s) * s;
      const bx = snap(c.x, 4), bz = snap(c.z, 4), key = [o.landKey(), bx, bz].join('|'); gu.uBase.value.set(bx, bz, BASE_HALF);
      if (!K.base) { K.base = new WebGLRenderTarget(BASE_PX, BASE_PX); K.base.depthTexture = new DepthTexture(BASE_PX, BASE_PX, UnsignedIntType); }
      if (K.baseKey !== key) quiet(rd, () => { /* the height of what lies on the floor: roads, tiles, pavements */
        const L = K.cloths = []; scene.traverse(m => { if (m.isMesh && CLOTHS.has(m.material) && m.layers.isEnabled(0)) { m.layers.enable(LAYER); L.push(m); } });
        K.baseKey = null; gu.tBase.value = null; const om = scene.overrideMaterial, back = hideForBase(); baseCam.position.set(bx, BASE_UP, bz); baseCam.lookAt(bx, 0, bz); baseCam.updateMatrixWorld(true); baseCam.layers.set(LAYER);
        try { scene.background = null; scene.overrideMaterial = flat; rd.shadowMap.autoUpdate = false; rd.shadowMap.needsUpdate = false; rd.setRenderTarget(K.base); rd.render(scene, baseCam); K.baseKey = key; } finally { scene.overrideMaterial = om; back(); L.forEach(m => m.layers.disable(LAYER)); }
      });
      gu.tBase.value = K.base.depthTexture; cloths = K.cloths;
      const T = o.trails(); set = take(T);
      if (set.marks.length) {
        gu.uStamp.value.set(snap(c.x, S * 16), snap(c.z, S * 16), STAMP_HALF); const now = [T.key, t, gu.uStamp.value.x, gu.uStamp.value.y, rain, key, o.floor].join('|');
        if (K.stampKey !== now) quiet(rd, () => {
          if (!K.stamp) K.stamp = new WebGLRenderTarget(STAMP_PX, STAMP_PX, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
          gu.tStamp.value = null; K.stampKey = null; stampMat.uniforms.uSnow.value = rain ? 0 : 1; const col = rd.getClearColor(new Color()), al = rd.getClearAlpha();
          for (const s of sets.values()) for (const p of s.marks) p.mesh.visible = s === set && t >= p.t0 && (!rain || t < p.t1 + 1.7) && nearBy(p, c, STAMP_HALF + 4);
          try { rd.setClearColor(0x000000, 0); rd.shadowMap.autoUpdate = false; rd.shadowMap.needsUpdate = false; rd.setRenderTarget(K.stamp); rd.render(stampScene, none); K.stampKey = now; stats.stamps++; } finally { rd.setClearColor(col, al); }
        });
        gu.tStamp.value = K.stamp.texture;
      }
      if (rain || k <= 0.3) return;
      const near = o.cars().sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z)); /* { x, z, yaw, w, l: half sizes, h: how much snow fits under it } */
      for (let i = 0; i < CARS; i++) { const q = near[i]; if (q) { gu.uCar.value[i].set(q.x, q.z, Math.cos(q.yaw), Math.sin(q.yaw)); gu.uCarB.value[i].set(q.w, q.l, q.h, 0); } else gu.uCarB.value[i].set(0, 0, 0, 0); }
    },
    /* the scene from under the floor, for the picture cam is about to take: call it with everything as that picture has it. size: a share of its pixels */
    mirror(rd, cam, size, also) { /* also: a layer the picture itself leaves out (the head an eye-mounted camera looks out of), which the wet still shows */
      const K = gu.uMirrorK.value; K.x = 0; if (!on || gu.uGround.value.x <= 0 || gu.uGround.value.y > 0.5) return false;
      cam.updateMatrixWorld(); if (cam.matrixWorld.elements[13] < 0.03) return false;
      const vp = rd.getCurrentViewport(new Vector4()), w = Math.max(16, Math.round(vp.z * size)), h = Math.max(16, Math.round(vp.w * size)); let l = mirrors.get(rd); if (!l) mirrors.set(rd, l = new Map());
      const id = w + 'x' + h; let T = l.get(id); const make = type => new WebGLRenderTarget(w, h, { type, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping });
      if (T) l.delete(id); else {
        T = make(rd.extensions.has('EXT_color_buffer_float') || rd.extensions.has('EXT_color_buffer_half_float') ? HalfFloatType : UnsignedByteType);
        if (T.texture.type === HalfFloatType) { const gl = rd.getContext(), keep = rd.getRenderTarget(); let whole = false; try { rd.setRenderTarget(T); whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; } finally { rd.setRenderTarget(keep); } if (!whole) { T.dispose(); T = make(UnsignedByteType); } } /* (a driver may say yes and mean no: black puddles) */
      }
      l.set(id, T); if (l.size > 4) { const [k, old] = l.entries().next().value; old.dispose(); l.delete(k); }
      /* the camera's mirror image in the floor, flipped left to right as well so that front faces stay front faces */
      const R = new Matrix4().makeScale(1, -1, 1), F = new Matrix4().makeScale(-1, 1, 1), view = new Matrix4().copy(cam.matrixWorld).invert().premultiply(F).multiply(R);
      mc.matrixWorld.copy(view).invert(); mc.matrixWorldInverse.copy(view); mc.projectionMatrix.copy(F).multiply(cam.projectionMatrix).multiply(F); mc.near = cam.near; mc.far = cam.far; mc.layers.mask = cam.layers.mask; if (also) mc.layers.enable(also);
      gu.uMirror.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mc.projectionMatrix).multiply(view); /* (before the cut below: a place in the picture does not depend on it) */
      { const n = new Vector4(0, 1, 0, 0.002).applyMatrix4(mc.matrixWorld.clone().transpose()), e = mc.projectionMatrix.elements, q = new Vector4((Math.sign(n.x) + e[8]) / e[0], (Math.sign(n.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); n.multiplyScalar(2 / n.dot(q)); e[2] = n.x; e[6] = n.y; e[10] = n.z + 1; e[14] = n.w; } /* nothing under the floor */
      mc.projectionMatrixInverse.copy(mc.projectionMatrix).invert();
      const keepT = rd.getRenderTarget(), clear = rd.autoClear, back = hideForMirror(), was = standing().map(m => [m, m.visible]), low = [];
      try {
        cloths.forEach(m => { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); m.updateWorldMatrix(true, false); if (TB.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld).max.y < 0.35) { low.push([m, m.layers.mask]); m.layers.set(LOW); } }); /* seen from below, a floor, a road or a pavement hides nothing */
        was.forEach(([m]) => { m.visible = false; }); gu.tMirror.value = null; rd.autoClear = true; rd.setRenderTarget(T); rd.render(scene, mc); K.x = 1; stats.mirrors++; }
      finally { low.forEach(([m, l]) => { m.layers.mask = l; }); K.w = vp.z / Math.max(1, vp.w); rd.setRenderTarget(keepT); rd.autoClear = clear; was.forEach(([m, v]) => { m.visible = v; }); back(); gu.tMirror.value = T.texture; }
      K.y = Math.log2(1080 / h); return true;
    },
  };
}
