/* ShotRef visual check: saves the same fixed screens every run, so a UI change can be looked at, not just tested.
 *   node test/visual.cjs [outDir] [--only <name part>]
 * Four screens are taken side by side. The Settings tab is in front, except on a first launch and where a screen says words: true.
 * Needs: npm run build first. Writes PNGs to outDir (default dist/visual/), prints one line per screen
 * and any page errors. Exit 1 if a screen failed or the page logged an error.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { launchBrowser } = require('./edge.cjs'); /* the one browser launcher: offline switches */

const ROOT = path.resolve(__dirname, '..');
const HTML = path.join(ROOT, 'dist', 'ShotRef.html');
const args = process.argv.slice(2);
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 ? args[onlyAt + 1] : null;
const OUT = path.resolve(args.find((a, i) => !a.startsWith('--') && (onlyAt < 0 || i !== onlyAt + 1)) || path.join(ROOT, 'dist', 'visual'));


/* Still mode: four pictures of the starter scene (one person, a tree, a box) that differ clearly at tile size. Each picture is the starter
   person and camera changed by its own numbers, in this order: 1 from above, 2 from the left with the person moved and in a red shirt,
   3 a close-up of the person turned away, 4 the starter's own clear front view, so the live set left on screen is the readable one.
   Every small picture is drawn before the screenshot. Returns the four picture ids. */
async function stillFour(p) {
  await p.evaluate(() => { const S = window.__shotref, q = S.state.objects.find(o => o.type === 'person'); window.__v0 = { id: q.id, base: JSON.parse(JSON.stringify(q.base)), color: q.color, cam: JSON.parse(JSON.stringify(S.state.camera.base)) }; });
  const shots = [
    { cam: { p: [0.5, 4.5, 4.5], tg: [0, 0.8, 0], f: 28 } },
    { cam: { p: [-4.5, 1.7, 3.5], tg: [0, 1.2, 0], f: 35 }, dx: 1.8, dz: 0.6, color: '#d03030' },
    { cam: { p: [0.3, 1.6, 2.4], tg: [0, 1.4, 0], f: 50 }, ry: 180 },
    { cam: null },
  ];
  const ids = [];
  for (const sh of shots) {
    ids.push(await p.evaluate(sh => {
      const S = window.__shotref, v = window.__v0, q = S.state.objects.find(o => o.id === v.id);
      S.state.camera.keys = []; q.base = JSON.parse(JSON.stringify(v.base)); q.color = v.color;
      if (sh.dx) { q.base.p[0] += sh.dx; q.base.p[2] += sh.dz; }
      if (sh.ry) q.base.r[1] += sh.ry;
      if (sh.color) q.color = sh.color;
      S.state.camera.base = sh.cam ? { ...v.cam, ...sh.cam, fd: Math.hypot(sh.cam.p[0] - sh.cam.tg[0], sh.cam.p[1] - sh.cam.tg[1], sh.cam.p[2] - sh.cam.tg[2]) } : JSON.parse(JSON.stringify(v.cam));
      S.changed(true, true); S.setT(0);
      return S.still.take().id;
    }, sh));
    await p.waitForFunction(() => window.__shotref.still.thumbsLeft() === 0, null, { timeout: 20000 });
  }
  await p.waitForFunction(() => [...document.querySelectorAll('#stripTiles .ftile img')].every(i => (i.getAttribute('src') || '').startsWith('data:image/')), null, { timeout: 20000 });
  /* the "Picture 4 taken" message and the new tile's highlight fade by themselves: wait for both so the picture is the same every run */
  await p.waitForFunction(() => !document.querySelector('#toast').classList.contains('show') && !document.querySelector('#stripTiles .ftile.new'), null, { timeout: 15000 });
  return ids;
}
const stillOn = p => p.evaluate(() => { const s = window.__shotref; s.select(null); s.still.set(true); s.setView('camera'); });

/* the starter with one person who has a Real look: words and a made-up drawing of a face as the photo */
const lookScene = p => p.evaluate(() => {
  const S = window.__shotref, c = document.createElement('canvas'); c.width = 300; c.height = 360; const g = c.getContext('2d');
  g.fillStyle = '#4b5a66'; g.fillRect(0, 0, 300, 360); g.fillStyle = '#6d6f73'; g.fillRect(40, 270, 220, 90); g.fillStyle = '#d7a982'; g.beginPath(); g.ellipse(150, 170, 72, 96, 0, 0, 7); g.fill(); g.fillStyle = '#3a2c22'; g.fillRect(80, 62, 140, 48);
  S.assets.vlook = { kind: 'image', name: 'face.jpg', b64: c.toDataURL('image/jpeg').split(',')[1], mime: 'image/jpeg' };
  const o = S.state.objects.find(x => x.type === 'person'); o.real = { text: 'Tired detective, 50s, grey wool coat, unshaven', photo: 'vlook' }; S.changed(true, true); S.select(o.id);
});

/* Recent projects with five projects in it. The first has seven custom models: recipes, and .glb files (dist/colourtest/ has real ones on
   Ali's PC; elsewhere the test cube stands in) */
const GLB = n => { const f = path.join(ROOT, 'dist', 'colourtest', n + '.glb'); return fs.readFileSync(fs.existsSync(f) ? f : path.join(ROOT, 'test', 'fixtures', 'cube.glb')).toString('base64'); };
const recents = async p => {
  await p.evaluate(async glbs => {
    const S = window.__shotref, save = async (name, kind) => { if (kind) S.loadStarter(kind); S.state.meta = { id: 'v-' + name, name }; S.changed(true); await S.saveRecentNow(); };
    await save('Rooftop chase', 'street'); await save('Kitchen argument', 'cafe'); await save('The long walk from the station to the harbour at night', 'street');
    S.loadStarter('cafe'); const A = S.ai, B = (size, position, color, shape = 'box', x = {}) => ({ shape, size, position, color, ...x });
    for (const m of [
      { name: 'Park bench', category: 'Furniture', parts: [B([1.8, 0.06, 0.45], [0, 0.45, 0], '#8a5a3c'), B([1.8, 0.4, 0.05], [0, 0.7, -0.22], '#8a5a3c'), B([0.06, 0.45, 0.45], [-0.8, 0.22, 0], '#222222'), B([0.06, 0.45, 0.45], [0.8, 0.22, 0], '#222222')] },
      { name: 'Newspaper kiosk with a striped awning and shelves', category: 'Buildings', parts: [B([2.2, 2.2, 1.6], [0, 1.1, 0], '#2f6b4f'), B([2.6, 0.12, 2.2], [0, 2.3, 0.2], '#c94f3d'), B([1.6, 0.9, 0.05], [0, 1.4, 0.81], '#e8d9b0')] },
      { name: 'Street lamp', category: 'Street', parts: [B([0.12, 3.4, 0.12], [0, 1.7, 0], '#33363c', 'cylinder'), B([0.4, 0.4, 0.4], [0, 3.5, 0], '#ffe7a8', 'sphere')] },
    ]) { const kid = A.run('make_model', m).text.match(/model_id (\S+)\)/)[1]; A.run('add_items', { items: [{ type: 'custom', model_id: kid, x: 2, z: 2 }] }); }
    A.finish(); A.addKitToLibrary(S.state.kits[0].id);
    for (const [n, b64] of glbs) { S.assets[n] = { kind: 'model', name: n.replace('_', ' ') + '.glb', b64, mime: 'model/gltf-binary' }; S.addObject('model', { asset: n }, false); }
    await save('Cafe meeting'); await save('Empty lot', 'empty');
  }, ['Car_Hatchback', 'Desk_Chair', 'Houseplant', 'Man'].map(n => [n, GLB(n)]));
  await p.click('#bFile'); await p.click('#ctxMenu [data-cmd="open"]'); await p.waitForSelector('#recentGrid .rcard');
};
const recCard = (p, name) => p.locator('#recentGrid .rcard', { hasText: name });
const recDelete = async (p, name) => { await recCard(p, name).locator('.more').click(); await p.click('#ctxMenu [data-cmd=delete]'); await p.waitForSelector('#dpGo:not(:disabled)'); await p.waitForTimeout(1500); await p.evaluate(() => { document.querySelector('#toast').style.display = 'none'; }); };

/* Each screen: name, viewport, and what to do on a fresh starter scene before the picture. */
const S = fn => p => p.evaluate(fn);
const SCREENS = [
  { name: '01-scene', note: 'starter scene, nothing selected', run: S(() => { window.__shotref.select(null); }) },
  { name: '02-object', note: 'first object selected (object panel)', run: S(() => { const o = window.__shotref.state.objects[0]; window.__shotref.select(o.id, 'single'); }) },
  { name: '03-camera-view', note: 'camera selected, camera view', run: S(() => { window.__shotref.select('camera', 'single'); window.__shotref.setView('camera'); }) },
  { name: '04-top-view', note: 'top view', run: S(() => { window.__shotref.select(null); window.__shotref.setView('top'); }) },
  { name: '05-export', note: 'Export panel', run: S(() => { window.__shotref.select('export', 'single'); }) },
  { name: '06-advanced', note: 'Advanced mode, camera selected', run: S(() => { window.__shotref.setSimple(false); window.__shotref.select('camera', 'single'); }) },
  { name: '07-empty', note: 'empty scene (no objects)', run: async p => { /* the real way: select everything, press Delete */
    await p.evaluate(() => { const s = window.__shotref; s.selectMany(s.state.objects.map(o => o.id)); });
    await p.mouse.move(640, 300); await p.keyboard.press('Delete');
    await p.evaluate(() => { if (window.__shotref.state.objects.length) throw new Error('objects left after Delete'); });
  } },
  { name: '08-narrow', note: 'small window 1100 x 700, object selected', viewport: { width: 1100, height: 700 }, run: S(() => { const o = window.__shotref.state.objects[0]; window.__shotref.select(o.id, 'single'); }) },
  { name: '09-move-preview', note: 'camera Move tab, hovering Orbit left (move preview)', run: async p => {
    await p.evaluate(() => { window.__shotref.select('camera', 'single'); }); await p.waitForTimeout(400);
    await p.locator('#props button', { hasText: /^Move$/ }).first().click(); await p.waitForTimeout(400);
    await p.hover('#props .movegrid button:has-text("Orbit left")');
    await p.waitForFunction(() => { const k = window.__shotref.peek(); return k.open && k.frames > 20; }, null, { timeout: 10000 });
  } },
  { name: '10-pose-preview', note: 'person selected, hovering Wave (pose preview)', run: async p => {
    await p.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(q => q.type === 'person') || S.addObject('person'); S.select(o.id, 'single'); }); await p.waitForTimeout(400);
    await p.click('#props .doing .nowWord >> nth=0'); await p.hover('#props .posegrid button:has-text("Wave")');
    await p.waitForFunction(() => { const k = window.__shotref.peek(); return k.open && k.src === 'pose' && k.frames > 20; }, null, { timeout: 10000 });
  } },
  { name: '11-shot-preview', note: 'camera Shot tab, hovering Close-up (shot size preview, held)', run: async p => {
    await p.evaluate(() => { window.__shotref.select('camera', 'single'); }); await p.waitForTimeout(400);
    await p.locator('#props button', { hasText: /^Shot$/ }).first().click(); await p.waitForTimeout(400);
    await p.hover('#props .posegrid button:has-text("Close-up")');
    await p.waitForFunction(() => { const k = window.__shotref.peek(); return k.open && k.src === 'shot' && k.frames > 40; }, null, { timeout: 10000 });
  } },
  { name: '12-items', note: 'Items tab grouped by category, Buildings folded, a car selected', run: async p => {
    await p.evaluate(() => { const S = window.__shotref; for (let i = 0; i < 3; i++) S.addObject('building'); S.addObject('lamp'); S.addObject('sofa'); S.addObject('tree'); const c = S.addObject('car'); c.keys.push({ t: 0, p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] }); S.setPref('olClosed', { Buildings: true }); S.select(c.id, 'single'); S.changed(true, true); });
    await p.click('#leftTabs [data-lt=scene]'); await p.waitForTimeout(400);
  } },
  { name: '13-export-done', note: 'step 3 Export, a short video exported from the panel: the "Video ready" window', run: async p => {
    await p.evaluate(() => { const s = window.__shotref.state.settings; s.size = 1280; s.duration = 1; window.__shotref.changed(true, true); });
    await p.click('#bExport'); await p.waitForTimeout(300); await p.click('#xoVideo');
    await p.waitForSelector('#exDone:not([hidden])', { timeout: 60000 });
  } },
  { name: '14-camera-move', note: 'editor, camera selected with a 3-key move (start dot, white dot, end arrow, floor shadow, height arrow)', run: S(() => {
    const S = window.__shotref, c = S.state.camera, b = JSON.parse(JSON.stringify(S.evalCam(0))), at = (t, dx, dy, dz) => ({ ...JSON.parse(JSON.stringify(b)), t, p: [b.p[0] + dx, b.p[1] + dy, b.p[2] + dz] });
    c.keys = [at(0, -1.6, 0, 0), at(2.5, 0, 0.5, -1), at(5, 1.6, 0, 0)]; S.changed(true, true); S.setView('editor'); S.setT(0); S.select('camera', 'single');
  }) },
  { name: '15-walk-path', note: 'person selected with a 3-key walk (footprint, ring, start dot, end arrow)', run: S(() => {
    const S = window.__shotref, o = S.state.objects.find(q => q.type === 'person'); if (!o) throw new Error('no person in the starter scene');
    const b = JSON.parse(JSON.stringify(S.evalObj(o, 0))), at = (t, dx, dz) => ({ t, p: [b.p[0] + dx, b.p[1], b.p[2] + dz], r: b.r, s: b.s });
    o.keys = [at(0, 0, 0), at(2, 1.5, 1.5), at(4, 3, 0)]; S.changed(true, true); S.setView('editor'); S.setT(0); S.select(o.id, 'single');
  }) },
  { name: '16-still-empty', note: 'Still mode, camera view, empty strip', run: stillOn },
  { name: '17-still-strip', note: 'Still mode, camera view, four pictures with different setups on the strip', run: async p => { await stillOn(p); await stillFour(p); } },
  { name: '18-still-looking', note: 'Still mode, looking at picture 2 (large, with its three buttons)', run: async p => {
    await stillOn(p); const ids = await stillFour(p);
    await p.evaluate(id => window.__shotref.still.look(id), ids[1]);
    await p.waitForFunction(id => { const im = document.querySelector('#lookImg'); return window.__shotref.still.looking() === id && !!im && im.dataset.full === '1' && im.complete && im.naturalWidth > 300; }, ids[1], { timeout: 20000 });
  } },
  { name: '19-still-narrow', note: 'small window 1100 x 700, Still mode, camera view, four pictures', viewport: { width: 1100, height: 700 }, run: async p => { await stillOn(p); await stillFour(p); } },
  { name: '20-keys-selected', note: 'small window 1100 x 700, Walk and talk, tracks open, three keys picked on the timeline (Shift-click)', viewport: { width: 1100, height: 700 }, run: async p => {
    await p.evaluate(() => { const S = window.__shotref; S.loadStarter('walktalk'); const [a, b] = S.state.objects.filter(o => o.type === 'person'); for (const o of [a, b]) S.setKey(o.keys, 2.5, S.evalObj(o, 2.5)); S.setT(0); S.select(a.id, 'single'); S.changed(true, true); });
    await p.waitForFunction(() => document.querySelectorAll('#tlRows .dia').length >= 6); await p.waitForTimeout(500);
    const at = (id, t) => p.evaluate(([id, t]) => { const r = document.querySelector('#tlRows .lab[data-id="' + id + '"]').parentElement.querySelector('.lane').getBoundingClientRect(), st = window.__shotref.state.settings; return { x: r.left + t / ((st.duration * st.fps - 1) / st.fps) * r.width, y: r.top + r.height / 2 }; }, [id, t]);
    const ids = await p.evaluate(() => window.__shotref.state.objects.filter(o => o.type === 'person').map(o => o.id));
    await p.keyboard.down('Shift');
    for (const [id, t] of [[ids[0], 2.5], [ids[1], 0], [ids[1], 2.5]]) { const q = await at(id, t); await p.mouse.click(q.x, q.y); }
    await p.keyboard.up('Shift'); await p.mouse.move(700, 300);
    const n = await p.evaluate(() => window.__shotref.keySel().length); if (n !== 3) throw new Error('three keys should be picked, got ' + n);
  } },
  { name: '21-lens', note: 'camera Lens tab: Lens, Steadiness (Natural motion is on, so Simple shows it with Reset), Depth of field', run: async p => {
    await p.evaluate(() => { const S = window.__shotref; S.state.camera.natural = 1; S.changed(true, true); S.select('camera', 'single'); }); await p.waitForTimeout(400);
    await p.locator('#props button', { hasText: /^Lens$/ }).first().click();
  } },
  ...[['build', 'Build the scene'], ['move', 'Move the camera'], ['ask', 'Ask the Assistant, with the key line'], ['export', 'Export for your AI video tool']].map(([id, note], i) => ({ name: '22-slide-' + (i + 1), note: 'first launch, slide ' + (i + 1) + ': ' + note, firstRun: true, run: async p => {
    await p.waitForSelector('#mSlides:not(.hidden)', { timeout: 8000 }); await p.evaluate(() => window.__shotref.slides.finish()); await p.waitForFunction(() => window.__shotref.slides.all(), null, { timeout: 15000 });
    for (let n = 0; n < i; n++) await p.click('#slNext'); await p.waitForSelector(`.slpic[data-slide=${id}]:not(.hidden)`); await p.evaluate(() => window.__shotref.slides.finish()); /* (each plays: its last frame) */
  } })),
  { name: '22-first-run', note: 'first launch: only the start screen, "Make a reference clip for your AI video", with the step by step, example and Open links', firstRun: true, run: async p => {
    await p.click('#slSkip'); await p.waitForSelector('#mStart:not(.hidden)', { timeout: 8000 });
    await p.waitForFunction(() => document.querySelectorAll('#startGrid .card img').length >= 6, null, { timeout: 15000 }).catch(() => {});
  } },
  { name: '31-guide', note: 'first launch, Empty stage picked: the guide, step 1 of 3 (only Skip)', firstRun: true, run: async p => {
    await p.click('#slSkip'); await p.waitForSelector('#mStart:not(.hidden)', { timeout: 8000 });
    await p.click('#startGrid .card[data-kind=empty]'); await p.waitForTimeout(800);
  } },
  { name: '42-templates', note: 'File > New: the tabs on the left, the built-in cards', run: async p => {
    await p.click('#bFile'); await p.click('#ctxMenu [data-cmd="new"]'); await p.waitForSelector('#mStart:not(.hidden)');
    /* 15 pictures: the 16 built-in cards without Empty stage (UX review 48: the person's own are no longer among them, see the next one) */
    await p.waitForFunction(() => document.querySelectorAll('#startGrid .card img').length >= 15, null, { timeout: 15000 });
  } },
  { name: '42-templates-mine', note: 'File > New, My templates: two of the person\'s own, the strip about the picked one', run: async p => {
    await p.evaluate(async () => { const S = window.__shotref; await S.tpls.save('Kitchen two-shot', null, 'Two people talk across a table'); await S.tpls.save('A long name for the walk from the station to the harbour'); });
    await p.click('#bFile'); await p.click('#ctxMenu [data-cmd="new"]'); await p.waitForSelector('#mStart:not(.hidden)');
    await p.click('#homeNav [data-tv=mine]'); await p.waitForFunction(() => document.querySelectorAll('#startGrid .card img').length === 2, null, { timeout: 15000 });
  } },
  { name: '43-save-template', note: 'File > Save as template…: the picture, a name, what happens in it', run: async p => {
    await p.click('#bFile'); await p.click('#ctxMenu [data-cmd="savetpl"]'); await p.waitForSelector('#mTpl:not(.hidden)'); await p.fill('#tsName', 'Kitchen two-shot');
  } },
  { name: '44-recent', note: 'File > Open: the recent projects, one card\'s menu open', run: async p => { await recents(p); await recCard(p, 'Cafe meeting').locator('.more').click(); } },
  { name: '45-recent-rename', note: 'Recent projects: a card being renamed', run: async p => { await recents(p); await recCard(p, 'Kitchen').locator('.more').click(); await p.click('#ctxMenu [data-cmd=rename]'); } },
  { name: '46-delete-project', note: 'Delete… on a card: its seven custom models, the one in My models ticked, and one ticked by hand', run: async p => { await recents(p); await recDelete(p, 'Cafe meeting'); await p.click('#dpList .dprow >> nth=5'); } },
  { name: '47-delete-plain', note: 'Delete… on a project without custom models, long name', run: async p => { await recents(p); await recDelete(p, 'The long walk'); } },
  { name: '49-my-models', note: 'after deleting with two models kept: they are under My models in the Add panel', run: async p => { await recents(p); await recDelete(p, 'Cafe meeting'); await p.click('#dpList .dprow >> nth=5'); await p.click('#dpList .dprow >> nth=3'); await p.evaluate(() => { document.querySelector('#toast').style.display = ''; }); await p.click('#dpGo'); await p.waitForSelector('#mDelProj', { state: 'hidden' }); await p.waitForTimeout(300); await p.keyboard.press('Escape'); } },
  { name: '48-delete-narrow', note: 'Delete… in a small window', viewport: { width: 1100, height: 600 }, run: async p => { await recents(p); await recDelete(p, 'Cafe meeting'); } },
  { name: '52-key-menu', note: 'right-click on a key: its menu above the pointer, Delete key', run: async p => { await tracksWith(p, 3); await p.locator('#tlRows .dia').nth(3).click({ button: 'right' }); await p.waitForTimeout(200); } },
  { name: '51-trees', note: 'the four kinds of tree beside a person in the camera view, the pine selected with its Kind choice', run: S(() => {
    const S = window.__shotref; S.state.objects.length = 0; ['leafy', 'pine', 'palm', 'bare'].forEach((k, i) => { const o = S.addObject('tree', null, false, [-6.6 + i * 4.4, 0, -2]); S.switchKind(o, k); }); S.addObject('person', null, false, [-4.4, 0, 1]);
    S.state.camera.keys = []; S.state.camera.base = { p: [0, 1.7, 12.5], tg: [0, 3, -2], f: 28, roll: 0, fd: 14 }; S.changed(true, true); S.setView('camera'); S.select(S.state.objects[1].id, 'single'); }) },
  { name: '50-add-panel', note: 'the whole Add panel in a tall window: Furniture, City, Buildings, Nature, Shapes; a bike selected, its Kind choice on the right', viewport: { width: 1440, height: 1500 }, run: S(() => {
    const S = window.__shotref; const b = S.addObject('bicycle', null, false, [2, 0, 1]); S.changed(true, true); S.select(b.id, 'single'); }) },
  { name: '32-help-how', note: 'Help window on How do I…: seven rows with Show me', run: async p => {
    await p.evaluate(() => window.__shotref.tour.openHelp()); await p.waitForTimeout(300);
  } },
  { name: '33-follow', note: 'camera Move tab: Follow a person under Static, following Man 1 with a dolly in; the info line says Following', run: async p => {
    await p.evaluate(() => { const S = window.__shotref; S.goStep('frame'); S.tour.followPerson(S.state.objects.find(o => o.type === 'person').id); S.applyMove('dollyIn'); }); await p.waitForTimeout(500);
  } },
  { name: '34-show-me', note: 'Show me for "Change the lens": the Lens tab with the Lens section pointed at', run: async p => {
    await p.evaluate(() => window.__shotref.tour.showMe('lens')); await p.waitForTimeout(900);
  } },
  { name: '35-preview-resized', note: 'the corner preview made bigger from its top left grip, the pointer resting on it (the grip shows)', run: async p => {
    await p.evaluate(() => window.__shotref.setPref('pipScale', 0.85)); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const b = document.querySelector('#pipFrame').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await p.mouse.move(r[0], r[1]); await p.waitForTimeout(300);
  } },
  { name: '36-preview-menu', note: 'right-click on the resized corner preview: the aspects, Look through camera, Preview at its usual size', run: async p => {
    await p.evaluate(() => window.__shotref.setPref('pipScale', 0.85)); await p.waitForTimeout(300);
    const r = await p.evaluate(() => { const b = document.querySelector('#pipFrame').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await p.mouse.click(r[0], r[1], { button: 'right' }); await p.waitForTimeout(300);
  } },
  { name: '23-gear-menu', note: 'gear opens Preferences directly', run: async p => { await p.click('#bMenu'); } },
  { name: '24-demo', note: 'the car chase demo opened from the gear menu, stopped at 14.9 s (inside the police car)', run: async p => {
    await p.click('#bHelp'); await p.locator('#ctxMenu button', { hasText: 'Car chase demo' }).click();
    await p.waitForTimeout(500);
    if (await p.evaluate(() => { const m = document.querySelector('#mConfirm'); return !!m && !m.classList.contains('hidden'); })) await p.click('#cfOk');
    await p.waitForFunction(() => window.__shotref.demoWatching(), null, { timeout: 20000 });
    await p.waitForTimeout(1200); await p.click('#bPlay'); /* pause, the way a user would */
    await p.evaluate(() => window.__shotref.setT(14.9));
  } },
  { name: '25-operator-lag', note: 'camera Shot tab with a subject chosen: Operator lag is on, so Simple shows it with Reset', run: async p => {
    await p.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(q => q.type === 'person'); S.state.camera.lookAtId = o.id; S.state.camera.lag = 1; S.changed(true, true); S.select('camera', 'single'); }); await p.waitForTimeout(400);
    await p.locator('#props button', { hasText: /^Shot$/ }).first().click();
  } },
  { name: '26-export-blur', note: 'Export panel, video settings opened with Change: Motion blur ticked', run: async p => {
    await p.evaluate(() => { const S = window.__shotref; S.state.settings.motionBlur = true; S.changed(true, true); S.select('export', 'single'); }); await p.waitForTimeout(400);
    await p.click('#xoChange');
  } },
  { name: '61-real-look', note: 'a person with a Real look: photo and words under the name', run: async p => { await lookScene(p); } },
  { name: '62-upload-list', note: 'Export panel scrolled down: the prompt naming Image 1, and Upload with this prompt', run: async p => { await lookScene(p); await p.evaluate(() => window.__shotref.select('export', 'single')); await p.waitForSelector('#xoUpload'); await p.evaluate(() => document.querySelector('#xoUpload').scrollIntoView({ block: 'end' })); } },
  { name: '63-check-my-shot', note: 'Export panel after Check my shot: a person slides, the first row open with what to do', run: async p => {
    await lookScene(p); await p.evaluate(() => { const S = window.__shotref, o = S.state.objects.find(x => x.type === 'person'), k = (t, x) => ({ t, p: [x, 0, 0], r: [0, 90, 0], s: [1, 1, 1], ease: 'linear' }); o.opts.seated = null; o.opts.pose = 'stand'; o.keys = [k(0, -2), k(4, 2)]; S.changed(true, true); S.select('export', 'single'); });
    await p.click('#xoCheck'); await p.waitForSelector('.ckgo'); await p.click('.ckgo'); await p.mouse.move(500, 500);
  } },
  { name: '64-real-look-in-snow', note: 'a pine with a Real look in deep snow: photo and words under the name, its Kind choice still there', run: async p => { await lookScene(p); await p.evaluate(() => { const S = window.__shotref, o = S.addObject('tree', null, false, [-3.4, 0, 1.5]); S.switchKind(o, 'pine'); S.syncScene(); o.real = { text: 'An old umbrella pine, leaning over the road', photo: 'vlook' }; S.weather.set({ fall: 'snow', amount: 0.8 }); S.changed(true, true); S.select(o.id); }); await p.waitForTimeout(400); } },
  { name: '65-upload-list-rain', note: 'Export panel in rain with a prompt that was edited before the rain: "The scene has changed", the upload list, Check my shot', viewport: { width: 1440, height: 1300 }, run: async p => { await lookScene(p); await p.evaluate(() => { const S = window.__shotref; S.state.ownPrompt = { text: 'The detective waits. Image 1 is him.', from: 'x', photos: [{ item: S.state.objects.find(x => x.real).id, id: 'vlook', name: 'Tired detective' }] }; S.weather.set({ fall: 'rain', amount: 0.7 }); S.changed(true, true); S.select('export', 'single'); }); await p.click('#xoCheck'); await p.waitForSelector('.cklist, #xoCheckNone'); await p.waitForTimeout(300); } },
  { name: '27-mount-pov', note: 'camera mounted on a walking man (point of view), camera view, Shot tab with the Mount section', run: async p => {
    await p.evaluate(() => { const S = window.__shotref, o = S.addObject('person'); o.base.p = [-3, 0, 6]; o.base.r = [0, 160, 0]; o.keys = [{ t: 0, p: [-3, 0, 6], r: [0, 160, 0], s: [1, 1, 1] }, { t: 5, p: [-1, 0, 0], r: [0, 160, 0], s: [1, 1, 1] }]; o.opts.pose = 'walk'; S.changed(true, true); S.mountCamera(o.id); S.select('camera', 'single'); S.setView('camera'); S.setT(1.3); }); await p.waitForTimeout(400);
    await p.locator('#props button', { hasText: /^Shot$/ }).first().click(); await p.waitForTimeout(300);
  } },
  { name: '28-mount-dashcam', note: 'camera mounted on a car (dashcam), camera view, Lens tab: the Mounted line in place of Natural motion', run: async p => {
    await p.evaluate(() => { const S = window.__shotref, c = S.addObject('car'); c.base.p = [-4, 0, 8]; c.base.r = [0, 150, 0]; S.changed(true, true); S.mountCamera(c.id); S.select('camera', 'single'); S.setView('camera'); }); await p.waitForTimeout(400);
    await p.locator('#props button', { hasText: /^Lens$/ }).first().click(); await p.waitForTimeout(300);
  } },
  { name: '30-carry', note: 'a man alone in Carry holding a tray (a flat box riding with him), camera view, his pose grid with Carry lit', run: S(() => {
    const S = window.__shotref; S.state.objects.length = 0; S.changed(true, true); const m = S.addObject('person', null, false, [0, 0, 0]); m.opts.pose = 'carry';
    const t = S.addObject('box', null, false, [0, 1.16, 0.36]); t.base.s = [0.9, 0.05, 0.7]; t.opts.free = true; S.changed(true, true);
    S.ai.run('change_items', { items: [{ id: t.id, rides_with: m.id, y: 1.16 }] }); S.ai.finish();
    S.state.camera.base = { p: [2.4, 1.55, 2.8], tg: [0, 1.05, 0], f: 35, roll: 0, fd: 3.7 }; S.changed(true, true);
    S.select(m.id, 'single'); S.setView('camera');
  }) },
  { name: '29-mount-left-spot', note: 'a mounted camera moved 2 m off the eyes: it rides along, the Mount section says so and offers the way back', run: async p => {
    await p.evaluate(() => { const S = window.__shotref, o = S.addObject('person'); o.base.p = [-3, 0, 6]; S.changed(true, true); S.mountCamera(o.id); S.select('camera', 'single'); S.setView('camera'); const c = S.evalCam(S.T); S.writeCam({ p: [c.p[0] + 1.2, c.p[1] + 0.3, c.p[2] + 1.8] }, true); }); await p.waitForTimeout(400);
    await p.locator('#props button', { hasText: /^Shot$/ }).first().click(); await p.waitForTimeout(300);
  } },
  { name: '39-ask-box', words: true, note: 'the box and the Words tab as they first show: a street with a man selected', run: async p => { await askScene(p); } },
  { name: '40-ask-preview', words: true, note: 'a finished sentence acted out before Do it: the orange figure, the time strip, Cancel and Do it', run: async p => {
    await askScene(p); await p.click('#askAll'); await p.locator('#askOpts .opt').filter({ hasText: /^Walk/ }).first().click(); await p.waitForTimeout(400); await p.locator('#askOpts .opt').filter({ hasText: /^Woman 1/ }).first().click(); await p.waitForTimeout(1200);
  } },
  { name: '44-ask-click-in-scene', words: true, note: 'the box asks who to look at, the pointer rests on the car in the scene: its name is bright, its tile is lit', run: async p => {
    await askScene(p); await p.click('#askAll'); await p.locator('#askOpts .opt').filter({ hasText: /^Look at/ }).first().click(); await p.waitForTimeout(400);
    const at = await p.evaluate(() => { const S = window.__shotref, c = S.state.objects.find(o => o.type === 'car'), q = S.project(...S.midOf(c.id)); return Array.isArray(q) ? q : [q.x, q.y]; }); await p.mouse.move(at[0] + 4, at[1]); await p.waitForTimeout(80); await p.mouse.move(at[0], at[1]); await p.waitForTimeout(400);
  } },
  { name: '41-settings-box-switch', note: 'the Settings window, the View group: a side list, the ticks two to a line, the box switch on a line of its own', run: async p => { await p.click('#bMenu'); await p.waitForSelector('#mSettings:not(.hidden)'); await p.click('#setTab-view'); } },
  { name: '51-weather-dry', note: 'Scene panel: the Weather strip at Dry, the Wind row under it', run: S(() => { window.__shotref.select(null); }) },
  { name: '52-weather-rain', note: 'steady rain in a street, Breeze: thin drops in the camera preview, the day sky still there, both pavements wet with it', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.loadStarter('walktalk'); S.setView('editor'); S.select(null); S.weather.wind(0.35); S.weather.set({ fall: 'rain', amount: 0.55 }); }); await p.waitForTimeout(1900); } },
  { name: '53-weather-snow', note: 'heavy snow in the camera view: small flakes on both sides, haze far away', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.loadStarter('walktalk'); S.weather.wind(0.35); S.weather.set({ fall: 'snow', amount: 0.8 }); S.setView('camera'); }); await p.waitForTimeout(500); } },
  { name: '55-ground-deep-snow', note: 'deep snow in Build and in the corner picture: soft mounds, no flat white sheet, people and props standing in it', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.loadStarter('walktalk'); S.pickEnv('overcast'); S.setView('editor'); S.select(null); S.weather.set({ fall: 'snow', amount: 0.6 }); S.weather.ground(1); S.setT(3); }); await p.waitForTimeout(700); } },
  { name: '56-snow-on-things', note: 'deep snow on a house, a tree, a car, a van, a lamp and a table: rounded white tops with a thickness, clean glass, wheels and people, bare walls', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.state.objects.length = 0; S.syncScene(); S.changed(true, true); S.pickEnv('overcast'); for (const [type, x, z, ry] of [['house', -6, -3, 20], ['tree', -1, -2, 0], ['car', 2, 0, 60], ['van', 6.5, -1, -30], ['lamp', -2.5, 1, 0], ['table', -1, 2.5, 0], ['person', 1, 3, 0]]) { const o = S.addObject(type, null, false, [x, 0, z]); o.base.p = [x, 0, z]; o.base.r = [0, ry, 0]; } S.state.camera.keys = []; S.state.camera.base = { ...S.state.camera.base, p: [0, 2.8, 12], tg: [0.5, 1, 0], f: 26 }; S.select(null); S.syncScene(); S.changed(true, true); S.setView('camera'); S.weather.set({ fall: 'snow', amount: 0.3 }); S.weather.ground(1); document.querySelector('#toast').classList.remove('show'); }); await p.waitForTimeout(700); } },
  { name: '60-trees-in-snow', note: 'the four kinds of tree in deep snow, and a man who stood and then walked: snow lies on the tops of every tree, footprints lead from where he stood to his feet', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.state.objects.length = 0; S.syncScene(); S.changed(true, true); S.pickEnv('overcast'); ['leafy', 'pine', 'palm', 'bare'].forEach((k, i) => { const o = S.addObject('tree', null, false, [-6.6 + i * 4.4, 0, -2]); S.switchKind(o, k); }); const m = S.addPerson('man', false, [-5, 0, 3]); m.keys = [{ t: 0, x: -5 }, { t: 1, x: -5 }, { t: 5, x: 1.5 }].map(k => ({ t: k.t, p: [k.x, 0, 3], r: [0, 90, 0], s: [1, 1, 1] })); m.pose = 'stand'; m.acts = [{ t: 1, pose: 'walk' }]; S.state.camera.keys = []; S.state.camera.base = { p: [0, 5, 12.5], tg: [0, 1.8, -1], f: 28, roll: 0, fd: 14 }; S.changed(true, true); S.weather.set({ fall: 'snow', amount: 0.5 }); S.weather.ground(1); S.setView('camera'); S.select(null); S.setT(4.4); }); await p.waitForTimeout(700); } },
  { name: '57-rain-at-sunset', note: 'rain with the sunset still showing: warm sky and sun behind thin drops', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.loadStarter('walktalk'); S.pickEnv('sunset'); S.setView('camera'); S.select(null); S.weather.set({ fall: 'rain', amount: 0.55 }); }); await p.waitForTimeout(700); } },
  { name: '58-rain-grey-sky', note: 'the same with Grey sky ticked, Advanced, the sky rows open: grey cloud, soft light, the note under Sky says why', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.setSimple(false); S.loadStarter('walktalk'); S.pickEnv('sunset'); S.setView('editor'); S.setPref('rightTab', 'settings'); S.select(null); S.weather.set({ fall: 'rain', amount: 0.55 }); S.weather.grey(true); }); await p.waitForTimeout(400); const more = p.locator('#right :text("More: sky, clouds")'); if (await more.count()) await more.first().click(); await p.waitForTimeout(500); } },
  { name: '59-fog-sunset', note: 'fog at sunset, trees and houses near and far: the far ones melt into the sky right behind them, none is a pale cut-out', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.state.objects.length = 0; S.syncScene(); S.changed(true, true); S.pickEnv('sunset'); Object.assign(S.state.settings, { fog: true, fogDensity: 0.03 }); S.setClouds({ cover: 0.4 }); for (const [type, x, z] of [['tree', -5, -6], ['tree', 6, -18], ['tree', -9, -34], ['house', 14, -45], ['tree', 3, -60], ['tree', -22, -75], ['person', 0, 2]]) { const o = S.addObject(type, null, false, [x, 0, z]); o.base.p = [x, 0, z]; } S.state.camera.keys = []; S.state.camera.base = { ...S.state.camera.base, p: [0, 1.7, 10], tg: [0, 2.4, 0], f: 28 }; S.select(null); S.syncScene(); S.changed(true, true); S.setView('camera'); document.querySelector('#toast').classList.remove('show'); }); await p.waitForTimeout(700); } },
  { name: '54-ground-soaked', note: 'a soaked street at night, the Ground slider with its Auto button: dark, shiny, puddles, no pale patches', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.loadStarter('walktalk'); S.pickEnv('night'); S.setView('editor'); S.select(null); S.weather.set({ fall: 'rain', amount: 0.4 }); S.weather.ground(1); }); await p.waitForTimeout(500); } },
  { name: '66-ask-seat', words: true, note: 'getting into a car: which seat, beside the times; the driver\'s seat is picked, the sentence says at the wheel', run: async p => {
    await askScene(p); await p.click('#askAll'); await p.locator('#askOpts .opt').filter({ hasText: /^Get in/ }).first().click(); await p.waitForTimeout(400); await p.locator('#askOpts .opt').filter({ hasText: /^Car 1/ }).first().click(); await p.waitForTimeout(1200);
  } },
  { name: '67-wheel-side', note: 'two convertibles seen from behind, wheel on the left and on the right, each driver at the wheel; Steering under Kind says Wheel on the right', run: async p => {
    await p.evaluate(() => { const S = window.__shotref; S.state.objects.length = 0; S.changed(true, true); for (const [x, side] of [[1.6, 'left'], [-1.6, 'right']]) { const c = S.addObject('car', null, false, [x, 0, 0]); c.opts.convertible = true; S.setWheelSide(c, side); S.syncScene(); const m = S.addPerson('man', false, [x, 0, 4]); S.sitPerson(m, S.freeSeat(c, m, 'driver')); } S.changed(true, true); S.state.camera.keys = []; S.state.camera.base = { p: [0, 3.4, -5.4], tg: [0, 0.8, 0.4], f: 30, roll: 0, fd: 6 }; S.changed(true, true); S.setView('camera'); S.setPref('rightTab', 'settings'); S.select(S.state.objects.filter(o => o.type === 'car')[1].id, 'single'); });
    await p.waitForTimeout(900);
  } },
  { name: '69-stop-row', note: 'the camera path with its row of stop pictures open, stop 2 picked: same colours on the line and in the row, blocks as wide as they are long, one wait (grey), three speeds, Extend the path, no card at the stop', run: async p => { await stopRow(p, [[-4, 1.6, 4], [-1, 1.4, 5.5], [2.5, 1.7, 4.5], [3, 1.8, 1.5]], 1); } },
  { name: '70-stop-row-night-tall', note: 'the row at night with an upright 9:16 picture and 14 stops, stop 12 picked: pictures whole, not cropped, all fourteen in sight', run: async p => { await p.evaluate(() => { const S = window.__shotref; S.pickEnv('night'); S.state.settings.aspect = '9:16'; }); await stopRow(p, Array.from({ length: 14 }, (_, i) => { const a = i / 13 * 4.5; return [Math.cos(a) * 5, 1.5, Math.sin(a) * 5]; }), 11); } },
  /* the bottom of the timeline, cut to the footer (crop): every row shown ends with room under the last; more rows than fit fade out */
  { name: '37-tracks-end', note: 'two keyed people, tracks open: the list ends with room under the last row, no fade', crop: '#tl', run: async p => { await tracksWith(p, 2); } },
  { name: '38-tracks-more', note: 'nine keyed people, tracks open: rows hidden below fade out (scroll for more)', crop: '#tl', run: async p => { await tracksWith(p, 9); } },
];
async function stopRow(p, pts, n) {
  await p.evaluate(pts => { const S = window.__shotref, c = S.state.camera; S.state.settings.duration = 8; c.lookAtId = S.state.objects.find(o => o.type === 'person').id; c.keys = pts.map((q, i) => ({ t: i * 7.9 / (pts.length - 1), p: q, tg: [0, 1.1, 0], f: 35, roll: 0, fd: 4, sp: 1 })); S.setView('editor'); S.changed(true, true); S.select('camera'); S.line.open(); if (pts.length === 4) { S.line.speed(0, 'fast'); S.line.speed(2, 'slow'); S.line.wait(2, 1); } }, pts);
  await p.waitForTimeout(300); await p.click('#lineBar .stops'); await p.waitForTimeout(300); await p.evaluate(n => { const b = [...document.querySelectorAll('.scard .pic')][n]; b.click(); }, n); await p.waitForTimeout(5000);
}
async function askScene(p) {
  await p.evaluate(() => { const S = window.__shotref; S.state.objects.length = 0; S.changed(true, true); const m = S.addPerson('man', false, [-1.5, 0, 0]); S.addPerson('woman', false, [1.6, 0, -0.6]); S.addObject('car', null, false, [3.5, 0, -4]); S.addObject('table', null, false, [0.2, 0, 1.2]); S.changed(true, true); S.setView('editor'); S.select((m && m.id) || S.state.objects[0].id, 'single'); });
  await p.waitForTimeout(1200);
}
async function tracksWith(p, n) {
  await p.evaluate(n => {
    const S = window.__shotref, st = S.state; st.objects.length = 0; S.changed(true, true);
    for (let i = 0; i < n; i++) S.addPerson(i % 2 ? 'woman' : 'man', false, [i * 1.2 - n * 0.6, 0, 0]);
    for (const o of st.objects) o.keys = [{ t: 0, p: o.base.p.slice(), r: [0, 0, 0], s: [1, 1, 1] }, { t: 4, p: [o.base.p[0], 0, 2], r: [0, 0, 0], s: [1, 1, 1] }];
    S.changed(true, true); S.goStep('frame'); S.setT(2); S.select('camera', 'single');
  }, n);
  await p.waitForTimeout(300);
  if (!(await p.textContent('#bTracks')).includes('▾')) await p.click('#bTracks');
}

async function main() {
  if (!fs.existsSync(HTML)) { console.error('dist/ShotRef.html is missing. Run: npm run build'); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer((req, res) => {
    if (req.url.split('?')[0] !== '/ShotRef.html') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(HTML).pipe(res);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/ShotRef.html';
  const browser = await launchBrowser();
  const built = fs.statSync(HTML).mtime;
  console.log('Build: dist/ShotRef.html, ' + built.toLocaleString());
  let bad = 0;
  const todo = SCREENS.filter(x => !only || x.name.includes(only));
  if (!todo.length) { console.error('No screen has "' + only + '" in its name, so nothing was run.'); process.exit(2); }
  const take = async s => {
    const ctx = await browser.newContext({ viewport: s.viewport || { width: 1440, height: 900 } });
    if (!s.firstRun) await ctx.addInitScript(() => { try { localStorage.setItem('shotref.seenHelp', '1'); localStorage.setItem('shotref.version', '{"last":"999.0.0"}'); } catch (e) { } }); /* a firstRun screen keeps the first-launch window */
    if (!s.firstRun && !s.words) await ctx.addInitScript(() => { try { const q = JSON.parse(localStorage.getItem('shotref.prefs') || '{}'); if (!('rightTab' in q)) { q.rightTab = 'settings'; localStorage.setItem('shotref.prefs', JSON.stringify(q)); } } catch (e) { } });
    const p = await ctx.newPage(); p.setDefaultTimeout(12000); /* a control that moved fails soon, not after half a minute */
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    try {
      await p.goto(url);
      await p.waitForFunction(() => window.__shotref && window.__shotref.state);
      await p.waitForTimeout(600);
      await s.run(p);
      await p.waitForTimeout(700); /* panels rebuild and the scene redraws on the next frames */
      const file = path.join(OUT, s.name + '.png');
      await p.screenshot({ path: file, ...(s.crop ? { clip: await p.locator(s.crop).boundingBox() } : {}) });
      console.log((errors.length ? 'ERRORS ' : 'OK     ') + s.name + '  (' + s.note + ')');
      for (const e of errors) console.log('         ' + e.split('\n')[0]);
      if (errors.length) bad++;
    } catch (e) { console.log('FAIL   ' + s.name + ': ' + e.message.split('\n')[0]); bad++; }
    await ctx.close();
  };
  await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) await take(todo.shift()); }));
  await browser.close(); srv.close();
  console.log('Pictures in ' + OUT);
  process.exit(bad ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
