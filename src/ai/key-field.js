/* The words about where the Anthropic API key is kept, and the web page's "Remember the key" tick: one place for the assistant's setup
 * (src/assistant-ui.js) and Settings (src/main.js), so both say what is true where ShotRef runs. st is platform.ai.status():
 * the desktop answers { hasKey, canStore }, the web also { remember, kept: 'browser' | 'tab', file }.
 */
const web = st => !!st && 'remember' in st;

/* with a key saved: where it is */
export const keySavedWords = st => (!web(st) ? 'Your API key is saved on this computer, encrypted.'
  : st.kept === 'browser' ? 'Your API key is saved in this browser.' : 'Your API key is kept until you close or reload this tab.')
  + ' What the assistant does is billed to that Anthropic account.';

/* what goes under the key box, and what it answers: { el, tick, opts(), save(), saved(), lock(on) }. tick: there is something to choose
   (it goes above the Save button). opts() is what setKey takes ({ remember }); save() the button's words and saved() the message, true to
   whether the key is really saved; onChange runs when the tick changes them. lock: the tick waits while a key is checked */
export function keyKeeping(st, noteClass, onChange = () => {}) {
  const note = t => { const p = document.createElement('p'); p.className = noteClass; p.textContent = t; return p; };
  const made = (el, kept, more = {}) => ({ el, save: () => (kept() ? 'Save key' : 'Use key'), saved: () => (kept() ? 'API key saved. The assistant is ready.' : 'API key ready.'), failed: () => (kept() ? 'Could not save the key.' : 'Could not use the key.'), lock: () => {}, ...more });
  if (!web(st)) return made(note(st && st.canStore === false ? 'This computer can\'t store the key safely, so ShotRef won\'t keep it.' : 'Your key stays on this computer.'), () => true, { opts: () => ({}) });
  if (!st.remember) return made(note(st.file
    ? 'You opened ShotRef from a file. Other files opened in this browser could read a saved key, so it is not saved: it is kept until you close or reload this tab.'
    : 'This page\'s address isn\'t secure (https), so the key is not saved: it is kept until you close or reload this tab.'), () => false, { opts: () => ({ remember: false }) });
  const box = document.createElement('input'); box.type = 'checkbox'; box.checked = true;
  box.addEventListener('keydown', e => { if (e.key !== 'Tab' && e.key !== 'Escape') e.stopPropagation(); }); /* Space is the tick's, never Play */
  box.addEventListener('change', () => onChange());
  const lab = document.createElement('label'); lab.className = 'keyKeep'; lab.append(box, 'Remember the key in this browser');
  const el = document.createElement('div'); el.append(lab, note('Untick it on a shared computer: the key is then kept only until you close or reload this tab.'));
  return made(el, () => box.checked, { tick: true, opts: () => ({ remember: box.checked }), lock: on => { box.disabled = on; } });
}
