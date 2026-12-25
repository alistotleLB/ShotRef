/* ShotRef weather: rain, snow and the one wind. Pure and import-free (project.js, the prompt and the assistant use it); weather-draw.js draws it.
   settings.weather = { fall: 'rain' | 'snow', amount: 0.01 to 1 }, absent when dry. settings.wind = 0 to 1, absent until someone sets it: the
   wind is then the clouds' old drift word (clouds.drift), and trees stand still, so older projects look as they did. Setting it keeps
   clouds.drift at the nearest word, which is what an older ShotRef reads. clouds.dir is the bearing it blows toward.
   settings.wetGround = 0 to 1: how wet (rain) or white (snow) the ground is; absent, it follows the strength of what falls. Dry, the ground is dry. */
export const FALLS = ['rain', 'snow'];
const num = v => typeof v === 'number' && Number.isFinite(v), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k;

export function cleanWeather(raw) {
  if (!raw || typeof raw !== 'object' || !FALLS.includes(raw.fall) || !num(raw.amount) || raw.amount < 0.005) return null;
  return { fall: raw.fall, amount: Math.round(clamp(raw.amount, 0.01, 1) * 100) / 100 };
}
export const weatherOf = s => cleanWeather(s && s.weather);

/* the strip in the Scene panel: -1 blizzard, 0 dry, 1 downpour */
export const stripAt = s => { const w = weatherOf(s); return w ? (w.fall === 'snow' ? -w.amount : w.amount) : 0; };
export const fromStrip = v => cleanWeather({ fall: v < 0 ? 'snow' : 'rain', amount: Math.abs(v) });

/* [up to this amount, the panel's word, the prompt's] */
const STEPS = {
  rain: [[0.2, 'Drizzle', 'Fine drizzle'], [0.45, 'Light rain', 'Light rain'], [0.7, 'Steady rain', 'Steady rain'], [0.88, 'Heavy rain', 'Heavy rain'], [1, 'Downpour', 'Torrential downpour']],
  snow: [[0.2, 'A few flakes', 'A few snowflakes in the air'], [0.45, 'Light snow', 'Light snowfall'], [0.7, 'Steady snow', 'Steady snowfall'], [0.88, 'Heavy snow', 'Heavy snowfall'], [1, 'Blizzard', 'A blizzard of thick snow']],
};
const step = w => STEPS[w.fall].find(e => w.amount <= e[0] + 1e-9);
export const weatherWord = w => (w ? step(w)[1] : 'No rain or snow');
export const weatherPhrase = w => (w ? step(w)[2] : '');

/* the ground under it: { fall, k } (k 0 to 1), or null when dry. Left alone it follows what falls: a drizzle leaves it damp, a downpour soaked */
export const cleanGround = v => (num(v) ? Math.round(clamp(v, 0, 1) * 100) / 100 : null);
export const groundSet = s => cleanGround(s && s.wetGround) != null;
export function groundOf(s) {
  const w = weatherOf(s); if (!w) return null;
  return { fall: w.fall, k: groundSet(s) ? cleanGround(s.wetGround) : Math.round((w.fall === 'rain' ? mix(0.25, 1, w.amount) : mix(0.1, 1, w.amount)) * 100) / 100 };
}
/* [up to this much, the panel's word, the prompt's] */
const GROUND = {
  rain: [[0.04, 'Dry', ''], [0.4, 'Damp', 'damp ground'], [0.75, 'Wet', 'wet, shiny ground'], [1, 'Soaked', 'soaked ground with puddles']],
  snow: [[0.04, 'Bare', ''], [0.35, 'Dusting', 'a dusting of snow on the ground'], [0.75, 'Patchy', 'patches of snow on the ground'], [1, 'Deep', 'deep snow on the ground']],
};
const groundStep = g => GROUND[g.fall].find(e => g.k <= e[0] + 1e-9);
export const groundWord = g => (g ? groundStep(g)[1] : 'Dry');
export const groundPhrase = g => (g ? groundStep(g)[2] : '');

/* the wind: [strength, the clouds' word for it, how fast the cloud plane slides, metres a second] */
const WINDS = [[0, 'still', 0, 0], [0.15, 'slow', 0.012, 1.2], [0.4, 'breezy', 0.045, 3.2], [0.75, 'fast', 0.13, 7.5], [1, 'fast', 0.2, 13]];
const along = (w, k) => { let i = 1; while (i < WINDS.length - 1 && w > WINDS[i][0]) i++; const a = WINDS[i - 1], b = WINDS[i]; return w >= b[0] ? b[k] : mix(a[k], b[k], (w - a[0]) / (b[0] - a[0])); };
export const cleanWind = v => (num(v) ? Math.round(clamp(v, 0, 1) * 100) / 100 : null);
export const windOfDrift = d => (WINDS.find(e => e[1] === d) || WINDS[1])[0];
export const driftOfWind = w => WINDS.reduce((a, b) => (Math.abs(b[0] - w) < Math.abs(a[0] - w) ? b : a))[1];
export const windSet = s => cleanWind(s && s.wind) != null;
export const windOf = s => (windSet(s) ? cleanWind(s.wind) : windOfDrift(s && s.clouds && s.clouds.drift));
export const cloudSpeed = s => along(windOf(s), 2);
export const windSpeed = s => along(windOf(s), 3);
export const windWord = w => (w < 0.04 ? 'Still' : w < 0.25 ? 'Light' : w < 0.5 ? 'Breeze' : w < 0.8 ? 'Strong' : 'Gale');
/* what the prompt says of a wind someone set; '' for one too light to see */
export const windPhrase = s => { const w = windOf(s); return !windSet(s) || w < 0.25 ? '' : w < 0.5 ? 'a light breeze' : w < 0.8 ? 'strong wind' : 'gale-force wind'; };
/* how far a tree leans at time t: a sideways shift per metre of height, along the wind. seed (0 to 1) keeps two trees out of step */
export function treeLean(s, t, seed) {
  if (!windSet(s)) return 0;
  const w = windOf(s), a = seed * 6.283, f = 1.6 + 2.6 * w;
  return w * w * 0.07 + w * 0.028 * (Math.sin(t * f + a) + 0.45 * Math.sin(t * f * 2.3 + a * 1.7));
}

const rgb = h => { const m = /^#([0-9a-f]{6})$/i.exec(h || ''); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255) : [0.6, 0.65, 0.7]; };
const hex = c => '#' + c.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
/* the sky and light while something falls. The person's own sky, clouds and sun stay (Ali, 2026-12-24: it can rain while the sun shines); what falls only
   makes the air hazier. settings.greySky true: grey cloud all over, weak sun, more light from all round, as a layer over the saved settings, never
   written back: off or dry, they come back exactly. A dark sky stays as dark; a studio keeps its backdrop and lights */
export const greyOver = s => !!weatherOf(s) && s.greySky === true && s.env !== 'studio';
export function weatherLook(s) {
  const w = weatherOf(s); if (!w) return s;
  const a = w.amount, snow = w.fall === 'snow', haze = snow ? mix(0.004, 0.034, a * a) : mix(0.004, 0.02, a), own = s.fog ? s.fogDensity : 0;
  const out = { ...s, fog: true, fogDensity: Math.max(own, s.env === 'studio' ? haze * 0.5 : haze) };
  if (!greyOver(s)) return out;
  const c = rgb(s.sky), lum = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, dark = lum < 0.3, L = Math.min(lum, snow ? mix(0.76, 0.68, a) : mix(0.62, 0.42, a)), k = mix(0.7, 1, a);
  out.sky = hex([0.94, 1, 1.08].map((g, i) => mix(c[i] * (L / Math.max(lum, 0.01)), g * L, k)));
  out.clouds = { ...s.clouds, cover: 1, look: 'flat' };
  out.sunColor = hex(rgb(s.sunColor).map((x, i) => mix(x, [0.88, 0.92, 0.96][i], mix(0.6, 0.85, a)))); /* what sun is left comes through cloud: a sunset keeps a little of its colour */
  if (!dark) out.ambInt = Math.max(s.ambInt, mix(1.2, 1.6, a));
  return out;
}

/* how it is drawn at each strength (weather-draw.js): thin drops and small flakes at every one (Ali, 2026-12-24); more of them, not fatter */
export function fallParams(s) {
  const w = weatherOf(s); if (!w) return null;
  const a = w.amount, dir = ((s.clouds && num(s.clouds.dir) ? s.clouds.dir : 90) * Math.PI) / 180, v = windSpeed(s) * (w.fall === 'snow' ? 0.45 : 1);
  const p = w.fall === 'rain'
    ? { count: Math.round(mix(6000, 80000, a ** 1.2)), box: [27, 14, 27], fall: mix(7, 9.5, a), half: mix(0.0016, 0.0022, a), minPx: mix(0.5, 0.66, a), alpha: mix(0.36, 0.5, a), shutter: 1 / 48, far: 1, wobble: 0, round: 0, near: 0.8, white: 0.6 }
    : { count: Math.round(mix(2500, 70000, a ** 1.2)), box: [27, 14, 27], fall: mix(1, 1.6, a), half: mix(0.005, 0.007, a), minPx: mix(0.8, 1, a), alpha: 0.85, shutter: 1 / 48, far: 0.2, wobble: 0.22, round: 1, near: 0.55, white: 0.85 };
  return { ...p, lens: { N: 2.8, S: 6 }, vel: [Math.sin(dir) * v, -p.fall, Math.cos(dir) * v] };
}
export const MOST_DROPS = 80000;
