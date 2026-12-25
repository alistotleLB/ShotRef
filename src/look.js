/* Real look and the things a shot keeps of its own. Pure: no app state, no three.js.
 *
 *   item.real = { text, photo, does }    who or what a figure really is: words, and a photo (an id in assets); does: a movement ShotRef can't
 *                                        show, in words ("gallops with its ears back"). All optional.
 *   shot.ownPrompt = { text, from, photos }   the video prompt as the person edited it; from: the written prompt it was edited from;
 *                                        photos: [{ item, id, name }], what Image 1, Image 2… in it are
 *   shot.fine = [{ k, t }]               findings of Check my shot they said are fine (the finding's key and its moment)
 *   (a project without a shots list keeps ownPrompt and fine on the state itself, see shotOwn in main.js)
 */
export const REAL_MAX = 300; /* characters */
export const DOES_MAX = 160;
export const FINE_NEAR = 0.5; /* seconds: a finding this close to one marked fine is the same one */
export const FINE_MAX = 500, PROMPT_MAX = 20000; /* the box and the list keep to these too, so nothing is cut on opening */
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

/* real as stored: null when nothing is left of it */
export function cleanReal(v) {
  if (!isObj(v)) return null;
  const out = {};
  if (typeof v.text === 'string' && v.text.trim()) out.text = v.text.slice(0, REAL_MAX);
  if (typeof v.photo === 'string' && v.photo) out.photo = v.photo;
  if (typeof v.does === 'string' && doesWords(v.does)) out.does = v.does.slice(0, DOES_MAX);
  return Object.keys(out).length ? out : null;
}
/* repairs ownPrompt and fine on a shot (or the state) in place; a field that can't be read goes */
export function cleanOwn(x) {
  if ('ownPrompt' in x) {
    const p = x.ownPrompt;
    if (isObj(p) && typeof p.text === 'string') x.ownPrompt = { text: p.text.slice(0, PROMPT_MAX), from: str(p.from, 1e6), photos: (Array.isArray(p.photos) ? p.photos : []).filter(q => isObj(q) && typeof q.id === 'string' && q.id).slice(0, 200).map(q => ({ item: str(q.item, 100), id: q.id, name: str(q.name, 100) || 'photo' })) }; else delete x.ownPrompt;
  }
  if ('fine' in x) {
    const l = (Array.isArray(x.fine) ? x.fine : []).filter(f => isObj(f) && typeof f.k === 'string' && f.k && Number.isFinite(f.t)).slice(-FINE_MAX).map(f => ({ k: f.k, t: f.t }));
    if (l.length) x.fine = l; else delete x.fine;
  }
  return x;
}
export const isFine = (list, k, t) => (list || []).some(f => f.k === k && Math.abs(f.t - t) < FINE_NEAR);

/* the words as they go into a sentence: one line, no closing full stop */
export const realWords = s => String(s || '').replace(/\s*\n\s*/g, ', ').replace(/\s+/g, ' ').replace(/[\s.,;:]+$/, '').trim();
/* a movement in words, to go after a name: "Gallops, ears back." -> "gallops, ears back"; "galloping" -> "is galloping" */
export function doesWords(s) {
  const w = realWords(s).replace(/[\s.,;:!?\u2026]+$/, '').replace(/^[\s.,;:!?\u2026]+/, ''); if (!w) return '';
  const v = /^[A-Z][a-z]/.test(w) ? w[0].toLowerCase() + w.slice(1) : w;
  return /^[a-z]{3,}ing\b/.test(v) && !/^(brings?|sings?|swings?|rings?|flings?|springs?|clings?|stings?|slings?|strings?|wings?)\b/.test(v) ? 'is ' + v : v;
}
/* "The man in a blue top should look like the person in Image 1: tired detective, 50s, grey wool coat." */
export function lookSentence(who, kind, text, image) {
  const w = realWords(text), like = image ? ` should look like ${kind === 'person' ? 'the person in ' : kind === 'vehicle' ? 'the vehicle in ' : ''}Image ${image}` : ' should look like this';
  return who[0].toUpperCase() + who.slice(1) + like + (w ? ': ' + w : '') + '.';
}
/* a short name for a photo: the item's name if a person gave it one, else its words up to the first comma, else "Man 1" */
export function lookName(text, name) {
  if (name && !/ \d+$/.test(name)) return name.length <= 40 ? name : name.slice(0, 40).replace(/\s+\S*$/, '');
  const first = realWords(text).split(/[,;.]/)[0].trim();
  return (first && first.length <= 40 ? first : first ? first.slice(0, 40).replace(/\s+\S*$/, '') : name) || name;
}
