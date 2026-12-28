/* ShotRef desktop updates. Checks the GitHub Releases of alistotleLB/ShotRef (set in package.json "build.publish").
 * Everything that talks to the network runs here, in the main process: the page never talks to the network and has no update code
 * beyond showing the state in its About window (UX 1.13 item 31, wording approved by Ali 2026-12-09).
 *
 * State (sent to the page on every change, 'shotref:update', and again when the page (re)loads):
 *   { s, version, percent, reason, portable, offer }
 *   s: 'idle' (not checked yet) | 'source' (running from source: nothing to update) | 'checking' | 'none' (up to date) | 'error'
 *      | 'available' (version) | 'downloading' (percent) | 'ready' (version downloaded, waiting)
 *   offer: true on the state that should bring About forward by itself (an automatic check found a version the user hasn't
 *          put off with Later this session, or a download the user started has finished)
 * Actions from About ('shotref:update-act'): check, about (About opened: check if never checked, or the last result is old, and
 *   automatic checks are on), download (Update now; the portable build opens the download page instead), later, restart.
 *   "See what's new" is main.cjs's (it needs the What's new box); it reads info() for the release notes the check downloaded.
 * Restart to update closes the window the normal way, so the page still asks about unsaved work first. A downloaded update also
 * installs quietly when ShotRef closes. The portable .exe cannot replace itself, so it only offers to open the download page.
 * Tests (unpackaged only): SHOTREF_UPDATE_URL points the check at a local folder that serves latest.yml. */
const { app, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const popup = require('./popup.cjs');

const RELEASES_PAGE = 'https://github.com/alistotleLB/ShotRef/releases/latest';
const TEST_URL = !app.isPackaged && process.env.SHOTREF_UPDATE_URL ? process.env.SHOTREF_UPDATE_URL : null;
const PORTABLE = !!process.env.PORTABLE_EXECUTABLE_DIR;
const AUTO_DELAY_MS = TEST_URL && +process.env.SHOTREF_UPDATE_DELAY_MS > 0 ? +process.env.SHOTREF_UPDATE_DELAY_MS : 8000; /* the delay can be shortened in tests only */
const STALE_MS = 30 * 60 * 1000; /* About checks again when the last "up to date" or "couldn't check" is older than this */

let ctx = null; /* { getWin, getSettings, send(state) } */
let busy = false; /* a check or a download is running */
let installOnClose = false; /* "Restart to update": install, then open ShotRef again */
let later = false; /* install quietly when ShotRef closes, no relaunch (set once an update is downloaded) */
let ready = null; /* version that is downloaded and waiting */
let info = null; /* the newer version's updateInfo (version, releaseNotes) */
let putOff = false; /* "Later" this session: no more automatic offers until the next start */
let st = { s: 'idle' }, stAt = 0;
let quiet = false; /* the user asked while an automatic check was running: its result shows in About without bringing it forward */
let restartClose = false; /* the window close that Restart to update started (the page may still cancel it) */

const available = () => app.isPackaged || !!TEST_URL; /* an unpackaged dev run has nothing to update */
const box = o => { const w = ctx && ctx.getWin(); return popup.show(w && !w.isDestroyed() ? w : null, o); };
const setProgress = v => { const w = ctx && ctx.getWin(); if (w && !w.isDestroyed()) w.setProgressBar(v); };
function setState(o, offer) {
  st = { ...o, portable: PORTABLE }; stAt = Date.now();
  if (ctx && ctx.send) ctx.send({ ...st, offer: !!offer });
}
const state = () => (available() ? { ...st, portable: PORTABLE } : { s: 'source' });

/* Where the updater may go: GitHub Releases (github.com, and the *.githubusercontent.com addresses its files redirect to), or the test
   server. electron-updater sends everything, each redirect as a request of its own, through a session of its own: init() puts the rule
   there. The page's session (hardenSession in main.cjs) has it too, for main-process requests only (no webContentsId). */
function allowsRequest(d) {
  if (d.webContentsId) return false;
  if (/^https:\/\/([\w-]+\.)*(github\.com|githubusercontent\.com)\//i.test(d.url)) return true;
  return !!TEST_URL && d.url.startsWith(TEST_URL.replace(/\/+$/, '') + '/');
}

function init(c) {
  ctx = c;
  autoUpdater.netSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !allowsRequest(d) }));
  autoUpdater.autoDownload = false;
  /* Always off: electron-updater registers its own quit handler only when a download finishes, and only if this is on then,
     so turning it on after the user answers does nothing. ShotRef installs itself from window-all-closed instead. */
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.fullChangelog = true; /* the notes of every version newer than this one, for See what's new */
  autoUpdater.logger = { info() {}, warn: console.warn, error: console.error, debug() {} };
  if (TEST_URL) { autoUpdater.forceDevUpdateConfig = true; autoUpdater.setFeedURL({ provider: 'generic', url: TEST_URL }); autoUpdater.disableDifferentialDownload = true; }
  let lastPct = -1;
  autoUpdater.on('download-progress', p => {
    const v = Math.max(0, Math.min(1, (p.percent || 0) / 100)), pct = Math.floor(v * 100);
    setProgress(v);
    if (st.s === 'downloading' && pct !== lastPct) { lastPct = pct; setState({ s: 'downloading', version: st.version, percent: pct }); }
  });
  if (TEST_URL) globalThis.__shotrefUpdater = { autoUpdater, plainReason, allows: allowsRequest, pending: () => ({ ready, installOnClose, later, busy, putOff }), state, setState, check: checkNow }; /* tests only */
}

function plainReason(e) {
  const m = String((e && e.message) || e || '');
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|net::ERR|ERR_INTERNET|ERR_NAME|ERR_CONNECTION/i.test(m)) return 'ShotRef could not reach GitHub. Check your internet connection and try again.';
  /* only the first line: an HttpError's message goes on with the response headers, which can hold any number */
  if ((e && (e.statusCode === 404 || e.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND')) || /^404\b|Cannot find channel/i.test(m.split('\n')[0])) return 'There is no published update file yet. Try again later.';
  return 'Something went wrong while checking (' + m.split('\n')[0].slice(0, 160) + ').';
}

/* manual: the user asked (About's Check for updates, Help > Check for updates…); auto: the check after launch, which may bring
   About forward when it finds a newer version */
async function checkNow(manual) {
  if (!available()) { setState({ s: 'source' }); return; }
  if (busy) { if (manual) quiet = true; return; } /* About already says "Checking for updates…" or "Downloading" */
  if (ready) { setState({ s: 'ready', version: ready }); return; }
  busy = true; quiet = false;
  setState({ s: 'checking' });
  try {
    const r = await autoUpdater.checkForUpdates();
    const i = r && r.isUpdateAvailable ? r.updateInfo : null;
    if (!i) { info = null; setState({ s: 'none', version: app.getVersion() }); return; }
    info = i;
    setState({ s: 'available', version: i.version }, !manual && !putOff && !quiet);
  } catch (e) {
    console.error('ShotRef: update check failed', e);
    setState({ s: 'error', reason: plainReason(e) });
  } finally { busy = false; }
}

/* About opened: show the state at once; check when nothing is known yet (or it is old), if automatic checks are on */
function aboutOpened() {
  if (!available()) { setState({ s: 'source' }); return; }
  if (busy || !ctx.getSettings().autoUpdate) return;
  if (st.s === 'idle' || ((st.s === 'none' || st.s === 'error') && Date.now() - stAt > STALE_MS)) checkNow(true).catch(e => console.error('ShotRef: update check', e)); /* (About is open: no offer) */
}

/* Update now */
async function download() {
  if (!info || busy) return;
  if (PORTABLE) { await openPage(); return; }
  if (ready) { setState({ s: 'ready', version: ready }); return; }
  busy = true;
  const v = info.version;
  setState({ s: 'downloading', version: v, percent: 0 });
  try {
    await autoUpdater.downloadUpdate();
  } catch (e) {
    console.error('ShotRef: update download failed', e);
    setProgress(-1);
    setState({ s: 'available', version: v, reason: 'The update did not download. ' + plainReason(e) });
    return;
  } finally { busy = false; }
  setProgress(-1);
  ready = v; later = true; /* it installs when ShotRef closes, or now with Restart to update */
  setState({ s: 'ready', version: v }, true);
}

async function openPage() {
  try { await shell.openExternal(RELEASES_PAGE); }
  catch (e) {
    console.error('ShotRef: could not open the download page', e);
    await box({ type: 'warning', title: 'Update', message: 'Could not open the download page.', detail: 'Open this address in your browser: ' + RELEASES_PAGE, buttons: ['OK'] });
  }
}

/* Restart to update */
function restart() {
  if (!ready) return;
  installOnClose = true; restartClose = true;
  const w = ctx.getWin(); if (w && !w.isDestroyed()) w.close(); else install();
}
/* main.cjs calls this for every new close the page is asked about (the page leaves out a second click while it is still asking): the first is Restart to update's own; any later one means the page
   cancelled that close (unsaved work) and this is an ordinary close, which installs without opening ShotRef again */
function closeAsked() { if (restartClose) restartClose = false; else installOnClose = false; }

/* the page's About buttons */
function act(name) {
  const acts = { check: () => checkNow(true), about: aboutOpened, download, later: () => { putOff = true; }, restart, page: openPage };
  if (!Object.prototype.hasOwnProperty.call(acts, name)) return;
  try { Promise.resolve(acts[name]()).catch(e => console.error('ShotRef: update', name, e)); } catch (e) { console.error('ShotRef: update', name, e); }
}

/* called from window-all-closed */
const installRequested = () => !!ready && (installOnClose || later);
function install() { autoUpdater.quitAndInstall(true, installOnClose); }

function scheduleAutoCheck() {
  if (!available() || !ctx.getSettings().autoUpdate) return;
  setTimeout(() => { if (ctx.getSettings().autoUpdate) checkNow(false).catch(e => console.error('ShotRef: auto update check', e)); }, AUTO_DELAY_MS).unref();
}

module.exports = { init, checkNow, act, state, closeAsked, info: () => info, releasesPage: RELEASES_PAGE, scheduleAutoCheck, allowsRequest, installRequested, install };
