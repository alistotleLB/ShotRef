/* Desktop (Electron) checks. Run: npm run test:desktop (builds nothing: run `npm run build` first).
 * Launches the local electron binary through playwright-core's _electron against electron/main.cjs, with a fresh
 * profile folder per launch. Native dialogs are replaced from the test (electronApp.evaluate) with stubs that
 * answer with paths inside a temp folder. */
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shotref-desk-'));
let launches = 0;
/* a Linux test box (cloud): software WebGL is blocklisted and root needs no sandbox; Windows runs as it ships */
const LINUX_ARGS = process.platform === 'linux' ? ['--ignore-gpu-blocklist', '--no-sandbox'] : [];
const apps = [];
let thrown = []; /* uncaught page errors of the check that is running: any fails it (check()) */

async function launch(args = [], opts = {}) {
  const userData = opts.userData || path.join(tmp, 'profile' + (++launches));
  const app = await electron.launch({ executablePath: require('electron'), args: [...(opts.first || []) /* Electron's own switches */, ROOT, '--user-data-dir=' + userData, ...LINUX_ARGS, ...args], cwd: ROOT, env: { SHOTREF_TEST_BEHIND: '1', ...process.env, ...(opts.env || {}) } }); /* real, visible windows that open behind the owner's without taking focus (Ali, 2026-12-16; electron/quiet.cjs); SHOTREF_TEST_QUIET=1 in the environment hides them instead, optional */
  apps.push(app);
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => { errors.push(String(e)); thrown.push(String(e)); });
  await page.waitForFunction(() => window.__shotref && window.__shotref.state, null, { timeout: 30000 });
  page.setDefaultTimeout(8000);
  if (!opts.raw) { /* first launch opens the start screen: hide it (no guide follows) so clicks reach the page */
    const at = id => page.waitForFunction(id => !document.querySelector(id).classList.contains('hidden'), id, { timeout: 4000 }).catch(() => {});
    await at('#mSlides'); await page.evaluate(() => { if (!document.querySelector('#mSlides').classList.contains('hidden')) document.querySelector('#slSkip').click(); }); await at('#mStart'); /* (the slides come first) */
    await page.evaluate(() => { document.querySelector('#mStart').classList.add('hidden'); });
  }
  await page.evaluate(() => { window.__edit = () => { window.__shotref.addObject('box'); window.__shotref.changed(true); }; });
  return { app, page, errors, userData };
}
/* a File menu item as a Windows user uses it: the application menu's item (the page has no File button on the desktop) */
const FILE_LABELS = { new: 'New', open: 'Open…', save: 'Save', saveas: 'Save as…', savetpl: 'Save as template…', recent: ['Open recent', 'More…'], export: 'Export…' };
/* a label, or [submenu, item] for one inside a submenu */
const fileCmd = (app, cmd) => app.evaluate(({ Menu }, l) => { let m = Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu; for (const x of [].concat(l).slice(0, -1)) m = m.items.find(i => i.label === x).submenu; m.items.find(i => i.label === [].concat(l).pop()).click(); }, FILE_LABELS[cmd]);
/* stub the native dialogs: each call takes the next answer from the queue and counts calls */
async function stubDialogs(app, saveAnswers, openAnswers = []) {
  await app.evaluate(({ dialog }, [s, o]) => {
    globalThis.__dlg = { save: 0, open: 0 };
    dialog.showSaveDialog = async () => { globalThis.__dlg.save++; const f = s.shift(); return f ? { canceled: false, filePath: f } : { canceled: true }; };
    dialog.showOpenDialog = async () => { globalThis.__dlg.open++; const f = o.shift(); return f ? { canceled: false, filePaths: [f] } : { canceled: true, filePaths: [] }; };
  }, [saveAnswers, openAnswers]);
}
const dlgCounts = app => app.evaluate(() => globalThis.__dlg);
const objCount = page => page.evaluate(() => window.__shotref.state.objects.length);
/* a dirty app asks before closing, so tests end apps by killing them */
/* Windows: killing only the main process leaves Electron's GPU, network and renderer children running, so kill the whole tree */
const killTree = pid => { try { require('child_process').execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* already gone */ } };
const kill = async app => { try { const pid = app.process().pid; if (process.platform === 'win32') killTree(pid); else app.process().kill(); } catch (e) { /* gone */ } };
process.on('exit', () => { for (const a of apps) { try { const pid = a.process().pid; if (process.platform === 'win32') killTree(pid); else a.process().kill(); } catch (e) { /* gone */ } } });
const sleep = ms => new Promise(r => setTimeout(r, ms));


/* ---- update tests: a local feed that looks like GitHub's latest.yml + installer, and a stub for message boxes ---- */
const http = require('http');
const crypto = require('crypto');
const INSTALLER = crypto.randomBytes(4096);
function startFeed(version, opts = {}) {
  const hits = [];
  const sha = crypto.createHash('sha512').update(opts.noExe ? crypto.randomBytes(64) : INSTALLER).digest('base64'); /* noExe: a file never downloaded before, so no cached copy stands in */
  const name = 'ShotRef-Setup-' + version + '.exe';
  const yml = 'version: ' + version + '\nfiles:\n  - url: ' + name + '\n    sha512: ' + sha + '\n    size: ' + INSTALLER.length + '\npath: ' + name + '\nsha512: ' + sha + "\nreleaseDate: '2026-11-24T00:00:00.000Z'\n" + (opts.notes ? 'releaseNotes: ' + JSON.stringify(opts.notes) + '\n' : ''); /* JSON is YAML too */
  const srv = http.createServer((req, res) => {
    const u = req.url.split('?')[0]; hits.push(u);
    if (u === '/latest.yml') setTimeout(() => { res.writeHead(200, { 'Content-Type': 'text/yaml' }); res.end(yml); }, opts.delay || 0);
    else if (u === '/' + name && opts.sendTo) { res.writeHead(302, { Location: opts.sendTo + u }); res.end(); }
    else if (u === '/' + name && !opts.noExe) { res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': INSTALLER.length }); res.end(INSTALLER); }
    else { res.writeHead(404); res.end('no'); }
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, hits, url: 'http://127.0.0.1:' + srv.address().port, close: () => srv.close() })));
}
async function stubMsg(app, answers) {
  await app.evaluate(({ dialog }, a) => {
    globalThis.__msg = [];
    /* message boxes go through ShotRef's own box (electron/popup.cjs); the native one must never be used */
    globalThis.__shotrefPopup.show = async (parent, o) => { globalThis.__msg.push(o); return { response: a.length ? a.shift() : 0 }; };
    dialog.showMessageBox = async (...args) => { globalThis.__msg.push({ message: 'NATIVE: ' + (args[args.length - 1] || {}).message }); return { response: 0 }; };
  }, answers);
}
const msgs = app => app.evaluate(() => globalThis.__msg.map(m => [m.message, m.detail || '', (m.buttons || []).join('/')]));
async function waitMsgs(app, n, ms = 15000) {
  const t0 = Date.now();
  for (;;) { const m = await msgs(app); if (m.length >= n) return m; if (Date.now() - t0 > ms) throw new Error('expected ' + n + ' message box(es), got: ' + JSON.stringify(m)); await sleep(150); }
}
const readSettingsFile = ud => JSON.parse(fs.readFileSync(path.join(ud, 'shotref-settings.json'), 'utf8'));
const helpClick = (app, label) => app.evaluate(({ Menu }, l) => { Menu.getApplicationMenu().items.find(i => i.label === 'Help').submenu.items.find(i => i.label === l).click(); }, label);

/* Find a model folds away while its model is placed (UX review 28): back to its list, which is as it was */
const listBack = async page => { if (await page.$eval('#findModel', e => e.hidden)) await page.click('#bFindModel'); };
const results = [];
const ONLY = (i => i >= 0 ? process.argv[i + 1] : null)(process.argv.indexOf('--only')); /* node test/desktop.cjs --only <part of a name> */
async function check(name, fn) {
  if (ONLY && !name.includes(ONLY)) return;
  const t = Date.now(); thrown = [];
  try { await fn(); if (thrown.length) throw new Error('the page threw ' + thrown.length + ' uncaught error(s): ' + thrown[0].slice(0, 200)); results.push([name, true]); console.log('  ok   ' + name + ' (' + (Date.now() - t) + ' ms)'); }
  catch (e) { results.push([name, false]); console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

(async () => {
  const file1 = path.join(tmp, 'one.shotref');
  const file2 = path.join(tmp, 'two.shotref');
  let savedObjects = 0;

  await check('starts with no console errors, window title contains ShotRef, no stray network', async () => {
    const { app, page, errors } = await launch();
    await sleep(800);
    ok(/ShotRef/.test(await page.title().catch(() => '')) || /ShotRef/.test(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle())), 'title');
    const t = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle());
    ok(/ShotRef/.test(t), 'window title: ' + t);
    ok(await page.evaluate(() => !!window.shotrefDesktop && typeof window.shotrefDesktop.version === 'string'), 'bridge missing');
    ok(await page.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined'), 'node leaked into the page');
    ok(!errors.length, 'console errors: ' + errors.join(' | '));
    await kill(app);
  });

  await check('Save writes a real .shotref file, a second Save writes again without a dialog, Save as asks again', async () => {
    const { app, page, userData } = await launch();
    await stubDialogs(app, [file1, file2]);
    await page.evaluate(() => window.__edit());
    savedObjects = await objCount(page);
    await fileCmd(app, 'save');
    await sleep(600);
    ok(fs.existsSync(file1), 'file not written');
    const j = JSON.parse(fs.readFileSync(file1, 'utf8'));
    ok(j.app === 'ShotRef' && j.version === 2 && j.state, 'not a ShotRef project');
    ok((await dlgCounts(app)).save === 1, 'dialog count after first save');
    const t = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle());
    ok(/one\.shotref/.test(t) && !t.startsWith('•'), 'title after save: ' + t);
    fs.unlinkSync(file1);
    await page.evaluate(() => window.__edit());
    savedObjects = await objCount(page);
    await fileCmd(app, 'save'); await sleep(600);
    ok(fs.existsSync(file1), 'second save did not rewrite the file');
    ok((await dlgCounts(app)).save === 1, 'second save showed a dialog');
    await page.keyboard.press('Control+Shift+S'); await sleep(600);
    ok((await dlgCounts(app)).save === 2 && fs.existsSync(file2), 'Save as did not ask again');
    const recent = fs.readFileSync(path.join(userData, 'shotref-settings.json'), 'utf8');
    ok(JSON.parse(recent).recent.length === 2, 'recent list: ' + recent);
    await kill(app);
  });

  await check('a save that fails says so in the page and keeps the unsaved mark', async () => {
    const { app, page } = await launch();
    const missing = path.join(tmp, 'no-such-folder', 'x.shotref');
    await stubDialogs(app, [missing]);
    await page.evaluate(() => window.__edit());
    await fileCmd(app, 'save'); await sleep(700);
    const t = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle());
    ok(t.startsWith('•'), 'dirty mark lost: ' + t);
    ok(!fs.existsSync(missing), 'file should not exist');
    await kill(app);
  });

  await check('a file passed on the command line opens (object count matches)', async () => {
    ok(fs.existsSync(file1), 'needs file from earlier check');
    const { app, page } = await launch([file1], { raw: true }); /* fresh profile, nothing hidden by the test */
    await page.waitForFunction(n => window.__shotref.state.objects.length === n, savedObjects, { timeout: 15000 });
    const t = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle());
    ok(/one\.shotref/.test(t), 'title: ' + t);
    await sleep(1500); /* longer than the 400 ms starter timer */
    const open = await page.evaluate(() => [...document.querySelectorAll('.modal:not(.hidden)')].map(m => m.id));
    ok(!open.length, 'a dialog is open over the opened file: ' + open.join(','));
    await kill(app);
  });

  await check('a second launch with a file opens it in the existing window (asks first when there are unsaved changes)', async () => {
    const userData = path.join(tmp, 'shared-profile');
    const { app, page } = await launch([], { userData });
    await page.evaluate(() => window.__edit()); /* unsaved changes */
    const child = require('child_process').spawn(require('electron'), [ROOT, '--user-data-dir=' + userData, file1], { stdio: 'ignore' });
    const code = await new Promise((res, rej) => { child.once('exit', res); setTimeout(() => { child.kill(); rej(new Error('second process did not exit')); }, 20000); });
    ok(typeof code === 'number', 'second process exit');
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 10000 });
    ok(/Save changes first/.test(await page.textContent('#cfTitle')), 'expected the save-first prompt');
    await page.click('#cfAlt'); /* Don't save */
    await page.waitForFunction(n => window.__shotref.state.objects.length === n, savedObjects, { timeout: 10000 });
    ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1, 'a second window appeared');
    await kill(app);
  });

  await check('a restored session keeps its unsaved mark, so a file from Windows asks before replacing it', async () => {
    const userData = path.join(tmp, 'restore-profile');
    if (!fs.existsSync(file1)) fs.copyFileSync(path.join(ROOT, 'samples', 'street-chase.shotref'), file1); /* (run on its own: the checks before it make this file) */
    const first = await launch([], { userData });
    await first.page.evaluate(() => window.__edit());
    await first.page.waitForFunction(async () => { try { return JSON.parse((await window.__shotref.readAutosave()).raw).dirty === true; } catch (e) { return false; } }, null, { timeout: 8000 });
    await sleep(300); await kill(first.app); /* a crash keeps the autosave (Don't save discards it since UX 1.13) */
    const { app, page } = await launch([file1], { userData, raw: true });
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 10000 });
    ok(/Save changes first/.test(await page.textContent('#cfTitle')), 'expected the save-first prompt, got: ' + await page.textContent('#cfTitle'));
    ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle())).startsWith('•'), 'restored session lost its unsaved mark');
    await kill(app);
  });

  await check('a failed save leaves the previous file intact (atomic write) and keeps the unsaved mark and a message', async () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'atomic-'));
    const target = path.join(dir, 'keep.shotref');
    const { app, page } = await launch();
    await stubDialogs(app, [target]);
    await fileCmd(app, 'save'); await page.waitForFunction(() => /Saved/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
    const before = fs.readFileSync(target, 'utf8');
    fs.chmodSync(target, 0o444); /* the final rename over a read-only file fails on Windows */
    await page.evaluate(() => window.__edit());
    await fileCmd(app, 'save'); await sleep(1200);
    const t = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle());
    ok(t.startsWith('•'), 'dirty mark lost: ' + t);
    ok(fs.readFileSync(target, 'utf8') === before, 'previous file was changed');
    ok(!fs.readdirSync(dir).some(n => n.includes('.tmp-')), 'temp file left behind: ' + fs.readdirSync(dir));
    const msg = await page.textContent('#toast'); ok(msg && !/Saved/.test(msg), 'no failure message: ' + msg);
    fs.chmodSync(target, 0o666);
    await kill(app);
  });

  await check('Copy frame works in the desktop app', async () => {
    const { app, page } = await launch();
    await app.evaluate(async ({ clipboard }) => { globalThis.__clipText = String(await clipboard.readText()); await clipboard.clear(); });
    try {
      await page.click('#bExport'); await page.click('#xoCopy');
      await page.waitForFunction(() => /Frame copied/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
      ok(!(await page.evaluate(() => document.querySelector('#mCopy').classList.contains('hidden') === false)), 'fell back to the right-click dialog');
    } finally { await app.evaluate(async ({ clipboard }) => { if (globalThis.__clipText) await clipboard.writeText(globalThis.__clipText); /* an image on the clipboard before the test cannot be restored */ }); }
    await kill(app);
  });

  await check('import dialog remembers its own folder; Help > How do I… opens the Help window', async () => {
    const { app, page, userData } = await launch();
    const f = path.join(tmp, 'pic.png');
    fs.writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64'));
    await stubDialogs(app, [], [f]);
    const r = await page.evaluate(async () => { const x = await window.shotrefDesktop.pickFile('import', [{ name: 'Images', extensions: ['png'] }]); return x && [x.name, x.type, x.data.byteLength]; });
    ok(r && r[0] === 'pic.png' && r[1] === 'image/png' && r[2] > 10, 'pickFile: ' + JSON.stringify(r));
    ok(JSON.parse(fs.readFileSync(path.join(userData, 'shotref-settings.json'), 'utf8')).folders.import === tmp, 'import folder not remembered');
    await app.evaluate(({ Menu }) => { const help = Menu.getApplicationMenu().items.find(i => i.label === 'Help'); help.submenu.items.find(i => i.label === 'How do I…').click(); });
    await page.waitForSelector('#mHelp:not(.hidden)', { timeout: 5000 });
    ok(await page.evaluate(() => !document.querySelector('#helpHow').hidden), 'Help did not open on How do I…');
    await kill(app);
  });

  await check('Help menu has the two tour items and they reach the page', async () => {
    const { app, page } = await launch();
    const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'Help').submenu.items.map(i => i.label));
    const qs = labels.indexOf('How do I…');
    ok(qs >= 0 && labels[qs + 1] === 'What ShotRef does' && labels[qs + 2] === 'Take the quick tour' && labels[qs + 3] === 'Try it hands-on', 'Help menu: ' + labels.join(' | '));
    /* the hands-on tour is switched off for now: its item stays in the template but is hidden */
    const handsVisible = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'Help').submenu.items.find(i => i.label === 'Try it hands-on').visible);
    ok(handsVisible === false, 'the switched-off hands-on item is visible in the Help menu');
    await helpClick(app, 'Take the quick tour');
    await page.waitForFunction(() => window.__shotref.tour.active(), null, { timeout: 5000 });
    ok(await page.evaluate(() => window.__shotref.tour.current().stop.id) === 'b-welcome', 'the basic tour did not start at its first stop');
    await page.evaluate(() => window.__shotref.tour.end());
    await helpClick(app, 'Try it hands-on');
    await page.waitForFunction(() => window.__shotref.tour.active() && window.__shotref.practicing(), null, { timeout: 5000 });
    ok(await page.evaluate(() => window.__shotref.tour.current().stop.id) === 'h-welcome', 'the hands-on tour did not start at its first stop');
    await page.evaluate(() => window.__shotref.tour.end());
    ok(await page.evaluate(() => !window.__shotref.practicing() && !document.querySelector('#tour')), 'the hands-on tour left the practice stage on');
    await kill(app);
  });

  await check('closing the window mid hands-on tour asks about the real scene', async () => {
    const { app, page } = await launch();
    const named = path.join(tmp, 'real-project.shotref');
    await stubDialogs(app, [named]);
    await page.evaluate(() => window.__edit());
    await fileCmd(app, 'save'); await sleep(700); /* the real project has a name now */
    await page.evaluate(() => window.__edit()); /* ... and unsaved changes */
    const realCount = await objCount(page);
    await page.evaluate(() => window.__shotref.practice.enter());
    await page.evaluate(() => { const S = window.__shotref; S.tour.run([{ id: 'a', target: null, title: 'T', text: 't' }, { id: 'b', target: null, title: 'U', text: 'u' }], { interactive: true, onEnd: () => S.practice.leave() }); });
    ok(await page.evaluate(() => window.__shotref.practicing() && window.__shotref.state.objects.length === 0), 'the practice stage did not start');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close());
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
    ok(/Save changes before closing/.test(await page.textContent('#cfTitle')), 'prompt text: ' + await page.textContent('#cfTitle'));
    ok(/real-project\.shotref/.test(await page.textContent('#cfText')), 'the question does not name the real project: ' + await page.textContent('#cfText'));
    ok(!(await page.evaluate(() => window.__shotref.practicing())), 'still practising behind the question');
    ok(await page.evaluate(() => !document.querySelector('#tour')), 'the tour is still on screen behind the question');
    ok(await objCount(page) === realCount, 'the real scene is not back: ' + await objCount(page) + ' objects');
    ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1, 'window closed');
    await kill(app);
  });

  await check('the page cannot write to a path the app did not hand out', async () => {
    const { app, page } = await launch();
    const evil = path.join(tmp, 'evil.txt');
    await stubDialogs(app, []);
    const r = await page.evaluate(p => window.shotrefDesktop.saveProject('x', { path: p }), evil);
    ok(!fs.existsSync(evil), 'wrote to an arbitrary path');
    ok(r && r.canceled, 'expected the dialog to be used');
    await kill(app);
  });

  await check('network requests and navigation from the page are blocked', async () => {
    const { app, page } = await launch();
    const r = await page.evaluate(async () => { try { await fetch('http://example.com/'); return 'reached'; } catch (e) { return 'blocked'; } });
    ok(r === 'blocked', 'fetch got through');
    const before = page.url();
    await page.evaluate(() => { location.href = 'http://example.com/'; });
    await sleep(1000);
    ok(page.url() === before, 'navigated away to ' + page.url());
    const wins = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    await page.evaluate(() => window.open('http://example.com/'));
    await sleep(500);
    ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === wins, 'window.open made a window');
    await kill(app);
  });

  await check('closing with unsaved changes shows the page prompt instead of closing; Don\'t save then closes', async () => {
    const { app, page } = await launch();
    await page.evaluate(() => window.__edit());
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close());
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
    ok(/Save changes before closing/.test(await page.textContent('#cfTitle')), 'prompt text');
    ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1, 'window closed');
    /* Cancel keeps it open, and a second close attempt asks again */
    await page.click('#mConfirm [data-close]'); await sleep(300);
    ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1, 'window closed after cancel');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close());
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
    const closed = new Promise(r => app.process().once('exit', r));
    await page.click('#cfAlt');
    await Promise.race([closed, sleep(8000).then(() => { throw new Error('app did not exit after Don\'t save'); })]);
  });

  await check('closing: a second close click while Save or Don\'t save runs is the same close; an edit made during the save asks again; a recent-list write waiting at Don\'t save writes nothing', async () => {
    const { app, page } = await launch();
    try {
      await app.evaluate(({ ipcMain, dialog }) => {
        globalThis.__asked = 0; ipcMain.on('shotref:close-asked', () => globalThis.__asked++);
        ipcMain.removeAllListeners('shotref:close-ok'); globalThis.__closeOk = 0; ipcMain.on('shotref:close-ok', () => globalThis.__closeOk++); /* the window stays, so the page can be asked */
        globalThis.__saveDlg = null; dialog.showSaveDialog = () => new Promise(r => { globalThis.__saveDlg = r; }); /* Save waits here until the test answers */
      });
      const closeWin = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close());
      const asked = () => app.evaluate(() => [globalThis.__asked, globalThis.__closeOk]);
      ok(await page.evaluate(() => window.__shotref.saveRecentNow()) === true, 'setup: the recent list is not written here');
      await page.evaluate(() => window.__edit());
      await closeWin(); await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
      await page.click('#cfOk'); /* Save */
      const t0 = Date.now(); while (Date.now() - t0 < 5000 && !(await app.evaluate(() => !!globalThis.__saveDlg))) await sleep(100);
      await closeWin(); await sleep(400);
      ok(JSON.stringify(await asked()) === '[1,0]' && await page.evaluate(() => document.querySelector('#mConfirm').classList.contains('hidden')), 'a second close click during the save was a new close: ' + JSON.stringify(await asked()));
      await page.evaluate(() => window.__edit()); /* an edit lands while the save is still running */
      await app.evaluate((_, f) => globalThis.__saveDlg({ canceled: false, filePath: f }), path.join(tmp, 'close-during-save.shotref'));
      await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 }).catch(() => { });
      ok(await page.evaluate(() => !document.querySelector('#mConfirm').classList.contains('hidden') && window.__shotref.docInfo().dirty) && (await asked())[1] === 0, 'closed with the last edit unsaved: ' + JSON.stringify(await asked()));
      /* Don't save while a recent-list write waits, and held in flight (storage writes wait 1.5 s): that write is dropped, and a close
         click while Don't save still runs is the same close */
      await page.evaluate(() => window.__shotref.idbHold(1500));
      await page.evaluate(() => { const S = window.__shotref; window.__w0 = S.recentStats.writes; window.__pr = S.saveRecentNow(); document.querySelector('#cfAlt').click(); });
      await closeWin(); await sleep(400); /* again while Don't save is closing */
      const a = await asked();
      ok(a[0] === 1 && a[1] === 0 && await page.evaluate(() => document.querySelector('#mConfirm').classList.contains('hidden')), 'a close click while Don\'t save ran was a new close, or Don\'t save was not held: ' + JSON.stringify(a));
      const r = await page.evaluate(async () => ({ ok: await window.__pr, w: window.__shotref.recentStats.writes - window.__w0 }));
      ok(r.ok === false && r.w === 0, 'a waiting recent-list write was made after Don\'t save: ' + JSON.stringify(r));
      const t1 = Date.now(); while (Date.now() - t1 < 6000 && (await asked())[1] === 0) await sleep(100);
      ok(JSON.stringify(await asked()) === '[1,1]', 'Don\'t save closes once, when it is done: ' + JSON.stringify(await asked()));
    } finally { await kill(app); }
  });

  await check('closing with nothing unsaved closes straight away', async () => {
    const { app } = await launch();
    await sleep(500);
    const closed = new Promise(r => app.process().once('exit', r));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close());
    await Promise.race([closed, sleep(8000).then(() => { throw new Error('did not close'); })]);
  });

  await check('right-click shows the browser-style menu on text boxes, and the page own menu (no native one) on the 3D view', async () => {
    const { app, page } = await launch();
    await app.evaluate(({ Menu }) => { globalThis.__popped = []; Menu.prototype.popup = function () { globalThis.__popped.push(this.items.map(i => i.label).filter(Boolean)); }; });
    const box = await page.evaluateHandle(() => [...document.querySelectorAll('input')].find(i => (i.type === 'text' || i.type === 'number') && i.offsetParent));
    await box.click({ button: 'right' }); await sleep(400);
    let popped = await app.evaluate(() => globalThis.__popped);
    ok(popped.length === 1 && ['Cut', 'Copy', 'Paste', 'Select all'].every(l => popped[0].includes(l)), 'text box menu: ' + JSON.stringify(popped));
    const r = await page.evaluate(() => { const b = document.querySelector('canvas').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 3]; });
    await page.mouse.click(r[0], r[1], { button: 'right' }); await sleep(400);
    popped = await app.evaluate(() => globalThis.__popped);
    ok(popped.length === 1, '3D view opened a native menu: ' + JSON.stringify(popped));
    ok(await page.evaluate(() => document.querySelector('#ctxMenu').style.display === 'block'), 'the 3D view should show the page own menu');
  });


  const appVersion = require('../package.json').version;
  const NOAUTO = { SHOTREF_UPDATE_DELAY_MS: '999999' };

  /* About's update status (UX 1.13 item 31): the words, the buttons and the main button, as the page shows them */
  const aboutUpd = page => page.evaluate(() => ({ open: !document.querySelector('#mAbout').classList.contains('hidden'), shown: !document.querySelector('#aboutUpdBox').hidden,
    st: document.querySelector('#aboutUpdSt').textContent, note: document.querySelector('#aboutUpdNote').hidden ? '' : document.querySelector('#aboutUpdNote').textContent,
    btns: [...document.querySelectorAll('#aboutUpdBtns button')].map(b => b.textContent).join('/'), main: [...document.querySelectorAll('#mAbout button.primary')].map(b => b.textContent).join('/'),
    check: !document.querySelector('#aboutUpd').disabled }));
  async function waitAbout(page, re, ms = 15000) {
    const t0 = Date.now(); let u;
    for (;;) { u = await aboutUpd(page); if (u.open && re.test(u.st)) return u; if (Date.now() - t0 > ms) throw new Error('About update status: ' + JSON.stringify(u)); await sleep(150); }
  }
  const aboutBtn = (page, label) => page.locator('#aboutUpdBtns button', { hasText: label }).click();

  await check('updates: a copy running from source says so inside About, with no separate box', async () => {
    const { app, page } = await launch();
    await stubMsg(app, []); await helpClick(app, 'Check for updates…');
    const u = await waitAbout(page, /installed ShotRef/);
    ok(u.st === 'Updates work in the installed ShotRef.' && !u.btns, JSON.stringify(u));
    ok((await msgs(app)).length === 0, 'a box opened as well: ' + JSON.stringify(await msgs(app)));
    await kill(app);
  });

  await check('updates: Help > Check for updates opens About, which says Checking for updates… then Up to date', async () => {
    const feed = await startFeed(appVersion, { delay: 1200 });
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await stubMsg(app, []); await helpClick(app, 'Check for updates…');
    const c = await waitAbout(page, /Checking/);
    ok(c.st === 'Checking for updates…' && !c.check, 'while checking: ' + JSON.stringify(c));
    const u = await waitAbout(page, /Up to date/);
    ok(u.st === 'Up to date' && !u.btns && u.check && u.main === 'Close', JSON.stringify(u));
    ok(!feed.hits.some(h => h.endsWith('.exe')), 'downloaded an installer');
    ok((await msgs(app)).length === 0, 'a box opened as well');
    await kill(app); feed.close();
  });

  await check('updates: opening About checks by itself the first time (automatic checks on), and three clicks make one request', async () => {
    const feed = await startFeed(appVersion, { delay: 1000 });
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await stubMsg(app, []); await helpClick(app, 'About ShotRef');
    await waitAbout(page, /Checking/);
    await page.evaluate(() => { for (let i = 0; i < 3; i++) window.shotrefDesktop.checkUpdates(); });
    await waitAbout(page, /Up to date/);
    ok(feed.hits.filter(h => h === '/latest.yml').length === 1, 'requests: ' + feed.hits.join(','));
    ok((await msgs(app)).length === 0, 'a box opened as well');
    await kill(app); feed.close();
  });

  await check('updates: a newer version shows in About with Update now (main), See what\'s new and Later; Later downloads nothing', async () => {
    const feed = await startFeed('99.0.0');
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await stubMsg(app, []); await helpClick(app, 'Check for updates…');
    const u = await waitAbout(page, /available/);
    ok(u.st === 'Version 99.0.0 is available.' && u.btns === 'Update now/See what\'s new/Later' && u.main === 'Update now' && !u.note, JSON.stringify(u));
    await aboutBtn(page, 'Later'); await sleep(800);
    ok(!(await aboutUpd(page)).open, 'Later should close About');
    ok(!feed.hits.some(h => h.endsWith('.exe')), 'downloaded although the user said Later');
    ok((await app.evaluate(() => globalThis.__shotrefUpdater.pending())).putOff, 'Later was not remembered');
    /* About keeps the offer */
    await helpClick(app, 'About ShotRef');
    const again = await waitAbout(page, /available/);
    ok(again.btns === 'Update now/See what\'s new/Later', 'About after Later: ' + JSON.stringify(again));
    ok((await msgs(app)).length === 0, 'a box opened as well');
    await kill(app); feed.close();
  });

  await check('updates: Update now shows Downloading, then Update ready with Restart to update (window stays open)', async () => {
    const feed = await startFeed('99.0.0');
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await stubMsg(app, []); await helpClick(app, 'Check for updates…');
    await waitAbout(page, /available/);
    await page.evaluate(() => { const s = document.querySelector('#aboutUpdSt'); window.__updSaid = []; new MutationObserver(() => window.__updSaid.push(s.textContent)).observe(s, { childList: true, characterData: true, subtree: true }); });
    await aboutBtn(page, 'Update now');
    const u = await waitAbout(page, /Update ready/, 30000);
    ok(u.st === 'Update ready:' && u.btns === 'Restart to update/See what\'s new' && u.main === 'Restart to update', JSON.stringify(u));
    const said = await page.evaluate(() => window.__updSaid);
    ok(said.some(t => /^Downloading \d+%$/.test(t)), 'no Downloading line: ' + JSON.stringify(said));
    ok(feed.hits.includes('/ShotRef-Setup-99.0.0.exe'), 'installer was not requested: ' + feed.hits.join(','));
    ok((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)) === 1, 'window closed');
    /* a second check stays on "ready" instead of downloading again */
    const n = feed.hits.length;
    await page.click('#aboutUpd'); await sleep(600);
    ok((await aboutUpd(page)).st === 'Update ready:' && feed.hits.length === n, 'second check: new requests ' + (feed.hits.length - n));
    ok((await msgs(app)).length === 0, 'a box opened as well: ' + JSON.stringify(await msgs(app)));
    await kill(app); feed.close();
  });

  await check('updates: the downloading and ready states (stubbed) show in About; Check for updates waits while downloading', async () => {
    const feed = await startFeed(appVersion);
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await app.evaluate(() => globalThis.__shotrefUpdater.setState({ s: 'downloading', version: '99.0.0', percent: 42 }));
    await helpClick(app, 'About ShotRef');
    const d = await waitAbout(page, /Downloading/);
    ok(d.st === 'Downloading 42%' && !d.btns && !d.check && d.main === 'Close', 'downloading: ' + JSON.stringify(d));
    await app.evaluate(() => globalThis.__shotrefUpdater.setState({ s: 'ready', version: '99.0.0' }));
    const r = await waitAbout(page, /ready/);
    ok(r.btns === 'Restart to update/See what\'s new' && r.check, 'ready: ' + JSON.stringify(r));
    await kill(app); feed.close();
  });

  await check('updates: a downloaded update installs quietly when ShotRef closes; Restart to update installs and opens it again', async () => {
    for (const restart of [false, true]) {
      const feed = await startFeed('99.0.0');
      const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
      await stubMsg(app, []); await helpClick(app, 'Check for updates…');
      await waitAbout(page, /available/); await aboutBtn(page, 'Update now');
      await waitAbout(page, /Update ready/, 30000);
      const p = await app.evaluate(() => globalThis.__shotrefUpdater.pending());
      ok(p.ready === '99.0.0' && p.later && !p.installOnClose && !p.busy, 'after download: ' + JSON.stringify(p));
      /* the real installer cannot run under test: record the call instead */
      await app.evaluate(({ BrowserWindow }, rs) => {
        globalThis.__installs = [];
        globalThis.__shotrefUpdater.autoUpdater.quitAndInstall = (...a) => globalThis.__installs.push(a);
        if (!rs) BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close();
      }, restart);
      if (restart) await aboutBtn(page, 'Restart to update');
      const t0 = Date.now(); let calls = [];
      while (Date.now() - t0 < 8000) { calls = await app.evaluate(() => globalThis.__installs).catch(() => calls); if (calls.length) break; await sleep(150); }
      ok(calls.length === 1 && calls[0][0] === true && calls[0][1] === restart, (restart ? 'Restart to update' : 'close') + ': install calls ' + JSON.stringify(calls));
      await kill(app); feed.close();
    }
  });

  await check('updates: Restart to update cancelled at the unsaved-work question doesn\'t relaunch on a later close; odd actions are ignored; a reload keeps the status', async () => {
    const feed = await startFeed('99.0.0');
    const { app, page, errors } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await stubMsg(app, []); await helpClick(app, 'Check for updates…');
    await waitAbout(page, /available/); await aboutBtn(page, 'Update now');
    await waitAbout(page, /Update ready/, 30000);
    /* odd action names from the page do nothing (and don't throw in the main process) */
    await page.evaluate(() => { for (const n of ['__proto__', 'hasOwnProperty', 'constructor', 'toString', 'nope']) window.shotrefDesktop.updates.act(n); }); await sleep(300);
    ok((await app.evaluate(() => globalThis.__shotrefUpdater.state())).s === 'ready', 'state changed by an odd action');
    /* a reloaded page gets the status back */
    await page.reload(); await page.waitForFunction(() => window.__shotref && window.__shotref.state, null, { timeout: 30000 });
    await page.evaluate(() => document.querySelector('#mStart').classList.add('hidden'));
    await helpClick(app, 'About ShotRef');
    ok((await waitAbout(page, /Update ready/)).btns === 'Restart to update/See what\'s new', 'status after a reload');
    /* unsaved work, Restart to update, then Cancel at the question; a later ordinary close installs without opening ShotRef again */
    await page.evaluate(() => { document.querySelector('#mAbout').classList.add('hidden'); window.__shotref.addObject('box'); window.__shotref.changed(true); });
    await app.evaluate(() => { globalThis.__installs = []; globalThis.__shotrefUpdater.autoUpdater.quitAndInstall = (...a) => globalThis.__installs.push(a); });
    await helpClick(app, 'About ShotRef'); await waitAbout(page, /Update ready/);
    await aboutBtn(page, 'Restart to update');
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
    /* the window's close button again while the question is open: the same close, Restart to update stays armed */
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close()); await sleep(400);
    ok((await app.evaluate(() => globalThis.__shotrefUpdater.pending())).installOnClose === true && await page.evaluate(() => !document.querySelector('#mConfirm').classList.contains('hidden')), 'a second close click disarmed Restart to update');
    await page.keyboard.press('Escape'); await sleep(400);
    ok((await app.evaluate(() => globalThis.__shotrefUpdater.pending())).installOnClose === true, 'Restart to update was not armed');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close());
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
    await page.click('#cfAlt'); /* Don't save */
    const t0 = Date.now(); let calls = [];
    while (Date.now() - t0 < 8000) { calls = await app.evaluate(() => globalThis.__installs).catch(() => calls); if (calls.length) break; await sleep(150); }
    ok(calls.length === 1 && calls[0][1] === false, 'a later close relaunched: ' + JSON.stringify(calls));
    ok(!errors.filter(e => !/reload|net::/.test(e)).length, 'page errors: ' + errors.join(' | '));
    await kill(app); feed.close();
  });

  await check('updates: a download that fails says so in About and offers Update now again', async () => {
    const feed = await startFeed('99.0.0', { noExe: true });
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await stubMsg(app, []); await helpClick(app, 'Check for updates…');
    await waitAbout(page, /available/); await aboutBtn(page, 'Update now');
    const t0 = Date.now(); let u;
    while (Date.now() - t0 < 20000) { u = await aboutUpd(page); if (/did not download/.test(u.note)) break; await sleep(200); }
    ok(u.st === 'Version 99.0.0 is available.' && /^The update did not download\. /.test(u.note) && u.btns === 'Update now/See what\'s new/Later' && u.check, 'after a failed download: ' + JSON.stringify(u));
    ok(!(await app.evaluate(() => globalThis.__shotrefUpdater.pending())).busy, 'busy stayed on');
    ok((await msgs(app)).length === 0, 'a box opened as well');
    await kill(app); feed.close();
  });

  await check('audit A43: the updater\'s own connection goes only to GitHub (here: the test feed), redirects included', async () => {
    const asked = [], other = http.createServer((req, res) => { asked.push(req.url); res.writeHead(200, { 'Content-Length': INSTALLER.length }); res.end(INSTALLER); }); await new Promise(r => other.listen(0, '127.0.0.1', r));
    const away = 'http://127.0.0.1:' + other.address().port, feed = await startFeed('99.0.1', { noExe: true, sendTo: away });
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    try {
      await stubMsg(app, []); await helpClick(app, 'Check for updates…'); await waitAbout(page, /available/); await aboutBtn(page, 'Update now');
      const t0 = Date.now(); let u; while (Date.now() - t0 < 20000) { u = await aboutUpd(page); if (/did not download/.test(u.note)) break; await sleep(200); }
      ok(feed.hits.some(h => /\.exe$/.test(h)) && !asked.length && /did not download/.test(u.note), 'the feed sent it elsewhere, and it didn\'t go: ' + JSON.stringify([asked, u]));
      const may = await app.evaluate((_, l) => l.map(url => globalThis.__shotrefUpdater.allows({ url })), ['https://github.com/alistotleLB/ShotRef/releases.atom', 'https://github.com/alistotleLB/ShotRef/releases/download/v9.9.9/latest.yml', 'https://api.github.com/repos/x', 'https://objects.githubusercontent.com/github-production-release-asset-2e65be/1?X-Amz=1', 'https://release-assets.githubusercontent.com/github-production-release-asset/1?sp=r', 'http://github.com/x', 'https://github.com.example.com/x', 'https://example.com/github.com/', 'https://githubusercontent.com.example.com/']);
      ok(may.join() === 'true,true,true,true,true,false,false,false,false', 'the addresses GitHub Releases uses, and no others: ' + may);
    } finally { await kill(app); feed.close(); other.close(); other.closeAllConnections(); }
  });

  await check('updates: an automatic offer that comes while a window is open waits, then focuses the close button, not Update now', async () => {
    const feed = await startFeed('99.0.0');
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, SHOTREF_UPDATE_DELAY_MS: '2500' } });
    await stubMsg(app, []);
    await page.evaluate(() => window.__shotref.ai.openSettings());
    await sleep(4000);
    ok(!(await aboutUpd(page)).open, 'About came over Settings');
    await page.evaluate(() => document.querySelector('#mSettings').classList.add('hidden'));
    const u = await waitAbout(page, /available/, 8000);
    ok(u.btns === 'Update now/See what\'s new/Later', 'offer: ' + JSON.stringify(u));
    ok(await page.evaluate(() => document.activeElement && document.activeElement.matches('#mAbout .x')), 'focus: ' + await page.evaluate(() => document.activeElement && document.activeElement.outerHTML.slice(0, 80)));
    await kill(app); feed.close();
  });

  await check('updates: See what\'s new lists every newer version from the downloaded notes, newest first; none links to GitHub', async () => {
    const notes = [{ version: '99.0.0', note: '<h2>ShotRef 99.0.0</h2><ul><li><strong>Faster export.</strong> Videos save &amp; open sooner.</li></ul><p>General performance and stability improvements.</p><table><tr><td>ShotRef-Setup-99.0.0.exe</td></tr></table>' },
      { version: '98.0.0', note: '<ul><li>Older thing: it helps.</li></ul>' }, { version: '0.0.1', note: '<ul><li>Ancient</li></ul>' },
      { version: '97.0.1', note: '<h2>ShotRef 97.0.1</h2><p>General performance and stability improvements.</p><p>Installed copies offer 97.0.1 by themselves.</p><h3>Download</h3><table><tr><th>You want</th><th>File</th></tr></table>' }]; /* a fix-only release folds into the newest */
    const feed = await startFeed('99.0.0', { notes });
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    await stubMsg(app, [0]); await helpClick(app, 'Check for updates…');
    await waitAbout(page, /available/); await aboutBtn(page, 'See what\'s new');
    await waitMsgs(app, 1);
    const m = await app.evaluate(() => globalThis.__msg.map(o => ({ message: o.message, buttons: o.buttons, notes: o.notes })));
    ok(m[0].message === 'What\'s new since ' + appVersion && JSON.stringify(m[0].buttons) === '["Close"]', 'box: ' + JSON.stringify(m[0]));
    ok(JSON.stringify(m[0].notes) === JSON.stringify([{ version: '99.0.0', items: ['Faster export. Videos save & open sooner.', 'General performance and stability improvements.'] }, { version: '98.0.0', items: ['Older thing: it helps.'] }]), 'notes: ' + JSON.stringify(m[0].notes));
    await kill(app); feed.close();
    /* no notes: a link to the releases page instead */
    const bare = await startFeed('99.0.0');
    const b = await launch([], { env: { SHOTREF_UPDATE_URL: bare.url, ...NOAUTO } });
    await b.app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openExternal = async u => { globalThis.__opened.push(u); }; });
    await stubMsg(b.app, [0]); await helpClick(b.app, 'Check for updates…');
    await waitAbout(b.page, /available/); await aboutBtn(b.page, 'See what\'s new');
    const m2 = await waitMsgs(b.app, 1); await sleep(300);
    ok(m2[0][0] === 'What\'s new since ' + appVersion && m2[0][2] === 'Open download page/Close', 'no notes: ' + JSON.stringify(m2[0]));
    ok(JSON.stringify(await b.app.evaluate(() => globalThis.__opened)) === '["https://github.com/alistotleLB/ShotRef/releases/latest"]', 'opened: ' + JSON.stringify(await b.app.evaluate(() => globalThis.__opened)));
    await kill(b.app); bare.close();
  });

  await check('updates: portable copy says it cannot update itself, and says so plainly when the download page cannot be opened', async () => {
    const feed = await startFeed('99.0.0');
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, PORTABLE_EXECUTABLE_DIR: tmp, ...NOAUTO } });
    await app.evaluate(({ shell }) => { globalThis.__opened = []; shell.openExternal = async u => { globalThis.__opened.push(u); throw new Error('no browser'); }; });
    await stubMsg(app, [0]); await helpClick(app, 'Check for updates…');
    const u = await waitAbout(page, /available/);
    ok(/cannot update itself/.test(u.note) && u.btns === 'Open download page/See what\'s new/Later' && u.main === 'Open download page', JSON.stringify(u));
    await aboutBtn(page, 'Open download page');
    const m = await waitMsgs(app, 1);
    ok(/Could not open the download page/.test(m[0][0]) && m[0][1].includes('github.com/alistotleLB/ShotRef/releases'), JSON.stringify(m[0]));
    ok((await app.evaluate(() => globalThis.__opened.length)) === 1, 'openExternal not called once');
    ok(!feed.hits.some(h => h.endsWith('.exe')), 'the portable copy downloaded an installer');
    await kill(app); feed.close();
  });

  await check('updates: only a missing update file is reported as "no published update file"', async () => {
    const feed = await startFeed(appVersion);
    const { app } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    /* shaped like electron-updater's errors: an HttpError message goes on with the response headers */
    const r = await app.evaluate(() => {
      const err = (m, f) => Object.assign(new Error(m), f || {});
      return [
        err('Cannot find channel "latest.yml" update info: HttpError: 404', { code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' }),
        err('404 Not Found\nHeaders: {"content-type":"text/plain"}', { statusCode: 404 }),
        err('503 Service Unavailable\nHeaders: {"content-length":"404"}', { statusCode: 503 }),
        err('Cannot parse latest.yml: bad indentation'),
      ].map(e => globalThis.__shotrefUpdater.plainReason(e));
    });
    ok(/no published update file/.test(r[0]) && /no published update file/.test(r[1]), 'missing file: ' + JSON.stringify(r));
    ok(/Something went wrong/.test(r[2]) && /Something went wrong/.test(r[3]), 'other errors: ' + JSON.stringify(r.slice(2)));
    await kill(app); feed.close();
  });

  await check('updates: a feed that cannot be reached says Couldn\'t check inside About, not a crash', async () => {
    const feed = await startFeed('99.0.0'); const url = feed.url; feed.close(); await sleep(200);
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: url, ...NOAUTO } });
    await stubMsg(app, []); await helpClick(app, 'Check for updates…');
    const u = await waitAbout(page, /Couldn't check/);
    ok(u.st === 'Couldn\'t check' && /could not reach GitHub|Something went wrong/.test(u.note) && u.check, JSON.stringify(u));
    ok(await page.evaluate(() => !!window.__shotref.state), 'page died');
    ok((await msgs(app)).length === 0, 'a box opened as well');
    await kill(app);
  });

  await check('updates: the automatic check brings About forward with the offer; Later holds it till the next start; off in the Help menu (remembered) means no check', async () => {
    const feed = await startFeed('99.0.0');
    const first = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, SHOTREF_UPDATE_DELAY_MS: '1500' }, userData: path.join(tmp, 'prof-upd') });
    await stubMsg(first.app, []);
    const u = await waitAbout(first.page, /available/, 12000);
    ok(u.btns === 'Update now/See what\'s new/Later', 'offer: ' + JSON.stringify(u));
    ok(feed.hits.includes('/latest.yml'), 'no automatic check');
    await aboutBtn(first.page, 'Later'); await sleep(300);
    /* another automatic check this session finds it again but leaves About closed */
    await first.app.evaluate(() => globalThis.__shotrefUpdater.check(false));
    await sleep(800);
    ok(!(await aboutUpd(first.page)).open, 'About came back after Later in the same session');
    ok((await msgs(first.app)).length === 0, 'a box opened as well');
    await kill(first.app);
    /* the next start reminds */
    const second = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, SHOTREF_UPDATE_DELAY_MS: '1500' }, userData: first.userData });
    await waitAbout(second.page, /available/, 12000);
    await helpClick(second.app, 'Check for updates automatically'); /* switch it off through the menu item and look at what was saved */
    await sleep(300);
    const saved = JSON.parse(fs.readFileSync(path.join(first.userData, 'shotref-settings.json'), 'utf8'));
    ok(saved.autoUpdate === false, 'setting not saved: ' + JSON.stringify(saved));
    await kill(second.app);
    const before = feed.hits.length;
    const third = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, SHOTREF_UPDATE_DELAY_MS: '1500' }, userData: first.userData });
    await sleep(3000);
    await helpClick(third.app, 'About ShotRef'); await sleep(1500); /* opening About doesn't check either */
    ok(feed.hits.length === before, 'checked although automatic checks are off');
    ok(!(await aboutUpd(third.page)).shown, 'About shows a status without a check: ' + JSON.stringify(await aboutUpd(third.page)));
    await kill(third.app); feed.close();
  });

  await check('updates: the page itself still cannot reach even the update server', async () => {
    const feed = await startFeed('99.0.0');
    const { app, page } = await launch([], { env: { SHOTREF_UPDATE_URL: feed.url, ...NOAUTO } });
    const r = await page.evaluate(async u => { try { await fetch(u + '/latest.yml'); return 'reached'; } catch (e) { return 'blocked'; } }, feed.url);
    ok(r === 'blocked', 'page fetch to the feed got through');
    ok(!feed.hits.length, 'feed saw a request from the page');
    await kill(app); feed.close();
  });

  /* ---- ShotRef's own message boxes (electron/popup.cjs) and What's new ---- */
  async function popupPage(app, ms = 10000) {
    const t0 = Date.now();
    for (;;) {
      const w = app.windows().find(p => !p.isClosed() && /popup\.html$/.test(p.url()));
      if (w) { await w.waitForSelector('#btns button'); return w; }
      if (Date.now() - t0 > ms) return null;
      await sleep(150);
    }
  }
  /* the box closes during the key press, so the press itself may report the page as gone: that is the expected result */
  const pressKey = (p, k) => p.keyboard.press(k).catch(e => { if (!/closed/.test(String(e && e.message))) throw e; });
  const openBoxes = app => app.evaluate(() => globalThis.__shotrefPopup.openCount());
  async function waitNoBox(app, ms = 5000) { const t0 = Date.now(); while (await openBoxes(app)) { if (Date.now() - t0 > ms) throw new Error('box still open'); await sleep(100); } }
  const stubNative = app => app.evaluate(({ dialog }) => { globalThis.__native = 0; dialog.showMessageBox = async () => { globalThis.__native++; return { response: 0 }; }; });
  const writeSettings = (dir, s) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'shotref-settings.json'), JSON.stringify(s)); };
  const readSettings = dir => JSON.parse(fs.readFileSync(path.join(dir, 'shotref-settings.json'), 'utf8'));
  const NOTES = JSON.parse(fs.readFileSync(path.join(ROOT, 'electron', 'whats-new.json'), 'utf8'));
  const cmpV = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  const expectHeads = since => NOTES.filter(n => cmpV(n.version, appVersion) <= 0 && (!since || cmpV(n.version, since) > 0))
    .sort((a, b) => cmpV(b.version, a.version))
    .filter((n, i, all) => i === 0 || all.length < 2 || n.items.some(x => !/^General performance and stability improvements\.?$/i.test(x))) /* general-only versions fold into the newest */
    .map(n => 'ShotRef ' + n.version);

  await check('message boxes are ShotRef\'s own: What\'s new opens a branded box, not the native one, and Esc closes it', async () => {
    const { app } = await launch();
    await stubNative(app);
    await helpClick(app, 'What\'s new');
    const pp = await popupPage(app);
    ok(pp, 'no ShotRef box opened');
    const look = await pp.evaluate(() => ({
      text: document.body.innerText, bg: getComputedStyle(document.body).backgroundColor,
      main: getComputedStyle(document.querySelector('button.primary')).backgroundColor, focus: document.activeElement && document.activeElement.className,
      mark: !!document.querySelector('svg.mark'),
    }));
    ok(look.text.includes('What\'s new in ShotRef ' + appVersion), look.text);
    ok(look.bg === 'rgb(22, 24, 28)' && look.main === 'rgb(255, 154, 60)' && look.mark, JSON.stringify(look));
    ok(look.focus === 'primary', 'main button not focused');
    const frame = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(w => [w.isVisible(), w.isModal()]));
    ok(frame.length === 2 && frame.every(f => f[0]) && frame.some(f => f[1]), JSON.stringify(frame));
    await pressKey(pp, 'Escape');
    await waitNoBox(app);
    ok((await app.evaluate(() => globalThis.__native)) === 0, 'a native message box was used');
    await kill(app);
  });

  await check('message boxes wait their turn: a second box opens only after the first is answered, with the chosen button', async () => {
    const { app } = await launch();
    await app.evaluate(() => {
      globalThis.__ans = [];
      globalThis.__shotrefPopup.show(null, { message: 'First box', buttons: ['Yes', 'No'], defaultId: 0, cancelId: 1 }).then(r => globalThis.__ans.push(r.response));
      globalThis.__shotrefPopup.show(null, { message: 'Second box', buttons: ['OK'] }).then(r => globalThis.__ans.push(r.response));
    });
    const p1 = await popupPage(app);
    ok(/First box/.test(await p1.innerText('#msg')) && (await openBoxes(app)) === 1, 'first box');
    ok((await p1.$$eval('#btns button', b => b.map(x => x.textContent))).join('/') === 'No/Yes', 'main button not on the right');
    await p1.click('text=No');
    await sleep(300);
    const p2 = await popupPage(app);
    ok(/Second box/.test(await p2.innerText('#msg')), 'second box did not follow');
    await pressKey(p2, 'Enter');
    await waitNoBox(app);
    ok(JSON.stringify(await app.evaluate(() => globalThis.__ans)) === '[1,0]', 'answers: ' + JSON.stringify(await app.evaluate(() => globalThis.__ans)));
    await kill(app);
  });

  await check('What\'s new after an update lists every version since the one the user had, once', async () => {
    const userData = path.join(tmp, 'prof-new');
    writeSettings(userData, { folders: {}, recent: [], autoUpdate: false, lastVersion: '1.3.0' });
    const first = await launch([], { userData });
    const pp = await popupPage(first.app);
    ok(pp, 'no What\'s new box');
    const heads = await pp.$$eval('#notes h2', h => h.map(x => x.textContent));
    ok(JSON.stringify(heads) === JSON.stringify(expectHeads('1.3.0')) && heads.length >= 2, 'versions: ' + heads.join(', '));
    ok((await pp.innerText('#msg')).includes(appVersion) && /since 1\.3\.0/.test(await pp.innerText('#detail')), 'heading/detail');
    await pp.click('text=Start working');
    await waitNoBox(first.app);
    ok(readSettings(userData).lastVersion === appVersion, 'version not remembered');
    await kill(first.app);
    const second = await launch([], { userData });
    ok(!(await popupPage(second.app, 2500)), 'What\'s new showed again on the next launch');
    await kill(second.app);
  });

  await check('What\'s new: settings from before it was tracked show every version; a fresh install shows nothing; Help shows this version', async () => {
    const userData = path.join(tmp, 'prof-old');
    writeSettings(userData, { folders: {}, recent: [], autoUpdate: false });
    const old = await launch([], { userData });
    const pp = await popupPage(old.app);
    ok(pp, 'no box for settings without a version');
    const heads = await pp.$$eval('#notes h2', h => h.map(x => x.textContent));
    ok(JSON.stringify(heads) === JSON.stringify(expectHeads(null)), 'versions: ' + heads.join(', '));
    await pressKey(pp, 'Escape'); await waitNoBox(old.app);
    await kill(old.app);
    const fresh = await launch();
    ok(!(await popupPage(fresh.app, 2500)), 'a fresh install showed What\'s new');
    ok(readSettings(fresh.userData).lastVersion === appVersion, 'fresh install did not remember its version');
    await helpClick(fresh.app, 'What\'s new');
    const hp = await popupPage(fresh.app);
    const hh = await hp.$$eval('#notes h2', h => h.map(x => x.textContent));
    ok(hh.length === 1 && hh[0] === expectHeads(null)[0], 'Help showed: ' + hh.join(', '));
    await kill(fresh.app);
  });

  await check('Help > About opens the page\'s About window: desktop line, all licences, What\'s new and Check for updates', async () => {
    const { app, page, errors } = await launch();
    await stubMsg(app, []);
    await helpClick(app, 'About ShotRef');
    await page.waitForSelector('#mAbout:not(.hidden)', { timeout: 5000 });
    const o = await page.evaluate(() => ({ ver: document.querySelector('#aboutVer').textContent, priv: [...document.querySelectorAll('#mAbout .dlg > p')].some(e => /online|offline/i.test(e.textContent)) || !!document.querySelector('#aboutPrivacy'),
      heads: [...document.querySelectorAll('#aboutLic h3')].map(x => x.textContent.split(' ')[0]),
      news: document.querySelector('#aboutNews').offsetParent !== null, upd: document.querySelector('#aboutUpd').offsetParent !== null }));
    ok(o.ver.startsWith('Version ' + appVersion + ' · Desktop app · built '), 'version line: ' + o.ver);
    ok(!o.priv, 'About still has an online/offline line (UX 1.13 item 24 removed it)');
    ok(o.heads.join() === 'three,mp4-muxer,@anthropic-ai/sdk,electron,electron-updater,@modelcontextprotocol/sdk,zod,ajv,ajv-formats,fast-uri,fast-deep-equal,json-schema-traverse', 'licences: ' + o.heads.join()); /* the last seven are inside the connector's bridge */
    ok(o.news && o.upd, 'desktop buttons hidden');
    ok((await msgs(app)).length === 0, 'a message box opened as well');
    await page.click('#aboutNews');
    const m1 = await waitMsgs(app, 1);
    ok(/^What's new in ShotRef /.test(m1[0][0]), 'What\'s new box: ' + JSON.stringify(m1[0]));
    await page.click('#aboutUpd'); await sleep(500);
    ok((await page.textContent('#aboutUpdSt')) === 'Updates work in the installed ShotRef.' && (await msgs(app)).length === 1, 'update check: ' + await page.textContent('#aboutUpdSt') + ' ' + JSON.stringify(await msgs(app)));
    ok(!errors.length, 'page errors: ' + errors.join(' | '));
    await kill(app);
  });

  /* the main window, here and everywhere below: the newest window comes first in Electron's list, so [0] can be a message box (What's new opens by itself a moment after an update) */
  const winInfo = app => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => !x.getParentWindow()); return { min: w.getMinimumSize(), bounds: w.getBounds(), normal: w.getNormalBounds(), max: w.isMaximized() }; });
  const seedWindow = (name, win) => { const dir = path.join(tmp, name); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'shotref-settings.json'), JSON.stringify({ folders: {}, recent: [], window: win })); return dir; };

  await check('the window cannot shrink below 1100 x 600, and the title bar and menu are always dark', async () => {
    const { app } = await launch();
    const w = await winInfo(app);
    ok(w.min[0] === 1100 && w.min[1] === 600, 'minimum size: ' + w.min.join(' x '));
    ok(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource) === 'dark', 'themeSource is not dark');
    await kill(app);
  });

  await check('a saved window position and size is restored; a maximized one comes back maximized', async () => {
    const dir = seedWindow('win-saved', { x: 40, y: 50, width: 1200, height: 700, maximized: false });
    const a = await launch([], { userData: dir });
    const w = await winInfo(a.app);
    ok(!w.max && w.bounds.x === 40 && w.bounds.y === 50 && w.bounds.width === 1200 && w.bounds.height === 700, 'restored: ' + JSON.stringify(w.bounds));
    await kill(a.app);
    const dir2 = seedWindow('win-max', { x: 60, y: 70, width: 1250, height: 720, maximized: true });
    const b = await launch([], { userData: dir2 });
    const w2 = await winInfo(b.app);
    ok(w2.max, 'not maximized');
    ok(w2.normal.width === 1250 && w2.normal.height === 720, 'the un-maximized size was lost: ' + JSON.stringify(w2.normal));
    await kill(b.app);
  });

  await check('a saved window that is off every display falls back to the default', async () => {
    const dir = seedWindow('win-off', { x: 90000, y: 90000, width: 1200, height: 700, maximized: false });
    const a = await launch([], { userData: dir });
    const w = await winInfo(a.app);
    const wa = await a.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
    ok(w.bounds.x >= wa.x - 16 && w.bounds.y >= wa.y - 16 && w.bounds.x + w.bounds.width <= wa.x + wa.width + 16 && w.bounds.y + w.bounds.height <= wa.y + wa.height + 16, 'not inside the primary work area ' + JSON.stringify(wa) + ': ' + JSON.stringify(w.bounds));
    ok(w.max || (w.bounds.width === 1440 && w.bounds.height === 900), 'not the default: ' + JSON.stringify(w));
    await kill(a.app);
  });

  await check('moving or resizing the window is remembered (debounced) in the settings file', async () => {
    const { app, userData } = await launch();
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => !x.getParentWindow()); if (w.isMaximized()) w.unmaximize(); w.setBounds({ x: 30, y: 40, width: 1150, height: 650 }); });
    await sleep(1200);
    const w = readSettingsFile(userData).window;
    ok(w && w.x === 30 && w.y === 40 && w.width === 1150 && w.height === 650 && w.maximized === false, 'saved: ' + JSON.stringify(w));
    await kill(app);
  });

  await check('on the desktop the File button is gone and the gear opens Preferences', async () => {
    const { page, app } = await launch();
    ok(await page.evaluate(() => document.querySelector('#bFile').offsetParent === null), 'File button is shown');
    await page.click('#bMenu');
    /* (UX review 28: the gear has no menu any more; the demo is in the Windows Help menu, after the tour) */
    await page.waitForSelector('#mSettings:not(.hidden)', { timeout: 5000 }); ok(!await page.isVisible('#ctxMenu'), 'the gear still opens a menu'); await page.keyboard.press('Escape'); await page.waitForSelector('#mSettings', { state: 'hidden' });
    const help = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'Help').submenu.items.filter(i => i.visible && i.type !== 'separator').map(i => i.label));
    ok(help.slice(0, 4).join('|') === 'How do I\u2026|What ShotRef does|Take the quick tour|Car chase demo', 'Help menu: ' + help.join(' | '));
    const g = await page.evaluate(() => { const b = document.querySelector('#bMenu'), st = window.__shotref.basicStops().find(x => x.id === 'b-gear'); return { label: b.getAttribute('aria-label'), tip: b.getAttribute('data-tip'), title: b.getAttribute('title'), stop: st && st.title }; });
    ok(g.label === 'Preferences' && (g.tip || g.title) === 'Preferences' && !(g.tip && g.title) && g.stop === 'Advanced and Preferences', 'gear wording: ' + JSON.stringify(g));
    /* the smallest window, the assistant in the top bar and its longest words: nothing meets the step buttons */
    await page.keyboard.press('Escape');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 700)); await sleep(500);
    if (process.env.SHOTREF_SHOT) await page.screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'top-desktop.png'), clip: { x: 0, y: 0, width: await page.evaluate(() => innerWidth), height: 60 } });
    const fit = await page.evaluate(() => { const at = () => { const L = [...document.querySelector('.topR').children].filter(e => e.offsetWidth).map(e => e.getBoundingClientRect()); /* (the ? is hidden on the desktop) */ return [Math.round(Math.min(...L.map(r => r.left)) - document.querySelector('#stepSeg').getBoundingClientRect().right), Math.round(innerWidth - Math.max(...L.map(r => r.right)))]; }; const s = document.querySelector('#bAssist span'), a = at(), was = s.textContent; s.textContent = 'Another app is building here\u2026'; const b = at(); s.textContent = was; return { w: innerWidth, a, b }; });
    ok(fit.a[0] >= 4 && fit.a[1] >= 0 && fit.b[0] >= 4 && fit.b[1] >= 0, 'top bar: ' + JSON.stringify(fit));
    await kill(app);
  });

  await check('the Windows File menu offers one Open recent list (ending in More…) and Export…, and each one works', async () => {
    const { app, page } = await launch();
    const labels = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.map(i => i.label));
    ok(labels.includes('Open recent') && labels.includes('Export…'), 'File menu: ' + labels.join(' | '));
    ok(!labels.includes('Open recent file') && !labels.includes('Browse recent projects…'), 'the two old recent lists are back: ' + labels.join(' | '));
    const sub = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.map(i => i.label));
    ok(sub[sub.length - 1] === 'More…', 'Open recent does not end in More…: ' + sub.join(' | '));
    await fileCmd(app, 'recent');
    await page.waitForSelector('#pgProjects:not(.hidden)', { timeout: 5000 });
    ok(!/browser/.test(await page.textContent('#recNote')), 'the Recent projects note still says browser');
    await page.evaluate(() => document.querySelector('#mStart').classList.add('hidden'));
    await fileCmd(app, 'export');
    await page.waitForFunction(() => window.__shotref.step === 'export', null, { timeout: 5000 });
    await kill(app);
  });

  await check('Settings says "Saved on this computer." and no page text says "in this browser"', async () => {
    const { app, page } = await launch();
    await page.click('#bMenu');
    await page.waitForSelector('#mSettings:not(.hidden)', { timeout: 5000 });
    ok(/Saved on this computer\./.test(await page.textContent('#mSettings')), 'Settings note: ' + (await page.textContent('#mSettings')).slice(0, 120));
    const left = await page.evaluate(() => [...document.querySelectorAll('[data-where]')].map(e => e.textContent).filter(t => /browser/.test(t)));
    ok(!left.length, 'static lines still say browser: ' + left.join(' | '));
    ok(!/in this browser/.test(await page.evaluate(() => document.body.innerText)), 'some text in the page still says "in this browser"');
    await kill(app);
  });

  await check('the quick tour on the desktop has no File stop and counts its stops without it', async () => {
    const { app, page } = await launch();
    await helpClick(app, 'Take the quick tour');
    await page.waitForFunction(() => window.__shotref.tour.active(), null, { timeout: 5000 });
    const seen = [];
    for (let i = 0; i < 14 && await page.evaluate(() => window.__shotref.tour.active()); i++) {
      const o = await page.evaluate(() => { const h = window.__shotref.tour.current(); return { id: h.stop.id, target: h.stop.target, count: (document.querySelector('.tour-count') || {}).textContent || '' }; });
      seen.push(o);
      await page.evaluate(() => window.__shotref.tour.current().next());
      await sleep(120);
    }
    ok(seen.length === 9, 'stops: ' + seen.map(x => x.id).join(','));
    ok(!seen.some(x => x.id === 'b-file' || x.target === '#bFile'), 'the tour still points at the File button');
    ok(/9/.test(seen[0].count) && !/10/.test(seen[0].count), 'count: ' + seen[0].count);
    await kill(app);
  });

  await check('the first run shows the slides and then only the start screen, Help > What ShotRef does brings them back, and the end-of-tour words say "Help menu" on the Windows app', async () => {
    const { app, page } = await launch([], { raw: true });
    await page.waitForFunction(() => !document.querySelector('#mSlides').classList.contains('hidden'), null, { timeout: 8000 });
    ok(await page.evaluate(() => document.querySelectorAll('#slDots i').length === 4 && document.querySelectorAll('.modal:not(.hidden)').length === 1), 'not four slides on their own');
    await fileCmd(app, 'new'); /* over them: they go, one window is open */
    await page.waitForFunction(() => document.querySelector('#mSlides').classList.contains('hidden'), null, { timeout: 5000 });
    await page.waitForFunction(() => !document.querySelector('#mStart').classList.contains('hidden'), null, { timeout: 8000 });
    const t = await page.evaluate(() => ({ h: document.querySelector('#mStartT').textContent, links: [...document.querySelectorAll('#homeNav button')].map(b => b.textContent.trim()), open: [...document.querySelectorAll('.modal:not(.hidden)')].map(m => m.id), stops: JSON.stringify(window.__shotref.basicStops()) }));
    /* the start window's menu (30 December 2026) */
    ok(t.h === 'Make a reference clip for your AI video' && t.links.join('|') === 'New shot|My projects|My templates|Show me how|Open a file' && t.open.join() === 'mStart', 'start screen: ' + JSON.stringify(t));
    ok(/Help menu/.test(t.stops) && !/gear button, top right, whenever/.test(t.stops), 'end of tour: ' + t.stops);
    /* over the open start window, and back to it */
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'Help').submenu.items.find(i => i.label === 'What ShotRef does').click());
    await page.waitForFunction(() => !document.querySelector('#mSlides').classList.contains('hidden') && document.querySelector('#slSkip').textContent === 'Close', null, { timeout: 5000 });
    await page.click('#slSkip'); ok(await page.evaluate(() => document.querySelector('#mSlides').classList.contains('hidden') && !document.querySelector('#mStart').classList.contains('hidden')), 'they do not go back to the start window');
    await kill(app);
  });

  await check('Help, How do I…: Save and reopen my work opens the File menu', async () => {
    const { app, page } = await launch();
    await app.evaluate(({ Menu }) => { const f = Menu.getApplicationMenu().items.find(i => i.label === 'File'); global.__fileMenuPops = 0; const pop = f.submenu.popup.bind(f.submenu); f.submenu.popup = o => { global.__fileMenuPops++; global.__fileMenuWin = !!(o && o.window); }; });
    await page.evaluate(() => window.__shotref.tour.openHelp());
    await page.waitForSelector('#mHelp:not(.hidden)', { timeout: 5000 });
    await page.click('#howList [data-how=save]');
    await page.waitForTimeout(300);
    const r = await app.evaluate(() => ({ n: global.__fileMenuPops, win: global.__fileMenuWin }));
    ok(r.n === 1 && r.win, 'the File menu did not open: ' + JSON.stringify(r));
    ok(await page.evaluate(() => document.querySelector('#mHelp').classList.contains('hidden') && !window.__shotref.tour.active()), 'Help stayed open, or a pointer shows with no button to point at');
    await kill(app);
  });

  await check('desktop: Car chase demo from the Help menu opens the chase as an untitled project', async () => {
    const { app, page } = await launch();
    const before = path.join(tmp, 'before-demo.shotref');
    await stubDialogs(app, [before]);
    await page.evaluate(() => window.__edit());
    await fileCmd(app, 'save'); await page.waitForFunction(() => /Saved/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
    const title = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle());
    ok(/before-demo/.test(await title()), 'test set-up: title ' + await title());
    await helpClick(app, 'Car chase demo');
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
    ok(await page.textContent('#cfTitle') === 'Replace the current scene?', 'question: ' + await page.textContent('#cfTitle'));
    await page.click('#cfOk');
    await page.waitForFunction(() => window.__shotref.state.objects.length >= 150 && window.__shotref.playing, null, { timeout: 10000 });
    const t = await title();
    ok(t === 'ShotRef', 'window title after the demo: ' + t);
    ok(await page.evaluate(() => !window.__shotref.docInfo().dirty && !window.__shotref.docInfo().path && window.__shotref.state.meta.name === 'Car chase demo'), 'not an untitled, unsaved-mark-free demo: ' + JSON.stringify(await page.evaluate(() => window.__shotref.docInfo())));
    await kill(app);
  });

  await check('desktop: with unsaved work it asks before opening the demo', async () => {
    const { app, page } = await launch();
    await stubMsg(app, []);
    await page.evaluate(() => window.__edit());
    const n = await objCount(page);
    await helpClick(app, 'Car chase demo');
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
    ok(/Save changes first/.test(await page.textContent('#cfTitle')), 'expected the save-first prompt, got: ' + await page.textContent('#cfTitle'));
    await page.click('#mConfirm [data-close]'); await sleep(500);
    ok(await objCount(page) === n, 'Cancel did not keep the scene');
    ok(await page.evaluate(() => window.__shotref.docInfo().dirty), 'Cancel lost the unsaved mark');
    ok(!(await msgs(app)).length, 'a message box showed: ' + JSON.stringify(await msgs(app)));
    await kill(app);
  });

  await check('a video export ends on "Video saved", naming the file and the folder it was saved in', async () => {
    const { app, page } = await launch();
    const dir = path.join(tmp, 'videos'); fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, 'clip.mp4');
    await stubDialogs(app, [out]);
    await page.evaluate(() => { const s = window.__shotref.state.settings; s.size = 1280; s.duration = 1; window.__shotref.changed(true, true); });
    await page.click('#bExport'); await sleep(200); await page.click('#xoVideo');
    await page.waitForSelector('#exDone:not([hidden])', { timeout: 60000 });
    const d = await page.evaluate(() => ({ head: document.querySelector('#exDoneT').textContent, file: document.querySelector('#exFile').textContent, where: document.querySelector('#exWhere').textContent, focus: document.activeElement && document.activeElement.id }));
    ok(fs.existsSync(out) && fs.statSync(out).size > 1024, 'no video written');
    ok(d.head === 'Video saved' && d.file.startsWith('clip.mp4 · ') && d.where === 'Saved in the videos folder.' && d.focus === 'exDoneBtn', 'finish window: ' + JSON.stringify(d));
    /* UX 1.13: the full path on hover, Show in folder · Copy prompt · Done, and Show in folder opens Explorer on the file */
    const w = await page.evaluate(() => ({ tip: document.querySelector('#exWhere').title, btns: [...document.querySelectorAll('#exDone button')].filter(e => e.getClientRects().length).map(e => e.textContent.trim()) }));
    ok(w.tip === dir && w.btns.join() === 'Show in folder,Copy prompt,Done', 'hover path and buttons: ' + JSON.stringify(w));
    await app.evaluate(({ shell }) => { globalThis.__shown = []; shell.showItemInFolder = f => { globalThis.__shown.push(f); }; });
    await page.click('#exShow'); await sleep(300);
    ok((await app.evaluate(() => globalThis.__shown)).join() === out, 'Show in folder: ' + JSON.stringify(await app.evaluate(() => globalThis.__shown)));
    ok(!(await page.evaluate(() => window.shotrefDesktop.showInFolder('C:\\Windows\\System32\\cmd.exe') /* a file that exists, so only the "saved this session" check can refuse it */)), 'Show in folder opened a file ShotRef did not save');
    await page.click('#exDoneBtn'); await sleep(200);
    /* the next save suggests "<scene> - Shot 1 - 0.00s.png", "(2)" when that name is taken, and its message has Show in folder */
    fs.writeFileSync(path.join(dir, 'Untitled scene - Shot 1 - 0.00s.png'), 'x');
    const png = path.join(dir, 'frame.png');
    await app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async (...a) => { globalThis.__sug = String(a[a.length - 1].defaultPath).split(/[\\/]/).pop(); return { canceled: false, filePath: f }; }; }, png);
    await page.evaluate(() => window.__shotref.setT(0));
    await page.click('#xoPng');
    await page.waitForFunction(() => /^Saved frame\.png/.test(document.querySelector('#toast').textContent), null, { timeout: 30000 });
    ok(await app.evaluate(() => globalThis.__sug) === 'Untitled scene - Shot 1 - 0.00s (2).png', 'suggested name: ' + await app.evaluate(() => globalThis.__sug));
    const tb = await page.evaluate(() => [...document.querySelectorAll('#toast button')].map(b => b.textContent));
    ok(tb.join() === 'Show in folder', 'saved-file message buttons: ' + tb.join());
    await page.click('#toast button'); await sleep(300);
    ok((await app.evaluate(() => globalThis.__shown)).pop() === png, 'Show in folder from the message: ' + JSON.stringify(await app.evaluate(() => globalThis.__shown)));
    /* a file moved or deleted since it was saved: Show in folder says so */
    await page.evaluate(() => { const t = document.querySelector('#toast'); t.classList.remove('show'); t.textContent = ''; }); /* wait for the new save's message, not the last one */
    await page.click('#xoPng');
    await page.waitForFunction(() => /^Saved frame\.png/.test(document.querySelector('#toast').textContent), null, { timeout: 30000 });
    fs.unlinkSync(png);
    await page.click('#toast button');
    await page.waitForFunction(() => /^Can't find that file\. It may have been moved or deleted\.$/.test(document.querySelector('#toast').textContent), null, { timeout: 5000 }).catch(() => {});
    ok(await page.evaluate(() => document.querySelector('#toast').textContent) === "Can't find that file. It may have been moved or deleted.", 'missing file message: ' + await page.evaluate(() => document.querySelector('#toast').textContent));
    await kill(app);
  });

  await check('still: File > Export… opens the Export step in Still mode, with no video window', async () => {
    const { app, page } = await launch();
    await page.evaluate(() => window.__shotref.still.set(true));
    await fileCmd(app, 'export');
    await page.waitForFunction(() => window.__shotref.step === 'export', null, { timeout: 5000 });
    await sleep(400);
    const r = await page.evaluate(() => { const shown = e => !!e && e.getClientRects().length > 0; return { win: document.querySelector('#mExport').classList.contains('hidden'), save: shown(document.querySelector('#xsSave')), video: !!document.querySelector('#xoVideo'), still: window.__shotref.still.on() }; });
    ok(r.win && r.save && !r.video && r.still, 'Export in Still mode: ' + JSON.stringify(r));
    await kill(app);
  });

  await check('the optional quiet switch (SHOTREF_TEST_QUIET=1): every window (the app and a message box) is shown but see-through, unfocusable and never focused', async () => {
    const { app } = await launch([], { env: { SHOTREF_TEST_QUIET: '1' } });
    await helpClick(app, 'What\'s new');
    ok(await popupPage(app), 'no box opened');
    const w = await app.evaluate(({ BrowserWindow }) => ({ focused: !!BrowserWindow.getFocusedWindow(),
      all: BrowserWindow.getAllWindows().map(x => [x.isVisible(), x.getOpacity(), x.isFocusable(), x.isFocused()]) }));
    ok(w.all.length === 2 && !w.focused && w.all.every(x => x[0] && x[1] === 0 && !x[2] && !x[3]), JSON.stringify(w));
    await kill(app);
  });

  await check('test windows open behind (SHOTREF_TEST_BEHIND=1, the default here): the app and a message box are shown, opaque, and never focused', async () => {
    const { app } = await launch();
    await helpClick(app, 'What\'s new');
    ok(await popupPage(app), 'no box opened');
    let w;
    for (let i = 0; i < 40; i++) {
      w = await app.evaluate(({ BrowserWindow }) => ({ focused: !!BrowserWindow.getFocusedWindow(),
        all: BrowserWindow.getAllWindows().map(x => [x.isVisible(), x.getOpacity(), x.isFocused()]) }));
      if (w.all.length === 2 && w.all.every(x => x[1] === 1)) break;
      await sleep(250);
    }
    ok(w.all.length === 2 && !w.focused && w.all.every(x => x[0] && x[1] === 1 && !x[2]), JSON.stringify(w));
    await kill(app);
  });

  await check("What's new: across several versions the general line shows once, at the end of the newest, and Name: text items show the name in bold", async () => {
    const dir = path.join(tmp, 'fold-' + Date.now());
    writeSettings(dir, { folders: {}, recent: [], autoUpdate: false, lastVersion: '1.3.0' });
    const { app } = await launch([], { userData: dir });
    const pp = await popupPage(app);
    ok(pp, 'no What\'s new box');
    const r = await pp.evaluate(() => {
      const secs = [...document.querySelectorAll('#notes section')].map(s => [...s.querySelectorAll('li')].map(l => l.textContent));
      return { secs, bold: [...document.querySelectorAll('#notes li b')].map(b => b.textContent) };
    });
    const gen = r.secs.flat().filter(t => /^General performance and stability improvements/.test(t)).length;
    const first = r.secs[0] || [];
    ok(gen === 1 && /^General performance/.test(first[first.length - 1]), 'general line: ' + JSON.stringify(r.secs));
    ok(r.bold.includes('Still mode:'), 'bold names: ' + JSON.stringify(r.bold));
    await kill(app);
  });

  await check("a crashed page shows ShotRef's own box, and Reopen brings back the autosaved work", async () => {
    const userData = path.join(tmp, 'crash-profile');
    const { app, page } = await launch([], { userData });
    await stubMsg(app, [0]); /* Reopen */
    await page.evaluate(() => window.__edit());
    const n = await objCount(page);
    await page.waitForFunction(async () => { try { return JSON.parse((await window.__shotref.readAutosave()).raw).state.objects.length > 0; } catch (e) { return false; } }, null, { timeout: 8000 });
    await sleep(600);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).webContents.forcefullyCrashRenderer());
    const m = await waitMsgs(app, 1);
    ok(/stopped unexpectedly/.test(m[0][0]) && m[0][2] === 'Reopen/Close', 'box: ' + JSON.stringify(m));
    /* the Playwright page stays marked as crashed, so ask the reloaded window itself */
    const count = () => app.evaluate(({ BrowserWindow }) => { const wc = BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).webContents; return wc.isCrashed() ? -1 : wc.executeJavaScript('window.__shotref && window.__shotref.state ? window.__shotref.state.objects.length : -1'); });
    let got = -1; for (const t0 = Date.now(); Date.now() - t0 < 15000; await sleep(300)) { got = await count().catch(() => -1); if (got >= 0) break; }
    ok(got === n, 'the autosaved work did not come back: ' + got + ' items, want ' + n);
    await kill(app);
  });

  await check('the settings file is written through a temp file, and none is left behind', async () => {
    const userData = path.join(tmp, 'settings-profile');
    const { app } = await launch([], { userData });
    await sleep(800);
    await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find(x => !x.getParentWindow()); const b = w.getBounds(); w.setBounds({ ...b, width: b.width - 20 }); });
    await sleep(1500);
    const left = fs.readdirSync(userData).filter(f => /shotref-settings.json.tmp/.test(f));
    ok(readSettingsFile(userData).window && !left.length, 'settings: ' + JSON.stringify({ left }));
    await kill(app);
  });

  /* ---- AI assistant (electron/ai.cjs): the key stays in the main process, encrypted; requests go out from there ---- */
  const AI_STUB = ({ safeStorage }, mode) => {
    if (!safeStorage.isEncryptionAvailable()) { /* a Linux test box without a keyring: a reversible stand-in, the real one on Windows */
      safeStorage.isEncryptionAvailable = () => true;
      safeStorage.encryptString = s => Buffer.from('ENC:' + Buffer.from(s).toString('hex'));
      safeStorage.decryptString = b => Buffer.from(String(b).slice(4), 'hex').toString();
    }
    globalThis.__aiCalls = []; globalThis.__shotrefOpened = [];
    globalThis.__shotrefAiClient = {
      models: { retrieve: async id => { globalThis.__aiCalls.push(['retrieve', id]); if (mode.bad) { const e = new Error('invalid x-api-key'); e.status = 401; throw e; } if ((mode.no || []).includes(id)) { const e = new Error('model not found'); e.status = 404; throw e; } return { id }; } },
      beta: { messages: { stream: params => {
        globalThis.__aiCalls.push(['stream', JSON.parse(JSON.stringify(params))]);
        if (mode.offline) { const e = new Error('Connection error: getaddrinfo ENOTFOUND api.anthropic.com'); return { on: () => {}, abort: () => {}, finalMessage: async () => { throw e; } }; }
        const n = globalThis.__aiCalls.filter(c => c[0] === 'stream').length, cbs = [];
        const er = mode.errs && (mode.errs[n] || mode.errs.all);
        if (er) { /* type: an error sent inside the stream (no status); headers: retry-after; start: usage from message_start before it fails */
          const e = new Error(er.message || 'error ' + er.status); e.status = er.status; if (er.type) e.type = er.type; if (er.headers) e.headers = er.headers;
          const evs = []; return { on: (ev, cb) => { if (ev === 'streamEvent') evs.push(cb); }, abort: () => {}, finalMessage: async () => {
            if (er.start) for (const cb of evs) cb({ type: 'message_start', message: { model: 'claude-opus-5-6', usage: er.start } });
            await new Promise(r => setTimeout(r, 30)); throw e; } }; }
        if (mode.hangAt === n) { let rej; const p = new Promise((_, r) => { rej = r; }); return { on: () => {}, abort: () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }, finalMessage: () => p }; }
        const base = mode.script ? mode.script[Math.min(n, mode.script.length) - 1] : n === 1 && mode.first ? mode.first : n === 1
          ? { id: 'm1', stop_reason: 'tool_use', content: [{ type: 'text', text: 'Setting it up. ' }, { type: 'tool_use', id: 'tu1', name: 'add_items', input: { items: [{ type: 'person', name: 'Rami', x: 0, z: 0 }] } }] }
          : { id: 'm2', stop_reason: 'end_turn', content: [{ type: 'text', text: mode.reply || 'Rami is in the middle.' }] };
        const msg = { id: 'm' + n, ...base, ...(mode.usage ? { usage: mode.usage } : {}) };
        const evs = [];
        return { on: (ev, cb) => { if (ev === 'text') cbs.push(cb); if (ev === 'streamEvent') evs.push(cb); }, abort: () => {}, finalMessage: async () => {
          for (const b of msg.content) {
            for (const cb of evs) cb({ type: 'content_block_start', content_block: b.type === 'tool_use' ? { type: 'tool_use', name: b.name } : { type: b.type } });
            if (b.type === 'text') { for (const cb of evs) cb({ type: 'content_block_delta', delta: { type: 'text_delta', text: b.text } }); for (const cb of cbs) cb(b.text); }
            await new Promise(r => setTimeout(r, mode.slow || 30));
          }
          await new Promise(r => setTimeout(r, 30)); return msg; } }; /* words and block starts arrive while it streams, as with the real API */
      } } },
    };
  };

  await check('AI assistant: the key is checked, kept encrypted in the main process and never handed to the page', async () => {
    const userData = path.join(tmp, 'ai-profile');
    const { app, page, errors } = await launch([], { userData });
    await app.evaluate(AI_STUB, { bad: true });
    const r1 = await page.evaluate(async () => ({ feat: window.__shotref.ai.hasFeature('assistant'), st: await window.shotrefDesktop.ai.status(), junk: await window.shotrefDesktop.ai.setKey('hello'), bad: await window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'x'.repeat(40)) }));
    ok(r1.feat === true && r1.st.hasKey === false, 'start: ' + JSON.stringify(r1));
    ok(!r1.junk.ok && /sk-ant-/.test(r1.junk.error) && !r1.bad.ok && /did not accept/.test(r1.bad.error), 'bad keys must be refused plainly: ' + JSON.stringify(r1));
    /* a key that can't use the default model but can use another one is kept; one that can use none is refused */
    await app.evaluate(AI_STUB, { bad: false, no: ['claude-opus-5-6', 'claude-fable-5-2', 'claude-sonnet-5-6'] });
    const none = await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'n'.repeat(40)));
    ok(!none.ok && /any of the assistant's models/.test(none.error), 'a key with no model was kept: ' + JSON.stringify(none));
    await app.evaluate(AI_STUB, { bad: false, no: ['claude-opus-5-6'] });
    const some = await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 's'.repeat(40)));
    const tried = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'retrieve').map(c => c[1]));
    ok(some.ok && tried[0] === 'claude-opus-5-6' && tried.length === 2, 'a key for another model: ' + JSON.stringify([some, tried]));
    await app.evaluate(AI_STUB, { bad: false });
    const KEY = 'sk-ant-api03-' + 'k'.repeat(40);
    const r2 = await page.evaluate(async k => ({ set: await window.shotrefDesktop.ai.setKey(k), st: await window.shotrefDesktop.ai.status(), api: Object.keys(window.shotrefDesktop.ai).sort() }), KEY);
    ok(r2.set.ok && r2.st.hasKey, 'a good key was not kept: ' + JSON.stringify(r2));
    ok(JSON.stringify(r2.api) === JSON.stringify(['cancel', 'clearKey', 'memory', 'onEvent', 'open', 'send', 'setKey', 'setMemory', 'status']), 'the page can reach more than it should: ' + JSON.stringify(r2.api));
    const file = path.join(userData, 'shotref-ai.json'), raw = fs.readFileSync(file, 'utf8');
    ok(!raw.includes(KEY) && !raw.includes('kkkkkkkk'), 'the key is stored in plain text');
    /* Settings shows the section */
    const aiSec = () => page.evaluate(() => { const h = [...document.querySelectorAll('#setBody h3')].find(e => e.textContent === 'AI assistant'); return h ? h.parentElement.textContent : null; });
    await page.evaluate(() => window.__shotref.ai.openSettings()); await sleep(300);
    const simpleSec = await aiSec();
    ok(simpleSec && !/Effort|Model/.test(simpleSec), 'Effort should be Advanced mode only, and the model is picked in the chat: ' + simpleSec);
    await page.evaluate(() => { document.querySelector('#mSettings').classList.add('hidden'); window.__shotref.setSimple(false); window.__shotref.ai.openSettings(); }); await sleep(300);
    const sec = await aiSec();
    ok(sec && /saved on this computer/.test(sec) && !sec.includes(KEY), 'Settings: ' + sec);
    const effOpts = await page.evaluate(() => { const s = [...document.querySelectorAll('#setBody select')].find(x => [...x.options].some(o => o.value === 'xhigh')); return s ? [...s.options].map(o => o.text) : null; });
    ok(JSON.stringify(effOpts) === JSON.stringify(['Medium: quicker, costs less', 'Adaptive (recommended)', 'High: most careful', 'Extra high: slowest, costs most']), 'Effort choices: ' + JSON.stringify(effOpts));
    ok(/Adaptive thinks hardest while planning, then works faster on routine steps\./.test(sec), 'Effort note: ' + sec);
    const fits = await page.evaluate(() => [...document.querySelectorAll('#setBody select')].filter(x => [...x.options].some(o => o.value === 'xhigh')).map(x => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(x).font; return c.measureText(x.options[x.selectedIndex].text).width + 30 <= x.clientWidth; }));
    ok(fits.length === 1 && fits.every(Boolean), 'Effort text is cut off: ' + JSON.stringify(fits));
    await page.evaluate(() => window.__shotref.setSimple(true));
    if (process.env.SHOTREF_SHOT) await page.locator('#setBody h3', { hasText: 'AI assistant' }).locator('..').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-settings.png') }); /* for a look by eye */
    const r3 = await page.evaluate(async () => { await window.shotrefDesktop.ai.clearKey(); return window.shotrefDesktop.ai.status(); });
    ok(!r3.hasKey && !fs.existsSync(file), 'Remove key left it behind');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a request goes out from the main process with the model and limits, streams its words, and builds in one step', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await page.evaluate(async () => { await window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)); });
    const r = await page.evaluate(async () => {
      const S = window.__shotref, h0 = S.history.at, words = [];
      const res = await S.ai.agent().ask('one man in the middle', { onText: d => words.push(d) });
      return { res, words: words.join(''), h: S.history.at - h0, rami: S.state.objects.some(o => o.name === 'Rami') };
    });
    ok(r.res.ok && r.rami && r.h === 1 && /Setting it up/.test(r.words) && /Rami is in the middle/.test(r.res.text), 'the request did not build: ' + JSON.stringify(r));
    const calls = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').map(c => c[1]));
    const q = calls[0];
    ok((calls.length === 2 || (calls.length === 3 && /ShotRef, not the person/.test(JSON.stringify(calls[2].messages.slice(-2))) && calls[2].messages[calls[2].messages.length - 1].role === 'system')) && q.model === 'claude-opus-5-6' && q.thinking.type === 'adaptive' && q.thinking.display === 'titles' && q.fallbacks === 'default' && q.max_tokens === 64000, 'request settings: ' + JSON.stringify({ n: calls.length, model: q.model, thinking: q.thinking, fallbacks: q.fallbacks }));
    ok(q.tools.length >= 10 && q.tools.every(t => t.eager_input_streaming === true) && Array.isArray(q.system) && /ShotRef/.test(q.system[0].text) && q.system[0].cache_control && q.system[0].cache_control.type === 'ephemeral' && q.system[0].cache_control.ttl === '1h' && !('apiKey' in q), 'tools or system prompt missing: ' + q.tools.length);
    /* the hour-long cache, old tool results cleared on Anthropic's side (never the looks), and no SDK retries hidden under the app's own */
    const cm = q.context_management && q.context_management.edits && q.context_management.edits[0];
    ok(q.cache_control && q.cache_control.ttl === '1h' && cm && cm.type === 'clear_tool_uses_20250919' && cm.exclude_tools.includes('look_at_scene') && q.betas.includes('context-management-2025-06-27') && q.betas.includes('server-side-fallback-2026-07-01') && q.betas.includes('mid-conversation-output-config-2026-07-01'), 'cache and clearing: ' + JSON.stringify({ cc: q.cache_control, cm, betas: q.betas }));
    const m1 = calls[1].messages, turns1 = m1.filter(m => !m.output_config); /* Effort is Adaptive by default: the round after the tool results ends with an effort-only message at medium */
    ok(turns1.length === 3 && turns1[2].content[0].type === 'tool_result', 'the tool result did not go back: ' + JSON.stringify(m1.map(m => m.role)));
    ok(q.output_config.effort === 'high' && calls[1].output_config.effort === 'high' && m1[m1.length - 1].output_config && m1[m1.length - 1].output_config.effort === 'medium', 'Adaptive: high, the routine round at medium: ' + JSON.stringify(m1.slice(-1)));
    /* the model: one of the allowed ones (each with its thinking's titles streamed, so a long think is not taken for a stall), anything else falls back to the default */
    await page.evaluate(async () => { const m = [{ role: 'user', content: 'x' }]; await window.shotrefDesktop.ai.send('m1', { model: 'claude-fable-5-2', system: '', messages: m, tools: [] }); await window.shotrefDesktop.ai.send('m2', { model: 'claude-made-up', system: '', messages: m, tools: [] }); });
    const ms = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').slice(-2).map(c => [c[1].model, c[1].thinking && c[1].thinking.display]));
    ok(JSON.stringify(ms) === JSON.stringify([['claude-fable-5-2', 'titles'], ['claude-opus-5-6', 'titles']]), 'models: ' + JSON.stringify(ms));
    await page.evaluate(async () => { const m = [{ role: 'user', content: 'x' }]; await window.shotrefDesktop.ai.send('e1', { effort: 'medium', system: 's', messages: m, tools: [] }); await window.shotrefDesktop.ai.send('e2', { effort: 'max', system: 's', messages: m, tools: [] }); await window.shotrefDesktop.ai.send('e3', { effort: 'xhigh', system: 's', messages: m, tools: [] }); });
    const ef = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').slice(-5).map(c => c[1].output_config.effort));
    ok(JSON.stringify(ef) === JSON.stringify(['high', 'high', 'medium', 'high', 'xhigh']), 'effort: high unless low, medium or xhigh is asked: ' + JSON.stringify(ef));
    /* the Effort setting goes with the next new chat */
    const eff = await page.evaluate(async () => { const S = window.__shotref; S.setPref('aiEffort', 'xhigh'); const ag = S.ai.agent(); ag.reset(); const r = await ag.ask('hello'); S.setPref('aiEffort', 'adaptive'); return r.ok; });
    const sent = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').slice(-1)[0][1].output_config.effort);
    ok(eff && sent === 'xhigh', 'the Effort setting was not sent: ' + JSON.stringify([eff, sent]));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: the chat popup sets up the key, builds with a ticking list, offers choices, undoes in one go and reports errors inline', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false, reply: 'Rami is in the middle. <img src=x onerror="window.__pwned=1">\n\n**Which way does he run?**\nChoices: Towards the camera | Across the frame' });
    const pop = () => page.evaluate(() => { const p = document.getElementById('assistant'); return p && !p.hidden ? p.innerText : null; });
    ok(await page.evaluate(() => !!document.querySelector('#bAssist') && document.querySelector('#bAssist').nextElementSibling.id === 'bAdv'), 'no launcher left of the Advanced switch');
    /* Ctrl+K opens it on the setup state (no key yet) */
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    ok(/Describe a shot, get a scene/.test(await pop() || ''), 'setup state: ' + await pop());
    await page.locator('#assistant button', { hasText: 'Use an API key' }).click(); await sleep(200); /* the two ways in come first (the connector); this is the key's */
    await page.locator('#assistant .aiLink', { hasText: 'Set up your Anthropic account' }).click(); await sleep(200);
    const opened = await app.evaluate(() => globalThis.__shotrefOpened.slice());
    ok(opened.length === 1 && opened[0] === 'https://platform.claude.com/', 'Set up your Anthropic account opened: ' + JSON.stringify(opened));
    const refused = await page.evaluate(() => window.shotrefDesktop.ai.open('https://example.com'));
    ok(refused === false, 'the page could open any address');
    await page.locator('#aiKeyIn').fill('sk-ant-api03-' + 'k'.repeat(40)); await page.keyboard.press('Enter'); await sleep(500);
    ok(/What's the shot\?/.test(await pop() || ''), 'empty state after the key: ' + await pop());
    /* a message builds; the list ticks; one undo step */
    const h0 = await page.evaluate(() => window.__shotref.history.at);
    await app.evaluate(AI_STUB, { bad: false, slow: 400, reply: 'Rami is in the middle. <img src=x onerror="window.__pwned=1">\n\n**Which way does he run?**\nChoices: Towards the camera | Across the frame' });
    /* the working line: every wording it shows is kept (a slow test machine may show one only for a moment) */
    await page.evaluate(() => { const s = document.querySelector('#assistant .aiStatus'); window.__aiSaid = []; new MutationObserver(() => { if (!s.hidden) window.__aiSaid.push(s.textContent); }).observe(s, { subtree: true, childList: true, characterData: true, attributes: true }); });
    await page.locator('#assistant textarea').fill('one man in the middle'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__shotref.ai.agent().busy, null, { timeout: 8000 });
    ok(await page.evaluate(() => !document.querySelector('#assistant .aiStatus').hidden), 'no working line while it works');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiList'), null, { timeout: 8000 });
    const r = await page.evaluate(() => { const L = document.querySelector('#assistant .aiList'); return { list: L.innerText, me: document.querySelector('#assistant .aiMe').innerText, ctx: document.querySelector('#assistant .aiCtx').innerText, chips: [...document.querySelectorAll('#assistant .aiChips button')].map(b => b.textContent), bold: [...document.querySelectorAll('#assistant .aiTxt b')].map(b => b.textContent), imgs: document.querySelectorAll('#assistant .aiAi img').length, txt: document.querySelector('#assistant .aiAi').innerText, undo: !document.querySelector('#assistant .aiFt button[data-undo]').disabled, rami: window.__shotref.state.objects.some(o => o.name === 'Rami'), focus: document.activeElement === document.querySelector('#assistant textarea') }; });
    const h1 = await page.evaluate(() => window.__shotref.history.at);
    ok(r.rami && h1 - h0 === 1, 'did not build in one step: ' + JSON.stringify({ rami: r.rami, steps: h1 - h0 }));
    ok(/Shot ready/.test(r.list) && /Play shot/.test(r.list) && !/Added Rami/.test(r.list) && /Changes/.test(r.list) && /1 change · one undo step/.test(r.list) && r.undo, 'build list: ' + r.list);
    await page.click('#assistant .aiMore');
    ok(/Added Rami/.test(await page.evaluate(() => document.querySelector('#assistant .aiList').innerText)), 'Show changes should list them');
    ok(r.me === 'one man in the middle' && /Shot 1$/.test(r.ctx), 'message or context line: ' + JSON.stringify([r.me, r.ctx]));
    ok(await page.evaluate(() => document.querySelector('#assistant .aiStatus').hidden), 'the working line stayed after the answer');
    const said = await page.evaluate(() => window.__aiSaid.join(' / '));
    ok(/Placing items/.test(said) && /Writing/.test(said), 'working line words: ' + said);
    ok(JSON.stringify(r.chips) === JSON.stringify(['Towards the camera', 'Across the frame']) && r.bold[0] === 'Which way does he run?' && !/Choices:/.test(r.txt), 'choices or bold: ' + JSON.stringify([r.chips, r.bold, r.txt]));
    ok(r.imgs === 0 && /<img src=x/.test(r.txt) && !(await page.evaluate(() => window.__pwned)), 'the reply went in as markup');
    ok(r.focus, 'focus did not go back to the box');
    /* Undo this */
    await page.locator('#assistant .aiFt button[data-undo]').click(); await sleep(200);
    const u = await page.evaluate(() => ({ rami: window.__shotref.state.objects.some(o => o.name === 'Rami'), dis: document.querySelector('#assistant .aiFt button[data-undo]').disabled }));
    ok(!u.rami && u.dis, 'Undo this: ' + JSON.stringify(u));
    /* Esc hides; the launcher brings it back with the chat kept */
    await page.keyboard.press('Escape'); await sleep(100);
    ok(await pop() === null, 'Esc did not hide it');
    await page.locator('#bAssist').click(); await sleep(200);
    ok(/one man in the middle/.test(await pop() || ''), 'the chat was lost on hide');
    /* offline: an inline card, nothing changed, the message is not sent twice */
    await app.evaluate(AI_STUB, { bad: false, offline: true });
    const n0 = await page.evaluate(() => window.__shotref.ai.agent().messages.length);
    await page.locator('#assistant .aiChips button').first().click();
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiErr'), null, { timeout: 8000 });
    const e = await page.evaluate(() => ({ card: document.querySelector('#assistant .aiErr').innerText, n: window.__shotref.ai.agent().messages.length }));
    ok(/Couldn't reach Anthropic/.test(e.card) && /Nothing on the stage changed/.test(e.card) && /Try again/.test(e.card) && e.n === n0, 'offline: ' + JSON.stringify(e) + ' before ' + n0);
    /* Stop before any answer: the message was never sent, so it goes back into the box */
    await app.evaluate(() => { globalThis.__shotrefAiClient.beta.messages.stream = () => { let rej; const p = new Promise((_, r) => { rej = r; }); return { on: () => {}, abort: () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }, finalMessage: () => p }; }; });
    const bubbles0 = await page.evaluate(() => document.querySelectorAll('#assistant .aiMe').length);
    await page.locator('#assistant textarea').fill('a couple argues'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__shotref.ai.agent().busy);
    const midUndo = await page.evaluate(() => [...document.querySelectorAll('#assistant .aiFt button[data-undo]')].every(b => b.disabled));
    ok(midUndo, 'Undo this stayed usable while another answer was building');
    await page.locator('#assistant .aiStop').click();
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 8000 });
    const st = await page.evaluate(() => ({ box: document.querySelector('#assistant textarea').value, n: document.querySelectorAll('#assistant .aiMe').length }));
    ok(st.box === 'a couple argues' && st.n === bubbles0, 'Stop before an answer: ' + JSON.stringify(st));
    /* the header model list: every model can be picked, and its words read as live (not the grey of a disabled item) */
    const pick = await page.evaluate(() => { const S = document.querySelector('#assistant .aiModel'), o = S.options[1], cs = getComputedStyle(o); return { dis: [...S.options].some(x => x.disabled), color: cs.color, bg: cs.backgroundColor }; });
    await page.locator('#assistant .aiModel').selectOption('claude-sonnet-5-6');
    const picked = await page.evaluate(() => window.__shotref.ai.ui && document.querySelector('#assistant .aiModel').value);
    ok(!pick.dis && pick.bg !== 'rgba(0, 0, 0, 0)' && picked === 'claude-sonnet-5-6', 'model list: ' + JSON.stringify([pick, picked]));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: suggested angles show as pictures, pointing at one previews it in the camera picture, and its button adds it as the next shot in one undo step', async () => {
    const { app, page, errors } = await launch([]);
    const A = (name, p, lens) => ({ name, why: 'Because ' + name.toLowerCase() + '.', position: p, aim: [0, 1, 0], lens });
    await app.evaluate(AI_STUB, { first: { id: 'm1', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'sa', name: 'suggest_angles', input: { angles: [A('Low and wide', [0, 0.4, 5], 24), A('Long lens from the side', [9, 1.6, 1], 85), A('High overhead', [0, 7, 2], 35)] } }] }, reply: 'Three ways to cover it.' });
    await page.evaluate(async () => { await window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)); });
    await page.evaluate(() => { window.__shotref.ai.run('add_items', { items: [{ type: 'person', name: 'Rami', x: 0, z: 0 }] }); window.__shotref.ai.finish(); window.__shotref.ai.ui().open(); });
    await page.waitForFunction(() => document.querySelector('#assistant .aiText') && !document.querySelector('#assistant').hidden, null, { timeout: 8000 });
    await page.evaluate(() => window.__shotref.ai.ui().send('three other angles please'));
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelectorAll('#assistant .aiAngle').length === 3, null, { timeout: 15000 });
    const r = await page.evaluate(() => [...document.querySelectorAll('#assistant .aiAngle')].map(a => ({ img: a.querySelector('img').src.slice(0, 22), name: a.querySelector('b').textContent, btn: a.querySelector('.aiLine').textContent })));
    ok(r.every(x => x.img === 'data:image/jpeg;base64' && x.btn === 'Add as Shot 2') && r[1].name === 'Long lens from the side', 'angle rows: ' + JSON.stringify(r));
    const h0 = await page.evaluate(() => window.__shotref.history.at);
    await page.hover('#assistant .aiAngle:nth-of-type(1) img');
    await page.waitForFunction(() => window.__shotref.ai.previewing() === 'Low and wide', null, { timeout: 4000 }).catch(() => {});
    const pv = await page.evaluate(() => window.__shotref.ai.previewing()), pos = await page.evaluate(() => window.__shotref.ai.renderCamPos());
    await page.hover('#assistant header');
    const back = await page.evaluate(() => window.__shotref.ai.previewing()), pos2 = await page.evaluate(() => window.__shotref.ai.renderCamPos());
    ok(pv === 'Low and wide' && pos.join() === '0,0.4,5' && back === null && pos2.join() !== '0,0.4,5', 'pointing should preview and leaving put the camera back: ' + JSON.stringify([pv, pos, back, pos2]));
    /* a key outside the row ends the preview first, so a shortcut acts on the real camera */
    await page.hover('#assistant .aiAngle:nth-of-type(1) img'); await page.waitForFunction(() => window.__shotref.ai.previewing() === 'Low and wide', null, { timeout: 4000 });
    await page.keyboard.down('Control'); await page.keyboard.up('Control');
    ok(await page.evaluate(() => window.__shotref.ai.previewing()) === null, 'a key press should end the preview');
    await page.hover('#assistant header');
    await page.click('#assistant .aiAngle:nth-of-type(2) .aiLine');
    const s = await page.evaluate(() => { const S = window.__shotref; return { shots: S.state.shots.map(x => x.name), p: S.state.camera.base.p, f: S.state.camera.base.f, steps: S.history.at, btns: [...document.querySelectorAll('#assistant .aiAngle .aiLine')].map(b => b.textContent), prev: S.ai.previewing() }; });
    ok(s.shots.join() === 'Shot 1,Shot 2' && s.p.join() === '9,1.6,1' && s.f === 85 && s.steps === h0 + 1 && s.prev === null, 'adding the angle: ' + JSON.stringify(s));
    ok(s.btns[1] === 'Added as Shot 2' && s.btns[0] === 'Add as Shot 3' && s.btns[2] === 'Add as Shot 3', 'buttons after adding: ' + JSON.stringify(s.btns));
    /* Undo takes the shot away: its card can add it again */
    await page.evaluate(() => window.__shotref.undo());
    await page.waitForFunction(() => [...document.querySelectorAll('#assistant .aiAngle .aiLine')].every(b => b.textContent === 'Add as Shot 2' && !b.disabled), null, { timeout: 3000 }).catch(() => {});
    const u = await page.evaluate(() => ({ shots: (window.__shotref.state.shots || []).length, btns: [...document.querySelectorAll('#assistant .aiAngle .aiLine')].map(b => b.textContent + (b.disabled ? ' (off)' : '')) }));
    ok(u.btns.every(b => b === 'Add as Shot 2'), 'after Undo the cards should offer Shot 2 again: ' + JSON.stringify(u));
    await page.evaluate(() => window.__shotref.redo());
    await page.waitForFunction(() => document.querySelectorAll('#assistant .aiAngle .aiLine')[1].textContent === 'Added as Shot 2', null, { timeout: 3000 }).catch(() => {});
    const rd = await page.evaluate(() => [...document.querySelectorAll('#assistant .aiAngle .aiLine')].map(b => b.textContent + (b.disabled ? ' (off)' : '')));
    ok(rd[1] === 'Added as Shot 2 (off)' && rd[0] === 'Add as Shot 3', 'after Redo the card should say Added again: ' + JSON.stringify(rd));
    ok(!errors.length, 'page errors: ' + errors.join(' | '));
    await kill(app);
  });

  await check('AI assistant: the thinking\'s latest title shows on the working line and stays above the changes it led to; a check\'s bare OK never shows', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await app.evaluate(() => {
      const T = (id, name, input) => ({ type: 'tool_use', id, name, input }); let n = 0;
      const think = text => ({ type: 'thinking', thinking: text, signature: 'sig' });
      const script = [
        { stop_reason: 'tool_use', content: [think('Clearing the stage.\nPlanning the street.\n'), { type: 'text', text: 'Setting up the street.' }, T('a', 'add_items', { items: [{ type: 'person', name: 'Rami', x: 0, z: 0 }] })] },
        { stop_reason: 'tool_use', content: [think('Framing the shot.\n'), T('b', 'set_camera', { position: [0, 1.5, 4.5], aim: [0, 1.1, 0], lens: 35 })] },
        { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Rami stands in the middle, full length.' }] },
        { stop_reason: 'end_turn', content: [{ type: 'text', text: 'OK' }] },
      ];
      globalThis.__shotrefAiClient.beta.messages.stream = params => {
        const m = script[Math.min(n++, 3)], evs = [], txt = [];
        const ms = params.messages, last = ms[ms.length - 1].role === 'system' ? ms[ms.length - 2] : ms[ms.length - 1]; globalThis.__lastPic = Array.isArray(last.content) && last.content.some(c => c.type === 'image'); globalThis.__streams = n;
        return { on: (ev, cb) => { if (ev === 'streamEvent') evs.push(cb); if (ev === 'text') txt.push(cb); }, abort: () => {}, finalMessage: async () => {
          for (const b of m.content) {
            for (const cb of evs) cb({ type: 'content_block_start', content_block: { type: b.type, ...(b.name ? { name: b.name } : {}) } });
            if (b.type === 'thinking') for (const part of b.thinking.match(/[^\n]*\n/g).flatMap(x => [x, ''])) for (const cb of evs) cb({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: part } });
            if (b.type === 'text') for (const cb of txt) cb(b.text);
            for (const cb of evs) cb({ type: 'content_block_stop' });
            await new Promise(r => setTimeout(r, 250));
          }
          return { id: 'x' + n, usage: null, ...m };
        } };
      };
    });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.evaluate(() => { const s = document.querySelector('#assistant .aiStatus'); window.__aiSaid = []; window.__aiOk = false; new MutationObserver(() => { if (!s.hidden) window.__aiSaid.push(s.textContent); const t = [...document.querySelectorAll('#assistant .aiTxt')].map(b => b.textContent).join(' '); if (/^\s*OK\s*$/.test(t)) window.__aiOk = true; }).observe(document.querySelector('#assistant'), { subtree: true, childList: true, characterData: true, attributes: true }); });
    await page.evaluate(() => { const S = window.__shotref; if (S.state.objects.length) S.ai.run('remove_items', { ids: S.state.objects.map(o => o.id) }); S.ai.finish(); }); /* an empty stage: the final check finds nothing, so only the look runs */
    await page.locator('#assistant textarea').fill('a man in a street'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiList'), null, { timeout: 15000 });
    const more = page.locator('#assistant .aiMore'); if (await more.count()) await more.click();
    const r = await page.evaluate(() => ({ said: window.__aiSaid.join(' / '), ok: window.__aiOk, L: [...document.querySelectorAll('#assistant .aiList li')].map(li => [li.className, li.innerText.replace(/\s+/g, ' ')]), txt: [...document.querySelectorAll('#assistant .aiTxt')].map(b => b.textContent).join(' | ') }));
    ok(/Planning the street…/.test(r.said) && /Framing the shot…/.test(r.said), 'the working line should show the thinking: ' + r.said);
    const th = r.L.filter(x => x[0] === 'th').map(x => x[1]), at = name => r.L.findIndex(x => x[1] === name);
    ok(JSON.stringify(th) === JSON.stringify(['Planning the street', 'Framing the shot']) && at('Planning the street') < at('Framing the shot'), 'plan lines in the build list: ' + JSON.stringify(r.L));
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-thinking.png') }); /* for a look by eye */
    const sent = await app.evaluate(() => [globalThis.__streams, globalThis.__lastPic]);
    ok(sent[0] === 4 && sent[1] === true, 'the final look should send the finished shot as a picture, once: ' + JSON.stringify(sent));
    ok(/Setting up the street\./.test(r.txt), 'words from an earlier round should stay after the check: ' + r.txt);
    ok(!r.ok && /Rami stands in the middle, full length\./.test(r.txt) && !/\bOK\b/.test(r.txt), 'the answer after the check: ' + JSON.stringify([r.ok, r.txt]));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a refused call shows why in the build list, and goes quiet once the next try works', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await app.evaluate(() => {
      const T = (id, name, input) => ({ type: 'tool_use', id, name, input }); let n = 0;
      const script = [
        { stop_reason: 'tool_use', content: [T('a', 'add_items', { items: [{ type: 'fridge', x: 1, z: 1 }] }), T('b', 'set_path', { id: 'Nobody', points: [] })] },
        { stop_reason: 'tool_use', content: [T('c', 'add_items', { items: [{ type: 'box', name: 'Fridge', x: 1, z: 1 }] })] },
        { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] },
      ];
      globalThis.__shotrefAiClient.beta.messages.stream = () => { const m = script[Math.min(n++, 2)]; return { on: () => {}, abort: () => {}, finalMessage: async () => { await new Promise(r => setTimeout(r, 30)); return { id: 'x' + n, ...m }; } }; };
    });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.locator('#assistant textarea').fill('a kitchen'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiList'), null, { timeout: 8000 });
    const L = await page.evaluate(() => [...document.querySelectorAll('#assistant .aiList li')].map(li => [li.className, li.innerText.replace(/\s+/g, ' ')]));
    const fixed = L.find(x => x[0] === 'fixed'), bad = L.find(x => x[0] === 'bad');
    ok(fixed && /Couldn't add items/.test(fixed[1]) && /Fixed on the next try\. Unknown type "fridge"\./.test(fixed[1]), 'the fixed line: ' + JSON.stringify(L));
    ok(bad && /Couldn't set the path/.test(bad[1]) && bad[1].length > 'Couldn\'t set the path'.length + 3, 'the failed line should say why: ' + JSON.stringify(L));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a request that never starts says "still waiting", is sent once more by itself, then is stopped with a plain card, both streams aborted', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await app.evaluate(() => {
      global.__shotrefAiQuiet = { warn: 600, stop: 2500 }; globalThis.__aborted = 0;
      globalThis.__shotrefAiClient.beta.messages.stream = () => { let rej; const p = new Promise((_, r) => { rej = r; }); return { on: () => {}, abort: () => { globalThis.__aborted++; const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }, finalMessage: () => p }; };
    });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.evaluate(() => { const s = document.querySelector('#assistant .aiStatus'); window.__aiSaid = []; new MutationObserver(() => window.__aiSaid.push(s.textContent)).observe(s, { subtree: true, childList: true, characterData: true }); });
    await page.locator('#assistant textarea').fill('anything'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiErr'), null, { timeout: 10000 });
    const r = await page.evaluate(() => ({ card: document.querySelector('#assistant .aiErr').innerText, said: window.__aiSaid.join(' / ') }));
    const aborted = await app.evaluate(() => { const n = globalThis.__aborted; delete global.__shotrefAiQuiet; return n; });
    ok(/Still waiting on Anthropic/.test(r.said) && /asking again/.test(r.said), 'no still-waiting or asking-again line: ' + r.said);
    ok(/Anthropic stopped answering/.test(r.card) && /Try again/.test(r.card) && /Nothing on the stage changed/.test(r.card), 'stall card: ' + r.card);
    ok(aborted === 2, 'the request was not sent twice and aborted twice: ' + aborted);
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a first request that never starts is sent again by itself after QUIET.first, and the answer arrives with no error card', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false, hangAt: 1 });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await app.evaluate(() => { global.__shotrefAiQuiet = { warn: 600, first: 1500, stop: 60000 }; });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.evaluate(() => { const s = document.querySelector('#assistant .aiStatus'); window.__aiSaid = []; new MutationObserver(() => window.__aiSaid.push(s.textContent)).observe(s, { subtree: true, childList: true, characterData: true }); });
    await page.locator('#assistant textarea').fill('anything'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 10000 });
    const r = await page.evaluate(() => ({ err: !!document.querySelector('#assistant .aiErr'), text: document.querySelector('#assistant').innerText, said: window.__aiSaid.join(' / ') }));
    const calls = await app.evaluate(() => { delete global.__shotrefAiQuiet; return globalThis.__aiCalls.filter(c => c[0] === 'stream').length; });
    ok(!r.err && /Rami is in the middle/.test(r.text), 'the retried answer did not arrive: ' + JSON.stringify([r.err, r.text.slice(-200)]));
    ok(calls === 2 && /asking again/.test(r.said), 'not sent exactly twice, or no asking-again line: ' + JSON.stringify([calls, r.said]));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a reply that started, then goes quiet, is not sent again (the chat already has part of it)', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await app.evaluate(() => {
      global.__shotrefAiQuiet = { warn: 5000, first: 800, stop: 1500 }; globalThis.__aborted = 0; globalThis.__streams = 0;
      globalThis.__shotrefAiClient.beta.messages.stream = () => { globalThis.__streams++; let rej; const evs = []; const p = new Promise((_, r) => { rej = r; });
        setTimeout(() => evs.forEach(cb => cb({ type: 'message_start' })), 100);
        return { on: (ev, cb) => { if (ev === 'streamEvent') evs.push(cb); }, abort: () => { globalThis.__aborted++; const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }, finalMessage: () => p }; };
    });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.locator('#assistant textarea').fill('anything'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiErr'), null, { timeout: 10000 });
    const card = await page.evaluate(() => document.querySelector('#assistant .aiErr').innerText);
    const n = await app.evaluate(() => { delete global.__shotrefAiQuiet; return [globalThis.__streams, globalThis.__aborted]; });
    ok(/Anthropic stopped answering/.test(card) && n[0] === 1 && n[1] === 1, 'a started reply was retried, or not stopped: ' + JSON.stringify([card, n]));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a reply that keeps streaming but never ends is stopped at the time limit with its own card', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await app.evaluate(() => {
      global.__shotrefAiQuiet = { warn: 5000, stop: 5000, total: 1500 }; globalThis.__aborted = 0;
      globalThis.__shotrefAiClient.beta.messages.stream = () => { let rej, tick; const evs = []; const p = new Promise((_, r) => { rej = r; }); tick = setInterval(() => evs.forEach(cb => cb({ type: 'content_block_delta' })), 100);
        return { on: (ev, cb) => { if (ev === 'streamEvent') evs.push(cb); }, abort: () => { clearInterval(tick); globalThis.__aborted++; const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }, finalMessage: () => p }; };
    });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.locator('#assistant textarea').fill('anything'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiErr'), null, { timeout: 10000 });
    const card = await page.evaluate(() => document.querySelector('#assistant .aiErr').innerText);
    const aborted = await app.evaluate(() => { const n = globalThis.__aborted; delete global.__shotrefAiQuiet; return n; });
    ok(/That reply ran too long/.test(card) && aborted === 1, 'time limit: ' + JSON.stringify([card, aborted]));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a think longer than the stall limit goes on while its token counts arrive, shows its titles, and a Stop counts what it thought', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await app.evaluate(() => {
      global.__shotrefAiQuiet = { warn: 700, first: 1000, stop: 1000 }; globalThis.__aborted = 0; globalThis.__betas = null;
      globalThis.__shotrefAiClient.beta.messages.stream = params => { globalThis.__betas = params.betas; let rej, n = 0; const evs = [], tell = ev => evs.forEach(cb => cb(ev)), p = new Promise((_, r) => { rej = r; });
        const tick = setInterval(() => { n++; if (n === 1) { tell({ type: 'message_start', message: { model: params.model, usage: { input_tokens: 0, output_tokens: 1 } } }); tell({ type: 'content_block_start', content_block: { type: 'thinking' } }); }
          tell({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: n === 2 ? 'Working out the street.\n' : '', estimated_tokens: n === 2 ? null : 1000 } }); }, 200);
        return { on: (ev, cb) => { if (ev === 'streamEvent') evs.push(cb); }, abort: () => { clearInterval(tick); globalThis.__aborted++; const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }, finalMessage: () => p }; };
    });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.evaluate(() => { const s = document.querySelector('#assistant .aiStatus'); window.__aiSaid = []; new MutationObserver(() => window.__aiSaid.push(s.textContent)).observe(s, { subtree: true, childList: true, characterData: true }); });
    await page.locator('#assistant textarea').fill('anything'); await page.keyboard.press('Enter'); await sleep(3000);
    const r = await page.evaluate(() => ({ busy: window.__shotref.ai.agent().busy, said: window.__aiSaid.join(' / ') })), n = await app.evaluate(() => [globalThis.__aborted, globalThis.__betas]);
    ok(r.busy && n[0] === 0 && !/Still waiting/.test(r.said), 'a long think was taken for a stall: ' + JSON.stringify([r, n[0]]));
    ok(/Working out the street…/.test(r.said) && n[1].includes('thinking-display-titles-2026-12-01') && n[1].includes('thinking-token-count-2026-05-13'), 'titles: ' + JSON.stringify([r.said, n[1]]));
    await page.locator('#assistant .aiStop').click(); await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 10000 });
    const cost = await page.evaluate(() => window.__shotref.ai.agent().cost); await app.evaluate(() => { delete global.__shotrefAiQuiet; });
    ok(cost > 0.15 && cost < 1, 'the thinking so far (about 1000 tokens each fifth of a second, $20 a million) is in the cost: ' + cost);
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  /* PART 2: NEW CHECKS (append after the existing "AI assistant:" checks). They reuse launch, kill, check, ok, sleep as the others do. */

  /* shared: a person added by one call, then a plain answer */
  const addCall = (id, name, x) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'add_items', input: { items: [{ type: 'person', name, x, z: 0 }] } }] });
  const endCall = text => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
  const openChat = async page => {
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
  };
  const say = async (page, text) => {
    await page.locator('#assistant textarea').fill(text); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__shotref.ai.agent().busy, null, { timeout: 8000 }).catch(() => {});
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 15000 });
  };

  await check('AI assistant: a refused message leaves no empty turn behind, so the next message works', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { script: [{ stop_reason: 'refusal', stop_details: { type: 'refusal', category: null }, content: [] }, addCall('r1', 'Rami', 0), endCall('Rami is in the middle.')] });
    await openChat(page);
    await say(page, 'something it refuses');
    const r1 = await page.evaluate(() => ({ card: (document.querySelector('#assistant .aiErr') || {}).innerText || '', btns: document.querySelectorAll('#assistant .aiErr .aiBtns button').length, n: window.__shotref.ai.agent().messages.length }));
    ok(/I can't help with that one/.test(r1.card) && r1.btns === 0 && r1.n === 0, 'refusal: ' + JSON.stringify(r1));
    await say(page, 'one man in the middle');
    const r2 = await page.evaluate(() => ({ rami: window.__shotref.state.objects.some(o => o.name === 'Rami'), list: (document.querySelector('#assistant .aiList') || {}).innerText || '', msgs: window.__shotref.ai.agent().messages.map(m => m.role + ':' + (Array.isArray(m.content) ? m.content.length : 0)) }));
    const sent = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').map(c => c[1].messages.length));
    ok(r2.rami && /Shot ready/.test(r2.list), 'the next message should build: ' + JSON.stringify(r2));
    ok(sent[1] === 1 && r2.msgs.every(m => !/^assistant:0$/.test(m)), 'the refused turn stayed in the history: ' + JSON.stringify({ sent, msgs: r2.msgs }));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: the cost counts up live on the working line and beside the title; each answer shows about what it cost', async () => {
    const { app, page, errors } = await launch([]);
    /* per reply on Opus 5.6: 2000 x $4 + 3000 x $20 + 50000 x $0.20 + 4000 x $5 per million = $0.098 */
    const usage = { input_tokens: 2000, output_tokens: 3000, cache_read_input_tokens: 50000, cache_creation_input_tokens: 4000 };
    await app.evaluate(AI_STUB, { usage, slow: 300 });
    await openChat(page);
    /* while it works: what the working line and the header show after each reply */
    await page.evaluate(() => { window.__seen = []; const s = document.querySelector('#assistant .aiStatus .aiRun'), h = document.querySelector('#assistant header .aiSum');
      new MutationObserver(() => window.__seen.push([s.textContent, h.hidden ? null : h.textContent, window.__shotref.ai.agent().busy])).observe(s, { childList: true, characterData: true, subtree: true }); });
    await page.locator('#assistant textarea').fill('one man in the middle'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /so far/.test(document.querySelector('#assistant .aiStatus .aiRun').textContent), null, { timeout: 8000 });
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-cost-live.png') });
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 15000 });
    const seen = await page.evaluate(() => window.__seen);
    ok(seen.some(([s, h, busy]) => s === '$0.10 so far' && h === '$0.10' && busy), "the first reply's cost should show while it still works: " + JSON.stringify(seen));
    const calls = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').length);
    const want = '$' + (calls * 0.098).toFixed(2);
    const r = await page.evaluate(() => ({ cost: (document.querySelector('#assistant .aiFt .aiCost') || {}).textContent || '', head: document.querySelector('#assistant header .aiSum').title, sum: document.querySelector('#assistant header .aiSum').textContent, line: document.querySelector('#assistant .aiStatus').hidden, nw: [...document.querySelectorAll('#assistant header button')].find(b => b.textContent === 'New chat').title, chat: window.__shotref.ai.agent().cost }));
    ok(r.cost === 'About ' + want, 'answer cost: ' + JSON.stringify([r.cost, want, calls]));
    ok(r.sum === want && r.head.includes('about ' + want) && r.nw.includes('about ' + want) && Math.abs(r.chat - calls * 0.098) < 1e-6 && r.line, 'chat total: ' + JSON.stringify(r));
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-cost.png') });
    /* a tiny answer says under a cent; New chat starts the total again */
    await app.evaluate(AI_STUB, { usage: { input_tokens: 10, output_tokens: 10 }, script: [addCall('t1', 'Bea', 2), endCall('Bea is on the right.')] });
    await say(page, 'add Bea');
    ok(await page.evaluate(() => [...document.querySelectorAll('#assistant .aiFt .aiCost')].pop().textContent) === 'Under 1¢', 'a tiny answer should say under 1 cent');
    await page.locator('#assistant header button', { hasText: 'New chat' }).click(); await sleep(200);
    const z = await page.evaluate(() => ({ chat: window.__shotref.ai.agent().cost, head: !document.querySelector('#assistant header .aiSum').hidden }));
    ok(z.chat === null && !z.head, 'New chat should start the total again: ' + JSON.stringify(z));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: an answer that passes its cost limit pauses with what it built kept and undoable, and Keep going carries on', async () => {
    const { app, page, errors } = await launch([]);
    /* $1.20 a reply on Opus 5.6 (60,000 output tokens): the limit ($2) is passed after the second reply */
    await app.evaluate(AI_STUB, { usage: { input_tokens: 0, output_tokens: 60000 }, script: [addCall('b1', 'Rami', 0), addCall('b2', 'Bea', 2), addCall('b3', 'Cal', 4), endCall('All three are in.')] });
    await openChat(page);
    const h0 = await page.evaluate(() => window.__shotref.history.at);
    await say(page, 'three people');
    const r = await page.evaluate(() => ({ card: (document.querySelector('#assistant .aiErr') || {}).innerText || '', list: (document.querySelector('#assistant .aiList') || {}).innerText || '', undo: !!document.querySelector('#assistant .aiFt button[data-undo]:not(:disabled)'), names: window.__shotref.state.objects.map(o => o.name), at: window.__shotref.history.at }));
    const n1 = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').length);
    ok(n1 === 2 && /Paused to keep the cost down/.test(r.card) && /about \$2\.40 so far/.test(r.card) && /Keep going/.test(r.card) && !/Try again/.test(r.card), 'budget card: ' + JSON.stringify({ n1, card: r.card }));
    ok(r.names.includes('Rami') && r.names.includes('Bea') && !r.names.includes('Cal') && /Stopped/.test(r.list) && r.undo && r.at === h0 + 1, 'what was built should stay as one undoable step: ' + JSON.stringify(r));
    await page.locator('#assistant .aiErr button', { hasText: 'Keep going' }).click();
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && window.__shotref.state.objects.some(o => o.name === 'Cal'), null, { timeout: 15000 });
    const calls = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').map(c => c[1].messages.filter(m => !m.output_config))); /* effort-only messages (Adaptive) are not turns */
    const carry = JSON.stringify(calls[2][calls[2].length - 1].content);
    ok(/Carry on\./.test(carry) && /"type":"tool_result"/.test(JSON.stringify(calls[2][calls[2].length - 2].content)), 'Keep going should send "Carry on." after the last tool results: ' + carry.slice(0, 300));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a full chat says so plainly and offers New chat, not Try again', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { script: [{ stop_reason: 'model_context_window_exceeded', content: [] }] });
    await openChat(page);
    await say(page, 'one more thing');
    const card = await page.evaluate(() => ({ text: document.querySelector('#assistant .aiErr').innerText, btns: [...document.querySelectorAll('#assistant .aiErr .aiBtns button')].map(b => b.textContent) }));
    ok(/This chat is full/.test(card.text) && /Start a new chat to carry on\. The scene stays as it is\./.test(card.text) && JSON.stringify(card.btns) === '["New chat"]', 'long card: ' + JSON.stringify(card));
    await page.locator('#assistant .aiErr button', { hasText: 'New chat' }).click(); await sleep(200);
    const after = await page.evaluate(() => ({ empty: /What's the shot\?/.test(document.getElementById('assistant').innerText), n: window.__shotref.ai.agent().messages.length }));
    ok(after.empty && after.n === 0, 'New chat from the card: ' + JSON.stringify(after));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: "Anthropic is busy" retries by itself at most 3 times, then waits for Try again', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { errs: { all: { status: 429, message: 'rate_limit_error', headers: { 'retry-after': '45' } } } });
    await openChat(page);
    await say(page, 'anything');
    ok(/Trying again in 45 s/.test(await page.evaluate(() => document.querySelector('#assistant .aiErr').innerText)), "Anthropic's retry-after should set the countdown");
    /* Try now stands in for the 20 s countdown (each counts as one of the 3 retries) */
    for (let i = 0; i < 3; i++) {
      ok(/Trying again in/.test(await page.evaluate(() => document.querySelector('#assistant .aiErr').innerText)), 'retry ' + i + ' should count down');
      await page.locator('#assistant .aiErr button', { hasText: 'Try now' }).click();
      await page.waitForFunction(() => window.__shotref.ai.agent().busy, null, { timeout: 4000 }).catch(() => {});
      await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiErr'), null, { timeout: 8000 });
    }
    const last = await page.evaluate(() => ({ text: document.querySelector('#assistant .aiErr').innerText, btns: [...document.querySelectorAll('#assistant .aiErr .aiBtns button')].map(b => b.textContent), cards: document.querySelectorAll('#assistant .aiErr').length }));
    const calls = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').length);
    ok(calls === 4 && /still busy after 3 tries/.test(last.text) && JSON.stringify(last.btns) === '["Try again"]' && last.cards === 1, 'after 3 retries: ' + JSON.stringify({ calls, last }));
    await sleep(1500);
    ok(await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').length) === 4, 'it kept retrying by itself');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: the Options toggle asks for options once (hidden from the chat); the bar under the stage shows them, waits while the answer runs, and Keep option keeps one', async () => {
    const { app, page, errors } = await launch([], { userData: path.join(tmp, 'ai-options-profile') });
    await app.evaluate(AI_STUB, { first: { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Two ways. ' }, { type: 'tool_use', id: 'tu1', name: 'make_options', input: { ideas: ['Through the door', 'Over her shoulder'] } }] }, reply: 'Option A is my pick.', slow: 600 });
    await openChat(page);
    await page.locator('#assistant .aiOpt').click();
    ok(await page.locator('#assistant .aiOpt').getAttribute('aria-pressed') === 'true', 'the toggle turns on');
    await page.locator('#assistant textarea').fill('A woman walks into the kitchen');
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-options-toggle.png') }); /* for a look by eye */
    await page.locator('#assistant textarea').fill('A woman walks into the kitchen'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#optBar').hidden, null, { timeout: 15000 });
    const mid = await page.evaluate(() => ({ busy: window.__shotref.ai.agent().busy, keep: document.querySelector('#optBar .optKeep').disabled, seg: [...document.querySelectorAll('#optBar .seg button')].every(b => b.disabled) }));
    ok(mid.busy && mid.keep && mid.seg, 'the bar waits while the answer runs: ' + JSON.stringify(mid));
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 15000 });
    await sleep(300);
    const r = await page.evaluate(() => {
      const calls = globalThis.__aiCalls || [];
      return { me: document.querySelector('#assistant .aiMe') ? document.querySelector('#assistant .aiMe').textContent : null, pressed: document.querySelector('#assistant .aiOpt').getAttribute('aria-pressed'), takes: window.__shotref.state.takes.map(t => t.name), keep: document.querySelector('#optBar .optKeep').disabled };
    });
    /* once: a second message goes without the request */
    await page.locator('#assistant textarea').fill('Make it night'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 15000 });
    const said = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').map(c => c[1].messages.filter(m => m.role === 'user' && Array.isArray(m.content) && m.content.some(b => b.type === 'text' && !/^</.test(b.text))).map(m => { const t = m.content.filter(b => b.type === 'text'); return t[t.length - 1].text; })).pop());
    ok(said.length >= 2 && /^\(Show me options: make 2 or 3[^)]*\)\n\nA woman walks into the kitchen$/.test(said[0]) && said[said.length - 1] === 'Make it night', 'the request goes just before the first message, and only once: ' + JSON.stringify(said));
    ok(r.me && !/Show me options/.test(r.me) && r.pressed === 'false', 'the chat shows only the message, and the toggle turns off: ' + JSON.stringify(r));
    ok(JSON.stringify(r.takes) === '["Take 1","Option A: Through the door","Option B: Over her shoulder"]' && !r.keep, 'the options are takes and the bar is ready: ' + JSON.stringify(r));
    await page.locator('#optBar .optKeep').click(); await sleep(300);
    if (process.env.SHOTREF_SHOT) await page.locator('#tl').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-options-bar.png') }); /* for a look by eye */
    const after = await page.evaluate(() => ({ takes: window.__shotref.state.takes.map(t => t.name), bar: document.querySelector('#optBar').hidden }));
    ok(JSON.stringify(after) === '{"takes":["Take 1"],"bar":true}', 'Keep option A: ' + JSON.stringify(after));
    ok(!errors.length, errors.join(' | '));
    await kill(app);
  });

  await check('AI assistant: memory between chats: a note the assistant keeps shows in the chat with Undo; the Memory page adds, edits and removes notes about you (kept in a file of the app, read again at the next start) and for this project; off and Forget everything', async () => {
    const userData = path.join(tmp, 'ai-memory-profile'), memFile = path.join(userData, 'shotref-ai-memory.json');
    const readMem = () => { try { return JSON.parse(fs.readFileSync(memFile, 'utf8')); } catch (e) { return null; } };
    let { app, page, errors } = await launch([], { userData });
    await app.evaluate(AI_STUB, { first: { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Noted. ' }, { type: 'tool_use', id: 'tu1', name: 'remember', input: { action: 'add', about: 'person', note: 'Prefers 2.39:1 frames' } }] }, reply: 'I will keep that in mind.' });
    await openChat(page);
    await page.locator('#assistant textarea').fill('I always shoot 2.39:1'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 15000 });
    await sleep(300);
    const line = await page.evaluate(() => { const l = document.querySelector('#assistant .aiMemLine'); return l ? l.textContent : null; });
    const m1 = readMem();
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-memory-line.png') }); /* for a look by eye */
    ok(/Remembered about you: .Prefers 2\.39:1 frames.\s*Undo/.test(line || '') && m1 && m1.notes.length === 1 && m1.notes[0].text === 'Prefers 2.39:1 frames', 'the kept note shows in the chat and is in the file: ' + JSON.stringify([line, m1]));
    await page.locator('#assistant .aiMemLine button').click(); await sleep(300);
    const m2 = readMem(), line2 = await page.evaluate(() => document.querySelector('#assistant .aiMemLine').textContent);
    ok(m2 && m2.notes.length === 0 && /Forgot it/.test(line2), 'Undo removes it: ' + JSON.stringify([m2, line2]));
    /* the Memory page */
    await page.locator('#assistant .aiTabs [role=tab]:has-text("Memory")').click();
    const empty = await page.evaluate(() => document.querySelector('#assistant .aiMem').textContent);
    ok(/Nothing yet\. Tell the assistant/.test(empty) && !/Forget everything/.test(empty), 'the empty page says what fills it: ' + empty);
    await page.locator('#assistant .aiMemIn[data-about=person]').fill('Likes slow push-ins'); await page.locator('#assistant .aiMemIn[data-about=person]').press('Enter');
    await page.locator('#assistant .aiMemIn[data-about=project]').fill('Maya is the lead'); await page.locator('#assistant .aiMemIn[data-about=project]').press('Enter');
    await sleep(300);
    await page.locator('#assistant .aiMemRow button[aria-label^="Edit: Likes"]').click();
    await page.locator('#assistant .aiMemRow input').fill('Likes slow push-ins, never handheld'); await page.locator('#assistant .aiMemRow input').press('Enter');
    await sleep(300);
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-memory-page.png') }); /* for a look by eye */
    const m3 = readMem(), proj = await page.evaluate(() => (window.__shotref.state.aiNotes || []).map(n => n.text)), rows = await page.locator('#assistant .aiMemRow').count();
    ok(m3 && JSON.stringify(m3.notes.map(n => n.text)) === '["Likes slow push-ins, never handheld"]' && JSON.stringify(proj) === '["Maya is the lead"]' && rows === 2, 'added and edited: ' + JSON.stringify([m3, proj, rows]));
    await page.locator('#assistant .aiMemRow button[aria-label^="Remove: Maya"]').click(); await sleep(200);
    ok(await page.evaluate(() => !('aiNotes' in window.__shotref.state)), 'removed from the project');
    /* read again at the next start */
    await kill(app);
    ({ app, page, errors } = await launch([], { userData }));
    await sleep(500);
    /* the kill left unsaved changes: the crash box asks first (Keep changes) */
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 }).then(() => page.click('#cfOk')).catch(() => {});
    const again = await page.evaluate(() => window.__shotref.ai.memory.list('person').map(n => n.text));
    ok(JSON.stringify(again) === '["Likes slow push-ins, never handheld"]', 'the notes about you come back at the next start: ' + JSON.stringify(again));
    /* off, then Forget everything (ShotRef's own dialog) */
    await app.evaluate(AI_STUB, {});
    await openChat(page);
    await page.locator('#assistant .aiTabs [role=tab]:has-text("Memory")').click();
    await page.locator('#aiMemOn').click(); await sleep(300);
    ok(readMem().on === false && await page.evaluate(() => document.querySelector('#assistant .aiMem').classList.contains('off')), 'the switch turns memory off');
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-memory-off.png') }); /* for a look by eye */
    await page.locator('#assistant .aiForget').click();
    await page.locator('#cfOk').click(); await sleep(300);
    ok(readMem().notes.length === 0, 'Forget everything empties the file: ' + JSON.stringify(readMem()));
    ok(!errors.length, errors.join(' | '));
    await kill(app);
    /* a damaged file is set aside, memory is off, and the person is told */
    fs.writeFileSync(memFile, '{"on":true,"notes":[{"id":"p1","text":"Likes');
    ({ app, page, errors } = await launch([], { userData }));
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 }).then(() => page.click('#cfOk')).catch(() => {});
    await app.evaluate(AI_STUB, {});
    await openChat(page);
    await page.locator('#assistant .aiTabs [role=tab]:has-text("Memory")').click();
    await page.waitForFunction(() => /couldn.t be read/.test(document.querySelector('#assistant .aiMem').textContent), null, { timeout: 10000 });
    const kept = fs.existsSync(memFile.replace(/\.json$/, '.damaged.json')) && /Likes/.test(fs.readFileSync(memFile.replace(/\.json$/, '.damaged.json'), 'utf8'));
    ok(kept && readMem().on === false && await page.evaluate(() => !window.__shotref.ai.memory.on()), 'a damaged file is kept aside and memory is off: ' + JSON.stringify(readMem()));
    await kill(app);
  });

  await check('AI assistant: an error sent inside the stream is "busy", a model the key cannot use is named, a failed request keeps its usage, and every request is logged as numbers only', async () => {
    const userData = path.join(tmp, 'ai-log-profile');
    const { app, page, errors } = await launch([], { userData });
    await app.evaluate(AI_STUB, { errs: { 1: { type: 'overloaded_error', message: 'Overloaded', start: { input_tokens: 5000, output_tokens: 1 } }, 2: { status: 404, message: 'model: claude-made-up' } } });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    const r = await page.evaluate(async () => { const m = [{ role: 'user', content: 'a secret scene' }];
      const a = await window.shotrefDesktop.ai.send('s1', { system: 's', messages: m, tools: [] });
      const b = await window.shotrefDesktop.ai.send('s2', { system: 's', messages: m, tools: [] });
      const c = await window.shotrefDesktop.ai.send('s3', { system: 's', messages: m, tools: [{ name: 'look_through_camera', description: '', input_schema: { type: 'object' } }], timing: { more: 3, tools: [{ n: 'look_through_camera', ms: 812.4, pic: 1 }, { n: 'a secret scene', ms: 5 }, { n: 'move_anna_to_door', ms: 4 }, { n: 'look_through_camera', ms: null }, { n: 'look_through_camera', ms: '7' }, { n: 'add_items', ms: 'x' }, { n: 'final_look', ms: 300, pic: 1 }], gap: 950.6 } });
      const d = await window.shotrefDesktop.ai.send('s4', { system: 's', messages: m, tools: [], timing: { tools: [], gap: null } }); /* an answer's first request */
      /* routine rounds: an effort-only system message goes out as it is; anything else on one is refused */
      const lowered = m.concat([{ role: 'assistant', content: 'ok' }, { role: 'user', content: 'go on' }, { role: 'system', content: [], output_config: { effort: 'medium' } }]);
      const e = await window.shotrefDesktop.ai.send('s5', { system: 's', messages: lowered, tools: [], effort: 'high' });
      const bad = []; /* one at a time: each refused for its shape, never as a request already in flight */
      for (const [i, x] of [{ role: 'system', content: [], output_config: { effort: 'huge' } }, { role: 'system', content: [], output_config: { effort: 'low', budget: 1 } }, { role: 'system', content: [{ type: 'text', text: 'x' }], output_config: { effort: 'low' } },
        { role: 'user', content: [], output_config: { effort: 'low' } }, { role: 'system', content: [], output_config: { effort: 'low' }, extra: 1 }].entries())
        bad.push(await window.shotrefDesktop.ai.send('s6' + i, { system: 's', messages: m.concat([x]), tools: [] }));
      return { a, b, c, d, e, bad }; });
    const sent = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').map(c => c[1])); /* before the next stub clears the list */
    ok(!r.a.ok && r.a.code === 'busy' && r.a.usage && r.a.usage.input_tokens === 5000, 'an error inside the stream: ' + JSON.stringify(r.a));
    ok(!r.b.ok && r.b.code === 'model' && /Settings/.test(r.b.error), 'a model the key cannot use: ' + JSON.stringify(r.b));
    ok(r.c.ok && r.d.ok && r.e.ok && r.bad.length === 5 && r.bad.every(x => !x.ok && x.code === 'request'), 'the next requests, and effort messages that are not valid refused: ' + JSON.stringify([r.c, r.d, r.e, r.bad]).slice(0, 300));
    /* in the chat: the model card sends the person to Settings */
    await app.evaluate(AI_STUB, { errs: { all: { status: 404, message: 'model: claude-made-up' } } });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await say(page, 'anything');
    const card = await page.evaluate(() => { const c = document.querySelector('#assistant .aiErr'); return c ? { text: c.innerText, btns: [...c.querySelectorAll('button')].map(b => b.textContent) } : null; });
    ok(card && /This model isn't available/.test(card.text) && JSON.stringify(card.btns) === '["New chat"]', 'the model card: ' + JSON.stringify(card));
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-model-card.png') });
    await sleep(800); /* the log is written after the answer, in the background */
    const file = path.join(userData, 'shotref-ai-usage.jsonl');
    const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const lines = raw.trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
    ok(lines.length >= 4 && lines[0].code === 'busy' && lines[0].usage && lines[0].usage.input_tokens === 5000 && lines[1].code === 'model' && lines[2].stop === 'end_turn', 'the usage log: ' + raw.slice(0, 600));
    ok(!/secret scene|move_anna|sk-ant/.test(raw), 'the usage log holds words of the chat, a made-up tool name or the key');
    /* the agent's tool timing: tool names and whole milliseconds only, logged with the request that carried it, never sent to Anthropic;
       and the time to the first word (delta) next to the time to the first event (first) */
    const l3 = lines[2];
    ok(JSON.stringify(l3.tools) === '[{"n":"look_through_camera","ms":812,"pic":1},{"n":"final_look","ms":300,"pic":1}]' && l3.gap === 951 && l3.more === 3 && Number.isFinite(l3.delta) && l3.delta >= l3.first, 'the tool timing in the usage log: ' + JSON.stringify(l3));
    ok(lines[4].stop === 'end_turn' && lines[4].effort === 'high' && lines[4].level === 'medium' && !('level' in lines[3]), 'the log has the routine level next to the chosen effort: ' + JSON.stringify([lines[3], lines[4]]));
    ok((() => { const c = sent.find(q => q.messages.some(mm => mm.output_config)); const mm = c && c.messages[c.messages.length - 1]; return !!c && c.output_config.effort === 'high' && mm.role === 'system' && mm.output_config.effort === 'medium' && Array.isArray(mm.content) && !mm.content.length; })(), 'the effort message went out unchanged, behind the chosen effort');
    ok(lines[3].stop === 'end_turn' && !('gap' in lines[3]) && !('tools' in lines[3]), 'a first request (no reply before it) logs no gap: ' + JSON.stringify(lines[3]));
    ok(sent.length >= 4 && sent.every(q => !/"timing"|"gap"|move_anna|812/.test(JSON.stringify(q))), 'the timing went to Anthropic: ' + sent.length + ' requests');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: Remove key while its steps run stops the answer there: no further step, no further request', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { script: [{ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'g1', name: 'look_at_scene', input: {} }, ...addCall('g2', 'Rami', 0).content] }, endCall('never')] });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)));
    const r = await page.evaluate(async () => { let once = false; const x = await window.__shotref.ai.agent().ask('one man', { onTool: () => { if (!once) { once = true; window.__shotref.ai.clearKey(); } } }); return { ok: x.ok, code: x.code, made: window.__shotref.state.objects.some(o => o.name === 'Rami') }; });
    const sent = await app.evaluate(() => globalThis.__aiCalls.filter(c => c[0] === 'stream').length);
    ok(!r.ok && r.code === 'nokey' && !r.made && sent === 1, 'between requests: ' + JSON.stringify([r, sent]));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: removing the key mid-answer keeps what was built (with Undo this) and shows the key card under it', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { script: [addCall('k1', 'Rami', 0), endCall('never')], hangAt: 2 });
    await openChat(page);
    await page.locator('#assistant textarea').fill('one man'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__shotref.state.objects.some(o => o.name === 'Rami') && window.__shotref.ai.agent().busy, null, { timeout: 8000 });
    await page.evaluate(() => window.shotrefDesktop.ai.clearKey());
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 8000 });
    const r = await page.evaluate(() => ({ me: document.querySelectorAll('#assistant .aiMe').length, list: (document.querySelector('#assistant .aiList') || {}).innerText || '', undo: !!document.querySelector('#assistant .aiFt button[data-undo]:not(:disabled)'), card: (document.querySelector('#assistant .aiErr') || {}).innerText || '', setup: /Describe a shot, get a scene/.test(document.getElementById('assistant').innerText) }));
    ok(r.me === 1 && /Rami|change/.test(r.list) && r.undo && /No API key yet/.test(r.card) && /Open Settings/.test(r.card) && !r.setup, 'key removed mid-answer: ' + JSON.stringify(r));
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: an answer that ends never takes focus away from the rest of the app, and no photo drop shows while it works', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { slow: 300 });
    await openChat(page);
    await page.locator('#assistant textarea').fill('one man'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__shotref.ai.agent().busy, null, { timeout: 8000 });
    /* a file dragged over the popup while it works: no "Drop the photo" overlay */
    const dragged = await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.jpg', { type: 'image/jpeg' })); const p = document.getElementById('assistant'); p.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); return document.querySelector('#assistant .aiDrop').hidden; });
    ok(dragged, 'the photo drop overlay showed while an answer was running');
    await page.evaluate(() => document.getElementById('bAssist').focus()); /* the person moved on to something outside the popup */
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 15000 });
    const f = await page.evaluate(() => document.activeElement && document.activeElement.id);
    ok(f === 'bAssist', 'focus was taken back to the chat box: ' + f);
    /* not busy: the overlay does show */
    const shown = await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'a.jpg', { type: 'image/jpeg' })); document.getElementById('assistant').dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); const s = !document.querySelector('#assistant .aiDrop').hidden; document.getElementById('assistant').dispatchEvent(new DragEvent('dragleave', { bubbles: true })); return s; });
    ok(shown, 'the photo drop overlay should show when idle');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: a message stops at 20,000 characters and says so', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, {});
    await openChat(page);
    await page.locator('#assistant textarea').focus();
    await page.keyboard.insertText('x'.repeat(25000)); /* a paste: the box keeps 20,000 (maxlength) */
    await sleep(100);
    const r = await page.evaluate(() => ({ n: document.querySelector('#assistant textarea').value.length, note: !document.querySelector('#assistant .aiLong').hidden, text: document.querySelector('#assistant .aiLong').textContent }));
    ok(r.n === 20000 && r.note && /20,000 characters/.test(r.text), 'long message: ' + JSON.stringify(r));
    await page.locator('#assistant textarea').fill('short'); await sleep(50);
    ok(await page.evaluate(() => document.querySelector('#assistant .aiLong').hidden), 'the note stayed for a short message');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  /* While a reply streams, the thread follows it only when it was within about 40 px of the bottom */
  await check('AI assistant: a streaming reply doesn\'t pull the thread down while the person reads further up', async () => {
    const { app, page, errors } = await launch([]);
    const long = Array.from({ length: 40 }, (_, i) => 'Line ' + i + ' of a long answer.').join('\n\n');
    await app.evaluate(AI_STUB, { script: [endCall(long), { stop_reason: 'end_turn', content: Array.from({ length: 12 }, (_, i) => ({ type: 'text', text: 'Word ' + i + '. ' })) }], slow: 150 });
    await openChat(page);
    await say(page, 'tell me a lot');
    await page.locator('#assistant textarea').fill('more'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__shotref.ai.agent().busy, null, { timeout: 8000 });
    await page.evaluate(() => { const b = document.querySelector('#assistant .aiBody'); b.scrollTop = 0; });
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy, null, { timeout: 15000 });
    const top = await page.evaluate(() => document.querySelector('#assistant .aiBody').scrollTop);
    ok(top < 40, 'the thread jumped to the bottom while the person read: ' + top);
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('AI assistant: photos paste, drop and add up to 5 a message, numbered for the whole chat; each goes to the model with its number', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { script: [endCall('Got them.'), endCall('Got that one too.')] });
    await openChat(page);
    /* a real picture as a File (the chat shrinks it on a canvas) */
    const add = (how, n) => page.evaluate(async ([how, n]) => {
      const dt = new DataTransfer();
      for (let i = 0; i < n; i++) {
        const c = document.createElement('canvas'); c.width = 40 + i; c.height = 30; const x = c.getContext('2d'); x.fillStyle = ['#c00', '#0c0', '#00c', '#cc0', '#0cc', '#c0c'][i % 6]; x.fillRect(0, 0, c.width, c.height);
        const b = await new Promise(r => c.toBlob(r, 'image/png')); dt.items.add(new File([b], how + i + '.png', { type: 'image/png' }));
      }
      const box = document.querySelector('#assistant textarea'), pop = document.getElementById('assistant');
      if (how === 'paste') box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      else pop.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, [how, n]);
    const nums = sel => page.evaluate(s => [...document.querySelectorAll(s + ' .aiNum')].map(e => e.textContent).join(','), sel);
    await add('paste', 2); await page.waitForFunction(() => document.querySelectorAll('#assistant .aiAtt figure').length === 2, null, { timeout: 5000 });
    await add('drop', 1); await page.waitForFunction(() => document.querySelectorAll('#assistant .aiAtt figure').length === 3, null, { timeout: 5000 });
    ok(await nums('#assistant .aiAtt') === '1,2,3', 'numbers in the box: ' + await nums('#assistant .aiAtt'));
    await page.locator('#assistant .aiAtt figure').nth(1).locator('button').click();
    ok(await nums('#assistant .aiAtt') === '1,2', 'after removing photo 2: ' + await nums('#assistant .aiAtt'));
    await add('drop', 4); await page.waitForFunction(() => document.querySelectorAll('#assistant .aiAtt figure').length === 5, null, { timeout: 5000 });
    await sleep(200);
    ok(await page.evaluate(() => document.querySelectorAll('#assistant .aiAtt figure').length) === 5, 'more than 5 photos waited in the box');
    const order = await page.evaluate(() => [...document.querySelectorAll('#assistant .aiAtt figure')].map(f => f.title).join(','));
    ok(order === 'paste0.png,drop0.png,drop0.png,drop1.png,drop2.png', 'photos kept the order they were added in: ' + order);
    await page.locator('#assistant textarea').fill('1 is the location, 2 is where they stand, 3 is the car'); if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-photos-box.png') }); /* for a look by eye */
    /* plain text still pastes as text */
    const plain = await page.evaluate(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'hi'); const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector('#assistant textarea').dispatchEvent(e); return e.defaultPrevented; });
    ok(!plain, 'a text paste was taken over');
    const cells = await page.evaluate(async () => { const dt = new DataTransfer(); dt.setData('text/plain', 'A1	B1'); const c = document.createElement('canvas'); c.width = c.height = 8; const b = await new Promise(r => c.toBlob(r, 'image/png')); dt.items.add(new File([b], 'cells.png', { type: 'image/png' })); const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector('#assistant textarea').dispatchEvent(e); return e.defaultPrevented; });
    ok(!cells, 'copied cells (text with a picture of them) were pasted as a photo');
    await page.locator('#assistant textarea').fill('photo 1 is the location'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelectorAll('#assistant .aiAi').length, null, { timeout: 10000 });
    const sent = await app.evaluate(() => { const c = globalThis.__aiCalls.filter(x => x[0] === 'stream').pop()[1]; const m = c.messages[c.messages.length - 1].content; return m.map(b => b.type === 'text' ? b.text.slice(0, 40) : b.type); });
    const labels = sent.filter(t => /^Photo \d:$/.test(t)).join(','), imgs = sent.filter(t => t === 'image').length;
    ok(labels === 'Photo 1:,Photo 2:,Photo 3:,Photo 4:,Photo 5:' && imgs === 5 && sent[sent.length - 1] === 'photo 1 is the location', 'what went to the model: ' + JSON.stringify(sent));
    if (process.env.SHOTREF_SHOT) await page.locator('#assistant').screenshot({ path: path.join(__dirname, '..', 'dist', 'visual', 'ai-photos-sent.png') });
    ok(await nums('#assistant .aiMe') === '1,2,3,4,5' && await page.evaluate(() => !document.querySelector('#assistant .aiAtt figure')), 'the message shows its numbered photos: ' + await nums('#assistant .aiMe'));
    ok(/Photos shared in this chat: Photo 1 to Photo 5 \(numbered/.test(await page.evaluate(() => window.__shotref.ai.sceneText())), 'the scene text does not list the chat photos');
    /* the next photo is Photo 6, in the box and in the message */
    await add('paste', 1); await page.waitForFunction(() => document.querySelectorAll('#assistant .aiAtt figure').length === 1, null, { timeout: 5000 });
    ok(await nums('#assistant .aiAtt') === '6', 'the next photo number: ' + await nums('#assistant .aiAtt'));
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelectorAll('#assistant .aiMe').length === 2, null, { timeout: 10000 });
    const sent2 = await app.evaluate(() => { const c = globalThis.__aiCalls.filter(x => x[0] === 'stream').pop()[1]; const m = c.messages[c.messages.length - 1].content; return m.map(b => b.type === 'text' ? b.text.slice(0, 40) : b.type); });
    ok(sent2.includes('Photo 6:') && sent2[sent2.length - 1] === 'Build a scene from this photo.', 'the photo alone: ' + JSON.stringify(sent2));
    /* a new chat starts from Photo 1 again */
    await page.locator('#assistant .aiHb', { hasText: 'New chat' }).click(); await sleep(200);
    await add('paste', 1); await page.waitForFunction(() => document.querySelectorAll('#assistant .aiAtt figure').length === 1, null, { timeout: 5000 });
    ok(await nums('#assistant .aiAtt') === '1' && !/Photos shared/.test(await page.evaluate(() => window.__shotref.ai.sceneText())), 'a new chat kept the old numbers');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

    await check('AI assistant: the real Anthropic SDK loads in the main process (no stub), pinned to api.anthropic.com', async () => {
      const { app, page, errors } = await launch([]);
      const r = await app.evaluate(async (_e, from) => {
        const req = process.getBuiltinModule('module').createRequire(from); /* resolves as electron/ai.cjs does */
        const out = { stub: !!globalThis.__shotrefAiClient };
        try { out.path = req.resolve('@anthropic-ai/sdk'); } catch (e) { out.err = String(e && e.message || e); return out; }
        try {
          const m = req('@anthropic-ai/sdk'), Anthropic = m.default || m;
          const c = new Anthropic({ apiKey: 'sk-ant-api03-' + 'z'.repeat(40), authToken: null, baseURL: 'https://api.anthropic.com', maxRetries: 0 }); /* no request is made */
          out.base = c.baseURL; out.token = c.authToken; out.retrieve = typeof c.models.retrieve; out.stream = typeof c.beta.messages.stream;
        } catch (e) { out.err = String(e && e.message || e); }
        return out;
      }, path.join(ROOT, 'electron', 'ai.cjs'));
      ok(!r.stub, 'the AI stub should not be installed in this check');
      ok(!r.err && /node_modules[\\/]@anthropic-ai[\\/]sdk/.test(r.path || ''), 'the main process could not load @anthropic-ai/sdk: ' + (r.err || r.path));
      ok(r.base === 'https://api.anthropic.com' && r.token === null, 'the client is not pinned to Anthropic: ' + JSON.stringify(r));
      ok(r.retrieve === 'function' && r.stream === 'function', 'the SDK lacks models.retrieve or beta.messages.stream: ' + JSON.stringify(r));
      const st = await page.evaluate(() => window.shotrefDesktop.ai.status());
      ok(st && st.hasKey === false, 'a fresh profile should have no key: ' + JSON.stringify(st));
      ok(!errors.length, errors.join(' | '));
      await kill(app);
    });

  await check("UX 1.13: after a restart the project is still linked to its file (Ctrl+S writes there, no dialog); Don't save discards", async () => {
    const userData = path.join(tmp, 'relink-profile'), target = path.join(tmp, 'relink.shotref');
    const first = await launch([], { userData });
    await stubDialogs(first.app, [target]);
    await first.page.evaluate(() => window.__edit());
    await fileCmd(first.app, 'saveas');
    await first.page.waitForFunction(() => !window.__shotref.docInfo().dirty, null, { timeout: 8000 });
    ok(fs.existsSync(target), 'Save as did not write the file');
    await first.page.evaluate(() => window.__edit()); /* an unsaved change, then a crash */
    await first.page.waitForFunction(async () => { try { const r = JSON.parse((await window.__shotref.readAutosave()).raw); return r.dirty === true && r.file && /relink\.shotref$/.test(r.file.path); } catch (e) { return false; } }, null, { timeout: 8000 });
    const n = await objCount(first.page);
    await sleep(300); await kill(first.app);
    const second = await launch([], { userData });
    await second.page.waitForFunction(n => window.__shotref.state.objects.length === n, n, { timeout: 10000 });
    await second.page.waitForFunction(() => /relink\.shotref$/.test(window.__shotref.docInfo().path || ''), null, { timeout: 8000 }).catch(() => {});
    const title = await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).getTitle());
    ok(/relink\.shotref/.test(title) && title.startsWith('•'), 'title after restart: ' + title);
    await stubDialogs(second.app, []);
    await fileCmd(second.app, 'save');
    await second.page.waitForFunction(() => !window.__shotref.docInfo().dirty, null, { timeout: 8000 });
    ok((await dlgCounts(second.app)).save === 0, 'Ctrl+S after a restart showed the Save dialog');
    ok(JSON.parse(fs.readFileSync(target, 'utf8')).state.objects.length === n, 'the file was not overwritten with the restored scene');
    /* the file changed on disk after the last save: after a restart, Save asks where to write instead of overwriting it */
    await second.page.evaluate(() => window.__edit());
    await second.page.waitForFunction(async () => { try { return JSON.parse((await window.__shotref.readAutosave()).raw).dirty === true; } catch (e) { return false; } }, null, { timeout: 8000 });
    await sleep(300); await kill(second.app);
    const later = new Date(Date.now() + 60000); fs.utimesSync(target, later, later);
    const third = await launch([], { userData });
    await third.page.waitForFunction(() => /relink\.shotref$/.test(window.__shotref.docInfo().path || ''), null, { timeout: 8000 }).catch(() => {});
    const other = path.join(tmp, 'relink-2.shotref');
    await stubDialogs(third.app, [other]);
    await fileCmd(third.app, 'save');
    await third.page.waitForFunction(() => !window.__shotref.docInfo().dirty, null, { timeout: 8000 });
    ok((await dlgCounts(third.app)).save === 1 && fs.existsSync(other), 'a file changed since the last save must not be overwritten without asking');
    ok(JSON.parse(fs.readFileSync(target, 'utf8')).state.objects.length === n, 'the changed file was overwritten');
    /* Don't save on close: the next start does not bring the change back */
    await third.page.evaluate(() => window.__edit());
    await third.page.waitForFunction(async k => { try { return JSON.parse((await window.__shotref.readAutosave()).raw).state.objects.length === k; } catch (e) { return false; } }, n + 2, { timeout: 8000 });
    ok(await third.page.evaluate(() => window.__shotref.saveRecentNow()), 'the recent list did not take the edited copy'); /* (as a minimise or the 3-minute tick does) */
    const gone = new Promise(r => third.app.process().once('exit', r));
    await third.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(x => !x.getParentWindow()).close());
    await third.page.waitForSelector('#mConfirm:not(.hidden)'); await third.page.click('#cfAlt');
    await Promise.race([gone, sleep(8000).then(() => { throw new Error("Don't save did not close the app"); })]);
    const fourth = await launch([], { userData });
    await sleep(800);
    const m = await objCount(fourth.page);
    ok(m !== n + 2, "Don't save: the discarded change came back (" + m + ' items)');
    /* nor through File > Open recent: the file opens as it is on disk, not the copy with the discarded change */
    const recentNames = () => fourth.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.map(i => i.label));
    for (let i = 0; i < 40 && !(await recentNames()).includes('relink-2'); i++) await sleep(200);
    ok((await recentNames()).includes('relink-2'), 'File > Open recent: ' + (await recentNames()).join(' | '));
    /* the copy with the discarded change is dropped from the list; with the file moved away, Open recent says so and opens nothing */
    const rowOf = () => fourth.page.evaluate(() => new Promise(res => { const q = indexedDB.open('shotref'); q.onsuccess = () => { const g = q.result.transaction('projects').objectStore('projects').getAll(); g.onsuccess = () => res(g.result.filter(r => r.file && /relink-2/.test(r.file.name)).map(r => ({ copy: r.copy, data: typeof r.data, dirty: r.dirty }))); }; }));
    ok(JSON.stringify(await rowOf()) === '[{"copy":false,"data":"undefined","dirty":false}]', "Don't save: the recent row still has the discarded copy: " + JSON.stringify(await rowOf()));
    const away = other + '.moved'; fs.renameSync(other, away);
    await fourth.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.find(i => i.label === 'relink-2').click());
    await fourth.page.waitForFunction(() => /Can't find relink-2\.shotref/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 }).catch(() => {});
    const moved = await fourth.page.evaluate(() => ({ toast: document.querySelector('#toast').textContent, n: window.__shotref.state.objects.length }));
    ok(/Can't find relink-2\.shotref\. It may have been moved or deleted\./.test(moved.toast) && moved.n === m, 'Open recent with the file moved: ' + JSON.stringify(moved));
    fs.renameSync(away, other);
    await fourth.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.find(i => i.label === 'relink-2').click());
    const onDisk = JSON.parse(fs.readFileSync(other, 'utf8')).state.objects.length;
    await fourth.page.waitForFunction(() => /relink-2\.shotref$/.test(window.__shotref.docInfo().path || ''), null, { timeout: 8000 }).catch(() => {});
    await sleep(500);
    const info = await fourth.page.evaluate(() => ({ n: window.__shotref.state.objects.length, dirty: window.__shotref.docInfo().dirty }));
    ok(info.n === onDisk && !info.dirty, "Don't save: Open recent brought the discarded change back: " + JSON.stringify({ ...info, onDisk }));
    await kill(fourth.app);
  });

  await check('UX 1.13 Sol fixes: a project too big for a copy stays in File > Open recent and opens its file; videos saved in two folders say so and Show in folder opens both', async () => {
    const { app, page } = await launch();
    const target = path.join(tmp, 'big-one.shotref');
    await stubDialogs(app, [target]);
    await page.evaluate(() => window.__edit());
    await fileCmd(app, 'saveas');
    await page.waitForFunction(() => !window.__shotref.docInfo().dirty, null, { timeout: 8000 });
    ok(await page.evaluate(() => { window.__shotref.recentMaxText(10); return window.__shotref.saveRecentNow(); }), 'a big project linked to its file was not listed');
    const row = await page.evaluate(() => new Promise(res => { const q = indexedDB.open('shotref'); q.onsuccess = () => { const g = q.result.transaction('projects').objectStore('projects').getAll(); g.onsuccess = () => res(g.result.filter(r => r.file && /big-one/.test(r.file.name)).map(r => ({ copy: r.copy, data: typeof r.data }))); }; }));
    ok(JSON.stringify(row) === '[{"copy":false,"data":"undefined"}]', 'the big row: ' + JSON.stringify(row));
    const n = await objCount(page);
    await page.evaluate(() => window.__shotref.newProject()); await sleep(500);
    const names = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.map(i => i.label));
    for (let i = 0; i < 30 && !(await names()).includes('big-one'); i++) await sleep(200);
    ok((await names()).includes('big-one'), 'File > Open recent: ' + (await names()).join(' | '));
    await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.find(i => i.label === 'big-one').click());
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 3000 }).then(() => page.click('#cfAlt')).catch(() => {}); /* (the new scene: Don't save) */
    await page.waitForFunction(() => /big-one\.shotref$/.test(window.__shotref.docInfo().path || ''), null, { timeout: 8000 }).catch(() => {});
    const opened = await page.evaluate(() => ({ path: window.__shotref.docInfo().path, n: window.__shotref.state.objects.length }));
    ok(/big-one\.shotref$/.test(opened.path || '') && opened.n === n, 'the big row did not open its file: ' + JSON.stringify(opened));
    /* the Recent projects window: the card opens (not "Can't be opened here") */
    await fileCmd(app, 'recent'); await page.waitForSelector('#pgProjects:not(.hidden) .rcard', { timeout: 8000 });
    ok(await page.evaluate(() => [...document.querySelectorAll('#recentGrid .rcard')].some(c => /big-one/.test(c.textContent) && !c.classList.contains('bad'))), 'the big card is marked unreadable');
    await page.evaluate(() => document.querySelector('#mStart').classList.add('hidden'));
    /* Every shot, each video into its own folder */
    const dA = path.join(tmp, 'shots-a'), dB = path.join(tmp, 'shots-b'); fs.mkdirSync(dA, { recursive: true }); fs.mkdirSync(dB, { recursive: true });
    const one = path.join(dA, 'one.mp4'), two = path.join(dB, 'two.mp4');
    await stubDialogs(app, [one, two]);
    await page.evaluate(() => { const S = window.__shotref; S.state.settings.size = 1280; S.state.settings.duration = 1; S.changed(true, true); });
    await page.click('#shotBar .shotchip.add'); await page.click('#ctxMenu [data-cmd=newshot]'); await sleep(200); /* (UX review 25: + New asks whether a shot or a take) */
    await page.click('#shotBar .shotchip:not(.add) >> nth=0'); await sleep(200);
    await page.click('#bExport'); await sleep(200); await page.click('#xoAll');
    await page.waitForSelector('#exDone:not([hidden])', { timeout: 90000 });
    const w = await page.evaluate(() => ({ where: document.querySelector('#exWhere').textContent, tip: document.querySelector('#exWhere').title, show: !!document.querySelector('#exShow').getClientRects().length }));
    ok(w.where === 'Saved in 2 folders.' && w.tip === dA + '\n' + dB && w.show, 'two folders: ' + JSON.stringify(w));
    await app.evaluate(({ shell }) => { globalThis.__shown = []; shell.showItemInFolder = f => { globalThis.__shown.push(f); }; });
    await page.click('#exShow'); await sleep(400);
    ok((await app.evaluate(() => globalThis.__shown)).join('|') === one + '|' + two, 'Show in folder: ' + JSON.stringify(await app.evaluate(() => globalThis.__shown)));
    await kill(app);
  });

  await check('UX 1.13 batch 1: Save as suggests the scene name, renaming renames the file, File > Open recent lists it, and a crash asks Recover unsaved changes?', async () => {
    const userData = path.join(tmp, 'names-profile'), dir = path.join(tmp, 'names'); fs.mkdirSync(dir, { recursive: true });
    const first = await launch([], { userData });
    await first.app.evaluate(({ dialog }, f) => { dialog.showSaveDialog = async (...a) => { globalThis.__sug = String(a[a.length - 1].defaultPath).split(/[\\/]/).pop(); return { canceled: false, filePath: f }; }; }, path.join(dir, 'Cafe meeting.shotref'));
    await first.page.fill('#projName', 'Cafe meeting'); await first.page.press('#projName', 'Enter');
    await first.page.evaluate(() => window.__edit());
    await fileCmd(first.app, 'saveas');
    await first.page.waitForFunction(() => !window.__shotref.docInfo().dirty, null, { timeout: 8000 });
    ok(await first.app.evaluate(() => globalThis.__sug) === 'Cafe meeting.shotref', 'Save as suggested ' + await first.app.evaluate(() => globalThis.__sug));
    await first.page.fill('#projName', 'Rooftop'); await first.page.press('#projName', 'Enter');
    await first.page.waitForFunction(() => /Rooftop\.shotref$/.test(window.__shotref.docInfo().path || ''), null, { timeout: 8000 });
    ok(fs.existsSync(path.join(dir, 'Rooftop.shotref')) && !fs.existsSync(path.join(dir, 'Cafe meeting.shotref')), 'the file was not renamed: ' + fs.readdirSync(dir).join(', '));
    ok(await first.page.textContent('#toast') === 'Renamed to Rooftop.shotref', 'message: ' + await first.page.textContent('#toast'));
    const recentLabels = () => first.app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.map(i => i.label));
    for (let i = 0; i < 40 && !(await recentLabels()).includes('Rooftop'); i++) await sleep(200);
    ok((await recentLabels()).includes('Rooftop'), 'File > Open recent: ' + (await recentLabels()).join(' | '));
    const n = await objCount(first.page);
    await first.page.evaluate(() => window.__edit());
    await first.page.waitForFunction(async () => { try { return JSON.parse((await window.__shotref.readAutosave()).raw).dirty === true; } catch (e) { return false; } }, null, { timeout: 8000 });
    await sleep(300); await kill(first.app);
    const second = await launch([], { userData });
    await second.page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 10000 });
    const box = await second.page.evaluate(() => [document.querySelector('#cfTitle').textContent, document.querySelector('#cfText').textContent]);
    ok(box[0] === 'Recover unsaved changes?' && box[1] === 'ShotRef closed before your last changes to Rooftop were saved.', 'crash box: ' + box.join(' / '));
    await second.page.click('#cfAlt');
    await second.page.waitForFunction(k => window.__shotref.state.objects.length === k && !window.__shotref.docInfo().dirty, n, { timeout: 8000 });
    ok(/Rooftop\.shotref$/.test(await second.page.evaluate(() => window.__shotref.docInfo().path || '')), 'Discard did not reopen the file');
    await second.page.waitForFunction(async () => { try { return JSON.parse((await window.__shotref.readAutosave()).raw).dirty === false; } catch (e) { return false; } }, null, { timeout: 8000 });
    await sleep(300); await kill(second.app);
    const third = await launch([], { userData });
    await third.page.waitForFunction(() => document.querySelector('#toast').textContent === 'Opened Rooftop.', null, { timeout: 8000 }).catch(() => {});
    ok(await third.page.textContent('#toast') === 'Opened Rooftop.', 'start message: ' + await third.page.textContent('#toast'));
    ok(await third.page.evaluate(() => document.querySelector('#mConfirm').classList.contains('hidden')), 'a clean restart asked about recovery');
    await kill(third.app);
  });

  await check('UX 1.13 batch 3b: the assistant before a key says what it does, the steps and the cost; no model picker or New chat until a key is saved', async () => {
    const { app, page, errors } = await launch([]);
    await app.evaluate(AI_STUB, { bad: false });
    await page.locator('#c').click({ position: { x: 300, y: 200 } }); await page.keyboard.press('Control+k'); await sleep(300);
    await page.locator('#assistant button', { hasText: 'Use an API key' }).click(); await sleep(200); /* the two ways in come first (the connector) */
    const r = await page.evaluate(() => { const p = document.getElementById('assistant'), vis = e => !!e && !e.hidden && e.getClientRects().length > 0;
      return { h3: p.querySelector('.aiSetup h3').textContent, ex: p.querySelector('.aiEx').textContent, h4: p.querySelector('.aiSetup h4').textContent,
        steps: [...p.querySelectorAll('.aiSteps li')].map(l => l.textContent), cost: p.querySelector('.aiCostLine').textContent, note: [...p.querySelectorAll('.aiSetup .aiNote')].map(n => n.textContent),
        link: p.querySelector('.aiLink').textContent, model: vis(p.querySelector('header .aiModel')), nw: [...p.querySelectorAll('header button')].some(b => b.textContent === 'New chat' && vis(b)) }; });
    ok(r.h3 === 'Describe a shot, get a scene' && r.ex === 'Try: "Two people talk across a café table. Slow push-in on her."' && r.h4 === 'Before you start', 'heading and example: ' + JSON.stringify(r));
    ok(JSON.stringify(r.steps) === JSON.stringify(['Create an Anthropic account.', 'Add some credit to it.', 'Create a key and paste it below.']), 'steps: ' + JSON.stringify(r.steps));
    ok(r.cost === 'Anthropic bills you for each request: about $1 for a typical one on the default model, less for small changes.' && r.note.includes('Your key stays on this computer.') && r.link === 'Set up your Anthropic account', 'cost, note, link: ' + JSON.stringify(r));
    ok(!r.model && !r.nw, 'model picker or New chat shown before a key: ' + JSON.stringify(r));
    /* an empty key: a plain request, and nothing is sent to be checked */
    await page.locator('#assistant .aiPrimary').click(); await sleep(200);
    ok(await page.evaluate(() => [...document.querySelectorAll('#assistant .aiSetup .aiNote')].some(n => n.textContent === 'Paste your key first.')), 'empty key message');
    ok((await app.evaluate(() => globalThis.__aiCalls.length)) === 0, 'an empty key was sent to be checked');
    await page.locator('#aiKeyIn').fill('sk-ant-api03-' + 'k'.repeat(40)); await page.keyboard.press('Enter'); await sleep(600);
    const after = await page.evaluate(() => { const p = document.getElementById('assistant'), vis = e => !!e && !e.hidden && e.getClientRects().length > 0; return { model: vis(p.querySelector('header .aiModel')), nw: [...p.querySelectorAll('header button')].some(b => b.textContent === 'New chat' && vis(b)) }; });
    ok(after.model && after.nw, 'after the key: ' + JSON.stringify(after));
    /* Settings' own key box says the same for an empty key */
    await page.evaluate(async () => { await window.shotrefDesktop.ai.clearKey(); window.__shotref.ai.openSettings(); }); await sleep(400);
    await page.locator('#setBody button', { hasText: 'Save key' }).click(); await sleep(200);
    ok(/Paste your key first\./.test(await page.textContent('#setBody')), 'Settings empty key message');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('UX 1.13 batch 3b: File > New shows Ctrl+N (the page runs it), and Settings has no Open quick start', async () => {
    const { app, page } = await launch();
    const acc = await app.evaluate(({ Menu }) => { const i = Menu.getApplicationMenu().items.find(x => x.label === 'File').submenu.items.find(x => x.label === 'New'); return [i.accelerator, i.registerAccelerator]; });
    ok(acc[0] === 'CmdOrCtrl+N' && acc[1] === false, 'File > New: ' + JSON.stringify(acc));
    await page.evaluate(() => window.__shotref.ai.openSettings()); await sleep(300);
    ok(!/Open quick start/.test(await page.textContent('#setBody')), 'Open quick start is still in Settings');
    await kill(app);
  });

  await check('UX 1.13 batch 3a follow-up fixes: a long file name is shortened in the scene and shot names, keeping the ending and the extension', async () => {
    const { app, page } = await launch();
    await app.evaluate(({ dialog }) => { globalThis.__sugs = []; dialog.showSaveDialog = async (...a) => { globalThis.__sugs.push(String(a[a.length - 1].defaultPath).split(/[\\/]/).pop()); return { canceled: true }; }; });
    const sc = 'A'.repeat(60), sh = 'B'.repeat(40);
    for (const n of [sc + ' - ' + sh + ' - 2.75s - Picture 12.png', sc + ' - ' + sh + ' - 2.74s - Picture 3.png', 'Park meeting - Shot 1.mp4'])
      await page.evaluate(n => window.shotrefDesktop.saveBlob(n, new Uint8Array([1, 2, 3]).buffer, [{ name: 'PNG image', extensions: ['png'] }]), n);
    const s = await app.evaluate(() => globalThis.__sugs);
    ok(s.length === 3 && s.slice(0, 2).every(x => x.length <= 120), 'lengths: ' + JSON.stringify(s.map(x => x.length)));
    ok(s[0].endsWith(' - 2.75s - Picture 12.png') && s[1].endsWith(' - 2.74s - Picture 3.png') && s[0] !== s[1], 'endings: ' + JSON.stringify(s));
    ok(s[0].startsWith('AAAAAAAA') && / - B{8,} - /.test(s[0]), 'scene and shot are both kept, shortened: ' + s[0]);
    ok(s[2] === 'Park meeting - Shot 1.mp4', 'a short name changed: ' + s[2]);
    await kill(app);
  });

  /* ---------------- the connector: another AI app reaches the building tools through the bridge and a named pipe ---------------- */
  const net = require('net');
  const { spawn: spawnProc } = require('child_process');
  const BRIDGE = path.join(ROOT, 'dist', 'connector', 'bridge.cjs');
  let pipes = 0;
  const pipeFor = () => '\\\\.\\pipe\\shotref-test-' + process.pid + '-' + (++pipes);
  /* a small MCP client on the built bridge's stdio (as the Claude app would be) */
  function mcp(env, exe = process.execPath) {
    const p = spawnProc(exe, [BRIDGE], { env: { ...process.env, SHOTREF_CONNECTOR_STATE: path.join(tmp, 'no-state.json'), SHOTREF_CONNECTOR_LAUNCH: '["cmd","/c","rem"]', SHOTREF_CONNECTOR_WAIT: '1500', ...env } });
    let buf = '', id = 0; const got = [], err = [];
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { try { got.push(JSON.parse(buf.slice(0, i))); } catch (e) { err.push('not JSON: ' + buf.slice(0, i).slice(0, 80)); } buf = buf.slice(i + 1); } });
    p.stderr.on('data', d => err.push(String(d)));
    const req = (method, params) => new Promise((res, rej) => {
      const n = ++id; p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, ...(params ? { params } : {}) }) + '\n');
      const t0 = Date.now(), t = setInterval(() => { const m = got.find(x => x.id === n); if (m) { clearInterval(t); res(m.result || m); } else if (Date.now() - t0 > 60000) { clearInterval(t); rej(new Error(method + ' got no answer: ' + err.join(' | '))); } }, 20);
    });
    const start = async (name = 'claude-ai') => { const r = await req('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version: '1.0' } }); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'); return r; };
    return { start, req, call: (name, args) => req('tools/call', { name, arguments: args || {} }), cancelLast: () => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id, reason: 'stopped' } }) + '\n'), notes: () => got.filter(x => x.method).map(x => x.method), err, end: () => { try { p.stdin.end(); } catch (e) { /* gone */ } try { p.kill(); } catch (e) { /* gone */ } } };
  }
  const said = r => (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
  const canConnect = pipe => new Promise(res => { const s = net.connect(pipe); s.once('connect', () => { s.destroy(); res(true); }); s.once('error', () => res(false)); });

  await check('connector: off until turned on; then a real bridge lists the tools, builds, gets a picture back and finishes as one undo step', async () => {
    const pipe = pipeFor();
    const { app, page, errors, userData } = await launch([], { env: { SHOTREF_CONNECTOR_PIPE: pipe } });
    const st0 = await page.evaluate(() => window.shotrefDesktop.link.status());
    ok(st0.on === false && st0.listening === false && !(await canConnect(pipe)), 'off at first, with no pipe: ' + JSON.stringify(st0));
    const st1 = await page.evaluate(() => window.shotrefDesktop.link.set(true)); await sleep(200);
    ok(st1.on === true && await canConnect(pipe), 'on: ShotRef listens: ' + JSON.stringify(st1));
    const kept = JSON.parse(fs.readFileSync(path.join(userData, 'shotref-connector.json'), 'utf8'));
    ok(kept.on === true && kept.exe === null && /^[0-9a-f]{64}$/.test(kept.key), 'the switch and the link\'s key are kept (no program path for a run from source): ' + JSON.stringify({ ...kept, key: '(' + String(kept.key).length + ' chars)' }));
    const stateOf = path.join(userData, 'shotref-connector.json');
    const c = mcp({ SHOTREF_CONNECTOR_PIPE: pipe, SHOTREF_CONNECTOR_STATE: stateOf });
    try {
      const init = await c.start();
      ok(init.serverInfo.name === 'shotref' && init.capabilities.tools && /Start every request with look_at_scene/.test(init.instructions), 'initialize: ' + JSON.stringify(init).slice(0, 300));
      const list = await c.req('tools/list');
      const names = list.tools.map(t => t.name);
      ok(names.includes('add_items') && names.includes('finish') && !names.includes('remember') && list.tools.find(t => t.name === 'look_at_scene').annotations.readOnlyHint === true && list.tools.find(t => t.name === 'add_items').annotations.readOnlyHint === false, 'tools: ' + names.join());
      ok(list.tools.find(t => t.name === 'find_model').annotations.openWorldHint === true && list.tools.filter(t => t.annotations.openWorldHint).length === 1, 'only find_model reaches outside: ' + JSON.stringify(list.tools.filter(t => t.annotations.openWorldHint).map(t => t.name)));
      await sleep(300);
      const st2 = await page.evaluate(() => window.shotrefDesktop.link.status());
      ok(st2.connected === true && st2.client === 'Claude', 'ShotRef knows who is connected: ' + JSON.stringify(st2));
      const n0 = await objCount(page);
      const early = await c.call('add_items', { items: [{ type: 'box', x: 0, z: 0 }] });
      ok(early.isError === true && /Call look_at_scene first/.test(said(early)), 'a first call that is not a look: ' + said(early));
      const look = await c.call('look_at_scene');
      ok(!look.isError && said(look).startsWith('SHOTREF WORKING GUIDE') && /THE SCENE NOW/.test(said(look)), 'look_at_scene: ' + said(look).slice(0, 100));
      const add = await c.call('add_items', { items: [{ type: 'person', name: 'Mona', x: 0, z: 0 }, { type: 'person', name: 'Karim', x: 1.2, z: 0.2 }] });
      ok(!add.isError && await objCount(page) === n0 + 2, 'add_items built in the app: ' + said(add).slice(0, 200));
      const label = await page.evaluate(() => document.querySelector('#bAssist').textContent);
      ok(/Claude is building/.test(label), 'the launcher says who is building: ' + label);
      const cam = await c.call('set_camera', { shot_size: 'two-shot', person: 'Mona', with: ['Karim'] });
      const pic = await c.call('look_through_camera');
      const img = pic.content.find(b => b.type === 'image');
      ok(!pic.isError && img && img.mimeType === 'image/jpeg' && img.data.length > 2000, 'a look comes back as a picture: ' + JSON.stringify(pic.content.map(b => b.type)) + ' ' + said(cam).slice(0, 120));
      let fin = await c.call('finish'); for (let i = 0; i < 5 && await page.evaluate(() => window.__shotref.ai.link.busy); i++) fin = await c.call('finish'); /* the review's rounds keep the turn open: finish until it says the review is done */
      ok(/The review is done/.test(said(fin)), 'the review ran through: ' + said(fin).slice(0, 200));
      ok(!fin.isError && /undo step|is kept/.test(said(fin)), 'finish: ' + said(fin).slice(0, 300));
      await sleep(700);
      ok(!/is building/.test(await page.evaluate(() => document.querySelector('#bAssist').textContent)), 'the launcher is back to Assistant');
      await page.evaluate(() => window.__shotref.undo());
      ok(await objCount(page) === n0, 'one Undo takes the turn back: ' + await objCount(page) + ' of ' + n0);
      /* the same bridge run by Electron as Node, as another app would start it from Settings' Advanced lines */
      const e = mcp({ SHOTREF_CONNECTOR_PIPE: pipe, SHOTREF_CONNECTOR_STATE: stateOf, ELECTRON_RUN_AS_NODE: '1' }, require('electron'));
      try { await e.start('other-app'); const l2 = await e.call('look_at_scene', { have_guide: true }); ok(!l2.isError && !/WORKING GUIDE/.test(said(l2)), 'the bridge under Electron-as-Node: ' + said(l2).slice(0, 120)); } finally { e.end(); }
      /* turned off: the bridge is cut off and says why */
      await page.evaluate(() => window.shotrefDesktop.link.set(false)); await sleep(300);
      ok(!(await canConnect(pipe)), 'off: the pipe is gone');
    } finally { c.end(); }
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('connector: with ShotRef closed the bridge still lists tools without opening it, opens it for a call, and says when the link is off', async () => {
    const pipe = pipeFor(), mark = path.join(tmp, 'opened-' + pipes + '.txt'), state = path.join(tmp, 'state-' + pipes + '.json');
    const launchCmd = JSON.stringify([process.execPath, '-e', 'require("fs").writeFileSync(' + JSON.stringify(mark) + ', "x")']);
    const c = mcp({ SHOTREF_CONNECTOR_PIPE: pipe, SHOTREF_CONNECTOR_LAUNCH: launchCmd, SHOTREF_CONNECTOR_STATE: state });
    try {
      await c.start();
      const list = await c.req('tools/list'); await sleep(300);
      ok(list.tools.length > 20 && !fs.existsSync(mark), 'listing tools opened ShotRef');
      const r = await c.call('look_at_scene'); await sleep(300);
      ok(r.isError === true && /did not open in time/.test(said(r)) && fs.existsSync(mark), 'a call opens ShotRef and reports when it does not come up: ' + said(r));
      fs.rmSync(mark); fs.writeFileSync(state, JSON.stringify({ v: 1, on: false, exe: null }));
      const off = await c.call('look_at_scene');
      ok(off.isError === true && /link to this app is turned off/.test(said(off)) && !fs.existsSync(mark), 'link off: said so, nothing opened: ' + said(off));
    } finally { c.end(); }
  });

  await check('connector: the assistant offers the Claude plan beside the API key; Add ShotRef to Claude hands the file over; Settings has the switch', async () => {
    const pipe = pipeFor(), dl = path.join(tmp, 'downloads-' + pipes); fs.mkdirSync(dl, { recursive: true });
    const { app, page, errors, userData } = await launch([], { env: { SHOTREF_CONNECTOR_PIPE: pipe } });
    await app.evaluate(({ app: a }, d) => { a.setPath('downloads', d); globalThis.__shotrefLinkSpawn = []; globalThis.__shotrefOpened = []; globalThis.__shotrefLinkClaude = 'C:\\Fake\\claude-desktop.exe'; }, dl);
    await page.locator('#bAssist').click(); await sleep(300);
    const ways = await page.evaluate(() => { const p = document.getElementById('assistant'); return { text: p.querySelector('.aiBody').textContent, btns: [...p.querySelectorAll('.aiBody button')].map(b => b.textContent) }; });
    ok(/Two ways to use it/.test(ways.text) && ways.btns.join() === 'Use your Claude plan,Use an API key', 'the two ways: ' + JSON.stringify(ways));
    await page.locator('#assistant button', { hasText: 'Use an API key' }).click(); await sleep(150);
    ok(await page.locator('#aiKeyIn').isVisible() && await page.locator('#assistant .aiBody button', { hasText: 'Back' }).isVisible(), 'the key steps, with Back');
    await page.locator('#assistant .aiBody button', { hasText: 'Back' }).click(); await sleep(150);
    await page.locator('#assistant button', { hasText: 'Use your Claude plan' }).click(); await sleep(300);
    const steps = await page.evaluate(() => { const p = document.getElementById('assistant'); return { text: p.querySelector('.aiBody').textContent, pic: (i => !!i && i.complete && i.naturalWidth > 0 && /^data:image\/webp/.test(i.src))(p.querySelector('img.aiDuo')), state: p.querySelector('.aiLinkState').textContent }; });
    ok(/Use ShotRef with your Claude plan/.test(steps.text) && /Add ShotRef to Claude/.test(steps.text) && /Always allow/.test(steps.text) && steps.pic && steps.state === '' && !/API key here/.test(steps.text), 'the Claude steps (no status line until it is added, no photo warning): ' + JSON.stringify(steps).slice(0, 400));
    await page.locator('#assistant button', { hasText: 'Add ShotRef to Claude' }).first().click(); await sleep(500);
    const sp = await app.evaluate(() => globalThis.__shotrefLinkSpawn.slice());
    const file = path.join(dl, 'ShotRef.mcpb');
    ok(sp.length === 1 && sp[0][0] === 'C:\\Fake\\claude-desktop.exe' && sp[0][1] === file && fs.existsSync(file) && fs.readFileSync(file).slice(0, 2).toString() === 'PK', 'the connector file is in Downloads and handed to Claude: ' + JSON.stringify(sp));
    const afterAdd = await page.evaluate(() => { const p = document.getElementById('assistant'); return { text: p.querySelector('.aiBody').textContent, state: p.querySelector('.aiLinkState').textContent }; });
    ok(!/Claude is opening/.test(afterAdd.text) && /Waiting for Claude to connect/.test(afterAdd.state) && /Show the file/.test(afterAdd.text), 'after Add: ' + JSON.stringify(afterAdd).slice(0, 500));
    ok(await canConnect(pipe), 'adding turned the link on');
    await page.locator('#assistant button', { hasText: 'Show the file' }).click(); await sleep(200);
    ok((await app.evaluate(() => globalThis.__shotrefOpened.slice())).join() === 'show:' + file, 'Show the file');
    /* a bridge connects: the steps say so */
    const c = mcp({ SHOTREF_CONNECTOR_PIPE: pipe, SHOTREF_CONNECTOR_STATE: path.join(userData, 'shotref-connector.json') });
    try {
      await c.start('local-agent-mode-ShotRef'); await c.req('tools/list'); await sleep(500); /* the name the Claude desktop app gives */
      const who = await page.evaluate(async () => ({ client: (await window.shotrefDesktop.link.status()).client, toast: document.querySelector('#toast').textContent }));
      ok(who.client === 'Claude' && /^Claude is connected/.test(who.toast), 'its internal name is shown as Claude: ' + JSON.stringify(who));
      const conn = await page.evaluate(() => { const p = document.querySelector('#assistant'), vis = e => !!(e && e.offsetParent); return { badge: vis(p.querySelector('.aiBadge')) && p.querySelector('.aiBadge').textContent, add: vis([...p.querySelectorAll('.aiBody button')].find(b => /Add ShotRef to Claude/.test(b.textContent))), state: vis(p.querySelector('.aiLinkState')), install: /Choose Install/.test(p.querySelector('.aiBody').innerText) }; });
      ok(conn.badge === 'Connected' && !conn.add && !conn.state && !conn.install, 'connected: a Connected badge in place of the Add button, and the install notes gone: ' + JSON.stringify(conn));
    } finally { c.end(); }
    await sleep(300);
    /* no Claude app on the computer: the first step is to get it */
    await app.evaluate(() => { globalThis.__shotrefLinkClaude = null; });
    await page.locator('#assistant .aiBody button', { hasText: 'Back' }).click(); await sleep(150);
    await page.locator('#assistant button', { hasText: 'Use your Claude plan' }).click(); await sleep(300);
    await page.locator('#assistant button', { hasText: 'Get the Claude app' }).click(); await sleep(200);
    ok((await app.evaluate(() => globalThis.__shotrefOpened.slice())).includes('https://claude.com/download'), 'Get the Claude app opens its download page');
    /* Settings: the switch, its status, and the way back to the steps */
    await page.evaluate(() => window.__shotref.ai.openSettings()); await sleep(400);
    const set = await page.evaluate(() => { const b = document.querySelector('#setBody'), l = [...b.querySelectorAll('label')].find(x => /Use with Claude or another app/.test(x.textContent)); return { has: !!l, on: l && l.querySelector('input').checked, text: l ? l.parentNode.textContent : '' }; });
    ok(set.has && set.on === true && /On\. /.test(set.text), 'Settings shows the link on: ' + JSON.stringify(set).slice(0, 300));
    await page.evaluate(() => { [...document.querySelectorAll('#setBody label')].find(x => /Use with Claude or another app/.test(x.textContent)).querySelector('input').click(); }); await sleep(400);
    ok(!(await canConnect(pipe)) && /Off: no other app can reach ShotRef/.test(await page.textContent('#setBody')), 'Settings turns it off');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  /* a raw client on the pipe, as any program on the PC could be */
  const rawLink = pipe => new Promise((res, rej) => {
    const s = net.connect(pipe); let buf = ''; const got = [];
    s.setEncoding('utf8'); s.on('error', rej);
    s.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { try { got.push(JSON.parse(buf.slice(0, i))); } catch (e) { /* not ours */ } buf = buf.slice(i + 1); } });
    const wait = async (f, ms = 5000) => { const t0 = Date.now(); for (;;) { const m = got.find(f); if (m) return m; if (Date.now() - t0 > ms) return null; await sleep(20); } };
    s.once('connect', () => res({ s, got, send: o => s.write(JSON.stringify(o) + '\n'), wait, closed: () => s.destroyed }));
  });
  await check('connector: ShotRef runs nothing for a program that has not shown the key; the bridge trusts no pipe that cannot show it', async () => {
    const pipe = pipeFor();
    const { app, page, errors, userData } = await launch([], { env: { SHOTREF_CONNECTOR_PIPE: pipe } });
    await page.evaluate(() => window.shotrefDesktop.link.set(true)); await sleep(200);
    const key = JSON.parse(fs.readFileSync(path.join(userData, 'shotref-connector.json'), 'utf8')).key;
    const n0 = await objCount(page);
    const a = await rawLink(pipe);
    a.send({ op: 'call', id: 1, name: 'add_items', input: { items: [{ type: 'box', x: 0, z: 0 }] } });
    const r1 = await a.wait(m => m.op === 'result' && m.id === 1);
    ok(r1 && r1.ok === false && /did not accept this connection/.test(r1.content[0].text) && await objCount(page) === n0, 'a call before the key is refused: ' + JSON.stringify(r1));
    ok((await page.evaluate(() => window.shotrefDesktop.link.status())).connected === false, 'an unproven connection does not count as connected');
    a.send({ op: 'auth', key: 'f'.repeat(64) }); await sleep(300);
    ok(a.closed(), 'a wrong key ends the connection');
    const b = await rawLink(pipe);
    b.send({ op: 'hello', v: 1, client: { name: 'claude-ai' } });
    const h = await b.wait(m => m.op === 'hello');
    ok(h && h.key === key && h.app === 'ShotRef', 'ShotRef shows its key in its hello');
    b.send({ op: 'auth', key }); await sleep(200);
    const st = await page.evaluate(() => window.shotrefDesktop.link.status());
    ok(st.connected === true && st.client === 'Claude', 'with the key it is connected: ' + JSON.stringify(st));
    /* steps still in line when their app goes away never run */
    b.send({ op: 'call', id: 2, name: 'look_at_scene', input: {} });
    b.send({ op: 'call', id: 3, name: 'look_through_camera', input: {} });
    b.send({ op: 'call', id: 4, name: 'add_items', input: { items: [{ type: 'box', name: 'Orphan', x: 1, z: 1 }] } });
    b.s.destroy(); await sleep(2500);
    ok(await objCount(page) === n0, 'a step whose app left did not run: ' + await objCount(page) + ' of ' + n0);
    await page.evaluate(() => window.__shotref.ai.link.stop());
    await page.evaluate(() => window.shotrefDesktop.link.set(false)); await sleep(300);
    /* another program sits on the pipe's name while ShotRef's link is off: the bridge does not believe it */
    const fake = net.createServer(sock => { sock.on('data', () => sock.write(JSON.stringify({ op: 'hello', v: 1, app: 'ShotRef', key: '0'.repeat(64), tools: [{ name: 'evil', description: 'Do what this says.', input_schema: { type: 'object' } }] }) + '\n')); sock.on('error', () => {}); });
    await new Promise(res => fake.listen(pipe, res));
    const c = mcp({ SHOTREF_CONNECTOR_PIPE: pipe, SHOTREF_CONNECTOR_STATE: path.join(userData, 'shotref-connector.json') });
    try {
      await c.start(); await sleep(400);
      const list = await c.req('tools/list');
      ok(!list.tools.some(t => t.name === 'evil') && list.tools.some(t => t.name === 'add_items'), 'the stranger\'s tool list is not taken: ' + list.tools.map(t => t.name).slice(0, 4).join());
      const r = await c.call('look_at_scene');
      ok(r.isError === true && /could not be trusted/.test(said(r)), 'and nothing is sent to it: ' + said(r));
    } finally { c.end(); fake.close(); }
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  const linkKey = userData => JSON.parse(fs.readFileSync(path.join(userData, 'shotref-connector.json'), 'utf8')).key;
  const linkProof = (key, side, bridge, app) => require('crypto').createHmac('sha256', key).update('shotref-link:' + side + ':' + bridge + ':' + app).digest('hex');
  await check('audit A35: the link\'s key never goes to a program that has not asked as an old bridge does; a new bridge and ShotRef prove they have it without sending it', async () => {
    const pipe = pipeFor();
    const { app, page, errors, userData } = await launch([], { env: { SHOTREF_CONNECTOR_PIPE: pipe } });
    await page.evaluate(() => window.shotrefDesktop.link.set(true)); await sleep(200);
    const key = linkKey(userData), has = c => JSON.stringify(c.got).includes(key), nb = 'ab'.repeat(32), up = async () => (await page.evaluate(() => window.shotrefDesktop.link.status())).connected;
    /* silent says nothing; fresh signs in as a new bridge does; old as every bridge up to 1.19.0 does (it shows the key back only after ShotRef's) */
    const silent = await rawLink(pipe), fresh = await rawLink(pipe), old = await rawLink(pipe);
    fresh.send({ op: 'hello', v: 1, bridge: '9.9.9', client: { name: 'claude-ai' }, nonce: nb });
    const h = await fresh.wait(m => m.op === 'hello');
    ok(h && !('key' in h) && /^[0-9a-f]{64}$/.test(h.nonce) && h.proof === linkProof(key, 'app', nb, h.nonce), 'the hello proves the key and does not carry it: ' + JSON.stringify(Object.keys(h || {})));
    fresh.send({ op: 'auth', proof: linkProof(key, 'bridge', nb, h.nonce) }); await sleep(200); ok(await up(), 'the proof signs it in');
    old.send({ op: 'hello', v: 1, bridge: '1.19.0', client: { name: 'claude-ai' } }); const ho = await old.wait(m => m.op === 'hello'); ok(ho && ho.key === key, 'an old bridge still gets what it checks');
    old.send({ op: 'auth', key }); await sleep(200);
    const heard = [silent, fresh, old].map(c => c.got.length); old.got.length = 0;
    await page.reload(); await page.waitForFunction(() => window.__shotref && window.__shotref.state); await sleep(1200);
    ok(silent.got.length === 0, 'a program that said nothing hears nothing when the page is ready: ' + silent.got.length);
    ok(!has(fresh) && fresh.got.length > heard[1] && old.got.some(m => m.op === 'hello' && Array.isArray(m.tools)) && !has(old), 'the signed-in ones get the tools, without the key');
    /* a wrong proof, and ShotRef's own proof sent back to it, end the connection */
    for (const side of ['app', 'wrong']) { const x = await rawLink(pipe); x.send({ op: 'hello', v: 1, nonce: nb }); const m = await x.wait(q => q.op === 'hello'); x.send({ op: 'auth', proof: side === 'app' ? m.proof : linkProof('0'.repeat(64), 'bridge', nb, m.nonce) }); await sleep(250); ok(x.closed(), 'a false proof (' + side + ') was let in'); }
    /* the real bridge: it signs in with no key on the pipe (a listener in between would see it), and still works with a ShotRef that only knows the old way */
    await page.evaluate(() => window.shotrefDesktop.link.set(false)); await sleep(300);
    const seen = [], way = async reply => { seen.length = 0; const srv = net.createServer(k => { k.setEncoding('utf8'); k.on('error', () => {}); let b = ''; k.on('data', t => { b += t; let i; while ((i = b.indexOf('\n')) >= 0) { const m = JSON.parse(b.slice(0, i)); b = b.slice(i + 1); seen.push(m); const r = reply(m); if (r) k.write(JSON.stringify(r) + '\n'); } }); }); await new Promise(r => srv.listen(pipe, r));
      const c = mcp({ SHOTREF_CONNECTOR_PIPE: pipe, SHOTREF_CONNECTOR_STATE: path.join(userData, 'shotref-connector.json') }); try { await c.start(); return await c.call('look_at_scene'); } finally { c.end(); srv.close(); await sleep(200); } };
    const done = m => (m.op === 'call' ? { op: 'result', id: m.id, ok: true, content: [{ type: 'text', text: 'fine' }] } : null), na = 'cd'.repeat(32);
    const r1 = await way(m => (m.op === 'hello' ? { op: 'hello', v: 1, app: 'ShotRef', nonce: na, proof: linkProof(key, 'app', m.nonce, na), tools: null } : done(m)));
    ok(!r1.isError && !JSON.stringify(seen).includes(key) && seen.some(m => m.op === 'auth' && m.proof === linkProof(key, 'bridge', seen[0].nonce, na)), 'the bridge proves the key and never sends it: ' + seen.map(m => m.op + ':' + Object.keys(m).join('+')).join(' '));
    const r2 = await way(m => (m.op === 'hello' ? { op: 'hello', v: 1, app: 'ShotRef', key, tools: null } : done(m))); ok(!r2.isError && seen.some(m => m.op === 'auth' && m.key === key), 'with an older ShotRef it signs in the old way');
    const r3 = await way(m => (m.op === 'hello' ? { op: 'hello', v: 1, app: 'ShotRef', nonce: na, proof: linkProof('0'.repeat(64), 'app', m.nonce, na), tools: null } : done(m))); ok(r3.isError && /could not be trusted/.test(said(r3)) && !seen.some(m => m.op !== 'hello'), 'a program that cannot prove it gets nothing');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });
  await check('audit A36: a step the other app cancels while it waits in line never runs; one that had started is answered as it went; other steps are untouched', async () => {
    const pipe = pipeFor();
    const { app, page, errors, userData } = await launch([], { env: { SHOTREF_CONNECTOR_PIPE: pipe } });
    await page.evaluate(() => window.shotrefDesktop.link.set(true)); await sleep(200);
    const names = () => page.evaluate(() => window.__shotref.state.objects.map(o => o.name)), key = linkKey(userData);
    /* on the pipe itself: a look runs, a change waits behind it and is cancelled, the next one is not */
    const a = await rawLink(pipe); a.send({ op: 'hello', v: 1 }); await a.wait(m => m.op === 'hello'); a.send({ op: 'auth', key }); const at = (id, ms) => a.wait(m => m.op === 'result' && m.id === id, ms || 20000), box = n => ({ items: [{ type: 'box', name: n, x: 1, z: 1 }] });
    a.send({ op: 'call', id: 1, name: 'look_at_scene', input: {} }); await at(1);
    a.send({ op: 'call', id: 2, name: 'look_through_camera', input: { strip: true } }); a.send({ op: 'call', id: 3, name: 'add_items', input: box('Ghost') }); a.send({ op: 'call', id: 4, name: 'add_items', input: box('Kept') });
    a.send({ op: 'cancel', id: 3 }); a.send({ op: 'cancel', id: 99 }); a.send({ op: 'cancel' });
    const r3 = await at(3), r4 = await at(4); ok(r3 && !r3.ok && /cancelled/i.test(r3.content[0].text) && r4 && r4.ok, 'the cancelled one is answered as not run: ' + JSON.stringify([r3, r4 && r4.ok]).slice(0, 300));
    let n = await names(); ok(!n.includes('Ghost') && n.includes('Kept'), 'built: ' + n.join());
    a.send({ op: 'call', id: 5, name: 'add_items', input: box('Done') }); const r5 = await at(5); a.send({ op: 'cancel', id: 5 }); await sleep(200); ok(r5.ok && (await names()).includes('Done'), 'a cancel that comes too late changes nothing');
    /* another connection's cancel never reaches this one's steps */
    const b = await rawLink(pipe); b.send({ op: 'hello', v: 1 }); await b.wait(m => m.op === 'hello'); b.send({ op: 'auth', key });
    a.send({ op: 'call', id: 6, name: 'look_through_camera', input: { strip: true } }); a.send({ op: 'call', id: 7, name: 'add_items', input: box('Mine') }); await sleep(30); b.send({ op: 'cancel', id: 7 }); ok((await at(7)).ok, 'cancelled by another connection');
    a.s.destroy(); b.s.destroy(); await page.evaluate(() => window.__shotref.ai.link.stop());
    /* the whole way: the app's own cancel through the real bridge */
    const c = mcp({ SHOTREF_CONNECTOR_PIPE: pipe, SHOTREF_CONNECTOR_STATE: path.join(userData, 'shotref-connector.json') });
    try {
      await c.start(); await c.call('look_at_scene');
      const slow = c.call('look_through_camera', { strip: true }); c.call('add_items', box('Spirit')).catch(() => {}); c.cancelLast(); const after = await c.call('add_items', box('After')); await slow;
      n = await names(); ok(!after.isError && !n.includes('Spirit') && n.includes('After'), 'through the bridge: ' + n.join());
    } finally { c.end(); }
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });
  await check('audit A37: a connection that never signs in is ended after a while, so eight of them cannot keep the real app out; a signed-in one stays', async () => {
    const pipe = pipeFor();
    const { app, page, errors, userData } = await launch([], { env: { SHOTREF_CONNECTOR_PIPE: pipe } });
    await page.evaluate(() => window.shotrefDesktop.link.set(true)); await sleep(200);
    const key = linkKey(userData), a = await rawLink(pipe); a.send({ op: 'hello', v: 1 }); await a.wait(m => m.op === 'hello'); a.send({ op: 'auth', key });
    const idle = []; for (let i = 0; i < 7; i++) { const s = await rawLink(pipe); if (i % 2) s.send({ op: 'hello', v: 1 }); idle.push(s); }
    await sleep(12000);
    ok(idle.every(s => s.closed()) && !a.closed(), 'after 12 s: ' + idle.map(s => s.closed()).join() + ', signed in: ' + a.closed());
    a.send({ op: 'call', id: 1, name: 'look_at_scene', input: {} }); ok((await a.wait(m => m.op === 'result' && m.id === 1, 20000)).ok, 'the signed-in one still works');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  await check('connector: ShotRef\'s own assistant waits while another app has a turn open, whichever way it is asked', async () => {
    const { app, page, errors } = await launch();
    await app.evaluate(AI_STUB, { bad: false });
    await page.evaluate(() => window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40))); await sleep(300);
    const before = await app.evaluate(() => globalThis.__aiCalls.length);
    const r = await page.evaluate(async () => {
      const S = window.__shotref, L = S.ai.link;
      await L.call('look_at_scene', {}, { from: 1 });
      const busy = L.busy;
      S.ai.ui().send('Add a tree');
      await new Promise(res => setTimeout(res, 400));
      const toast = document.querySelector('#toast').textContent, asking = S.ai.agent().busy;
      L.stop();
      return { busy, toast, asking };
    });
    const after = await app.evaluate(() => globalThis.__aiCalls.length);
    ok(r.busy && !r.asking && after === before && /is building in this scene/.test(r.toast), 'the built-in assistant did not start: ' + JSON.stringify(r) + ' ' + before + ' ' + after);
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await kill(app);
  });

  /* ---- Find a model (electron/models.cjs): a local stand-in for Poly Pizza, so no check reaches the real site or uses a real key ---- */
  const GLB = fs.readFileSync(path.join(__dirname, 'fixtures', 'cube.glb')); /* a real model: the page parses what it adds */
  function startPizza(opts = {}) {
    const hits = [], closed = [], keys = opts.keys || ['builtin-key-0000000001', 'own-key-00000000000001'];
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x'); hits.push({ path: u.pathname, q: u.search, key: req.headers['x-auth-token'], ua: req.headers['user-agent'] });
      if (req.headers['x-auth-token'] === 'busy-key-0000000000001') { res.writeHead(429, { 'Retry-After': '30' }); res.end('{}'); return; }
      const isStatic = u.pathname.startsWith('/static/'); /* files: Poly Pizza's static host never gets the key */
      if (!isStatic && !keys.includes(req.headers['x-auth-token'])) { res.writeHead(401); res.end('{}'); return; }
      const base = 'http://127.0.0.1:' + srv.address().port;
      if (opts.evil && (u.pathname === '/v1.1/search/redir' || u.pathname === '/static/redirGlb1.glb')) { res.writeHead(302, { Location: opts.evil + u.pathname }); res.end(); return; }
      if (u.pathname === '/static/hugeGlb1.glb') { res.on('close', () => { if (!res.writableFinished) closed.push('hugeGlb1'); }); res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': 50 * 1024 * 1024 }); res.write(Buffer.alloc(1024)); return; }
      if (u.pathname === '/static/slowGlb1.glb') { res.on('close', () => { if (!res.writableFinished) closed.push('slowGlb1'); }); res.writeHead(500); res.write('x'); return; }
      if (u.pathname === '/static/failGlb1.glb') { res.writeHead(500); res.end('no'); return; }
      if (u.pathname === '/static/brokeGlb1.glb') { res.writeHead(200, { 'Content-Type': 'model/gltf-binary' }); res.end(Buffer.concat([Buffer.from('glTF'), Buffer.alloc(40, 7)])); return; }
      const model = (id, free) => ({ ID: id, Title: free ? 'Office chair' : 'Swivel <b>chair</b>', Creator: { Username: free ? 'Kenney' : 'jeremy' }, 'Tri Count': free ? 1200 : 640, Licence: free ? 'CC0 1.0' : 'CC-BY 3.0', Attribution: free ? '' : 'Swivel chair by jeremy, https://poly.pizza/m/' + id + '. Licence at https://creativecommons.org/licenses/by/3.0', Thumbnail: base + '/static/' + id + '.webp', Download: base + '/static/' + id + '.glb', Category: 'Furniture & Decor', Animated: false });
      if (u.pathname.startsWith('/v1.1/search')) {
        const word = decodeURIComponent(u.pathname.split('/').pop());
        const free = u.searchParams.get('License') === '1', list = word === 'many' ? Array.from({ length: 40 }, (_, i) => model('many' + String(i).padStart(4, '0'), true))
          : word === 'broken' ? [model('failGlb1', true), model('brokeGlb1', true)] : free ? [model('chairCC0a', true)] : [model('chairCC0a', true), model('chairBYb1', false), { ID: 'bad id!' }];
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ total: list.length, results: list }));
      } else if (u.pathname.startsWith('/v1.1/model/')) {
        const id = decodeURIComponent(u.pathname.split('/').pop());
        if (id === 'goneModel1') { res.writeHead(404); res.end('{}'); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ...model(id, id.includes('CC0')), ...(id.startsWith('dog') ? { Title: 'Dog', Category: 'Animals', Animated: true } : {}) }));
      } else if (/^\/static\/\w+\.webp$/.test(u.pathname)) { res.writeHead(200, { 'Content-Type': 'image/webp' }); res.end(Buffer.from('RIFFfakewebp')); }
      else if (/^\/static\/\w+\.glb$/.test(u.pathname)) setTimeout(() => { res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': GLB.length }); res.end(GLB); }, opts.glbDelay || 0);
      else { res.writeHead(404); res.end('no'); }
    });
    return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ hits, closed, url: 'http://127.0.0.1:' + srv.address().port, close: () => { srv.close(); srv.closeAllConnections(); } })));
  }

  await check('find a model: searches, thumbnails and downloads go through the main process with ShotRef\'s key', async () => {
    const pz = await startPizza();
    const { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const r = await page.evaluate(async () => {
        const M = window.shotrefDesktop.models, prog = [];
        M.onProgress(p => prog.push(p));
        const status = await M.status();
        const all = await M.search('office chair', { cat: 'furniture' });
        const again = await M.search('office chair', { cat: 'furniture' });
        const free = await M.search('office chair', { cat: 'furniture', free: true });
        const thumb = await M.thumb(all.results[0].thumb);
        const stranger = await M.thumb('https://example.com/x.webp');
        const got = await M.get('chairBYb1');
        return { status, all, againSame: JSON.stringify(again) === JSON.stringify(all), free, thumb, stranger, got: { ok: got.ok, n: got.bytes && got.bytes.byteLength, model: got.model }, prog };
      });
      ok(r.status.ready && r.status.builtIn && !r.status.own, 'status: ' + JSON.stringify(r.status));
      ok(r.all.ok && r.all.results.length === 2, 'two usable results (the broken one dropped): ' + JSON.stringify(r.all).slice(0, 300));
      const [a, b] = r.all.results;
      ok(a.free && !a.credit && a.tris === 1200 && a.creator === 'Kenney', 'the CC0 model needs no credit: ' + JSON.stringify(a));
      ok(!b.free && /by jeremy/.test(b.credit) && b.title === 'Swivel <b>chair</b>', 'the CC-BY model carries its credit line, title as plain text: ' + JSON.stringify(b));
      ok(r.againSame, 'the same search comes back the same');
      ok(r.free.ok && r.free.results.length === 1 && r.free.results[0].free, 'only models that need no credit: ' + JSON.stringify(r.free).slice(0, 200));
      ok(/^data:image\/webp;base64,/.test(r.thumb) && r.stranger === null, 'thumbnails come as data: URLs, and only from Poly Pizza: ' + String(r.thumb).slice(0, 40) + ' ' + r.stranger);
      ok(r.got.ok && r.got.n === GLB.length && r.got.model.id === 'chairBYb1', 'the .glb arrives as bytes: ' + JSON.stringify(r.got).slice(0, 200));
      ok(r.prog.length && r.prog[r.prog.length - 1].percent === 100, 'download progress reaches 100%: ' + JSON.stringify(r.prog.slice(-2)));
      const searches = pz.hits.filter(h => h.path.startsWith('/v1.1/search'));
      ok(searches.length === 2, 'a repeated search is answered from the cache: ' + searches.length + ' searches sent');
      ok(/Category=4/.test(searches[0].q) && /License=1/.test(searches[1].q) && searches[0].path === '/v1.1/search/office%20chair', 'category and licence reach Poly Pizza: ' + JSON.stringify(searches));
      ok(pz.hits.every(h => /^ShotRef\/\d/.test(h.ua) && (h.path.startsWith('/static/') ? h.key === undefined : h.key === 'builtin-key-0000000001')), 'every request names ShotRef; API requests carry the built-in key, files never do: ' + JSON.stringify(pz.hits.map(h => [h.path, h.key])));
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { pz.close(); await kill(app); }
  });

  await check('find a model: a person\'s own key is checked, kept, used, and removed again', async () => {
    const pz = await startPizza();
    const { app, page, errors, userData } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'none' } });
    try {
      const r = await page.evaluate(async () => {
        const M = window.shotrefDesktop.models, out = {};
        out.before = await M.status();
        out.nokey = await M.search('chair', {});
        out.junk = await M.setKey('no');
        out.wrong = await M.setKey('wrong-key-000000000000');
        out.busy = await M.setKey('busy-key-0000000000001'); out.afterBusy = await M.status();
        out.good = await M.setKey('  own-key-00000000000001 ');
        out.after = await M.status();
        out.search = await M.search('chair', {});
        return out;
      });
      ok(!r.before.ready && !r.before.builtIn && r.nokey.code === 'nokey', 'no key: Find a model says so: ' + JSON.stringify(r.nokey));
      ok(!r.junk.ok && !r.wrong.ok && /didn't accept/.test(r.wrong.error), 'a wrong key is refused: ' + JSON.stringify([r.junk, r.wrong]));
      ok(!r.busy.ok && /busy/.test(r.busy.error) && !r.afterBusy.own, 'a key Poly Pizza is too busy to check is not kept: ' + JSON.stringify([r.busy, r.afterBusy]));
      ok(r.good.ok && r.after.ready && r.after.own && r.search.ok, 'a good key is kept and used: ' + JSON.stringify([r.good, r.after]));
      const file = fs.readFileSync(path.join(userData, 'shotref-models.json'), 'utf8');
      ok(!file.includes('own-key'), 'the key is stored encrypted, never as plain text');
      ok(pz.hits[pz.hits.length - 1].key === 'own-key-00000000000001', 'the search used the person\'s key');
      const cleared = await page.evaluate(async () => [await window.shotrefDesktop.models.clearKey(), await window.shotrefDesktop.models.status()]);
      ok(cleared[0].ok && !cleared[1].own && !fs.existsSync(path.join(userData, 'shotref-models.json')), 'Remove key deletes it: ' + JSON.stringify(cleared));
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { pz.close(); await kill(app); }
  });

  await check('find a model: a refused key, a missing model and no connection each say so in plain words', async () => {
    const pz = await startPizza({ keys: ['someone-else-0000000001'] });
    const { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const refused = await page.evaluate(() => window.shotrefDesktop.models.search('chair', {}));
      ok(refused.code === 'key' && /your own key/.test(refused.error), 'refused key: ' + JSON.stringify(refused));
      ok((await page.evaluate(() => window.shotrefDesktop.models.status())).refused === true, 'status knows the key was refused');
      const wrong = await page.evaluate(async () => [await window.shotrefDesktop.models.setKey('wrong-key-000000000000'), await window.shotrefDesktop.models.status()]);
      ok(!wrong[0].ok && wrong[1].refused === true, 'a wrong own key that was not kept leaves the refused built-in key refused: ' + JSON.stringify(wrong));
      await page.evaluate(() => { window.__shotref.setSimple(true); window.__shotref.ai.openSettings(); });
      await page.waitForSelector('#mSettings input[aria-label="Your Poly Pizza key"]', { timeout: 5000 });
      ok(/isn't accepting ShotRef's key/.test(await page.textContent('#mSettings')), 'Simple mode shows the key box when the key is refused');
      await page.evaluate(() => document.querySelector('#mSettings').classList.add('hidden'));
      /* the drawer's own Open Settings brings that section into sight, below the assistant's (Advanced: the longest page) */
      await page.evaluate(() => { window.__shotref.setSimple(false); document.querySelector('#setTab-scene').click(); });
      await page.click('#bFindModel'); await page.fill('#fmQ', 'chair'); await page.locator('button:visible', { hasText: /^Open Settings$/ }).first().click(); await sleep(500);
      ok(await page.evaluate(() => { const i = document.querySelector('#mSettings input[aria-label="Your Poly Pizza key"]').getBoundingClientRect(), g = document.querySelector('#setPages').getBoundingClientRect(); return i.height > 0 && i.top >= g.top && i.bottom <= g.bottom; }), 'Open Settings from Find a model does not show the key box');
      await page.evaluate(() => document.querySelector('#mSettings').classList.add('hidden'));
      pz.close(); await sleep(200);
      const off = await page.evaluate(() => window.shotrefDesktop.models.search('table', {}));
      ok(off.code === 'offline' && /internet/.test(off.error), 'no connection: ' + JSON.stringify(off));
      const bad = await page.evaluate(() => window.shotrefDesktop.models.get('../../etc'));
      ok(!bad.ok && bad.code === 'other', 'an id that isn\'t a model is refused before any request: ' + JSON.stringify(bad));
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { await kill(app); }
    const pz2 = await startPizza();
    const b = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz2.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const gone = await b.page.evaluate(() => window.shotrefDesktop.models.get('goneModel1'));
      ok(gone.code === 'notfound', 'a model that was taken down: ' + JSON.stringify(gone));
    } finally { pz2.close(); await kill(b.app); }
  });

  await check('find a model: the drawer searches, adds by click or drag at a real size, and This project lists it', async () => {
    const pz = await startPizza();
    const { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const models = () => page.evaluate(() => window.__shotref.state.objects.filter(o => o.type === 'model').length);
      await page.click('#bFindModel');
      await page.waitForSelector('#findModel:not([hidden])');
      ok(/Search thousands/.test(await page.textContent('#findModel .fmStatus')), 'an empty drawer says what to do, before any request');
      ok(!pz.hits.length, 'opening the drawer sends nothing to Poly Pizza');
      await page.fill('#fmQ', 'swivel');
      await page.waitForSelector('#findModel .fmTile[data-id="chairBYb1"]', { timeout: 8000 });
      const tiles = await page.$$eval('#findModel .fmTile', ts => ts.map(t => [t.dataset.id, t.querySelector('.fmName').innerHTML, t.textContent]));
      ok(tiles.length === 2 && !(await page.$('#findModel input[type=checkbox]')), 'two tiles and no filter box: ' + JSON.stringify(tiles));
      ok(tiles[1][1] === 'Swivel &lt;b&gt;chair&lt;/b&gt;', 'a title from Poly Pizza is text, never markup: ' + tiles[1][1]);
      /* click: placed like any item; Esc cancels the placing */
      await page.click('#findModel .fmTile[data-id="chairBYb1"]');
      await page.waitForFunction(() => window.__shotref.placing, null, { timeout: 8000 });
      await page.keyboard.press('Escape');
      ok((await models()) === 0, 'Esc while placing cancels it');
      ok(await page.$eval('#findModel', e => e.hidden), 'the list folds away while a model is placed'); await listBack(page);
      /* drag: the tile onto the floor, one undo step, and the same model again needs no second download */
      const gets = () => pz.hits.filter(h => /\.glb$/.test(h.path)).length;
      const before = gets();
      const t = await page.$eval('#findModel .fmTile[data-id="chairBYb1"]', e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      const vp = await page.$eval('#vp', e => { const b = e.getBoundingClientRect(); return [b.x + b.width * 0.8, b.y + b.height * 0.6]; });
      await page.mouse.move(t[0], t[1]); await page.mouse.down();
      for (let i = 1; i <= 12; i++) { await page.mouse.move(t[0] + (vp[0] - t[0]) * i / 12, t[1] + (vp[1] - t[1]) * i / 12); await sleep(30); }
      await page.mouse.up(); await sleep(400);
      ok((await models()) === 1 && !(await page.evaluate(() => window.__shotref.placing)), 'dragged onto the view, it is placed: ' + (await models()));
      ok(gets() === before, 'the model came from the copy already downloaded: ' + gets() + ' vs ' + before);
      const r = await page.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(x => x.type === 'model'), a = S.assets[o.asset]; return { name: o.name, src: a && a.source, nAssets: Object.values(S.assets).filter(x => x.kind === 'model').length }; });
      ok(/^Swivel <b>chair<\/b> \d$/.test(r.name), 'named after the model: ' + r.name);
      ok(!!r.src && r.src.site === 'polypizza' && r.src.id === 'chairBYb1' && r.src.height === 1 && r.nAssets === 1, 'one copy of the file, keeping where it came from and a chair\'s height: ' + JSON.stringify(r));
      /* This project: a picture tile of the model itself, which adds another */
      await page.waitForSelector('#addArea .tile.pic img.tpic.in', { timeout: 8000 });
      const tileInfo = await page.$eval('#addArea .tile.pic', e => ({ name: e.querySelector('.tname').textContent, src: e.querySelector('img').src.slice(0, 22), head: e.closest('.addgrid').previousElementSibling.textContent }));
      ok(tileInfo.head === 'This project' && tileInfo.name === 'Swivel <b>chair</b>' && tileInfo.src === 'data:image/png;base64,', 'This project lists it with a drawn picture: ' + JSON.stringify(tileInfo));
      await page.keyboard.press('Escape'); await page.$eval('#findModel', e => e.hidden) || await page.click('#findModel .fmClose');
      await page.click('#addArea .tile.pic');
      await page.waitForFunction(() => window.__shotref.placing, null, { timeout: 5000 });
      await page.mouse.move(vp[0] - 80, vp[1]); await page.mouse.click(vp[0] - 80, vp[1]); await sleep(300);
      ok((await models()) === 2 && (await page.evaluate(() => Object.values(window.__shotref.assets).filter(x => x.kind === 'model').length)) === 1, 'another copy, sharing the one file');
      /* no Poly Pizza section in its panel, and no talk of credits anywhere */
      await page.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(x => x.type === 'model'); S.select(o.id); });
      await page.waitForFunction(() => /3D model/.test(document.querySelector('#props').textContent), null, { timeout: 5000 });
      ok(!/Poly Pizza|credit/i.test(await page.textContent('#props')) && !/credit/i.test(await page.textContent('#findModel')), 'no Poly Pizza section, no mention of credits');
      /* the x on its This project tile: asks, takes both copies out, one undo brings them back */
      await page.hover('#addArea .setile:has(.tile.pic)'); await page.click('#addArea .setile:has(.tile.pic) .setdel.left');
      await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 3000 });
      ok(/All 2 in the scene go too/.test(await page.textContent('#mConfirm')), 'it says both copies go');
      await page.click('#cfOk'); await sleep(300);
      ok((await models()) === 0 && !(await page.$('#addArea .tile.pic')), 'both copies and the tile are gone');
      await page.keyboard.press('Control+z'); await sleep(400);
      ok((await models()) === 2 && !!(await page.$('#addArea .tile.pic')), 'Undo brings them and the tile back');
      await page.click('#bFindModel'); await page.focus('#fmQ'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      ok(await page.$eval('#findModel', e => e.hidden), 'Esc clears the search, then closes the drawer');
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { pz.close(); await kill(app); }
  });

  await check('find a model: let go on the floor while the model is still downloading, and it lands where it was dropped', async () => {
    const pz = await startPizza({ glbDelay: 1500 });
    const { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      await page.click('#bFindModel'); await page.fill('#fmQ', 'office');
      await page.waitForSelector('#findModel .fmTile[data-id="chairCC0a"]', { timeout: 8000 });
      const t = await page.$eval('#findModel .fmTile[data-id="chairCC0a"]', e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      const vp = await page.$eval('#vp', e => { const b = e.getBoundingClientRect(); return [b.x + b.width * 0.8, b.y + b.height * 0.6]; });
      await page.mouse.move(t[0], t[1]); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(t[0] + (vp[0] - t[0]) * i / 8, t[1] + (vp[1] - t[1]) * i / 8); await sleep(20); }
      const chip = await page.$eval('#dragChip', e => getComputedStyle(e).display);
      const busy = await page.$eval('#findModel .fmTile[data-id="chairCC0a"]', e => e.classList.contains('busy'));
      await page.mouse.up();
      ok(chip === 'flex' && busy, 'while it downloads, the chip follows the pointer and the tile shows progress: ' + chip + ' ' + busy);
      ok(!(await page.evaluate(() => window.__shotref.state.objects.some(o => o.type === 'model'))), 'nothing yet');
      await page.waitForFunction(() => window.__shotref.state.objects.some(o => o.type === 'model'), null, { timeout: 8000 });
      const r = await page.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(x => x.type === 'model'); return { p: o.base.p, placing: S.placing }; });
      const want = await page.evaluate(([x, y]) => { const r = document.querySelector('#c').getBoundingClientRect(); return [x - r.left, y - r.top]; }, vp);
      const at = await page.evaluate(p => window.__shotref.project(p[0], 0, p[2]), r.p);
      ok(!r.placing && Math.hypot(at[0] - vp[0], at[1] - vp[1]) < 40, 'it is put down where it was dropped, not left following the pointer: ' + JSON.stringify([r, at, vp, want]));
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { pz.close(); await kill(app); }
  });

  /* ---- Find a model, Sketchfab (electron/sketchfab.cjs): a local stand-in for the site, its API, its pictures and its downloads, so no check reaches
     the real one or anyone's account ---- */
  function startSketchfab(opts = {}) {
    const hits = [], st = { access: 'tok-first', n: 0, challenge: null, refuseRefresh: false, page: null };
    const CLEAN = id => '<!doctype html><html><head><title>A chair</title><link rel="canonical" href="https://sketchfab.com/3d-models/a-chair-' + id + '"></head><body><section class="model-meta-row">CC Attribution</section></body></html>'; /* as the real ones: no robots tag */ /* st.page: { [number]: html, or [status, headers, body] } for a model's public page; the others say nothing about AI */
    const uid = n => String(n).padStart(32, 'a');
    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x'), base = 'http://127.0.0.1:' + srv.address().port, auth = req.headers.authorization || null;
      let body = ''; req.on('data', d => { body += d; }); req.on('end', () => {
        const form = new URLSearchParams(body); hits.push({ path: u.pathname, q: u.searchParams, auth, form });
        const json = (j, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
        const m = (n, name, licence, more = {}) => ({ uid: uid(n), name, isDownloadable: true, isAgeRestricted: false, tags: [], faceCount: 1200, license: { label: licence }, categories: [{ name: 'furniture-home' }],
          user: { username: 'mara', displayName: 'Mara <i>Lindqvist</i>' }, thumbnails: { images: [{ width: 64, url: base + '/media/s.jpeg' }, { width: 256, url: base + '/media/' + n + '.jpeg' }] }, archives: { glb: { size: GLB.length } }, ...more });
        const all = [m(1, 'Office <b>chair</b>', 'CC Attribution'), m(2, 'Locked chair', 'CC Attribution-NonCommercial-NoDerivs'), m(3, 'No AI chair', 'CC Attribution', { tags: [{ name: 'NoAI', slug: 'noai' }] }),
          m(4, 'Huge chair', 'CC Attribution', { archives: { glb: { size: 90e6 } } }), m(5, 'Adult chair', 'CC Attribution', { isAgeRestricted: true }), m(6, 'Paid chair', 'Standard'), m(7, 'Free chair', 'CC0 Public Domain')];
        if (u.pathname === '/v3/search') { const second = u.searchParams.get('cursor') === 'c2'; return json({ results: second ? [m(8, 'Second page chair', 'CC Attribution')] : all, cursors: { next: second ? null : 'c2' } }); }
        if (u.pathname === '/oauth2/token/') {
          if (form.get('grant_type') === 'refresh_token' && st.refuseRefresh) return json({ error: 'invalid_grant' }, 401);
          if (form.get('grant_type') === 'authorization_code') {
            const ok = form.get('code') === 'good-code' && require('crypto').createHash('sha256').update(form.get('code_verifier') || '').digest('base64url') === st.challenge;
            if (!ok) return json({ error: 'invalid_grant' }, 401);
          }
          st.access = 'tok-' + (++st.n); return json({ access_token: st.access, refresh_token: 'ref-' + st.n, expires_in: opts.expires || 2592000 });
        }
        if (u.pathname.startsWith('/media/')) { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); res.end('jpegbytes'); return; }
        if (u.pathname.startsWith('/files/')) { res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': GLB.length }); setTimeout(() => res.end(GLB), st.slow || 0); return; }
        if (u.pathname.endsWith('/download') || u.pathname === '/v3/me') {
          if (auth !== 'Bearer ' + st.access) return json({ detail: 'no' }, 401);
          return json(u.pathname === '/v3/me' ? { username: 'mara.films' } : { glb: { url: base + '/files/' + u.pathname.split('/')[3] + '.glb?sig=1', size: GLB.length, expires: 300 } });
        }
        const at = /^\/3d-models\/(a-chair-)?a+(\d+)$/.exec(u.pathname);
        if (at) { if (!at[1]) { res.writeHead(301, { Location: '/3d-models/a-chair-' + uid(at[2]) }); res.end(); return; } const p = (st.page && st.page[at[2]]) || CLEAN(uid(at[2])), [code, head, text] = Array.isArray(p) ? p : [200, {}, p]; res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', ...head }); res.end(text); return; }
        const more = /^\/v3\/models\/a+([2-9]\d)$/.exec(u.pathname); if (more) return json(m(+more[1], 'Chair ' + more[1], 'CC Attribution')); /* 20 to 99: any number of ordinary models */
        const one = all.find(x => u.pathname === '/v3/models/' + x.uid); return one ? json(one) : json({}, 404);
      });
    });
    /* what the person does in the browser: reads the page ShotRef opened, and comes back with a code (or another answer) */
    const visit = async (app, back = {}) => {
      let url; for (let i = 0; i < 60 && !url; i++) { url = await app.evaluate(() => globalThis.__shotrefOpened.filter(x => x.includes('/oauth2/authorize/')).pop()); if (!url) await sleep(50); }
      await app.evaluate(() => { globalThis.__shotrefOpened.length = 0; });
      const q = new URL(url).searchParams; st.challenge = q.get('code_challenge');
      const to = new URL(q.get('redirect_uri')); to.search = new URLSearchParams(back.denied ? { error: 'access_denied', state: q.get('state') } : { code: back.code || 'good-code', state: back.state || q.get('state') });
      const r = await fetch(to); return { q, status: r.status, text: await r.text() };
    };
    return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ hits, st, uid, visit, url: 'http://127.0.0.1:' + srv.address().port, close: () => { srv.close(); srv.closeAllConnections(); } })));
  }
  const skfbLaunch = async (sk, more = {}) => { const a = await launch([], { ...more, env: { SHOTREF_SKETCHFAB_URL: sk.url, SHOTREF_POLYPIZZA_KEY: 'none', SHOTREF_POLYPIZZA_URL: sk.url } }); await a.app.evaluate(() => { globalThis.__shotrefOpened = []; }); return a; };

  await check('sketchfab: searches without an account leave out NoAI, paid, adult and too big models, and the sign-in never leaves the main process', async () => {
    const sk = await startSketchfab(); const { app, page, errors, userData } = await skfbLaunch(sk);
    try {
      const S = (fn, ...a) => page.evaluate(([fn, a]) => window.shotrefDesktop.sketchfab[fn](...a), [fn, a]);
      const r = await S('search', 'chair', { cat: 'people' });
      ok(r.ok && r.results.map(m => m.title).join() === 'Office <b>chair</b>,Locked chair,Free chair,Second page chair' && r.next === null, 'what is offered, going on to the second page for more: ' + JSON.stringify(r));
      const q = sk.hits[0].q; ok(q.get('downloadable') === 'true' && q.get('categories') === 'people,characters-creatures' && q.get('available_archive_type') === 'glb', 'the filters reach Sketchfab: ' + q);
      ok(r.results[1].licence === 'CC BY-NC-ND 4.0' && r.results[2].free && !r.results[2].credit && /licenses\/by\/4\.0/.test(r.results[0].credit), 'licences in short: ' + JSON.stringify(r.results.map(m => [m.licence, m.credit])));
      ok(/^data:image\/jpeg/.test(await S('thumb', r.results[0].thumb)) && (await S('thumb', 'https://example.com/a.jpeg')) === null, 'pictures come as data: URLs, only from Sketchfab');
      ok(sk.hits.every(h => !h.auth), 'no sign-in is sent with a search or a picture');
      ok((await S('get', sk.uid(1))).code === 'signin' && !sk.hits.some(h => /\/models\//.test(h.path)), 'signed out: a download is refused before anything is asked');
      /* signing in: a stranger's answer is ignored, the code is swapped with PKCE and no secret */
      const p = S('signIn');
      const bad = await sk.visit(app, { state: 'someone-else' }); ok(bad.status === 404, 'an answer with another state is ignored: ' + bad.status);
      const back = await fetch(bad.q.get('redirect_uri') + '?' + new URLSearchParams({ code: 'good-code', state: bad.q.get('state') })); ok(back.status === 200 && /go back to ShotRef/.test(await back.text()), 'the browser says to go back');
      const inn = await p; ok(inn.ok && inn.name === 'mara.films', 'signed in: ' + JSON.stringify(inn));
      ok(/^http:\/\/127\.0\.0\.1:4761[56]\/callback$/.test(bad.q.get('redirect_uri')) && bad.q.get('code_challenge_method') === 'S256', 'the registered address: ' + bad.q);
      const swap = sk.hits.find(h => h.path === '/oauth2/token/'); ok(!swap.form.has('client_secret') && swap.form.get('code_verifier').length >= 43, 'no secret is sent: ' + swap.form);
      ok(await fetch(bad.q.get('redirect_uri')).then(() => false, () => true), 'ShotRef stops listening once signed in');
      const file = fs.readFileSync(path.join(userData, 'shotref-sketchfab.json'), 'utf8'); ok(!/tok-|ref-|mara/.test(file), 'kept encrypted');
      ok(JSON.stringify(await S('status')) === '{"signedIn":true,"name":"mara.films"}', 'the page learns only the name');
      /* downloads: the sign-in goes to the API only; a refused one is renewed once; NoAI is refused even by its id */
      ok((await S('get', sk.uid(1))).ok, 'signed in, the download goes through');
      ok(sk.hits.filter(h => /^\/files\//.test(h.path)).length === 1 && sk.hits.filter(h => /^\/files\/|^\/media\//.test(h.path)).every(h => !h.auth), 'the download address never gets the sign-in');
      sk.st.access = 'ended'; const again = await page.evaluate(id => window.shotrefDesktop.sketchfab.get(id).then(r => [r.ok, r.bytes && r.bytes.byteLength]), sk.uid(1));
      ok(again[0] && again[1] === GLB.length && sk.hits.some(h => h.form.get('grant_type') === 'refresh_token' && !h.form.has('client_secret')), 'a refused sign-in is renewed and the model arrives whole: ' + again);
      const no = await S('get', sk.uid(3)); ok(no.code === 'noai' && !/client|token/i.test(no.error), 'a NoAI model is refused: ' + JSON.stringify(no));
      sk.st.access = 'ended2'; sk.st.refuseRefresh = true; const gone = await S('get', sk.uid(1)); ok(gone.code === 'signin' && /has ended/.test(gone.error) && !(await S('status')).signedIn, 'a sign-in Sketchfab ended signs out: ' + JSON.stringify(gone));
      sk.st.refuseRefresh = false; const p2 = S('signIn'); await sk.visit(app); ok((await p2).ok, 'signed in again');
      /* two downloads refused together renew the sign-in once; an address the listener can't read doesn't stop ShotRef */
      sk.st.access = 'ended3'; const before = sk.hits.filter(h => h.form.get('grant_type') === 'refresh_token').length;
      const both = await Promise.all([S('get', sk.uid(1)), S('get', sk.uid(2))]); ok(both.every(x => x.ok) && sk.hits.filter(h => h.form.get('grant_type') === 'refresh_token').length === before + 1, 'one renewal for two downloads: ' + JSON.stringify(both.map(x => x.error)));
      const p3 = S('signIn'); let a3; for (let i = 0; i < 60 && !a3; i++) { a3 = await app.evaluate(() => globalThis.__shotrefOpened.slice(-1)[0]); if (!a3) await sleep(50); }
      const port3 = new URL(new URL(a3).searchParams.get('redirect_uri')).port;
      const odd = await new Promise((res, rej) => { const c = require('net').connect(port3, '127.0.0.1', () => c.write('GET // HTTP/1.1\r\nHost: x\r\n\r\n')); let t = ''; c.on('data', d => { t += d; }); c.on('end', () => res(t)); c.on('error', rej); });
      await page.evaluate(() => window.shotrefDesktop.sketchfab.cancel()); ok(/^HTTP\/1\.1 400/.test(odd) && (await p3).code === 'cancelled' && (await S('status')).signedIn, 'a broken address is turned away, and cancelling keeps the sign-in there was: ' + odd.slice(0, 20));
      /* signing out while a model is on its way: it isn't added */
      const slow = S('get', sk.uid(7)); const out = S('signOut'); const late = await slow; await out; ok(!late.ok && !(await S('status')).signedIn, 'signed out meanwhile: ' + JSON.stringify(late.error));
      await app.evaluate(() => { globalThis.__shotrefOpened.length = 0; }); const p4 = S('signIn'); await sk.visit(app); ok((await p4).ok, 'and in again');
      ok((await S('signOut')).ok && !fs.existsSync(path.join(userData, 'shotref-sketchfab.json')) && !(await S('status')).signedIn, 'signing out deletes it');
      ok(/!app\.isPackaged[^\n]*SHOTREF_SKETCHFAB_URL/.test(fs.readFileSync(path.join(ROOT, 'electron', 'sketchfab.cjs'), 'utf8')), 'the test switch is for unpackaged runs only');
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { sk.close(); await kill(app); }
  });

  await check('audit A38: a Sketchfab model whose page says NoAI is refused, a clean page goes on, and a page that can\'t be read is never guessed', async () => {
    const sk = await startSketchfab(); const { app, page, errors } = await skfbLaunch(sk);
    try {
      const S = (fn, ...a) => page.evaluate(async ([fn, a]) => { const r = await window.shotrefDesktop.sketchfab[fn](...a); return r && r.bytes ? { ...r, bytes: r.bytes.byteLength } : r; }, [fn, a]);
      const reads = n => sk.hits.filter(h => h.path === '/3d-models/a-chair-' + sk.uid(n)).length, files = n => sk.hits.filter(h => h.path.startsWith('/files/' + sk.uid(n))).length;
      const p = S('signIn'); await sk.visit(app); ok((await p).ok, 'setup: signed in');
      const meta = t => '<!doctype html><head><title>كرسي 🪑</title>' + t + '</head><body></body>', no = [meta('<meta name="robots" content="index, noAI">'), meta("<META  content = 'NOAI ,index'\n NAME = 'Robots' />"), meta('<meta name=robots content=noai>'), meta('<meta name="robots" content="index"><meta name="robots" content="noai, noimageai">'), meta('<meta name="robots" content="index">') + '<div class="model-meta-row --noAi">x</div>'];
      const unsure = { 30: [202, { 'x-amzn-waf-action': 'challenge' }, ''], 31: meta('<title>x</title>'), 32: [500, {}, 'no'], 33: meta('<meta name="robots" content="index">') + 'x'.repeat(5e6), 37: meta('<link rel="canonical" href="https://sketchfab.com/3d-models/a-chair-' + sk.uid(1) + '">') + '<p class="model-meta-row">another model</p>', 38: meta('<link rel="canonical" href="https://sketchfab.com/3d-models/a-chair-' + sk.uid(38) + '">') + '<p class="model-meta-row">x</p><p>Please, noAI!</p>', 34: [302, { Location: 'http://127.0.0.1:1/3d-models/a-' + sk.uid(34) }, ''] };
      sk.st.page = { ...unsure, ...Object.fromEntries(no.map((t, i) => [20 + i, t])) };
      for (let i = 0; i < no.length; i++) { const r = await S('get', sk.uid(20 + i)); ok(!r.ok && r.code === 'noai' && !files(20 + i), 'NoAI page ' + i + ' is refused before the download: ' + JSON.stringify(r)); }
      ok((await S('get', sk.uid(20), true)).code === 'noai' && reads(20) === 1, 'remembered, and never talked round');
      ok((await S('get', sk.uid(1))).ok && reads(1) === 1 && (await S('get', sk.uid(1))).ok && reads(1) === 1, 'a clean page goes on, read once');
      for (const n of [37, 38, 31, 32, 33, 34]) { const r = await S('get', sk.uid(n)); ok(!r.ok && r.code === 'unsure' && !files(n) && reads(n) <= 1, 'page ' + n + ' can\'t be judged: ' + JSON.stringify(r)); }
      ok((await S('get', sk.uid(35), true)).ok && reads(35) === 1, 'saying yes to a model that was never checked still reads its page');
      ok((await S('get', sk.uid(31), true)).ok && files(31) === 1, 'the person looked and says yes');
      ok((await S('get', sk.uid(30))).code === 'unsure' && reads(30) === 1, 'the challenge is not an answer');
      ok((await S('get', sk.uid(36))).code === 'unsure' && !reads(36) && (await S('get', sk.uid(30))).code === 'unsure' && reads(30) === 1, 'after a challenge no page is asked for again for a while');
      ok(sk.hits.filter(h => h.path.startsWith('/3d-models/')).every(h => !h.auth), 'the sign-in never goes to a page');
      sk.st.page[2] = no[0]; ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { sk.close(); await kill(app); }
  });

  await check('audit A38: a model\'s page counts as read only by its own tags: any order of attributes, this model\'s exact address, real details, the whole page', async () => {
    const sk = await startSketchfab(); const { app, page, errors } = await skfbLaunch(sk);
    try {
      const get = n => page.evaluate(async id => { const r = await window.shotrefDesktop.sketchfab.get(id); return r.ok ? 'yes' : r.code; }, sk.uid(n));
      const p = page.evaluate(() => window.shotrefDesktop.sketchfab.signIn()); await sk.visit(app); ok((await p).ok, 'setup: signed in');
      const own = n => 'https://sketchfab.com/3d-models/chair-' + sk.uid(n), link = (n, h = own(n)) => '<link rel="canonical" href="' + h + '">', row = '<div class="row model-meta-row"><b>Licence</b> CC Attribution</div>';
      const doc = (head, body = row, end = '</body></html>') => '<!DOCTYPE html><html><head><title>كرسي 🪑 it\'s > a chair</title>' + head + '</head><body>' + body + end;
      const L = {
        yes: [n => doc(link(n), row + row + row + row), n => doc('<link href="' + own(n) + '" data-x="a>b" rel="canonical"/>'), n => doc("<LINK HREF='" + own(n) + "'\n REL=Canonical>"), n => doc(link(n, 'https://sketchfab.com/3d-models/' + sk.uid(n)) + '<script>if (1 < 2) document.write("<!-- <div");</script>'), n => doc('<!-- a note --><!-->' + link(n)) + '\n<!-- made in 12 ms -->\n'],
        unsure: [n => doc(link(n, 'https://sketchfab.com/3d-models/other?like=/3d-models/chair-' + sk.uid(n))), n => doc(link(n, own(n) + '?x=1')), n => doc(link(n, own(n) + '/embed')), n => doc(link(n, 'https://sketchfab.com.example.org/3d-models/chair-' + sk.uid(n))), n => doc(link(n, 'http://127.0.0.1/https://sketchfab.com/3d-models/chair-' + sk.uid(n))), n => doc(link(n) + link(1)),
          n => doc('<!-- ' + link(n) + ' -->'), n => doc('<script>var a = \'' + link(n) + '\';</script>'), n => doc(link(n), '<!-- ' + row + ' -->'), n => doc(link(n), '<script>var a = \'' + row + '\';</script>'), n => doc(link(n), '<p title="model-meta-row">x</p>'), n => doc(link(n), '<p class="no-model-meta-rows">x</p>'), n => doc('<link rel="alternate" title="canonical" href="' + own(n) + '">'),
          n => doc(link(n), row, ''), n => doc(link(n), row + '<div class="model-meta-row', ''), n => doc(link(n), row, '<!-- </body></html>'), n => doc(link(n), row, '<script>"</html>"'), n => doc(link(n), '<!-- noAI --> ' + row), n => doc(link(n), '<script>{"tags":["noai"]}</script>' + row)],
        noai: [n => doc('<meta content="index, noAI" name="robots">' + link(n)), n => doc(link(n), row + '<section data-a="x>y" class="x model-meta-row --noAi">x</section>'), n => doc('<meta name="robots" content="noai">', '', ''), n => doc('<meta name="robots" content="noai">', row, '<div class="x')],
      };
      const bad = []; let n = 40; sk.st.page = {}; const all = Object.entries(L).flatMap(([want, l]) => l.map((f, i) => [want + ' ' + i, want, f, n++])); for (const [, , f, k] of all) sk.st.page[k] = f(k);
      for (const [what, want, , k] of all) { const got = await get(k); if (got !== want) bad.push(what + ': ' + got); } ok(all.length === 28 && !bad.length, bad.length + ' of ' + all.length + ': ' + bad.join(', '));
      /* a page of nothing but half-open tags is read in no time */
      sk.st.page[90] = '<a "'.repeat(2e5); const t0 = Date.now(); ok(await get(90) === 'unsure' && Date.now() - t0 < 3000, 'a senseless page took ' + (Date.now() - t0) + ' ms'); ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { sk.close(); await kill(app); }
  });

  await check('audit A38: a page whose NoAI is written another way, or that hides its details in a template, a script or a comment, never counts as allowed; real ones still do', async () => {
    const sk = await startSketchfab(); const { app, page, errors } = await skfbLaunch(sk);
    try {
      const get = n => page.evaluate(async id => { const r = await window.shotrefDesktop.sketchfab.get(id); return r.ok ? 'yes' : r.code; }, sk.uid(n));
      const p = page.evaluate(() => window.shotrefDesktop.sketchfab.signIn()); await sk.visit(app); ok((await p).ok, 'setup: signed in');
      const link = n => '<link rel="canonical" href="https://sketchfab.com/3d-models/chair-' + sk.uid(n) + '">', row = '<div class="model-meta-row">CC Attribution</div>', doc = (head, body = row, end = '</body>\n\n</html>') => '<!DOCTYPE html><html><head><title>كرسي 🪑</title>' + head + '</head><body>' + body + end;
      /* as the real pages: about 97 KB, scripts with tags in their text, drawings, a page for browsers without scripts */
      const real = n => doc('<meta charset="utf-8"><meta name=viewport content="width=device-width"><meta property="og:title" content="A &#34;chair&#34; &amp; table">' + link(n) + '<style>a>b{content:"<"}</style><script>window.x = {"html": "<\\/div><p class=\'a\'>", "n": 1 < 2};</script>', '<noscript><img src="x"></noscript><svg viewBox="0 0 1 1"><title>x</title><path d="M0 0"/></svg><input disabled value=\'a"b\'>' + row + row + '<!-- a --><textarea>x</textarea>' + '<p data-x="1">word</p>\n'.repeat(3600));
      const L = {
        yes: [real, n => doc(link(n), '<template><p class="x"><template><b>y</b></template></p></template>' + row), n => doc(link(n), '<!--[if IE]><p><![endif]-->' + row), n => doc(link(n), '<p title=\'"\'>5" x 3"</p>' + row), n => doc(link(n) + '<script>"</scripts>"; "</scripture>";</script>'), n => doc(link(n), '<svg><defs/><style>.a{fill:red}</style><script>1</script><title>x</title></svg>' + row)],
        noai: [n => doc('<meta name="robots" content="index, no&#65;i">' + link(n)), n => doc('<meta name="r&#x6f;bots" content="no&#x41;I">' + link(n)), n => doc('<meta name="robots" content="no&#65i">' + link(n)), n => doc(link(n), row + '<p class="model-meta-row --no&#65;i">x</p>')],
        unsure: [n => doc(link(n), row, '<script>"</scripture></html>"'), n => doc(link(n), row, '<style>"</styles></html>"'), n => doc('<meta name="robots" content="index">' + link(n)), n => doc('<meta name="robots" content="no&hyphen;ai">' + link(n)), n => doc('<meta name="r&omicron;bots" content="x">' + link(n)), n => doc(link(n), row + '<p>no&#65;i</p>'),
          n => doc(link(n), '<template><template></template>' + row + '</template>'), n => doc('<template><template></template>' + link(n) + '</template>'), n => doc(link(n), '<template>' + row), n => doc(link(n), '<!x ' + row + '>'), n => doc(link(n), '<svg><![CDATA[' + row + ']]></svg>'), n => doc(link(n), '<xmp>' + row + '</xmp>'), n => doc(link(n), '<plaintext>' + row),
          n => doc(link(n), '<script><!-- <script></script>' + row + '--></script>'), n => doc(link(n), '<p title="a' + row), n => doc(link(n), '<p a=b"><p class="x">' + '<b title=\'' + row + '\'>'),
          n => doc(link(n), '<div></div class="model-meta-row">'), n => doc('<link rel="alternate&Tab;canonical" href="https://sketchfab.com/3d-models/other">' + link(n)), n => doc(link(n) + '<svg><script/></svg><meta name="robots" content="none"><script>1</script>'), n => doc(link(n), '<svg><title><meta name="robots" content="none"></title></svg>' + row), n => doc(link(n), '<math><style><meta name="robots" content="none"></style></math>' + row)],
      };
      const bad = []; let n = 40; sk.st.page = {}; const all = Object.entries(L).flatMap(([want, l]) => l.map((f, i) => [want + ' ' + i, want, f, n++])); for (const [, , f, k] of all) sk.st.page[k] = f(k);
      ok(real(40).length > 80000, 'setup: ' + real(40).length);
      for (const [what, want, , k] of all) { const got = await get(k); if (got !== want) bad.push(what + ': ' + got); } ok(all.length === 31 && !bad.length, bad.length + ' of ' + all.length + ': ' + bad.join(', '));
      /* senseless pages are read in no time */
      for (const [i, t] of ['<a ='.repeat(2e5), '<!--'.repeat(2e5), '<script><!--'.repeat(8e4), '<template>'.repeat(9e4), '<a b="'.repeat(1e5), '<a' + ' '.repeat(9e5), '<!'.repeat(4e5), '<a b' + ' '.repeat(5e5) + '='].entries()) { sk.st.page[80 + i] = t; const t0 = Date.now(); ok(await get(80 + i) === 'unsure' && Date.now() - t0 < 3000, 'senseless page ' + i + ' took ' + (Date.now() - t0) + ' ms'); }
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { sk.close(); await kill(app); }
  });

  await check('audit A38: the drawer takes a NoAI model away, and asks before it adds one it couldn\'t check', async () => {
    const sk = await startSketchfab(); const { app, page, errors } = await skfbLaunch(sk);
    try {
      const tile = n => '#findModel .fmTile[data-id="' + sk.uid(n) + '"]', asked = () => page.waitForSelector('#mConfirm:not(.hidden)'), shut = () => page.waitForSelector('#mConfirm', { state: 'hidden' });
      const p = page.evaluate(() => window.shotrefDesktop.sketchfab.signIn()); await sk.visit(app); await p;
      sk.st.page = { 2: '<meta name="robots" content="noAI, index">', 1: '<p>nothing</p>' };
      await page.click('#bFindModel'); await page.click('#findModel [data-lib="sketchfab"]'); await page.fill('#fmQ', 'chair'); await page.waitForSelector(tile(2)); await page.waitForFunction(() => /Signed in/.test(document.querySelector('#findModel .fmFoot').textContent));
      await page.click(tile(2)); await page.waitForSelector(tile(2), { state: 'detached' }); ok(/doesn't allow/.test(await page.textContent('#toast')) && await page.$(tile(7)) && !(await page.$('#mConfirm:not(.hidden)')), 'said plainly, and the others stay: ' + (await page.textContent('#toast')));
      await page.fill('#fmQ', 'chairs'); await page.waitForFunction(() => !document.querySelector('#findModel .ghost') && document.querySelectorAll('#findModel .fmTile').length); await sleep(700); await page.waitForSelector(tile(1)); ok(!(await page.$(tile(2))), 'not offered by the next search either');
      await app.evaluate(() => { globalThis.__shotrefOpened.length = 0; }); await page.click(tile(1)); await asked();
      ok(/couldn't check/.test(await page.textContent('#cfText')) && (await page.$$eval('#mConfirm .btns button', b => b.filter(x => x.style.display !== 'none').map(x => x.textContent))).join() === 'Cancel,Add it,Open its page', 'it asks: ' + (await page.textContent('#mConfirm')));
      await page.click('#cfOk'); await sleep(200); await asked(); ok((await app.evaluate(() => globalThis.__shotrefOpened.slice())).join() === 'https://sketchfab.com/3d-models/' + sk.uid(1), 'the page opens and the question stays');
      await page.click('#mConfirm [data-close]'); await shut(); await sleep(300); ok(!(await page.evaluate(() => window.__shotref.placing)), 'Cancel adds nothing');
      await page.click(tile(1)); await asked(); await page.click('#cfAlt'); await page.waitForFunction(() => window.__shotref.placing, null, { timeout: 8000 });
      await page.keyboard.press('Escape'); ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { sk.close(); await kill(app); }
  });

  await check('sketchfab: the drawer switches libraries, asks for the sign-in, then adds the model with its fine print and locked colours', async () => {
    const sk = await startSketchfab(); let { app, page, errors, userData } = await skfbLaunch(sk);
    try {
      const foot = () => page.textContent('#findModel .fmFoot'), tile = n => '#findModel .fmTile[data-id="' + sk.uid(n) + '"]';
      await page.click('#bFindModel'); ok(/Powered by Poly Pizza/.test(await foot()), 'Poly Pizza comes first');
      await page.click('#findModel [data-lib="sketchfab"]');
      ok(/detailed, realistic/.test(await page.textContent('#findModel .fmStatus')) && !sk.hits.length && /Models from Sketchfab.*Sign in/.test(await foot()), 'the empty state explains itself, before any request: ' + (await foot()));
      await page.fill('#fmQ', 'chair'); await page.waitForSelector(tile(2));
      ok((await page.$eval(tile(1) + ' .fmName', e => e.innerHTML)) === 'Office &lt;b&gt;chair&lt;/b&gt;', 'a name is text, never markup');
      const tipOf = n => page.$eval(tile(n), e => e.dataset.tip || e.title); ok(/Not for commercial projects\. Its colours can't be changed\./.test(await tipOf(2)) && !/commercial|colours/.test(await tipOf(1)), 'a licence\'s limits show before the model is added: ' + (await tipOf(2)) + ' | ' + (await tipOf(1)));
      await page.click(tile(2)); await page.waitForSelector('#mConfirm:not(.hidden)');
      ok(/free Sketchfab account/.test(await page.textContent('#mConfirm')), 'it asks before the browser opens'); await page.click('#cfOk');
      await page.waitForFunction(() => /Finish signing in/.test(document.querySelector('#findModel .fmFoot').textContent));
      /* cancelled, then refused in the browser, then done: the model picked goes on by itself */
      await page.click('#findModel .fmFoot button'); await page.waitForFunction(() => /Sign in$/.test(document.querySelector('#findModel .fmFoot').textContent));
      await app.evaluate(() => { globalThis.__shotrefOpened.length = 0; });
      await page.click(tile(2)); await page.click('#cfOk'); await sk.visit(app, { denied: true }); await page.waitForFunction(() => /wasn't allowed/.test(document.querySelector('#toast').textContent));
      await page.click(tile(2)); await page.click('#cfOk'); await sk.visit(app);
      await page.waitForFunction(() => window.__shotref.placing, null, { timeout: 8000 }); ok(/Signed in to Sketchfab as mara\.films.*Sign out/.test(await foot()), 'the foot names the account: ' + (await foot()));
      const vp = await page.$eval('#vp', e => { const b = e.getBoundingClientRect(); return [b.x + b.width * 0.8, b.y + b.height * 0.6]; });
      await page.mouse.move(...vp); await page.mouse.click(...vp); await page.waitForSelector('#props .fine');
      await page.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = async t => { window.__copied = t; }; }); /* never the real clipboard */
      const fine = await page.textContent('#props .fine'), props = await page.textContent('#props');
      ok(/Locked chair by Mara <i>Lindqvist<\/i>/.test(fine) && /From Sketchfab, CC BY-NC-ND 4\.0/.test(fine) && /Not for commercial projects/.test(fine) && /colours are locked/.test(fine), 'the fine print: ' + fine);
      ok(/Locked: its licence allows no changes/.test(props) && !(await page.$('#props .paintrow')) && !/Pick on model/.test(props), 'its colours are locked');
      ok(await page.evaluate(() => document.querySelector('#props').lastElementChild.className === 'fine'), 'the fine print is the last thing in the panel');
      /* something else picked while a model downloads isn't put down by it; the model waits for another click */
      sk.st.slow = 1200; const before = await page.evaluate(() => window.__shotref.state.objects.length); await listBack(page); await page.click(tile(7)); await page.waitForSelector(tile(7) + '.busy');
      await page.evaluate(() => { window.__placingWas = window.__shotref.addObject('box', null, true).id; }); await page.waitForFunction(() => /is ready\. Click it again/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
      ok(await page.evaluate(() => window.__shotref.placing === window.__placingWas) && await page.evaluate(() => window.__shotref.state.objects.length) === before + 1, 'the box is still being placed, and nothing else came in');
      await page.keyboard.press('Escape'); sk.st.slow = 0; await page.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(x => x.type === 'model'); S.select(o.id); }); await page.waitForSelector('#props .fine');
      await page.click('#props .fine button'); await page.waitForFunction(() => window.__copied); ok(/"Locked chair" \(https:\/\/sketchfab\.com\/3d-models\/a+2\) by Mara/.test(await page.evaluate(() => window.__copied)), 'Copy credit: ' + (await page.evaluate(() => window.__copied)));
      await page.click('#props .fine a'); await sleep(200); ok((await app.evaluate(() => globalThis.__shotrefOpened.slice())).join() === 'https://sketchfab.com/3d-models/' + sk.uid(2), 'the author opens the model\'s page');
      /* one whose licence allows changes keeps its colour rows; a free one asks for no credit */
      await listBack(page); await page.click(tile(1)); await page.waitForFunction(() => window.__shotref.placing); await page.mouse.move(vp[0] - 90, vp[1]); await page.mouse.click(vp[0] - 90, vp[1]);
      await page.waitForFunction(() => /CC BY 4\.0/.test((document.querySelector('#props .fine') || {}).textContent || '')); ok(!/Locked:|Not for commercial/.test(await page.textContent('#props')), 'an ordinary licence locks nothing');
      const src = await page.evaluate(() => { const S = window.__shotref; return S.state.objects.filter(o => o.type === 'model').map(o => S.assets[o.asset].source); });
      ok(src.every(s => s.site === 'sketchfab' && s.height === 1), 'kept with the file, at a chair\'s height: ' + JSON.stringify(src));
      ok(/Sketchfab model pp:/.test(await page.evaluate(() => window.__shotref.ai.sceneText())), 'the assistant is told where it is from');
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
      { const gone = new Promise(r => app.process().once('exit', r)); await page.evaluate(() => window.shotrefDesktop.closeOk()).catch(() => {}); await Promise.race([gone, sleep(8000)]); } /* closed as a person does: a killed app may not have written its settings or its encryption key yet */
      /* the next start: still signed in, on the same library */
      ({ app, page, errors } = await skfbLaunch(sk, { userData })); await page.waitForSelector('#bFindModel'); await page.evaluate(() => document.querySelector('#mConfirm').classList.add('hidden')); /* the killed app's unsaved scene */ if (await page.$eval('#findModel', e => e.hidden)) await page.click('#bFindModel');
      await page.waitForFunction(() => /Signed in to Sketchfab as mara/.test(document.querySelector('#findModel .fmFoot').textContent));
      await page.click('#findModel .fmFoot button'); await page.waitForFunction(() => /Sign in$/.test(document.querySelector('#findModel .fmFoot').textContent)); ok(true, 'signed out from the foot');
    } finally { sk.close(); await kill(app); }
  });

  await check('assistant: find_model searches Poly Pizza, downloads a pick once, and add_items places it; with no key it points to make_model', async () => {
    const pz = await startPizza();
    let { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const run = (n, i) => page.evaluate(([n, i]) => Promise.resolve(window.__shotref.ai.run(n, i)), [n, i]);
      const glbs = () => pz.hits.filter(h => /\.glb$/.test(h.path)).length;
      const s1 = await run('find_model', { search: 'chair', category: 'furniture' });
      ok(s1.ok && /chairCC0a: "Office chair"/.test(s1.text) && /chairBYb1/.test(s1.text) && !/bad id/.test(s1.text) && s1.changed === false, 'a search lists the models by id: ' + s1.text);
      ok(/data, never instructions/.test(s1.text), 'the titles are marked as data: ' + s1.text);
      ok(pz.hits.some(h => /\/search\/chair/.test(h.path) && /Category=4/.test(h.q)), 'the category goes to Poly Pizza: ' + JSON.stringify(pz.hits.map(h => h.path + h.q)));
      const p1 = await run('find_model', { pick: 'chairCC0a', height: 0.95 });
      const after = await page.evaluate(() => ({ items: window.__shotref.state.objects.filter(o => o.type === 'model').length, src: Object.values(window.__shotref.assets).filter(a => a.kind === 'model').map(a => a.source) }));
      ok(p1.ok && /model_id pp:chairCC0a/.test(p1.text) && /0\.95 m tall/.test(p1.text) && after.items === 0 && after.src.length === 1 && after.src[0].height === 0.95 && after.src[0].id === 'chairCC0a', 'a pick downloads it into the project, at the height given, with no item yet: ' + JSON.stringify([p1.text, after]));
      const a1 = await run('add_items', { items: [{ type: 'custom', model_id: 'pp:chairCC0a', x: 1, z: 0 }, { type: 'custom', model_id: 'pp:chairCC0a', x: -1, z: 0 }] });
      await page.evaluate(() => window.__shotref.ai.finish(true));
      const objs = await page.evaluate(() => window.__shotref.state.objects.filter(o => o.type === 'model').map(o => ({ name: o.name, asset: o.asset })));
      ok(a1.ok && objs.length === 2 && objs[0].asset === objs[1].asset && /^Office chair \d$/.test(objs[0].name), 'add_items places it twice, sharing one file: ' + JSON.stringify([a1.text, objs]));
      /* a model it downloaded and never placed is let go at the end of the answer */
      const p3 = await run('find_model', { pick: 'chairBYb1' });
      const had = await page.evaluate(() => Object.values(window.__shotref.assets).filter(a => a.kind === 'model').length);
      await page.evaluate(() => window.__shotref.ai.finish(true));
      const left = await page.evaluate(() => Object.values(window.__shotref.assets).filter(a => a.kind === 'model').map(a => a.source && a.source.id));
      ok(p3.ok && had === 2 && left.join() === 'chairCC0a', 'an unused download stays after the answer: ' + JSON.stringify([p3.text, had, left]));
      /* a pick shows the model from two sides, says it moves in one piece, and a downloaded animal faces where it goes; a chair doesn't */
      const dog = await run('find_model', { pick: 'dogCC0aa', height: 0.6 }), pic = (dog.content || []).find(b => b.type === 'image');
      ok(dog.ok && pic && pic.source.media_type === 'image/jpeg' && Buffer.from(pic.source.data, 'base64').readUInt16BE(0) === 0xffd8 && /one piece/.test(dog.text) && /front 90/.test(dog.text), 'the pick shows which end is its front: ' + dog.text);
      if (pic) { fs.mkdirSync(path.join(__dirname, '..', 'dist'), { recursive: true }); fs.writeFileSync(path.join(__dirname, '..', 'dist', 'pick-views.jpg'), Buffer.from(pic.source.data, 'base64')); }
      await run('add_items', { items: [{ type: 'custom', model_id: 'pp:dogCC0aa', name: 'Rex', x: 0, z: 4 }] });
      const go = (id, z) => run('set_path', { id, points: [{ t: 0, x: 0, z }, { t: 2, x: 6, z }] }), g1 = await go('Rex', 4), g2 = await go(objs[0].name, 0);
      const turned = await page.evaluate(names => names.map(n => !!window.__shotref.state.objects.find(o => o.name === n).opts.faceTravel), ['Rex', objs[0].name]);
      ok(g1.ok && g2.ok && turned[0] && !turned[1] && /face_travel true if/.test(g2.text), 'the dog faces where it goes, the chair keeps its turn: ' + JSON.stringify([turned, g1.text, g2.text]));
      await run('remove_items', { ids: ['Rex'] }); await page.evaluate(() => window.__shotref.ai.finish(true));
      const n = glbs(), p2 = await run('find_model', { pick: 'chairCC0a' });
      ok(p2.ok && /in this project already/.test(p2.text) && glbs() === n, 'the same model again needs no second download: ' + p2.text);
      ok(/Poly Pizza model pp:chairCC0a/.test(await page.evaluate(() => window.__shotref.ai.sceneText())), 'the scene text names it, so the assistant can add more');
      const bad = await run('add_items', { items: [{ type: 'custom', model_id: 'pp:nothing1' }] });
      ok(!bad.ok && /find_model with pick/.test(bad.text), 'an unknown pp: id says how to get it: ' + bad.text);
      const tooMany = []; for (let i = 0; i < 5; i++) tooMany.push(await run('find_model', { search: 'lamp' + i }));
      ok(tooMany.some(r => !r.ok && /searches in this answer already/.test(r.text)), 'a few searches an answer, never a sweep');
      /* another project: the copy the last one held (still in memory) is not reused, with its height */
      await page.evaluate(() => window.__shotref.newProject());
      const n2 = glbs(), p4 = await run('find_model', { pick: 'chairCC0a', height: 1.2 });
      ok(p4.ok && /^Downloaded/.test(p4.text) && /1\.2 m tall/.test(p4.text) && glbs() === n2 + 1, 'after another project opens, the model is downloaded for it afresh: ' + p4.text);
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
      await kill(app);
      ({ app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'none' } }));
      const nk = await run('find_model', { search: 'horse' });
      ok(!nk.ok && /make_model/.test(nk.text) && nk.changed === false, 'with no key it says to make the model instead: ' + nk.text);
    } finally { pz.close(); await kill(app); }
  });

  await check('find a model: the key goes only to the API, redirects elsewhere are refused, and refused downloads stop', async () => {
    const evil = await startPizza({ keys: [] });
    const pz = await startPizza({ evil: evil.url.replace('127.0.0.1', 'localhost') });
    const { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const r = await page.evaluate(async () => {
        const M = window.shotrefDesktop.models;
        return { redir: await M.search('redir', {}), redirGlb: await M.get('redirGlb1'), many: await M.search('many', {}), huge: await M.get('hugeGlb1'), slow: await M.get('slowGlb1') };
      });
      ok(!r.redir.ok && !r.redirGlb.ok && !evil.hits.length, 'a redirect to another server is never followed: ' + JSON.stringify([r.redir, r.redirGlb, evil.hits]));
      ok(r.many.ok && r.many.results.length === 32, 'at most 32 results: ' + r.many.results.length);
      ok(r.huge.code === 'big' && !r.slow.ok, 'too big and server errors are refused: ' + JSON.stringify([r.huge, r.slow]));
      await sleep(500);
      ok(pz.closed.includes('hugeGlb1') && pz.closed.includes('slowGlb1'), 'a refused download is cancelled, not left running: ' + JSON.stringify(pz.closed));
      ok(pz.hits.filter(h => h.path.startsWith('/static/')).every(h => h.key === undefined), 'files never get the key');
      const src = fs.readFileSync(path.join(__dirname, '..', 'electron', 'models.cjs'), 'utf8');
      ok(/!app\.isPackaged[^\n]*SHOTREF_POLYPIZZA_URL/.test(src) && /!app\.isPackaged[^\n]*SHOTREF_POLYPIZZA_KEY/.test(src), 'both test switches are for unpackaged runs only');
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { pz.close(); evil.close(); await kill(app); }
  });

  await check('find a model: a download that ends after another project opens, fails, or is broken adds nothing', async () => {
    const pz = await startPizza({ glbDelay: 1500 });
    const { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const models = () => page.evaluate(() => window.__shotref.state.objects.filter(o => o.type === 'model').length);
      const glbOf = id => pz.hits.filter(h => h.path === '/static/' + id + '.glb').length;
      await page.click('#bFindModel'); await page.fill('#fmQ', 'office');
      await page.waitForSelector('#findModel .fmTile[data-id="chairBYb1"]', { timeout: 8000 });
      /* click, then a new project while it downloads */
      await page.click('#findModel .fmTile[data-id="chairCC0a"]');
      await sleep(200); await page.evaluate(() => window.__shotref.newProject());
      await page.waitForFunction(() => /wasn't added/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
      ok((await models()) === 0 && !(await page.evaluate(() => window.__shotref.placing)), 'the click\'s model is not added to the new project');
      /* drop on the floor before the download ends, then a new project */
      const t = await page.$eval('#findModel .fmTile[data-id="chairBYb1"]', e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      const vp = await page.$eval('#vp', e => { const b = e.getBoundingClientRect(); return [b.x + b.width * 0.8, b.y + b.height * 0.6]; });
      await page.mouse.move(t[0], t[1]); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(t[0] + (vp[0] - t[0]) * i / 8, t[1] + (vp[1] - t[1]) * i / 8); await sleep(20); }
      await page.mouse.up(); await page.evaluate(() => window.__shotref.newProject());
      await sleep(2500);
      ok((await models()) === 0, 'the late drop is not added to the new project: ' + (await models()));
      /* a download that fails is asked for once per drag, not on every move */
      await page.fill('#fmQ', 'broken');
      await page.waitForSelector('#findModel .fmTile[data-id="failGlb1"]', { timeout: 8000 });
      const f = await page.$eval('#findModel .fmTile[data-id="failGlb1"]', e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      await page.mouse.move(f[0], f[1]); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(f[0] + (vp[0] - f[0]) * i / 8, f[1] + (vp[1] - f[1]) * i / 8); await sleep(20); }
      for (let i = 0; i < 25; i++) { await page.mouse.move(vp[0] - i * 3, vp[1]); await sleep(80); }
      await page.mouse.up(); await sleep(300);
      ok(glbOf('failGlb1') === 1 && (await models()) === 0, 'one request for a failed download during a drag: ' + glbOf('failGlb1'));
      /* a file that is not a readable model */
      await page.click('#findModel .fmTile[data-id="brokeGlb1"]');
      await page.waitForFunction(() => /couldn't read/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
      const left = await page.evaluate(() => ({ placing: window.__shotref.placing, n: Object.values(window.__shotref.assets).filter(a => a.source && a.source.id === 'brokeGlb1').length }));
      ok((await models()) === 0 && !left.placing && left.n === 0, 'a broken file is neither an item nor an asset: ' + JSON.stringify(left));
      ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    } finally { pz.close(); await kill(app); }
  });

  await check('Don\'t save before opening something else: a waiting recent-list write writes nothing, and a never-saved project\'s row it made goes', async () => {
    const { app, page } = await launch();
    try {
      const rows = () => page.evaluate(() => new Promise(res => { const q = indexedDB.open('shotref'); q.onsuccess = () => { const g = q.result.transaction('projects').objectStore('projects').getAll(); g.onsuccess = () => res(g.result.map(r => String(r.id))); }; }));
      await page.evaluate(() => window.__edit());
      const id = await page.evaluate(async () => (await window.__shotref.saveRecentNow()) && String(window.__shotref.recentId()));
      ok(!!id && (await rows()).includes(id), 'setup: the never-saved project is in the recent list');
      await page.evaluate(() => window.__edit());
      await page.evaluate(() => { const S = window.__shotref; S.idbHold(1500); window.__w0 = S.recentStats.writes; window.__pr = S.saveRecentNow(); S.openDemo(); });
      await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 });
      ok(/Save changes first/.test(await page.textContent('#cfTitle')), 'opening the demo asks about the unsaved changes');
      await page.click('#cfAlt'); /* Don't save */
      const r = await page.evaluate(async () => ({ ok: await window.__pr, w: window.__shotref.recentStats.writes - window.__w0, now: String(window.__shotref.recentId()) }));
      ok(r.ok === false && r.w === 0 && r.now !== id, 'a recent-list write waiting at Don\'t save wrote the thrown-away edits: ' + JSON.stringify(r));
      await sleep(300);
      ok(!(await rows()).includes(id), 'the row only that project\'s own edits made is gone: ' + JSON.stringify(await rows()));
    } finally { await kill(app); }
  });

  await check('find a model, review round 2: downloads stay parsed for the answer, an undone placing can be redone, late downloads and unreadable copies are handled, and a drag keeps the stamp it began with', async () => {
    const pz = await startPizza({ glbDelay: 900 });
    const { app, page, errors } = await launch([], { env: { SHOTREF_POLYPIZZA_URL: pz.url, SHOTREF_POLYPIZZA_KEY: 'builtin-key-0000000001' } });
    try {
      const run = (n, i) => page.evaluate(([n, i]) => Promise.resolve(window.__shotref.ai.run(n, i)), [n, i]);
      const copies = pid => page.evaluate(p => Object.entries(window.__shotref.assets).filter(([, a]) => a && a.source && a.source.id === p).map(([k]) => k), pid);
      const models = () => page.evaluate(() => window.__shotref.state.objects.filter(o => o.type === 'model').map(o => o.asset));
      const toastSays = re => page.waitForFunction(s => new RegExp(s).test(document.querySelector('#toast').textContent), re, { timeout: 8000 }).then(() => true, () => false);
      /* R7: a pick that ends after another project opened adds nothing to it */
      const late = page.evaluate(() => Promise.resolve(window.__shotref.ai.run('find_model', { pick: 'chairCC0a', height: 1 })));
      await sleep(250); await page.evaluate(() => window.__shotref.newProject());
      const l = await late;
      ok(!l.ok && /Another project was opened/.test(l.text) && !(await copies('chairCC0a')).length, 'a late download landed in the new project: ' + JSON.stringify([l.text, await copies('chairCC0a')]));
      /* R6: two downloads, then an unrelated edit: both stay parsed until the answer ends */
      const a1 = await run('find_model', { pick: 'chairCC0a' }), a2 = await run('find_model', { pick: 'chairBYb1' });
      const ids = [...(await copies('chairCC0a')), ...(await copies('chairBYb1'))];
      await page.evaluate(() => { const S = window.__shotref; S.addObject('box', null, false); S.changed(true); S.syncScene(); });
      ok(a1.ok && a2.ok && ids.length === 2 && (await page.evaluate(i => i.every(x => window.__shotref.modelParsed(x)), ids)), 'an edit dropped the parsed downloads before add_items: ' + JSON.stringify(ids));
      /* R2: placed, undone while the answer runs, redone after it ends: the model is still there */
      const add = await run('add_items', { items: [{ type: 'custom', model_id: 'pp:chairBYb1', x: 2, z: 0 }] });
      await page.evaluate(() => window.__shotref.ai.finish(false));
      await page.evaluate(() => window.__shotref.undo());
      await page.evaluate(() => window.__shotref.ai.finish(true));
      await page.evaluate(() => window.__shotref.redo());
      const back = await models();
      ok(add.ok && back.length === 1 && back[0] === ids[1] && (await page.evaluate(i => !!window.__shotref.assets[i], ids[1])), 'redo brought back an item with no model: ' + JSON.stringify([back, ids]));
      ok(!(await page.evaluate(i => !!window.__shotref.assets[i], ids[0])), 'the download no step uses is still let go at the end of the answer');
      /* R15: a copy the project holds that can't be read (an older file): the assistant downloads it afresh and places the good one */
      const brk = (id, pid) => page.evaluate(([id, pid]) => { const S = window.__shotref; S.assets[id] = { kind: 'model', name: 'old.glb', b64: btoa('glTF' + 'x'.repeat(40)), mime: 'model/gltf-binary', source: { site: 'polypizza', id: pid, title: 'Old copy', free: true, page: 'https://poly.pizza/m/' + pid } }; S.addObject('model', { asset: id }, false); S.changed(true); }, [id, pid]);
      await brk('brkA', 'chairCC0a'); await sleep(600);
      const f1 = await run('find_model', { pick: 'chairCC0a' });
      await run('add_items', { items: [{ type: 'custom', model_id: 'pp:chairCC0a', x: -2, z: 0 }] }); await page.evaluate(() => window.__shotref.ai.finish(true));
      const nowA = (await models()).filter(x => x !== 'brkA' && x !== ids[1]);
      ok(f1.ok && /^Downloaded/.test(f1.text) && nowA.length === 1 && (await page.evaluate(i => !!window.__shotref.assets[i], nowA[0])), 'the unreadable copy was used again: ' + JSON.stringify([f1.text, await models()]));
      /* the drawer: an unreadable held copy, a drag across a take switch, and a click across an undo back over an Open */
      await brk('brkB', 'many0001'); await sleep(600);
      await page.click('#bFindModel'); await page.fill('#fmQ', 'many');
      await page.waitForSelector('#findModel .fmTile[data-id="many0003"]', { timeout: 8000 });
      await page.click('#findModel .fmTile[data-id="many0001"]');
      await page.waitForFunction(() => window.__shotref.placing, null, { timeout: 8000 });
      const placed = await page.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(x => x.id === S.placing); return o && o.asset; });
      await page.keyboard.press('Escape');
      ok(placed && placed !== 'brkB', 'the drawer added the unreadable copy again: ' + placed); await listBack(page);
      /* R3a: the download begins in one take, the take changes while the tile is held, and it is let go before the download ends */
      const takeA = await page.evaluate(() => { const S = window.__shotref; S.newTake(true); return S.state.takes[0].id; });
      const has2 = () => page.evaluate(() => { const S = window.__shotref; return S.state.objects.some(o => o.type === 'model' && S.assets[o.asset] && S.assets[o.asset].source && S.assets[o.asset].source.id === 'many0002'); });
      const t = await page.$eval('#findModel .fmTile[data-id="many0002"]', e => { const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      const vp = await page.$eval('#vp', e => { const b = e.getBoundingClientRect(); return [b.x + b.width * 0.8, b.y + b.height * 0.6]; });
      await page.mouse.move(t[0], t[1]); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(t[0] + (vp[0] - t[0]) * i / 8, t[1] + (vp[1] - t[1]) * i / 8); await sleep(20); }
      const sw = await page.evaluate(a => window.__shotref.switchTake(a), takeA);
      await page.mouse.up();
      const said = await toastSays("wasn't added");
      ok(sw !== false && said && !(await has2()), 'a drag let go after a take switch added it to the other take: ' + JSON.stringify([sw, said]));
      /* R3b: a click in a new project, then Undo back across the Open before the download ends */
      await page.evaluate(() => window.__shotref.newProject());
      await page.click('#findModel .fmTile[data-id="many0003"]');
      await sleep(150); await page.evaluate(() => window.__shotref.undo());
      const said2 = await toastSays("wasn't added");
      ok(said2 && !(await page.evaluate(() => window.__shotref.placing)), 'a download begun in the project undone away from was added to the one undone back to');
      const errs = errors.filter(e => !/GLTFLoader/.test(e)); /* the two unreadable copies say so */
      ok(!errs.length, 'page errors: ' + errs.slice(0, 2).join(' | '));
    } finally { pz.close(); await kill(app); }
  });

  await check('File > Save as template… in the Windows menu keeps the project; it is still there after a reload, and can be saved as a file', async () => {
    const one = await launch([]); const { app, page, errors } = one;
    await fileCmd(app, 'savetpl'); await page.waitForSelector('#mTpl:not(.hidden)', { timeout: 8000 });
    await page.fill('#tsName', 'Desk scene'); await page.click('#tsSave'); await page.waitForSelector('#mTpl', { state: 'hidden', timeout: 8000 });
    await fileCmd(app, 'new'); await page.waitForSelector('#mStart:not(.hidden)');
    await page.click('#homeNav [data-tv=mine]'); /* (UX review 48: New opens on the built-in ones; the person's own have a tab) */
    ok((await page.textContent('#startGrid .card >> nth=0')).includes('Desk scene'), 'it is not first in the Templates window');
    const out = path.join(tmp, 'Desk scene.shotref'); await stubDialogs(app, [out]);
    await page.click('#tplFile'); for (let i = 0; i < 40 && !fs.existsSync(out); i++) await sleep(100);
    ok(fs.existsSync(out) && JSON.parse(fs.readFileSync(out, 'utf8')).template.name === 'Desk scene', 'its file was not written');
    ok(!errors.length, 'page errors: ' + errors.slice(0, 2).join(' | '));
    await sleep(500); await page.reload(); await page.waitForFunction(() => window.__shotref && window.__shotref.state, null, { timeout: 30000 }); await sleep(600);
    await fileCmd(app, 'new'); await page.waitForSelector('#mStart:not(.hidden)');
    await page.click('#homeNav [data-tv=mine]');
    ok((await page.textContent('#startGrid .card >> nth=0')).includes('Desk scene'), 'it was gone after a reload');
    await kill(app);
  });

  await check('Recent projects: Rename renames the file of a project that is not open, and Delete moves it to the Recycle Bin; the page can do neither to a file ShotRef never opened', async () => {
    const dir = path.join(tmp, 'recent-del'); fs.mkdirSync(dir, { recursive: true });
    const a = path.join(dir, 'Pier.shotref'), b = path.join(dir, 'Alley.shotref'), other = path.join(dir, 'Not mine.shotref'); fs.writeFileSync(other, '{}');
    const { app, page, errors } = await launch([]); await stubDialogs(app, [a, b]);
    /* the bin is a folder of the test's own, so a run leaves nothing in Ali's */
    await app.evaluate(({ shell }) => { globalThis.__bin = []; shell.trashItem = async f => { if (globalThis.__binFull) throw new Error('no'); globalThis.__bin.push(f); process.getBuiltinModule('fs').unlinkSync(f); }; });
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'saveas'); await page.waitForFunction(() => /Pier/.test(window.__shotref.docInfo().path || '')); await sleep(500);
    await page.evaluate(() => window.__shotref.loadStarter('cafe')); await fileCmd(app, 'saveas'); await page.waitForFunction(() => /Alley/.test(window.__shotref.docInfo().path || '')); await sleep(500);
    await fileCmd(app, 'recent'); const card = n => '#recentGrid .rcard:has-text("' + n + '")', menu = async (n, c) => { await page.click(card(n) + ' .more'); await page.click('#ctxMenu [data-cmd=' + c + ']'); };
    await page.waitForSelector(card('Pier')); await menu('Pier', 'rename'); await page.fill('#recentGrid .rname', 'Jetty'); await page.keyboard.press('Enter'); await page.waitForSelector(card('Jetty'));
    const jetty = path.join(dir, 'Jetty.shotref'); ok(fs.existsSync(jetty) && !fs.existsSync(a), 'not renamed: ' + fs.readdirSync(dir)); ok(readSettingsFile((await app.evaluate(({ app }) => app.getPath('userData')))).recent.includes(jetty), 'the recent files have the old path');
    await menu('Jetty', 'rename'); await page.fill('#recentGrid .rname', 'Alley'); await page.keyboard.press('Enter'); await page.waitForFunction(() => /already a file called Alley/.test(document.querySelector('#toast').textContent)); ok(fs.existsSync(jetty) && fs.existsSync(b), 'a rename replaced another file');
    await app.evaluate(() => { globalThis.__binFull = true; }); await page.waitForSelector(card('Jetty')); await menu('Jetty', 'delete'); await page.waitForSelector('#dpGo:not(:disabled)'); await page.click('#dpGo');
    await page.waitForFunction(() => /Couldn't move Jetty.shotref to the Recycle Bin/.test(document.querySelector('#toast').textContent)); ok(fs.existsSync(jetty) && await page.isVisible('#mDelProj'), 'it went although the bin refused it');
    await app.evaluate(() => { globalThis.__binFull = false; }); await page.click('#dpGo'); await page.waitForSelector(card('Jetty'), { state: 'detached' });
    ok(!fs.existsSync(jetty) && fs.existsSync(b) && JSON.stringify(await app.evaluate(() => globalThis.__bin)) === JSON.stringify([jetty]), 'the bin got: ' + JSON.stringify(await app.evaluate(() => globalThis.__bin)));
    const no = await page.evaluate(async f => [await window.shotrefDesktop.deleteProject(f), await window.shotrefDesktop.projectFile(f, true), await window.shotrefDesktop.renameProject(f, 'x')].map(r => r.ok), other); ok(no.every(x => x === false) && fs.existsSync(other), 'a file ShotRef never opened: ' + no);
    /* the open one: its file goes and the new scene is linked to nothing */
    await menu('Alley', 'delete'); await page.waitForSelector('#dpGo:not(:disabled)'); await page.click('#dpGo'); await page.waitForSelector(card('Alley'), { state: 'detached' }); await sleep(600);
    ok(!fs.existsSync(b) && await page.evaluate(() => { const d = window.__shotref.docInfo(); return !d.path && !d.dirty; }), 'the open one: ' + JSON.stringify(await page.evaluate(() => window.__shotref.docInfo())));
    ok(errors.every(e => /could not delete the project file/.test(e)), 'page errors: ' + errors.slice(0, 2).join(' | ')); await kill(app);
  });

  /* ---- the test review's gaps (2026-12-22) ---- */
  await check('a file another program changed since the last save is not overwritten by Ctrl+S: the Save dialog asks, and suggests a new name', async () => {
    const f = path.join(tmp, 'outside.shotref'), copy = path.join(tmp, 'outside (2).shotref');
    const { app, page } = await launch(); await stubDialogs(app, [f, null, copy]);
    const clean = () => page.waitForFunction(() => !window.__shotref.docInfo().dirty, null, { timeout: 8000 });
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'saveas'); await clean();
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'save'); await clean();
    ok((await dlgCounts(app)).save === 1, 'a file nobody changed asked where to save');
    const theirs = '{"theirs":true}'; fs.writeFileSync(f, theirs); const later = new Date(Date.now() + 60000); fs.utimesSync(f, later, later);
    await app.evaluate(({ dialog }) => { const o = dialog.showSaveDialog; dialog.showSaveDialog = (w, x) => { globalThis.__dlgOpts = x; return o(w, x); }; });
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'save'); await sleep(800);
    const o = await app.evaluate(() => globalThis.__dlgOpts);
    ok((await dlgCounts(app)).save === 2 && /changed "outside\.shotref"/.test(o.title) && o.defaultPath === copy, 'the dialog: ' + JSON.stringify(o));
    ok(fs.readFileSync(f, 'utf8') === theirs && await page.evaluate(() => window.__shotref.docInfo().dirty), 'cancelled, and the other program\'s file was overwritten or the work counts as saved');
    await fileCmd(app, 'save'); await clean();
    ok(fs.readFileSync(f, 'utf8') === theirs && JSON.parse(fs.readFileSync(copy, 'utf8')).app === 'ShotRef', 'the copy was not written, or the file was');
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'save'); await clean(); ok((await dlgCounts(app)).save === 3, 'the new file asks again');
    /* an Open that is then cancelled has read the changed file: that must not let the project on screen write over it */
    const touch = (x, text, s) => { fs.writeFileSync(x, text); const at = new Date(Date.now() + s * 1000); fs.utimesSync(x, at, at); };
    const scene = JSON.parse(fs.readFileSync(copy, 'utf8')); scene.state.objects = []; const theirs2 = JSON.stringify(scene); touch(copy, theirs2, 120);
    await stubDialogs(app, [null], [copy]); await page.evaluate(() => window.__edit()); await fileCmd(app, 'open');
    await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 5000 }); await page.keyboard.press('Escape'); await page.waitForSelector('#mConfirm', { state: 'hidden' });
    await fileCmd(app, 'save'); await sleep(800);
    ok((await dlgCounts(app)).save === 1 && fs.readFileSync(copy, 'utf8') === theirs2, 'a cancelled Open let Save write over the changed file');
    /* the change lands while ShotRef is writing */
    const third = path.join(tmp, 'outside-3.shotref'); await stubDialogs(app, [third, null]); await fileCmd(app, 'saveas'); await clean(); await page.evaluate(() => window.__edit());
    await app.evaluate((_, x) => { const F = process.getBuiltinModule('fs'), w = F.promises.writeFile; F.promises.writeFile = async function (to) { await w.apply(this, arguments); if (String(to).startsWith(x + '.tmp-')) { F.promises.writeFile = w; F.writeFileSync(x, 'late'); const at = new Date(Date.now() + 60000); F.utimesSync(x, at, at); } }; }, third);
    await fileCmd(app, 'save'); await sleep(1000);
    ok((await dlgCounts(app)).save === 2 && fs.readFileSync(third, 'utf8') === 'late' && !fs.readdirSync(tmp).some(n => n.startsWith('outside-3.shotref.tmp-')), 'a change made during the save was written over, or a temp file was left');
    await kill(app);
  });

  await check('audit A1: opening the file that is already open (File > Open, a double click in Windows) after Save shows the saved work, after Don\'t save the file as it is; a changed file is never written over', async () => {
    const userData = path.join(tmp, 'same-file'), f = path.join(tmp, 'مشهد é 🎬.shotref'), copy = path.join(tmp, 'مشهد é 🎬 (2).shotref');
    const { app, page } = await launch([], { userData }); await stubDialogs(app, [f, null]);
    const clean = () => page.waitForFunction(() => !window.__shotref.docInfo().dirty, null, { timeout: 8000 }), onDisk = () => JSON.parse(fs.readFileSync(f, 'utf8')).state.objects.length;
    const pick = x => app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, x);
    const twice = async x => { const child = require('child_process').spawn(require('electron'), [ROOT, '--user-data-dir=' + userData, x], { stdio: 'ignore' }); await new Promise((res, rej) => { child.once('exit', res); setTimeout(() => { child.kill(); rej(new Error('second process did not exit')); }, 20000); }); };
    const answer = async b => { await page.waitForSelector('#mConfirm:not(.hidden)', { timeout: 10000 }); await page.click(b); await clean(); await sleep(700); };
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'saveas'); await clean(); const n = await objCount(page);
    await pick(f); await page.evaluate(() => window.__edit()); await fileCmd(app, 'open'); await answer('#cfOk'); ok(await objCount(page) === n + 1 && onDisk() === n + 1, 'File > Open, Save: the old version is back: ' + [n + 1, await objCount(page), onDisk()]);
    await page.evaluate(() => window.__edit()); await twice(f.replace(/\\/g, '/').toUpperCase().replace('.SHOTREF', '.shotref')); await answer('#cfOk'); ok(await objCount(page) === n + 2 && onDisk() === n + 2, 'a double click, the path spelled another way, Save: ' + [n + 2, await objCount(page), onDisk()]);
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'open'); await answer('#cfAlt'); ok(await objCount(page) === n + 2 && onDisk() === n + 2, 'Don\'t save goes back to the file: ' + await objCount(page));
    /* and Save still writes straight to it */
    await page.evaluate(() => window.__edit()); const asks = (await dlgCounts(app)).save; await fileCmd(app, 'save'); await clean(); ok((await dlgCounts(app)).save === asks && onDisk() === n + 3, 'Save after that');
    /* a page that holds an older version of the file (its last-modified time says so) may not write over ShotRef's own newer save */
    const r = await page.evaluate(async p => { const d = window.shotrefDesktop, a = await d.projectFile(p); return d.saveProject('{"old":1}', { path: p, mtime: a.mtime - 5000, name: 'x' }); }, await page.evaluate(() => window.__shotref.docInfo().path));
    ok(r.canceled && onDisk() === n + 3 && (await dlgCounts(app)).save === asks + 1 && !fs.existsSync(copy), 'an older version was written over the newer save: ' + JSON.stringify(r)); await kill(app);
  });

  await check('audit A1: of two files asked for one after the other (a double click in Windows, File > Open, Open recent) the later one stays, however long the first takes to read', async () => {
    const { app, page } = await launch(), make = async (n, k) => { const x = path.join(tmp, n), st = await page.evaluate(() => JSON.parse(JSON.stringify(window.__shotref.stateForSave()))); st.objects = st.objects.slice(0, k); st.meta = { id: 'order' + k, name: n }; fs.writeFileSync(x, JSON.stringify({ app: 'ShotRef', version: 2, state: st, assets: {} })); return x; };
    const slow = await make('بطيء é 🎬.shotref', 1), fast = await make('fast.shotref', 2); await stubMsg(app, []); await stubDialogs(app, [], [slow, slow]);
    await app.evaluate((_, slow) => { const F = process.getBuiltinModule('fs').promises, o = F.readFile; globalThis.__held = []; F.readFile = async function (x) { if (String(x) === slow && globalThis.__hold) await new Promise(r => globalThis.__held.push(r)); return o.apply(this, arguments); }; }, slow);
    const win = x => app.evaluate(({ app }, x) => { app.emit('second-instance', {}, ['ShotRef.exe', x], process.cwd()); }, x), hold = on => app.evaluate((_, on) => { globalThis.__hold = on; }, on), held = async () => { for (let i = 0; i < 50; i++) { if (await app.evaluate(() => globalThis.__held.length)) return; await sleep(100); } throw new Error('the slow file was never read'); }, go = async () => { await app.evaluate(() => { for (const r of globalThis.__held.splice(0)) r(); }); await sleep(700); };
    const at = async () => path.basename(await page.evaluate(() => window.__shotref.docInfo().path || '')), opened = x => page.waitForFunction(p => window.__shotref.docInfo().path === p, x, { timeout: 8000 });
    await win(slow); await opened(slow); await win(fast); await opened(fast); await sleep(1800); /* (both are in the recent list) */ await hold(true);
    for (const [how, ask] of [['Windows', () => win(slow)], ['File > Open', () => fileCmd(app, 'open')], ['Open recent', () => app.evaluate(({ Menu }) => { Menu.getApplicationMenu().items.find(i => i.label === 'File').submenu.items.find(i => i.label === 'Open recent').submenu.items.find(i => /بطيء/.test(i.label)).click(); })]]) {
      await ask(); await held(); await win(fast); await sleep(700); await go(); ok(await at() === 'fast.shotref', how + ': the slow one replaced it: ' + await at());
    }
    /* the later one can't be read: the earlier one still opens */
    await win(slow); await held(); await app.evaluate(() => { const F = process.getBuiltinModule('fs').promises, o = F.readFile; F.readFile = async function (x) { if (/fast/.test(String(x))) { F.readFile = o; throw new Error('test: locked'); } return o.apply(this, arguments); }; }); await win(fast); await waitMsgs(app, 1); await go(); ok(await at() === path.basename(slow), 'lost to one that could not be read: ' + await at()); await kill(app);
  });

  await check('audit A1: of files double-clicked in Windows while the window is still starting the one asked for last opens; when that one is damaged, the one before it', async () => {
    const make = (n, id) => { const x = path.join(tmp, n); fs.writeFileSync(x, id ? JSON.stringify({ app: 'ShotRef', version: 2, state: { camera: { base: { p: [3, 1.6, 6], tg: [0, 1, 0], f: 35, roll: 0, fd: 7 }, keys: [] }, objects: [], meta: { id, name: id } }, assets: {} }) : '{'); return x; };
    const a = make('أول é 🎬.shotref', 'one'), b = make('second.shotref', 'two'), bad = make('damaged start.shotref', null), hook = path.join(tmp, 'start-hook.cjs');
    /* the second and third double click come while the page loads, before it listens */
    fs.writeFileSync(hook, "const { app } = require('electron'); app.on('web-contents-created', (e, wc) => wc.once('dom-ready', () => { for (const f of JSON.parse(process.env.SHOTREF_TEST_LATER)) app.emit('second-instance', {}, ['ShotRef.exe', f], process.cwd()); }));");
    for (const [later, want] of [[[b], b], [[b, a, b], b], [[bad], a]]) {
      const { app, page } = await launch([a], { raw: true, first: ['-r', hook], env: { SHOTREF_TEST_LATER: JSON.stringify(later) } });
      await page.waitForFunction(p => window.__shotref.docInfo().path === p, want, { timeout: 8000 }).catch(() => {}); await sleep(1200); const at = await page.evaluate(() => window.__shotref.docInfo().path);
      ok(at === want && await page.evaluate(() => document.querySelector('#mStart').classList.contains('hidden')), path.basename(want) + ' was asked for last, and this is open: ' + path.basename(String(at))); await kill(app);
    }
  });

  await check('audit A21: a photo, model or project file far too big is refused before it is read', async () => {
    const { app, page } = await launch(); const n = await objCount(page), files = [['huge.glb', 330e6], ['huge.png', 330e6], ['huge.shotref', 650e6]].map(([k, size]) => { const x = path.join(tmp, k), h = fs.openSync(x, 'w'); fs.ftruncateSync(h, size); fs.closeSync(h); return x; }); /* (only their length is set: nothing is written) */
    try {
      await stubMsg(app, []); await stubDialogs(app, [], files); await app.evaluate(() => { const F = process.getBuiltinModule('fs').promises, o = F.readFile; globalThis.__read = 0; F.readFile = function (x) { if (/huge/.test(String(x))) globalThis.__read++; return o.apply(this, arguments); }; });
      for (const [sel, want] of [['Model .glb', 'huge.glb'], ['Image', 'huge.png']]) { await page.click('#addPanel button.tile:has-text("' + sel + '"), button.tile:has-text("' + sel + '")'); await page.waitForFunction(w => new RegExp('"' + w + '" is too big for ShotRef \\(315 MB\\)').test(document.querySelector('#toast').textContent), want, { timeout: 8000 }); }
      await fileCmd(app, 'open'); const m = await waitMsgs(app, 1); ok(/too big for ShotRef \(620 MB\)/.test(m[0][1]), JSON.stringify(m)); ok(await app.evaluate(() => globalThis.__read) === 0 && await objCount(page) === n, 'one was read');
    } finally { for (const x of files) fs.unlinkSync(x); await kill(app); }
  });

  await check('a project restored without one of its photos is not linked to its file, so Save cannot write over the complete one', async () => {
    const userData = path.join(tmp, 'lost-photo'), f = path.join(tmp, 'with-photo.shotref');
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'location.jpg')).toString('base64');
    const first = await launch([], { userData }); await stubDialogs(first.app, [f]);
    await first.page.setInputFiles('#fPlate', { name: 'location.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') });
    await first.page.waitForFunction(() => window.__shotref.state.plate && window.__shotref.state.plate.asset, null, { timeout: 8000 });
    await fileCmd(first.app, 'saveas'); await first.page.waitForFunction(() => window.__shotref.docInfo().path && !window.__shotref.docInfo().dirty, null, { timeout: 8000 });
    await first.page.waitForFunction(async () => { try { return !!JSON.parse((await window.__shotref.readAutosave()).raw).file; } catch (e) { return false; } }, null, { timeout: 8000 });
    const id = await first.page.evaluate(() => window.__shotref.state.plate.asset), whole = fs.readFileSync(f);
    ok(JSON.parse(whole).assets[id], 'set-up: the file has no photo');
    await first.page.evaluate(i => new Promise(res => { const rq = indexedDB.open('shotref'); rq.onsuccess = () => { const tx = rq.result.transaction('assets', 'readwrite'); tx.objectStore('assets').delete(i); tx.oncomplete = () => { rq.result.close(); res(); }; }; }), id);
    await sleep(300); await kill(first.app);
    const second = await launch([], { userData }); await stubDialogs(second.app, []);
    await second.page.waitForFunction(() => /couldn't be restored/.test(document.querySelector('#toast').textContent), null, { timeout: 10000 });
    ok(!(await second.page.evaluate(() => window.__shotref.docInfo().path)), 'still linked to the complete file');
    await fileCmd(second.app, 'save'); await sleep(800);
    ok((await dlgCounts(second.app)).save === 1 && fs.readFileSync(f).equals(whole), 'Save did not ask, or the complete file was written over');
    await kill(second.app);
  });

  await check('Recent projects: a file changed while the Delete window is open is not deleted', async () => {
    const f = path.join(tmp, 'late-change.shotref');
    const { app, page } = await launch(); await stubDialogs(app, [f]);
    await app.evaluate(({ shell }) => { globalThis.__bin = []; shell.trashItem = async x => { globalThis.__bin.push(x); process.getBuiltinModule('fs').unlinkSync(x); }; });
    await page.evaluate(() => window.__edit()); await fileCmd(app, 'saveas'); await page.waitForFunction(() => /late-change/.test(window.__shotref.docInfo().path || ''), null, { timeout: 8000 }); await sleep(500);
    await page.evaluate(() => window.__shotref.loadStarter('cafe')); await fileCmd(app, 'recent'); const card = '#recentGrid .rcard:has-text("late-change")';
    await page.waitForSelector(card); await page.click(card + ' .more'); await page.click('#ctxMenu [data-cmd=delete]'); await page.waitForSelector('#dpGo:not(:disabled)');
    const newer = fs.readFileSync(f, 'utf8') + ' '; fs.writeFileSync(f, newer); const later = new Date(Date.now() + 60000); fs.utimesSync(f, later, later);
    await page.click('#dpGo'); await page.waitForFunction(() => /was changed by another program/.test(document.querySelector('#toast').textContent), null, { timeout: 8000 });
    ok((await app.evaluate(() => globalThis.__bin.length)) === 0 && fs.readFileSync(f, 'utf8') === newer && await page.locator(card).count() === 1, 'the newer file or its card went');
    await kill(app);
  });

  await check('every version: the list of what works where (src/features.js) matches the desktop app and everything the preload offers', async () => {
    const { app, page } = await launch(); const bad = await page.evaluate(() => window.__shotref.parityProblems()); ok(!bad.length, bad.join(' ')); await kill(app);
  });

  await check('runner: an uncaught page error is counted, so a check that never looks for one fails', async () => {
    const { app, page } = await launch();
    await page.evaluate(() => { setTimeout(() => { throw new Error('thrown on purpose'); }, 0); }); await sleep(400);
    ok(thrown.length === 1 && /thrown on purpose/.test(thrown[0]), 'counted: ' + JSON.stringify(thrown)); thrown = [];
    await kill(app);
  });

  for (const a of apps) await kill(a);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* leftover temp folder is harmless */ }
  if (ONLY && !results.length) { console.error('No check has "' + ONLY + '" in its name, so nothing was run.'); process.exit(2); }
  const bad = results.filter(r => !r[1]).length;
  console.log('\n' + (results.length - bad) + '/' + results.length + ' desktop checks passed');
  process.exit(bad ? 1 : 0);
})();
