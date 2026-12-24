/* ShotRef weather, drawn: rain and snow as thin quads the shader places (weather.js says how many, how fast, how strong).
   A drop's place is a pure function of shot time and of where the camera is: a box of drops that wraps around the camera but stands still in the
   world, so every render of a frame shows the same drops and a moving camera flies through them. Each is smeared by its own fall and by the
   camera's move over `shutter`. Before a picture the scene is drawn once from where the drops come from (the shelter), so none fall
   under a roof or inside a car. */
import { BufferAttribute, Color, DepthTexture, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, MeshBasicMaterial, OrthographicCamera, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget } from 'three';
import { MOST_DROPS } from './weather.js';
import { makeCaps } from './weather-caps.js';
import { makeGround } from './weather-ground.js';

const VERT = `
attribute vec4 seed;
uniform vec3 uBox, uCentre, uVel, uMove; uniform vec2 uRes; uniform mat4 uView, uProj, uWasView, uWasProj, uShelter;
uniform float uT, uHalf, uMinPx, uShutter, uWobble, uNear, uFogK, uAlpha, uHasShelter, uFar, uRound; uniform vec2 uSoft;
uniform highp sampler2D tShelter;
varying vec2 vP; varying vec2 vSeg; varying float vR, vA, vFog, vBlur;
vec3 sway(float t) { return uWobble * vec3(sin(t * (1.1 + seed.w * 1.7) + seed.x * 6.283), 0.0, cos(t * (0.9 + seed.y * 1.9) + seed.z * 6.283)); }
bool covered(vec3 p) { /* something stands between the sky and this place, along the way a drop falls (0.00005: under a centimetre) */
  vec3 q = (uShelter * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  return q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0 && texture2D(tShelter, q.xy).r < q.z - 0.00005;
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vec2(0.0); vSeg = vec2(0.0); vR = 1.0; vA = 0.0; vFog = 0.0; vBlur = 0.0;
  float own = 0.85 + 0.3 * seed.w; /* sizes and speeds differ a little */
  vec3 vel = uVel, base = seed.xyz * uBox + uMove;
  vec3 p = uCentre + mod(base - uCentre, uBox) - 0.5 * uBox;
  vec3 edge = abs(p - uCentre) / (0.5 * uBox);
  float fade = 1.0 - smoothstep(0.82, 1.0, max(edge.x, max(edge.y, edge.z)));
  p += sway(uT);
  if (p.y < 0.0) return;
  /* far flakes stay dots (uFar: the part of the shutter they are smeared over); within a few metres they smear over all of it, or they would hop from
     place to place across the picture */
  vec4 v0 = uView * vec4(p, 1.0); if (v0.z > 2.0) return; float part = mix(1.0, uFar, smoothstep(1.0, 4.0, -v0.z));
  vec3 before = p - vel * uShutter + sway(uT - uShutter) - sway(uT); vec4 v1 = mix(v0, uWasView * vec4(before, 1.0), part);
  if (uHasShelter > 0.5 && (covered(p) || covered(mix(p, before, part)))) return; /* both ends of the streak are out in the open */
  /* a streak that comes from behind the lens, or goes there, is cut where it passes it */
  const float NEAR = 0.2; if (-v0.z < NEAR && -v1.z < NEAR) return;
  if (-v0.z < NEAR) v0 = mix(v0, v1, (NEAR + v0.z) / (v0.z - v1.z)); else if (-v1.z < NEAR) v1 = mix(v1, v0, (NEAR + v1.z) / (v1.z - v0.z));
  float d = -0.5 * (v0.z + v1.z);
  vec4 c0 = uProj * v0, c1 = mix(uProj * v1, uWasProj * v1, part); /* (a zoom counts for as much of the shutter as the move does) */
  vec2 a = c0.xy / c0.w * 0.5 * uRes, b = c1.xy / c1.w * 0.5 * uRes;
  float px = uHalf * own * uProj[1][1] * 0.5 * uRes.y / d, want = max(px, uMinPx * uRes.y / 1080.0), r = max(want, 0.5); /* no thinner than a pixel can show: a small picture draws it fainter instead */
  /* out of focus: a lens focused on the scene draws what flies right past it as a soft, see-through blur (uSoft: how strong, and the distance in focus) */
  float wide = max(uRes.x, uRes.y), blur = min(uSoft.x * wide * max(0.0, uSoft.y - d) / d, 0.0225 * wide), thick = r + blur; vBlur = blur / thick;
  float len = length(a - b); vec2 dir = len > 0.01 ? (a - b) / len : vec2(0.0, 1.0), side = vec2(-dir.y, dir.x);
  float pad = thick + 1.0; vec2 c = position.x > 0.0 ? a : b;
  vec2 at = c + dir * position.x * pad + side * position.y * pad;
  vP = vec2(position.x > 0.0 ? len + pad : -pad, position.y * pad); vSeg = vec2(len, 0.0); vR = thick;
  float z = position.x > 0.0 ? c0.z / c0.w : c1.z / c1.w;
  gl_Position = vec4(at / (0.5 * uRes), z, 1.0);
  /* a drop drawn wider than it is gets fainter; so does one very near the lens */
  vA = uAlpha * fade * mix(1.0, clamp(px / want, 0.0, 1.0), 0.65) * clamp(want / r, 0.2, 1.0) * smoothstep(uNear * 0.5, uNear * 1.6, d) * smoothstep(0.0, 0.25, p.y);
  vA *= mix(1.0, 0.3, smoothstep(0.02, 0.073, len / wide)) * pow(r / thick, uRound > 0.5 ? 1.3 : 0.5) * (0.8 + 0.5 * seed.w); /* a long streak near the lens is faint (its light is spread along it), so is a blurred one, and no two are quite as bright: neither hides a face */
  vFog = 1.0 - exp(-uFogK * uFogK * d * d);
}`;
const FRAG = `
uniform vec3 uCol, uFogCol; uniform float uRound;
varying vec2 vP; varying vec2 vSeg; varying float vR, vA, vFog, vBlur;
void main() {
  float d = length(vec2(vP.x - clamp(vP.x, 0.0, vSeg.x), vP.y));
  float a = min(vA, 1.0) * (1.0 - smoothstep(max(0.0, vR * mix(mix(0.35, 0.5, uRound), 0.0, min(1.0, vBlur * 1.5)) - 0.3), vR + 0.5, d));
  if (vBlur > 0.0) { float end = min(vP.x + vR, vSeg.x + vR - vP.x) / (vR * 2.0 + 0.35 * vSeg.x); a *= mix(1.0, smoothstep(0.0, 1.0, end), min(1.0, vBlur * 1.5)); } /* (a blurred one has no ends to see) */
  if (uRound < 0.5) a *= 0.55 + 0.45 * clamp(vP.x / max(vSeg.x, 1.0), 0.0, 1.0); /* a streak is brighter at the end it falls to */
  if (a < 0.004) discard;
  gl_FragColor = vec4(mix(uCol, uFogCol, vFog * 0.7), a * (1.0 - vFog * 0.6));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SHELTER_HALF = 42, SHELTER_UP = 90, SHELTER_PX = 1536; /* metres to each side, metres up, pixels */

/* hideForShelter(): hides what gives no shelter (sky, floor, helpers, the location photo's set) and returns what puts it back */
export function makeWeather({ scene, hideForShelter, hideForMirror = hideForShelter }) {
  let mesh = null, shift = [0, 0, 1], exact = false, drawn = 0;
  const u = {
    uBox: { value: new Vector3() }, uCentre: { value: new Vector3() }, uVel: { value: new Vector3() }, uMove: { value: new Vector3() }, uRes: { value: new Vector2(1, 1) },
    uView: { value: new Matrix4() }, uProj: { value: new Matrix4() }, uWasView: { value: new Matrix4() }, uWasProj: { value: new Matrix4() }, uShelter: { value: new Matrix4() }, uT: { value: 0 }, uHalf: { value: 0 }, uMinPx: { value: 1 }, uShutter: { value: 0 }, uWobble: { value: 0 },
    uNear: { value: 1 }, uFogK: { value: 0 }, uAlpha: { value: 1 }, uHasShelter: { value: 0 }, tShelter: { value: null }, uCol: { value: new Color() }, uFogCol: { value: new Color() }, uRound: { value: 0 }, uFar: { value: 1 }, uSoft: { value: new Vector2() },
  };
  const mat = new ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: DoubleSide });
  const flat = new MeshBasicMaterial({ colorWrite: false, fog: false, side: DoubleSide });
  const sc = new OrthographicCamera(-SHELTER_HALF, SHELTER_HALF, SHELTER_HALF, -SHELTER_HALF, 0.1, 2 * SHELTER_UP);
  const land = makeGround({ scene, u, hideForBase: () => { const v = mesh && mesh.visible, back = hideForShelter(); if (mesh) mesh.visible = false; return () => { if (mesh) mesh.visible = v; back(); }; }, hideForMirror: () => { const v = mesh && mesh.visible, back = hideForMirror(); if (mesh) mesh.visible = false; return () => { if (mesh) mesh.visible = v; back(); }; } }), gu = land.gu;
  let gen = 0, seeds = null;
  const soft = new Vector2(), targets = new WeakMap(), vp = new Vector4(), look = new Vector3(), foot = new Vector3(), ax = new Vector3(), ay = new Vector3(), az = new Vector3(), WHITE = new Color('#ffffff'), S = new Matrix4();
  const now = { view: new Matrix4(), proj: new Matrix4() }, was = { view: new Matrix4(), proj: new Matrix4() }, mod = (x, k) => ((x % k) + k) % k;
  const target = (rd, slot) => { let l = targets.get(rd); if (!l) targets.set(rd, l = {}); let t = l[slot]; if (!t) { t = l[slot] = new WebGLRenderTarget(SHELTER_PX, SHELTER_PX); t.depthTexture = new DepthTexture(SHELTER_PX, SHELTER_PX, UnsignedIntType); } return t; }; /* (the Build view keeps its own: with the corner preview up, the two would redraw one in turn at every frame) */
  function build() {
    const g = new InstancedBufferGeometry(), a = new Float32Array(MOST_DROPS * 4); let s = 12345;
    for (let i = 0; i < a.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; a[i] = s / 4294967296; }
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    seeds = a; g.setAttribute('seed', new InstancedBufferAttribute(a, 4));
    mesh = new Mesh(g, mat); mesh.name = 'weather'; mesh.frustumCulled = false; mesh.renderOrder = 50; mesh.raycast = () => {}; mesh.visible = false; scene.add(mesh);
    mesh.onBeforeRender = rd => {
      const t = rd.getRenderTarget(); if (t) u.uRes.value.set(t.width, t.height); else { rd.getCurrentViewport(vp); u.uRes.value.set(vp.z, vp.w); }
      S.makeTranslation(-shift[0], -shift[1], 0);
      for (const [c, V, P] of [[now, u.uView.value, u.uProj.value], [was, u.uWasView.value, u.uWasProj.value]]) { V.multiplyMatrices(S, c.view); const e = P.copy(c.proj).elements; e[8] -= e[0] * shift[0] / shift[2]; e[9] -= e[5] * shift[1] / shift[2]; }
      u.uSoft.value.copy(soft); if (exact) u.uSoft.value.x = 0; /* (its many views blur what is near by themselves) */
      mat.uniformsNeedUpdate = true; drawn++;
    };
  }
  /* the scene from where the drops come from, into T */
  const fromAbove = (rd, T) => {
    const keepT = rd.getRenderTarget(), auto = rd.shadowMap.autoUpdate, need = rd.shadowMap.needsUpdate, clear = rd.autoClear, bg = scene.background, om = scene.overrideMaterial, vis = mesh.visible, was = u.tShelter.value, back = hideForShelter();
    rd.shadowMap.autoUpdate = false; rd.shadowMap.needsUpdate = false; rd.autoClear = true; scene.background = null; scene.overrideMaterial = flat; mesh.visible = false; u.tShelter.value = tCap.value = null;
    try { rd.setRenderTarget(T); rd.render(scene, sc); } finally { rd.setRenderTarget(keepT); rd.autoClear = clear; scene.overrideMaterial = om; scene.background = bg; mesh.visible = vis; rd.shadowMap.autoUpdate = auto; rd.shadowMap.needsUpdate = need; u.tShelter.value = was; back(); }
  };
  /* the snow on things asks the shelter at the moment being drawn: a car in a motion-blurred frame must not lie under where its roof was */
  const tCap = { value: null }, caps = makeCaps({ ...gu, tCap }); let capT = null;
  return {
    /* on: draw the drops; ready: prep() fitted the shelter to this picture, so ground under a roof is known (drops or not) */
    show(on, ready = on, land_ = ready) { if (mesh) mesh.visible = !!on; gu.uUnder.value = ready && mesh ? 1 : 0; land.show(land_ && mesh); }, /* land_: what stands on the ground too: splashes, spray, deep snow */
    mirror: (rd, cam, size, also) => land.mirror(rd, cam, size, also), get mirrors() { return land.stats.mirrors; }, get stamps() { return land.stats.stamps; }, held: rd => land.held(rd),
    clock: (t, amount) => land.clock(t, amount), /* the ground's own time, for a view that shows no weather (the top view) */
    moment(rd, t, o) {
      if (!mesh) return;
      if (gu.uGround.value.y > 0.5 && gu.uGround.value.x > 0 && o.moves && t !== capT) { const T = target(rd, 'caps'); fromAbove(rd, T); tCap.value = T.depthTexture; capT = t; }
      land.moment(rd, t, { slot: 'shot', ...o }, flat);
    },
    /* g: groundOf(settings), or null for dry ground; sky: the colour low in the sky; dark: night, when streets and houses stand between the ground and the glow;
       light: how strongly sun and sky light flat ground (a grey day: 2.2) */
    ground(g, sky, dark, light = 2.2) { gu.uGround.value.set(g && g.k > 0.04 ? g.k : 0, /* (what the panel calls Dry or Bare is) */ g && g.fall === 'snow' ? 1 : 0, dark ? 0 : Math.max(0, 2.2 - light) * 0.5); if (sky) gu.uGroundSky.value.copy(sky).multiplyScalar(dark ? 0.5 : 0.65); },
    /* fn with dry ground: the items' own little pictures, which are kept whatever the weather does next */
    dryly(fn) { const k = gu.uGround.value.x; gu.uGround.value.x = 0; try { return fn(); } finally { gu.uGround.value.x = k; } },
    release(rd) { gen++; const l = targets.get(rd); if (l) for (const T of Object.values(l)) { T.depthTexture.dispose(); T.dispose(); } targets.delete(rd); u.tShelter.value = null; land.release(rd); }, /* its pictures on the graphics card: after a graphics reset they are empty, after a big export only in the way */
    groundCloth: m => land.cloth(m), caps,
    get count() { return mesh ? mesh.geometry.instanceCount : 0; },
    get shelter() { return u.uShelter.value.toArray(); }, /* tests: where the shelter picture looks */
    get drawn() { return drawn; }, /* tests: how many times drops went into a picture */
    /* the exact lens looks from many points of the iris: how far this one is from its middle, and the distance in focus (lensFrame shifts the camera the same way); nothing given: done */
    lens(x = 0, y = 0, far = 0) { shift = [x, y, far || 1]; exact = !!far; },
    /* before a picture is drawn. P: fallParams(); t: shot time; o.was: the camera { view, proj } at the start of the smear, null when it stands still;
       o.fog: the fog the picture has; o.lens: depth of field is on: { k: the blur at infinity as a part of the picture's long side, S: the distance in focus }; o.key: changes when the scene does (the same shelter is not drawn twice).
       A motion-blurred frame calls this once, at its own time: the streaks are the blur, so its moments all show the same ones, seen by the same camera */
    prep(rd, cam, t, P, o) {
      if (!mesh) build();
      mesh.geometry.instanceCount = Math.min(MOST_DROPS, P.count); shift = [0, 0, 1]; exact = false; cam.updateMatrixWorld(); now.view.copy(cam.matrixWorld).invert(); now.proj.copy(cam.projectionMatrix);
      was.view.copy(o.was ? o.was.view : now.view); was.proj.copy(o.was ? o.was.proj : now.proj);
      const v = u.uVel.value.set(...P.vel), B = u.uBox.value.set(...P.box);
      u.uMove.value.set(mod(v.x * t, B.x), mod(v.y * t, B.y), mod(v.z * t, B.z));
      cam.getWorldDirection(look); look.y *= 0.35;
      u.uCentre.value.copy(cam.position).addScaledVector(look, B.x * 0.36);
      u.uT.value = t; u.uHalf.value = P.half; u.uMinPx.value = P.minPx; u.uShutter.value = P.shutter; u.uWobble.value = P.wobble; u.uNear.value = P.near; u.uAlpha.value = P.alpha; u.uRound.value = P.round; u.uFar.value = P.far;
      if (o.lens) soft.set(o.lens.k, o.lens.S); else { const e = cam.projectionMatrix.elements, f = 18 * Math.min(e[0], e[5]); soft.set(0.5 * f * f / (P.lens.N * (P.lens.S * 1000 - f)) / 36, P.lens.S); } /* (else an everyday lens: f in mm on a 36 mm sensor) */
      u.uFogK.value = o.fog ? o.fog.density : 0; if (o.fog) { u.uFogCol.value.copy(o.fog.color); u.uCol.value.copy(o.fog.color); } else u.uCol.value.set('#cfd6de');
      u.uCol.value.lerp(WHITE, P.white);
      const T = target(rd, o.slot || 'shot'); look.copy(v); { const flat = Math.hypot(v.x, v.z), most = -v.y * 0.1; if (flat > most) { look.x *= most / flat; look.z *= most / flat; } } look.normalize(); /* (nearly straight up, whatever the wind: a street would else lie dry in the lee of its houses, and that reads as a fault) */
      foot.set(u.uCentre.value.x, 0, u.uCentre.value.z); /* (around the ground under the picture) */
      sc.position.copy(foot).addScaledVector(look, -SHELTER_UP); sc.up.set(0, 0, 1); sc.lookAt(foot);
      /* moved only in whole dots of its own picture, as it looks (tilted by the wind), not as the ground lies: so the same place always falls on the same dot, and
         the edges of dry ground and of snow stand still while the camera moves */
      { const s = 32 * SHELTER_HALF / SHELTER_PX, whole = (k, v) => v.multiplyScalar(Math.round(sc.position.dot(v) / k) * k), x = whole(s, ax.set(1, 0, 0).applyQuaternion(sc.quaternion)), y = whole(s, ay.set(0, 1, 0).applyQuaternion(sc.quaternion)), z = whole(s, az.set(0, 0, 1).applyQuaternion(sc.quaternion)); sc.position.copy(x).add(y).add(z); }
      sc.updateMatrixWorld(true);
      u.uShelter.value.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);
      u.tShelter.value = T.depthTexture; u.uHasShelter.value = 1;
      const key = gen + '|' + o.key + '|' + u.uShelter.value.elements.join(); if (T.userKey !== key) { T.userKey = null; /* half drawn is no picture */ fromAbove(rd, T); T.userKey = key; }
      u.tShelter.value = tCap.value = T.depthTexture; capT = t;
      land.prep(rd, cam, t, { ...o, slot: o.slot || 'shot' }, seeds, flat);
    },
  };
}
