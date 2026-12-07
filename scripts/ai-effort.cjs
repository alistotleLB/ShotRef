/* Compare the assistant at two thinking efforts on the same prompts, with the owner's own API key (it costs real money: a few dollars).
   Run on the desktop with ShotRef closed (it uses the key stored by the app):  npm run build && node scripts/ai-effort.cjs
   Options: --efforts high,medium  --model claude-opus-5-5  --only 1,3  --max 6 (stop once the spend passes this many dollars; default 6)
   --set reach: prompts that use the tools of the reach plan's Batches 1 to 4 (camera rig, shots and look, crowds, riding and groups;
   prompt 5 is Batch 4: takes and a Still mode storyboard, so --only 5 tests Batch 4 alone),
   at high effort only unless --efforts says otherwise; each run also lists the tools the answer used.
   Writes dist/effort/: report.json, and per run a strip of the finished shot (<prompt>-<effort>.jpg) for a side-by-side look. */
const { _electron: electron } = require('playwright-core');
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'dist', 'effort');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SET = arg('set', 'effort');
const EFFORTS = arg('efforts', SET === 'reach' ? 'high' : 'high,medium').split(','), MODEL = arg('model', 'claude-opus-5-5');
const PROMPTS = (SET === 'reach' ? [
  'Dashcam view from a police car chasing a red car down a city street at night; the red car swerves round a parked van.',
  'A man walks his dog across a park on an overcast morning. The camera follows him at his pace, a little handheld, with a shallow focus on him.',
  'A street market at noon: twelve shoppers drift between three stalls. Give me a wide shot, then a second shot that is a close-up of one stall holder.',
  'A waiter carries a tray with two glasses across a restaurant to a table of two diners, and the glasses ride on the tray. Group each table with its chairs.',
  'A three-picture storyboard: a woman walks to a park bench, finds a letter on it, then reads it in close-up. Then make a second take of the whole scene at sunset.',
] : [
  'Two cops chase a runner between parked cars at sunset, low angle.',
  'A couple argues across a kitchen table, slow push in.',
  'A bride and groom walk out of a church towards the camera while six guests clap on both sides, handheld feel.',
]).map((t, i) => ({ n: i + 1, text: t + ' Don\'t ask me questions: pick sensible defaults and build it.' }));
const MAX = +arg('max', '6');
const ONLY = arg('only', '') ? arg('only').split(',').map(Number) : null;
/* $ per million tokens: input, cache write (5 min), cache read, output */
const PRICE = { 'claude-opus-5-5': [4, 5, 0.2, 20], 'claude-sonnet-5-5': [2, 2.5, 0.1, 10], 'claude-fable-5-2': [8, 10, 0.2, 40] };
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const app = await electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT], cwd: ROOT, env: { ...process.env, SHOTREF_TEST_QUIET: '1' } });
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.__shotref && window.__shotref.state, null, { timeout: 60000 });
  const st = await page.evaluate(() => window.shotrefDesktop.ai.status());
  if (!st.hasKey) { console.log('No API key stored in ShotRef. Add it in Settings, AI assistant, then run this again.'); process.exit(2); }
  const runs = [];
  const spent = () => runs.reduce((a, r) => a + r.cost, 0);
  outer: for (const p of PROMPTS.filter(p => !ONLY || ONLY.includes(p.n))) for (const effort of EFFORTS) {
    if (spent() >= MAX) { console.log('Stopped: $' + spent().toFixed(2) + ' spent, the limit is $' + MAX + '.'); break outer; }
    console.log('prompt ' + p.n + ' at ' + effort + '…');
    const r = await page.evaluate(async ({ text, effort, model }) => {
      const S = window.__shotref, A = S.ai; S.newProject(); await new Promise(r => setTimeout(r, 300));
      const usage = [], tools = []; let seq = 0;
      const send = async req => { const res = await window.shotrefDesktop.ai.send('effort-' + Date.now() + '-' + (++seq), { ...req, model, effort }); if (res && res.message && res.message.usage) usage.push(res.message.usage); if (res && res.message && Array.isArray(res.message.content)) for (const b of res.message.content) if (b.type === 'tool_use') tools.push(b.name); return res; };
      const ag = A.agentWith(send), t0 = performance.now();
      const res = await ag.ask(text);
      const secs = (performance.now() - t0) / 1000;
      const strip = await A.run('look_through_camera', { strip: true });
      const img = strip.content && strip.content.find(b => b.type === 'image');
      const scan = A.scan ? A.scan() : [];
      return { ok: res.ok, code: res.code || null, text: res.text, secs, usage, requests: seq, tools, shots: (S.state.shots || []).length || 1, groups: Object.keys(S.state.groups || {}).length, riders: S.state.objects.filter(o => o.parent).length, takes: (S.state.takes || []).length || 1, pictures: (S.state.frames || []).length,
        camera: { mount: S.state.camera.mountSpot || (S.state.camera.mount ? 'ride' : null), subject: !!S.state.camera.lookAtId, follow: !!S.state.camera.follow, handheld: S.state.camera.shake || 0, focus: !!(S.state.camera.dof && S.state.camera.dof.on) }, items: S.state.objects.length, cameraKeys: S.state.camera.keys.length,
        issues: (Array.isArray(scan) ? scan : scan.issues || []).filter(f => f.kind !== 'frame' && f.kind !== 'note').map(f => f.text), img: img ? img.source.data : null };
    }, { text: p.text, effort, model: MODEL });
    const sum = k => r.usage.reduce((a, u) => a + (u[k] || 0), 0);
    const u = { input: sum('input_tokens'), write: sum('cache_creation_input_tokens'), read: sum('cache_read_input_tokens'), output: sum('output_tokens') };
    const pr = PRICE[MODEL] || PRICE['claude-opus-5-5'];
    const cost = (u.input * pr[0] + u.write * pr[1] + u.read * pr[2] + u.output * pr[3]) / 1e6;
    if (r.img) fs.writeFileSync(path.join(OUT, SET + '-' + p.n + '-' + effort + '.jpg'), Buffer.from(r.img, 'base64'));
    delete r.img;
    runs.push({ prompt: p.n, effort, ...r, tokens: u, cost: +cost.toFixed(3) });
    console.log('  ' + (r.ok ? 'built' : 'FAILED ' + r.code) + ', ' + r.requests + ' requests, ' + Math.round(r.secs) + ' s, output ' + u.output + ' tokens, $' + cost.toFixed(3) + ', ' + r.issues.length + ' problems found by the checker');
  }
  const by = e => runs.filter(r => r.effort === e);
  const total = l => +l.reduce((a, r) => a + r.cost, 0).toFixed(3);
  const report = { model: MODEL, when: new Date().toISOString(), runs, totals: Object.fromEntries(EFFORTS.map(e => [e, { cost: total(by(e)), output: by(e).reduce((a, r) => a + r.tokens.output, 0), secs: Math.round(by(e).reduce((a, r) => a + r.secs, 0)), problems: by(e).reduce((a, r) => a + r.issues.length, 0) }])) };
  fs.writeFileSync(path.join(OUT, SET === 'reach' ? 'report-reach.json' : 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.totals, null, 2));
  /* the whole Electron tree (on Windows, killing the main process leaves its helpers running) */
  try { if (process.platform === 'win32') require('child_process').execSync('taskkill /T /F /PID ' + app.process().pid, { stdio: 'ignore' }); else process.kill(app.process().pid); } catch (e) { /* gone */ }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
