/* Compare the assistant at two thinking efforts on the same prompts, with the owner's own API key (it costs real money: a few dollars).
   Runs in a temporary profile of its own (scripts/bench-app.cjs), with a copy of the key the app stores:  npm run build && node scripts/ai-effort.cjs
   Options: --efforts high,medium  --model claude-opus-5-6  --only 1,3  --max 6 (stop once the spend passes this many dollars; default 6)
   --set reach: prompts that use the tools of the reach plan's Batches 1 to 4 (camera rig, shots and look, crowds, riding and groups;
   prompt 5 is Batch 4: takes and a Still mode storyboard, so --only 5 tests Batch 4 alone),
   at high effort only unless --efforts says otherwise; each run also lists the tools the answer used.
   Prompt 6 tests the self-review alone: it starts from a shot built badly on purpose (FLAWED: a head cut by the top edge, one
   speaker hidden behind a crate, a tilted horizon) and asks for it to be fixed; its "before" picture is saved too.
   Every run records the self-review: each look_through_camera (the warnings it measured, the picture, saved as
   <set>-<n>-look<k>.jpg, and whether the scene changed after it) and what ShotRef's final check sent back.
   --dry sends nothing (free, needs no key) to check the setup and the pictures.
   Writes dist/effort/: report.json, and per run a strip of the finished shot (<prompt>-<effort>.jpg) for a side-by-side look. */
const path = require('path'), fs = require('fs');
const { ROOT, withApp, dollars } = require('./bench-app.cjs');
const OUT = path.join(ROOT, 'dist', 'effort');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SET = arg('set', 'effort');
const EFFORTS = arg('efforts', SET === 'reach' ? 'high' : 'high,medium').split(','), MODEL = arg('model', 'claude-opus-5-6');
const PROMPTS = (SET === 'reach' ? [
  'Dashcam view from a police car chasing a red car down a city street at night; the red car swerves round a parked van.',
  'A man walks his dog across a park on an overcast morning. The camera follows him at his pace, a little handheld, with a shallow focus on him.',
  'A street market at noon: twelve shoppers drift between three stalls. Give me a wide shot, then a second shot that is a close-up of one stall holder.',
  'A waiter carries a tray with two glasses across a restaurant to a table of two diners, and the glasses ride on the tray. Group each table with its chairs.',
  'A three-picture storyboard: a woman walks to a park bench, finds a letter on it, then reads it in close-up. Then make a second take of the whole scene at sunset.',
  /* the self-review on its own: a shot built badly on purpose (FLAWED below) */
  'This is my shot of two people talking across a table. Look at it and fix what is wrong with the shot, without changing what happens in it.',
] : [
  'Two cops chase a runner between parked cars at sunset, low angle.',
  'A couple argues across a kitchen table, slow push in.',
  'A bride and groom walk out of a church towards the camera while six guests clap on both sides, handheld feel.',
]).map((t, i) => ({ n: i + 1, text: t + ' Don\'t ask me questions: pick sensible defaults and build it.' }));
const MAX = dollars(arg('max', '6'));
const DRY = process.argv.includes('--dry'); /* --dry: no request is sent (free): checks the setup and the pictures */
const ONLY = arg('only', '') ? arg('only').split(',').map(Number) : null;
/* $ per million tokens: input, cache write (5 min), cache read, output */
const PRICE = { 'claude-opus-5-6': [4, 5, 0.2, 20], 'claude-sonnet-5-6': [2, 2.5, 0.1, 10], 'claude-fable-5-2': [8, 10, 0.2, 40] };
/* every input checked before anything starts: a mistyped limit must never switch the spending stop off, nor an unknown model be priced as another */
if (MAX === null) { console.log('--max must be a number of dollars, such as 6.'); process.exit(2); }
if (!PRICE[MODEL]) { console.log('--model must be one of ' + Object.keys(PRICE).join(', ') + '.'); process.exit(2); }
if (ONLY && !PROMPTS.some(p => ONLY.includes(p.n))) { console.log('--only takes prompt numbers from 1 to ' + PROMPTS.length + '.'); process.exit(2); }
withApp({ withKey: !DRY }, async app => {
  fs.mkdirSync(OUT, { recursive: true });
  const page = await app.firstWindow();
  await page.waitForFunction(() => window.__shotref && window.__shotref.state, null, { timeout: 60000 });
  /* a fresh profile opens the starter sets: not part of a test */
  await page.waitForFunction(() => !document.querySelector('#mStart').classList.contains('hidden'), null, { timeout: 4000 }).catch(() => {});
  await page.evaluate(() => document.querySelector('#mStart').classList.add('hidden'));
  const st = await page.evaluate(() => window.shotrefDesktop.ai.status());
  if (!st.hasKey && !DRY) { console.log('No API key stored in ShotRef. Add it in Settings, Assistant and models, then run this again.'); return 2; }
  const runs = [];
  const spent = () => runs.reduce((a, r) => a + r.cost, 0);
  outer: for (const p of PROMPTS.filter(p => !ONLY || ONLY.includes(p.n))) for (const effort of EFFORTS) {
    if (spent() >= MAX) { console.log('Stopped: $' + spent().toFixed(2) + ' spent, the limit is $' + MAX + '.'); break outer; }
    console.log('prompt ' + p.n + ' at ' + effort + '…');
    const r = await page.evaluate(async ({ text, effort, model, flawed, dry }) => {
      const S = window.__shotref, A = S.ai; S.newProject(); await new Promise(r => setTimeout(r, 300));
      const issuesNow = () => { const sc = A.scan ? A.scan() : []; return (Array.isArray(sc) ? sc : sc.issues || []).filter(f => f.kind !== 'frame' && f.kind !== 'note').map(f => f.text); };
      const pic = async () => { const l = await A.run('look_through_camera', { strip: true }); const im = l.content && l.content.find(b => b.type === 'image'); return im ? im.source.data : null; };
      let before = null;
      if (flawed) { /* two people across a table; the camera low and tight so the left speaker's head is cut, a crate hides the right one, and the horizon tilts */
        S.state.objects.length = 0; S.changed(true, true);
        const add = (type, at, f) => { const o = S.addObject(type, null, false, at); if (f) f(o); return o; };
        add('table', [0, 0, 0]);
        add('person', [-1.05, 0, 0], o => { o.base.r = [0, 90, 0]; o.opts.pose = 'talk'; });
        add('person', [1.05, 0, 0], o => { o.base.r = [0, -90, 0]; o.opts.pose = 'stand'; });
        add('box', [0.75, 0, 1.7], o => { o.base.s = [1.6, 3.4, 0.8]; });
        S.state.camera.base = { p: [-0.4, 1.05, 3.4], tg: [-0.3, 1.35, 0], f: 40, roll: 6, fd: 3.4 }; S.changed(true, true);
        await new Promise(r => setTimeout(r, 300));
        before = { issues: issuesNow(), img: await pic() };
      }
      const usage = [], tools = [], looks = [], uses = new Map(); let seq = 0, checkNote = null;
      const send = async req => {
        /* what the model is about to read: the pictures and warnings its looks returned, and the final check's note */
        const ms = req.messages || [], sys = ms.length && ms[ms.length - 1].role === 'system' ? ms[ms.length - 1] : null; /* ShotRef's note: data in a user turn, then a system message */
        const last = sys ? ms[ms.length - 2] : ms[ms.length - 1];
        if (sys) checkNote = String(typeof sys.content === 'string' ? sys.content : JSON.stringify(sys.content)).slice(0, 2000);
        if (last && last.role === 'user' && Array.isArray(last.content)) for (const b of last.content) {
          if (b.type === 'tool_result' && uses.get(b.tool_use_id) && uses.get(b.tool_use_id).name === 'look_through_camera') {
            const c = Array.isArray(b.content) ? b.content : [{ type: 'text', text: String(b.content) }];
            const im = c.find(x => x.type === 'image');
            looks.push({ at: tools.length, input: uses.get(b.tool_use_id).input, text: c.filter(x => x.type === 'text').map(x => x.text).join(' / ').slice(0, 2500), img: im ? im.source.data : null });
          }
        }
        const res = dry ? { ok: true, message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'dry run' }] } } : await window.shotrefDesktop.ai.send('effort-' + Date.now() + '-' + (++seq), { ...req, model, effort });
        if (res && res.message && res.message.usage) usage.push(res.message.usage);
        if (res && res.message && Array.isArray(res.message.content)) for (const b of res.message.content) if (b.type === 'tool_use') { tools.push(b.name); uses.set(b.id, { name: b.name, input: b.input }); }
        return res;
      };
      const ag = A.agentWith(send, { finalLook: true }) /* as the app runs it */, t0 = performance.now();
      const res = await ag.ask(text);
      const secs = (performance.now() - t0) / 1000;
      const strip = await A.run('look_through_camera', { strip: true });
      const img = strip.content && strip.content.find(b => b.type === 'image');
      const scan = A.scan ? A.scan() : [];
      return { ok: res.ok, code: res.code || null, text: res.text, secs, usage, requests: seq, tools, shots: (S.state.shots || []).length || 1, groups: Object.keys(S.state.groups || {}).length, riders: S.state.objects.filter(o => o.parent).length, takes: (S.state.takes || []).length || 1, pictures: (S.state.frames || []).length,
        camera: { mount: S.state.camera.mountSpot || (S.state.camera.mount ? 'ride' : null), subject: !!S.state.camera.lookAtId, follow: !!S.state.camera.follow, handheld: S.state.camera.shake || 0, focus: !!(S.state.camera.dof && S.state.camera.dof.on) }, items: S.state.objects.length, cameraKeys: S.state.camera.keys.length,
        issues: (Array.isArray(scan) ? scan : scan.issues || []).filter(f => f.kind !== 'frame' && f.kind !== 'note').map(f => f.text), img: img ? img.source.data : null,
        looks, checkNote, before };
    }, { text: p.text, effort, model: MODEL, flawed: SET === 'reach' && p.n === 6, dry: DRY });
    /* the self-review: after each look, did the scene change before the next look (a fix), and what the final check sent back */
    const READ_ONLY = new Set(['look_through_camera', 'look_at_scene', 'suggest_angles', 'check_shot', 'try_cameras', 'get_prompt']);
    r.looks.forEach((l, k) => {
      const next = k + 1 < r.looks.length ? r.looks[k + 1].at : r.tools.length;
      l.changedAfter = r.tools.slice(l.at, next).filter(n => !READ_ONLY.has(n));
      if (l.img) fs.writeFileSync(path.join(OUT, SET + '-' + p.n + '-look' + (k + 1) + '.jpg'), Buffer.from(l.img, 'base64'));
      delete l.img;
    });
    if (r.before) { if (r.before.img) fs.writeFileSync(path.join(OUT, SET + '-' + p.n + '-before.jpg'), Buffer.from(r.before.img, 'base64')); delete r.before.img; }
    const sum = k => r.usage.reduce((a, u) => a + (u[k] || 0), 0);
    const hour = r.usage.reduce((a, x) => a + Math.min(x.cache_creation_input_tokens || 0, (x.cache_creation && x.cache_creation.ephemeral_1h_input_tokens) || 0), 0);
    const u = { input: sum('input_tokens'), write: sum('cache_creation_input_tokens'), write_1h: hour, read: sum('cache_read_input_tokens'), output: sum('output_tokens') };
    const pr = PRICE[MODEL];
    const cost = (u.input * pr[0] + (u.write - hour) * pr[1] + hour * pr[0] * 2 + u.read * pr[2] + u.output * pr[3]) / 1e6; /* a 1-hour cache write costs twice the input price */
    if (r.img) fs.writeFileSync(path.join(OUT, SET + '-' + p.n + '-' + effort + '.jpg'), Buffer.from(r.img, 'base64'));
    delete r.img;
    runs.push({ prompt: p.n, effort, ...r, tokens: u, cost: +cost.toFixed(3) });
    console.log('  ' + (r.ok ? 'built' : 'FAILED ' + r.code) + ', ' + r.requests + ' requests, ' + Math.round(r.secs) + ' s, output ' + u.output + ' tokens, $' + cost.toFixed(3) + ', ' + r.issues.length + ' problems found by the checker');
    console.log('  self-review: ' + r.looks.length + ' looks (' + r.looks.filter(l => l.changedAfter.length).length + ' followed by a change), final check ' + (r.checkNote ? (/finished shot as they will see it/.test(r.checkNote) ? (/these problems/.test(r.checkNote) ? 'sent it back with the finished shot' : 'showed it the finished shot') : 'sent it back') : 'found nothing new') + (r.before ? ', problems before ' + r.before.issues.length + ' -> after ' + r.issues.length : ''));
  }
  const by = e => runs.filter(r => r.effort === e);
  const total = l => +l.reduce((a, r) => a + r.cost, 0).toFixed(3);
  const report = { model: MODEL, when: new Date().toISOString(), runs, totals: Object.fromEntries(EFFORTS.map(e => [e, { cost: total(by(e)), output: by(e).reduce((a, r) => a + r.tokens.output, 0), secs: Math.round(by(e).reduce((a, r) => a + r.secs, 0)), problems: by(e).reduce((a, r) => a + r.issues.length, 0) }])) };
  fs.writeFileSync(path.join(OUT, SET === 'reach' ? 'report-reach.json' : 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.totals, null, 2));
  return 0;
}).then(code => process.exit(code), e => { console.error(e); process.exit(1); });
