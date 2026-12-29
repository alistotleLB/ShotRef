/* Which features this copy of ShotRef offers. The one place a Pro licence check will go later
 * (design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md, "Pro later").
 *
 *   hasFeature('assistant')   the AI assistant: wherever platform.ai can reach Anthropic (desktop and web; claude.ai allows no network)
 *
 * Projects made with a feature stay ordinary project data: turning a feature off never stops a file from opening.
 *
 * WHERE is the list of everything that depends on where ShotRef runs: the desktop app, the web page, the page on claude.ai. Whatever isn't
 * in it is the same code in all three. A feature missing somewhere says why, in one line. The checks "every version" (test/smoke.cjs for
 * the web page and claude.ai, test/desktop.cjs) compare it with what platform.js and the preload really offer, so something added to one
 * version only fails them until it is written down here:
 *   has     what platform says: true where the feature works
 *   uses    the members of `platform` behind it          bridge   the members of window.shotrefDesktop behind it
 */
import { platform } from './platform.js';

const FEATURES = {
  assistant: () => platform.ai.available(),
};

export function hasFeature(name) {
  const f = FEATURES[name];
  try { return !!(f && f()); } catch (e) { return false; }
}

const NO_NET = 'claude.ai lets the page use no network.';
/* These controls share the same page code and need no new preload or file permission. */
const sharedControls = [
  ['start', 'New scene, example, guides and return to the previous saved scene'],
  ['takes', 'Shots, takes and a shared shot for comparison'],
  ['tour', 'Open the controls for each tour step and restore the workspace'],
  ['metres', 'Prop dimensions in metres, Keep the proportions and Real look examples'],
  ['view', 'Closed-track time bar and Only the picture'],
  ['shot-check', 'Background shot check in Export'],
];
export const WHERE = [
  ...sharedControls.map(([id, name]) => ({ id, name, desktop: true, web: true, claude: true, has: () => true, uses: [], bridge: [] })),
  { id: 'assistant', name: 'AI assistant with your own API key', desktop: true, web: true, claude: false, why: { claude: NO_NET }, has: () => platform.ai.available(), uses: ['ai'], bridge: ['ai'] },
  { id: 'connector', name: 'Building from the Claude desktop app', desktop: true, web: false, claude: false, why: { web: 'The Claude app can only reach a program on the computer, not a browser tab.', claude: NO_NET }, has: () => platform.connector.available(), uses: ['connector'], bridge: ['link'] },
  { id: 'polypizza', name: 'Find a model: Poly Pizza', desktop: true, web: false, claude: false, why: { web: 'ShotRef\'s own Poly Pizza key can\'t be put in a public page.', claude: NO_NET }, has: () => platform.models.available(), uses: ['models'], bridge: ['models'] },
  { id: 'sketchfab', name: 'Find a model: Sketchfab', desktop: true, web: false, claude: false, why: { web: 'Its sign-in comes back to a program on the computer; a web sign-in has to be registered with Sketchfab first.', claude: NO_NET }, has: () => platform.sketchfab.available(), uses: ['sketchfab'], bridge: ['sketchfab'] },
  { id: 'samefile', name: 'Save writes back to the open file', desktop: true, web: true, claude: false, note: 'Web: Chrome and Edge. Firefox and Safari download a new file each time.', why: { claude: 'claude.ai only lets the page download files.' }, has: () => platform.canSaveInPlace(), uses: ['canSaveInPlace', 'currentHandle', 'currentMtime', 'dropHandles'], bridge: [] },
  { id: 'updates', name: 'Tells you about a new version', desktop: true, web: true, claude: false, note: 'Web: the hosted page, not a file opened from disk.', why: { claude: NO_NET }, has: () => !!platform.updates, uses: ['updates', 'checkUpdates', 'whatsNew'], bridge: ['updates', 'checkUpdates', 'whatsNew'] },
  { id: 'realfiles', name: 'Renames and deletes project files, opens recent ones from disk', desktop: true, web: false, claude: false, why: { web: 'A browser gives a page no way to a file by its place on the disk.', claude: 'As on the web.' }, has: () => platform.kind === 'desktop', uses: ['currentPath', 'openPath', 'projectFile', 'renameFile', 'renameProject', 'deleteProject'], bridge: ['openPath', 'projectFile', 'renameProject', 'deleteProject'] },
  { id: 'folder', name: 'Show in folder after an export', desktop: true, web: false, claude: false, why: { web: 'A browser can\'t open a folder.', claude: 'As on the web.' }, has: () => platform.canShowFolder, uses: ['canShowFolder', 'showInFolder'], bridge: ['showInFolder'] },
  { id: 'window', name: 'A window of its own: title, menus, files opened from Windows, asks before closing', desktop: true, web: false, claude: false, why: { web: 'The browser has these; the page has its own File menu, and the browser asks before leaving unsaved work.', claude: 'As on the web.' }, has: () => platform.kind === 'desktop', uses: ['fileMenu', 'setRecentMenu', 'onMenu', 'onOpenFile', 'closeOk', 'closeAsked'], bridge: ['fileMenu', 'setRecentMenu', 'onMenu', 'onOpenFile', 'closeOk', 'closeAsked', 'setTitle'] },
];
/* works everywhere, each version in its own way */
const EVERYWHERE = { platform: ['kind', 'hosted', 'version', 'saveBlob', 'saveProject', 'openProject', 'pickFile', 'currentName', 'fileRev', 'getDoc', 'startDoc', 'restoreDoc', 'isDirty', 'dirtyRev', 'hold', 'setDirty', 'setCurrent', 'newProject'], bridge: ['version', 'saveBlob', 'saveProject', 'openProject', 'pickFile'] };

/* for the checks: what is wrong with the list where this copy runs, in plain words ([]: nothing) */
export function parityProblems() {
  const out = [], kind = platform.kind, desk = typeof window !== 'undefined' && window.shotrefDesktop;
  for (const f of WHERE) {
    const really = !!f.has();
    if (really !== f[kind]) out.push(f.name + ': the list says ' + (f[kind] ? 'it works' : 'it is missing') + ' on ' + kind + ', but it ' + (really ? 'works' : 'is missing') + '.');
    for (const k of ['desktop', 'web', 'claude']) if (!f[k] && !(f.why && f.why[k])) out.push(f.name + ': no reason why it is missing on ' + k + '.');
  }
  const known = new Set(WHERE.flatMap(f => f.uses).concat(EVERYWHERE.platform)), bridge = new Set(WHERE.flatMap(f => f.bridge).concat(EVERYWHERE.bridge));
  for (const k of Object.keys(platform)) if (!known.has(k)) out.push('platform.' + k + ' is new: add it to WHERE or EVERYWHERE in src/features.js.');
  for (const k of known) if (!(k in platform)) out.push('platform.' + k + ' is in src/features.js but not in src/platform.js.');
  if (desk) for (const k of Object.keys(desk)) if (!bridge.has(k)) out.push('shotrefDesktop.' + k + ' is new on the desktop: add it to WHERE in src/features.js, with why the web lacks it.');
  return out;
}
