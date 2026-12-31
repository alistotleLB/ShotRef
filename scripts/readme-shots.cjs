/* README screenshots (docs/img) of the built desktop app, quiet (never in front), with a stand-in for the AI. npm run build first.
 * Usage: node scripts/readme-shots.cjs . docs/img [01,07,...]   Then look at every picture before committing. */
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(process.argv[2] || "."), OUT = path.resolve(process.argv[3] || "docs/img"), ONLY = process.argv[4] || '';
const { _electron: electron } = require(path.join(ROOT, 'node_modules', 'playwright-core'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

const STUB = ({ safeStorage }, mode) => {
  globalThis.__shotrefOpened = [];
  let n = 0;
  globalThis.__shotrefAiClient = {
    models: { retrieve: async id => ({ id }) },
    beta: { messages: { stream: () => {
      n++; const cbs = [], evs = [];
      const msg = n === 1 ? mode.first : { id: 'm2', stop_reason: 'end_turn', content: [{ type: 'text', text: mode.reply }] };
      return { on: (ev, cb) => { if (ev === 'text') cbs.push(cb); if (ev === 'streamEvent') evs.push(cb); }, abort: () => {}, finalMessage: async () => {
        for (const b of msg.content) { for (const cb of evs) cb({ type: 'content_block_start', content_block: b.type === 'tool_use' ? { type: 'tool_use', name: b.name } : { type: b.type } }); if (b.type === 'text') for (const cb of cbs) cb(b.text); await new Promise(r => setTimeout(r, 40)); }
        return msg; } };
    } } },
  };
};
const T = (id, name, input) => ({ type: 'tool_use', id, name, input });

async function launch() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'shotref-shots-'));
  const app = await electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--user-data-dir=' + userData], cwd: ROOT, env: { ...process.env, SHOTREF_TEST_QUIET: '1' } });
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.__shotref && window.__shotref.state, null, { timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector('#mSlides').classList.contains('hidden'), null, { timeout: 8000 }); await page.click('#slSkip'); /* a first start: the four slides, then the start window */
  await page.waitForFunction(() => !document.querySelector('#mStart').classList.contains('hidden'), null, { timeout: 8000 });
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setContentSize(1600, 900); });
  await sleep(800);
  console.log('start screen shown:', await page.evaluate(() => !document.querySelector('#mStart').classList.contains('hidden')), 'start cards:', await page.evaluate(() => document.querySelectorAll('#startGrid .card').length));
  if (!ONLY || ONLY.includes('01')) {
    await page.waitForFunction(() => document.querySelectorAll('#startGrid .card img').length >= 15, null, { timeout: 15000 }).catch(() => console.log('starter pictures did not arrive'));
    await page.mouse.move(5, 5); await sleep(400); await page.screenshot({ path: path.join(OUT, '01-start-a-shot.png') }); console.log('saved 01');
  }
  await page.evaluate(() => { document.querySelector('#mStart').classList.add('hidden'); }); /* hidden by hand: no guide starts */
  return { app, page };
}
const snap = async (page, name) => { await sleep(900); await page.screenshot({ path: path.join(OUT, name + '.png') }); console.log('saved', name); };
const openActions = async page => { if (await page.isVisible('#askAll')) { await page.click('#askAll'); await sleep(300); } }; /* the box rests as one row */
const want = n => !ONLY || ONLY.split(',').includes(n);

(async () => {
  const { app, page } = await launch();
  const S = (f, a) => page.evaluate(f, a);
  try {
    if (want('02') || want('03') || want('04') || want('05') || want('06')) {
      await S(() => window.__shotref.loadStarter('cafe')); await sleep(4500); /* its message is gone by then */
      if (want('02')) { await S(() => { const o = window.__shotref.state.objects.find(x => x.type === 'person'); window.__shotref.select(o.id, 'single'); }); await snap(page, '02-build-the-scene'); }
      await page.click('#stepSeg button[data-step="frame"]'); await sleep(500);
      await S(() => window.__shotref.select('camera', 'single')); await page.locator('#rightTabs button:visible', { hasText: 'Shot camera' }).click(); await sleep(400); /* the right panel opens on Words */
      await page.locator('#props button:visible', { hasText: /^Move$/ }).first().click(); await sleep(400);
      const orbit = page.locator('button:visible', { hasText: 'Orbit right' }).first();
      if (await orbit.count()) { await orbit.click(); await sleep(1200); const go = page.locator('button:visible', { hasText: /^Do it$/ }).first(); if (await go.count()) { await go.click(); await sleep(600); } else console.log('no Do it for the move'); } else console.log('no Orbit right button');
      await S(() => window.__shotref.setT ? window.__shotref.setT(1.5) : 0);
      if (want('03')) { await sleep(6000); await page.mouse.move(5, 5); } /* the message about the move is gone by then */
      if (want('03')) await snap(page, '03-frame-the-camera-move');
      await sleep(4500); await page.click('#stepSeg button[data-step="export"]'); await sleep(500);
      if (want('04')) await snap(page, '04-export-and-prompt');
      for (const [st, nm] of [['depth', '05-depth-render'], ['normal', '06-normals-render']]) {
        if (!want(nm.slice(0, 2))) continue;
        await S(s => { window.__shotref.state.settings.style = s; window.__shotref.changed(false, true); }, st);
        await snap(page, nm);
      }
      await S(() => { window.__shotref.state.settings.style = 'shaded'; window.__shotref.changed(false, true); });
    }
    if (want('09')) { /* the box: a finished sentence acted out, before Do it */
      await S(() => window.__shotref.loadStarter('t-talk')); await sleep(800);
      await page.click('#stepSeg button[data-step="build"]').catch(() => {});
      await S(() => { const S = window.__shotref; S.setView('editor'); const o = S.state.objects.find(x => x.type === 'person'); S.select(o.id, 'single'); });
      await page.locator('button:visible', { hasText: /^Words$/ }).first().click(); await sleep(4000);
      await openActions(page); await page.locator('#askOpts .opt').filter({ hasText: /^Walk/ }).first().click(); await sleep(600);
      await page.locator('#askOpts .opt').filter({ hasText: /^Street lamp 1/ }).first().click(); await sleep(1300);
      await snap(page, '09-say-what-happens');
    }
    if (want('10')) { /* a drawn camera path with its row of stop pictures, slow past the table */
      await S(() => window.__shotref.loadStarter('cafe')); await sleep(800); await S(() => window.__shotref.setView('editor')); await page.locator('button:visible', { hasText: /^8 s$/ }).first().click(); await sleep(400);
      await S(() => { const S = window.__shotref, s = S.state, P = [[-4.4, 1.8, 2.6], [-1.1, 1.4, 2.8], [1.1, 1.35, 2.8], [4, 1.9, 2.2]], who = s.objects.filter(o => o.type === 'person'), m = i => who.reduce((a, o) => a + (o.base || o).p[i], 0) / who.length, c = [m(0), 0.95, m(2)];
        const q = s.camera.base.p, l = Math.hypot(q[0] - c[0], q[2] - c[2]), f = [(q[0] - c[0]) / l, (q[2] - c[2]) / l]; /* f: the side the template looks from */
        s.camera.lookAtId = null; s.camera.keys = P.map((p, i) => ({ t: i * (8 - 1 / s.settings.fps) / 3, p: [c[0] + p[0] * f[1] + p[2] * f[0], p[1], c[2] - p[0] * f[0] + p[2] * f[1]], tg: c, f: 35, roll: 0, fd: 4, sp: 1 })); S.changed(true, true); S.select('camera'); S.line.open(); S.line.way(1, 4); });
      await sleep(600); if (!await page.locator('#stopRow:not([hidden])').count()) await page.click('#lineBar .stops');
      await page.mouse.move(5, 5); await sleep(4500); await snap(page, '10-draw-the-camera-path');
    }
    if (want('07') || want('08')) {
      await S(() => window.__shotref.loadStarter('empty')); await sleep(600);
      await page.click('#stepSeg button[data-step="build"]').catch(() => {});
      const first = { id: 'm1', stop_reason: 'tool_use', content: [
        { type: 'text', text: 'Setting up the café. ' },
        T('a', 'set_scene', { duration: 8, light: 'sunset', clouds: 'few', time_of_day: 17.6 }),
        T('b', 'add_items', { items: [
          { type: 'table', name: 'Café table', x: 0, z: 0 },
          { type: 'chair', name: 'Her chair', x: 0, z: -0.75, turn: 0 },
          { type: 'chair', name: 'His chair', x: 0, z: 0.75, turn: 180 },
          { type: 'person', body: 'woman', name: 'Maya', x: 0, z: -0.75, shirt: '#b5523b', trousers: '#2f3640' },
          { type: 'person', body: 'man', name: 'Sam', x: 0, z: 0.75, turn: 180, shirt: '#3d5a80', trousers: '#2b2b2b' },
          { type: 'tree', name: 'Tree', x: -3.5, z: -3 },
          { type: 'building', name: 'Café front', x: 0, z: -6 } ] }),
        T('c', 'seat_person', { person: 'Maya', on: 'Her chair' }),
        T('d', 'seat_person', { person: 'Sam', on: 'His chair' }),
        T('e', 'add_action', { id: 'Maya', t: 2, pose: 'talk' }),
        T('f', 'set_camera_move', { feel: 'gentle', keys: [ { t: 0, position: [2.6, 1.35, 3.4], aim: [0, 0.95, -0.4], lens: 32 }, { t: 8, position: [1.3, 1.25, 2.0], aim: [0, 1.0, -0.7], lens: 40 } ] }),
        T('h', 'set_scene', { sun_from: 'left' }) ] };
      const reply = "Here's the café at golden hour: Maya and Sam sit across a small table, and the camera pushes in slowly past Sam's shoulder as Maya starts to talk at 2 s.\n\n**How does Sam react?**\nChoices: He looks down | He leans back | He reaches for her hand";
      await app.evaluate(STUB, { first, reply });
      await S(async () => { await window.shotrefDesktop.ai.setKey('sk-ant-api03-' + 'k'.repeat(40)); });
      await page.locator('#bAssist').click(); await sleep(400);
      await page.locator('#assistant textarea').fill('Two friends at a café table at golden hour. She tells him some bad news. Slow push in on her.');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelector('#assistant .aiList'), null, { timeout: 30000 });
      await S(() => { window.__shotref.setT && window.__shotref.setT(1.2); window.__shotref.setView('camera'); });
      await page.mouse.move(5, 5);
      if (want('07')) await snap(page, '07-assistant-builds-a-scene');
      if (want('08')) {
        const A = (name, why, position, aim, lens) => ({ name, why, position, aim, lens });
        const angles = { id: 'm1', stop_reason: 'tool_use', content: [T('g', 'suggest_angles', { angles: [
          A('Over her shoulder', 'Keeps Sam\'s face as he hears it.', [-0.7, 1.4, -1.9], [0.1, 1.0, 0.75], 40),
          A('Wide through the window', 'Shows how alone they are in the café.', [4, 1.6, 4], [0, 0.9, 0], 35),
          A('Low and close on Maya', 'Makes her words weigh more.', [0.95, 0.9, 0.2], [0, 1.1, -0.75], 50) ] })] };
        await app.evaluate(STUB, { first: angles, reply: 'Three other ways to cover it. Point at one to preview it in the camera picture.' });
        await S(() => window.__shotref.ai.ui().send('Give me three other angles'));
        await page.waitForFunction(() => !window.__shotref.ai.agent().busy && document.querySelectorAll('#assistant .aiAngle').length === 3, null, { timeout: 30000 });
        await sleep(500);
        await page.hover('#assistant .aiAngle:nth-of-type(2) img'); await sleep(1200);
        await snap(page, '08-assistant-angle-ideas');
      }
    }
  } finally {
    const pid = app.process().pid;
    require('child_process').execSync('taskkill /T /F /PID ' + pid, { stdio: 'ignore' });
  }
})().catch(e => { console.error(e); process.exit(1); });
