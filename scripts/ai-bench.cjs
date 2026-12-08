/* The assistant's fixed test set: 12 real requests, run through the real agent and the real Anthropic link in the built desktop app,
   so a change to the assistant (effort, tools, prompt) can be measured against a run before it. Costs real money (about $0.50 to $1
   a request at Opus 5.5 high): ask the owner before every paid run, and say what it cost.
   Run with ShotRef closed (it uses the key the app stores), quietly (no window comes to the front, see electron/quiet.cjs):
     npm run build && node scripts/ai-bench.cjs --name baseline
   Options:
     --name <run>      the run's folder, dist/bench/<run>/ (report.json, the finished shots, the looks)
     --only 1,4        some requests only (numbers below)            --max 12   never start an answer that could take the spend past this (default 12)
     --budget 6        dollars one answer may spend before ShotRef stops it (default 6; an answer can pass it by one reply)
     --model <id>      default claude-opus-5-5                        --effort high   the effort the person chose (default high)
     --agent '{...}'   options handed to the agent (createAgent), e.g. a setting a milestone adds, to compare a run with and without it
     --dry             sends nothing (free): checks the setup, the photos and the pictures
   Compare two runs (no request, free):  node scripts/ai-bench.cjs --compare baseline,lower-effort
     writes dist/bench/compare-<a>-vs-<b>.md and prints it.
   For each request it records: the finished shot's measured problems (the same scan as check_shot, notes left out), rounds (requests),
   looks (look_through_camera calls), the final check (problems sent back, the finished-shot picture), pictures the model was shown,
   tokens by kind, dollars (aiReplyCost, as the chat counts them), wall time, time to the first streamed event (the usage log's
   "first") and to the first word of thinking or text ("delta", where the log has it), and each tool call's time inside ShotRef.
   dist/ is not committed. The photos are made-up, AI-generated samples (test/fixtures/bench/), never the owner's own. */
const { _electron: electron } = require('playwright-core');
const path = require('path'), fs = require('fs'), os = require('os'), { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..'), BENCH = path.join(ROOT, 'dist', 'bench'), PHOTOS = path.join(ROOT, 'test', 'fixtures', 'bench');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const NO_Q = ' Don\'t ask me questions: pick sensible defaults and build it.';

/* the test set: fixed, so runs compare. Change a request only with a new set name (the reports say which set they ran) */
const SET_NAME = 'bench-2026-12-08';
const REQUESTS = [
  { n: 1, key: 'interview', text: 'A sit-down interview in a studio: a journalist and a guest in two armchairs angled towards each other, a plant and a floor lamp behind them. A medium close-up of the guest over the journalist\'s shoulder.' },
  { n: 2, key: 'walk-and-talk', text: 'A walk-and-talk: two doctors walk side by side down a long hospital corridor, talking, for 10 seconds. The camera leads them, moving backwards in front of them at their pace.' },
  { n: 3, key: 'car-chase', text: 'A car chase at dusk: a police car chases a red sports car down a city street lined with buildings. The camera is low at the kerb and pans with them as they race past.' },
  { n: 4, key: 'photo-street', photo: 'photo-street.jpg', text: 'Rebuild this photo as a scene: the same camera, the same two people where they stand, and the same light.' },
  { n: 5, key: 'photo-cafe', photo: 'photo-cafe.jpg', text: 'Match this photo: the same framing on the woman at her table, the same lens feel and the same light.' },
  { n: 6, key: 'crowd', text: 'A rally in a town square: about twenty people stand facing a speaker on a small stage. A slow crane down from high above the crowd to the speaker at eye level, 12 seconds.' },
  { n: 7, key: 'storyboard', text: 'A four-picture storyboard: a delivery rider pulls up on a scooter outside a house, walks to the front door, knocks, and a woman opens the door and takes the parcel.' },
  { n: 8, key: 'coverage', text: 'Cover one scene from several angles: two friends argue across a kitchen counter. Make three shots: a wide master, then a close-up of each of them, keeping every camera on the same side of the line.' },
  { n: 9, key: 'night', text: 'A night scene: a woman waits alone at a bus stop under a street lamp; a car passes behind her with its lights on. A still wide shot, moody.' },
  { n: 10, key: 'portrait', text: 'A close-up portrait of an old fisherman on a harbour wall, looking off to one side of the camera. Shallow focus and side light.' },
  { n: 11, key: 'car-interior', text: 'Two people talk in the front seats of a parked car at night, seen through the windscreen as a two-shot from the bonnet.' },
  /* the self-review on its own: a shot built badly on purpose (FLAWED in the page code below) */
  { n: 12, key: 'fix-flawed', flawed: true, text: 'This is my shot of two people talking across a table. Look at it and fix what is wrong with the shot, without changing what happens in it.' },
].map(r => ({ ...r, text: r.text + NO_Q }));

const READ_ONLY = new Set(['look_through_camera', 'look_at_scene', 'suggest_angles', 'check_shot', 'try_cameras', 'get_prompt']);
/* --dry: Anthropic stood in for, in the main process (electron/ai.cjs reads global.__shotrefAiClient): the first reply builds a person and
   places the camera, the next answers in words, a final-check note gets "OK". Real usage numbers, streamed events and the usage log, all free */
const STAND_IN = () => {
  const use = { input_tokens: 1200, output_tokens: 400, cache_read_input_tokens: 18000, cache_creation_input_tokens: 2500, cache_creation: { ephemeral_1h_input_tokens: 2500, ephemeral_5m_input_tokens: 0 } };
  globalThis.__shotrefAiClient = { models: { retrieve: async id => ({ id }) }, beta: { messages: { stream: params => {
    const ms = params.messages.filter(m => !m.output_config), last = ms[ms.length - 1], /* effort-only messages (routine rounds) are not turns */ fresh = ms.length === 1 || (last.role === 'user' && Array.isArray(last.content) && !last.content.some(b => b.type === 'tool_result'));
    const content = last.role === 'system' ? [{ type: 'text', text: 'OK' }] : fresh
      ? [{ type: 'thinking', thinking: 'Placing them.', signature: 'x' }, { type: 'tool_use', id: 'tu' + ms.length, name: 'add_items', input: { items: [{ type: 'person', name: 'Ana', x: 0, z: 0 }] } }, { type: 'tool_use', id: 'tv' + ms.length, name: 'set_camera', input: { shot_size: 'medium', person: 'Ana' } }]
      : [{ type: 'text', text: 'Ana stands in a medium shot.' }];
    const msg = { id: 'm' + ms.length, model: params.model, content, stop_reason: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: use };
    const evs = [], txt = [];
    return { on: (ev, cb) => { if (ev === 'streamEvent') evs.push(cb); if (ev === 'text') txt.push(cb); }, abort: () => {}, finalMessage: async () => {
      for (const cb of evs) cb({ type: 'message_start', message: { model: params.model, usage: use } });
      await new Promise(r => setTimeout(r, 40));
      for (const b of content) { for (const cb of evs) { cb({ type: 'content_block_start', content_block: { type: b.type, name: b.name } }); cb({ type: 'content_block_delta', delta: b.type === 'text' ? { type: 'text_delta', text: b.text } : b.type === 'thinking' ? { type: 'thinking_delta', thinking: b.thinking } : { type: 'input_json_delta', partial_json: '{}' } }); } if (b.type === 'text') for (const cb of txt) cb(b.text); await new Promise(r => setTimeout(r, 20)); }
      return msg; } };
  } } } };
};
const killTree = app => { try { if (process.platform === 'win32') require('child_process').execSync('taskkill /T /F /PID ' + app.process().pid, { stdio: 'ignore' }); else process.kill(app.process().pid); } catch (e) { /* gone */ } };

async function run() {
  const NAME = arg('name', null);
  if (!NAME || !/^[\w.-]{1,60}$/.test(NAME)) { console.log('Give the run a name: --name baseline (letters, digits, . - _).'); process.exit(2); }
  const OUT = path.join(BENCH, NAME), MODEL = arg('model', 'claude-opus-5-5'), EFFORT = arg('effort', 'high'), MAX = Number(arg('max', '12')), BUDGET = Number(arg('budget', '6'));
  const DRY = process.argv.includes('--dry'), ONLY = arg('only', '') ? arg('only').split(',').map(Number) : null;
  /* every input checked: a mistyped limit must never switch the spending stop off, and a report must never claim a setting that never ran */
  if (!Number.isFinite(MAX) || MAX < 0) { console.log('--max must be a number of dollars, such as 12.'); process.exit(2); }
  if (!Number.isFinite(BUDGET) || BUDGET <= 0) { console.log('--budget must be a number of dollars an answer, such as 1.'); process.exit(2); }
  if (!['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5'].includes(MODEL)) { console.log('--model must be one the app offers: claude-opus-5-5, claude-fable-5-2 or claude-sonnet-5-5.'); process.exit(2); }
  if (!['low', 'medium', 'high', 'xhigh'].includes(EFFORT)) { console.log('--effort must be low, medium, high or xhigh.'); process.exit(2); }
  if (ONLY && (!ONLY.length || ONLY.some(n => !REQUESTS.some(q => q.n === n)))) { console.log('--only takes request numbers from 1 to ' + REQUESTS.length + '.'); process.exit(2); }
  let AGENT = {}; try { AGENT = JSON.parse(arg('agent', '{}')); } catch (e) { console.log('--agent must be JSON.'); process.exit(2); }
  const AGENT_KEYS = ['routine']; /* the options agentWith hands to createAgent (src/main.js): anything else would be reported but never used */
  const unknown = Object.keys(AGENT).filter(k => !AGENT_KEYS.includes(k));
  if (unknown.length) { console.log('--agent: ' + unknown.join(', ') + ' is not an option the agent takes here (' + (AGENT_KEYS.join(', ') || 'none') + ').'); process.exit(2); }
  if ('routine' in AGENT && !(AGENT.routine === true || ['low', 'medium', 'high'].includes(AGENT.routine))) { console.log('--agent: routine is true (one level down) or low, medium or high.'); process.exit(2); }
  /* a name already used keeps its report: a new run never silently mixes with, or stands in for, an old one */
  if (fs.existsSync(path.join(OUT, 'report.json')) && !process.argv.includes('--force')) { console.log('dist/bench/' + NAME + ' already has a report. Choose another --name, or add --force to replace it.'); process.exit(2); }
  const { aiReplyCost } = await import(pathToFileURL(path.join(ROOT, 'src', 'ai', 'models.js')).href);
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  /* a profile of its own (never the owner's autosave, Recent projects or open window), holding only a copy of the stored key: shotref-ai.json
     and Chromium's Local State, whose key unlocks it for this Windows user. Its usage log is the run's own */
  const realData = path.join(process.env.APPDATA || path.join(os.homedir(), '.config'), 'shotref'), profile = fs.mkdtempSync(path.join(os.tmpdir(), 'shotref-bench-'));
  for (const f of ['shotref-ai.json', 'Local State']) try { fs.copyFileSync(path.join(realData, f), path.join(profile, f)); } catch (e) { /* none: a dry run needs no key */ }
  const app = await electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--user-data-dir=' + profile], cwd: ROOT, env: { ...process.env, SHOTREF_TEST_QUIET: '1' } });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.__shotref && window.__shotref.state, null, { timeout: 60000 });
    /* a fresh profile asks about the tour and opens the starter sets: neither is part of a test */
    await page.waitForFunction(() => !document.querySelector('#mTour').classList.contains('hidden'), null, { timeout: 4000 }).catch(() => {});
    await page.evaluate(() => { for (const s of ['#mTour', '#mStart']) { const e = document.querySelector(s); if (e) e.classList.add('hidden'); } });
    if (DRY) await app.evaluate(STAND_IN); /* free: a stand-in for Anthropic in the main process, as the desktop tests use */
    const st = await page.evaluate(() => window.shotrefDesktop.ai.status());
    console.log(st.hasKey ? 'Using the API key stored in ShotRef.' : 'No API key found.');
    if (!st.hasKey && !DRY) { console.log('No API key stored in ShotRef. Add it in Settings, AI assistant, then run this again.'); return 2; }
    const logFile = path.join(await app.evaluate(({ app: a }) => a.getPath('userData')), 'shotref-ai-usage.jsonl');
    const tag = 'b' + Date.now().toString(36); /* the usage log's ids for this run start with it */
    const runs = [];
    const spent = () => runs.reduce((a, r) => a + r.cost, 0);
    for (const q of REQUESTS.filter(q => !ONLY || ONLY.includes(q.n))) {
      if (spent() >= MAX) { console.log('Stopped: $' + spent().toFixed(2) + ' spent, the limit is $' + MAX + '.'); break; }
      if (spent() + BUDGET > MAX) { console.log('Stopped before #' + q.n + ': another answer (up to $' + BUDGET + ') could pass the $' + MAX + ' limit; $' + spent().toFixed(2) + ' spent.'); break; }
      console.log('#' + q.n + ' ' + q.key + '…');
      const photo = q.photo ? 'data:image/jpeg;base64,' + fs.readFileSync(path.join(PHOTOS, q.photo)).toString('base64') : null;
      let timer; const r = await Promise.race([new Promise((_, no) => { timer = setTimeout(() => no(new Error('request #' + q.n + ' ran for over 25 minutes: stopped')), 25 * 60 * 1000); }), page.evaluate(async ({ text, effort, model, flawed, dry, photo, idp, agentOpts, budget }) => {
        const S = window.__shotref, A = S.ai; S.newProject(); A.setReference([]); await new Promise(res => setTimeout(res, 300));
        const issuesNow = () => { const sc = A.scan(); return (Array.isArray(sc) ? sc : sc.issues || []).filter(f => f.kind !== 'frame' && f.kind !== 'note').map(f => f.text); };
        const stripOf = async () => { const l = await A.run('look_through_camera', { strip: true }); const im = l.content && l.content.find(b => b.type === 'image'); return im ? im.source.data : null; };
        /* a photo as the chat sends it: the long side at most 1568 px, JPEG 0.85, numbered Photo 1 */
        let images;
        if (photo) {
          const img = new Image(); img.src = photo; await img.decode();
          const k = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          const url = c.toDataURL('image/jpeg', 0.85);
          A.setReference([url]);
          images = [{ type: 'text', text: 'Photo 1:' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) } }];
        }
        let before = null;
        if (flawed) { /* two people across a table; the camera low and tight so the left speaker's head is cut, a crate hides the right one, and the horizon tilts */
          S.state.objects.length = 0; S.changed(true, true);
          const add = (type, at, f) => { const o = S.addObject(type, null, false, at); if (f) f(o); return o; };
          add('table', [0, 0, 0]);
          add('person', [-1.05, 0, 0], o => { o.base.r = [0, 90, 0]; o.opts.pose = 'talk'; });
          add('person', [1.05, 0, 0], o => { o.base.r = [0, -90, 0]; o.opts.pose = 'stand'; });
          add('box', [0.75, 0, 1.7], o => { o.base.s = [1.6, 3.4, 0.8]; });
          S.state.camera.base = { p: [-0.4, 1.05, 3.4], tg: [-0.3, 1.35, 0], f: 40, roll: 6, fd: 3.4 }; S.changed(true, true);
          await new Promise(res => setTimeout(res, 300));
          before = { issues: issuesNow(), img: await stripOf() };
        }
        const reqs = [], tools = [], times = [], uses = new Map(); let seq = 0, notes = 0, finalPic = false, finalFound = 0, shown = 0;
        const send = async req => {
          /* what the model is about to read: pictures in the newest message, and ShotRef's final-check note */
          const ms = req.messages || [], sys = ms.length && ms[ms.length - 1].role === 'system' ? ms[ms.length - 1] : null;
          const last = sys ? ms[ms.length - 2] : ms[ms.length - 1];
          let pics = 0, found = null, pic = false;
          if (last && last.role === 'user' && Array.isArray(last.content)) for (const b of last.content) {
            if (b.type === 'image') pics++;
            if (b.type === 'tool_result' && Array.isArray(b.content)) pics += b.content.filter(x => x.type === 'image').length;
            if (b.type === 'text' && /^\[From ShotRef, not the person\] The whole finished shot, measured/.test(b.text)) found = (b.text.match(/\n- /g) || []).length;
            if (b.type === 'text' && /^\[From ShotRef, not the person\] The finished shot as the person will see it/.test(b.text)) pic = true;
          }
          const id = idp + (++seq), t0 = performance.now();
          /* Anthropic busy: wait as it asks (or 20 s) and send again, up to 3 times, as the chat does; each try is its own request */
          let res;
          for (let k = 0; ; k++) {
            res = await window.shotrefDesktop.ai.send(k ? id + 'r' + k : id, { ...req, model, effort });
            if (!(res && !res.ok && res.code === 'busy') || k >= 3) break;
            reqs.push({ id: k ? id + 'r' + k : id, ms: Math.round(performance.now() - t0), ok: false, code: 'busy', usage: res.usage || null, effort });
            await new Promise(r => setTimeout(r, (dry ? 0.05 : Math.min(120, res.wait || 20)) * 1000));
          }
          const m = res && res.message;
          /* counted only once it reached Anthropic (a request refused on this computer showed the model nothing) */
          if (res && (res.ok || res.usage)) { shown += pics; if (found != null) finalFound = found; if (pic) finalPic = true; if (sys && /Before your answer reaches the person/.test(String(sys.content))) notes++; }
          reqs.push({ id, ms: Math.round(performance.now() - t0), ok: !!(res && res.ok), code: res && res.code || null, stop: m ? m.stop_reason : null, served: (m && m.model) || (res && res.model) || null, usage: (m && m.usage) || (res && res.usage) || null, effort: req.effort || effort });
          if (m && Array.isArray(m.content)) for (const b of m.content) if (b.type === 'tool_use') { tools.push(b.name); uses.set(b.id, b.name); }
          return res;
        };
        /* each tool call timed inside ShotRef (renders included), the final check's picture too */
        const timed = (n, i) => { const t0 = performance.now(), out = A.run(n, i), done = x => { times.push({ name: n, ms: Math.round(performance.now() - t0), pic: !!(x && Array.isArray(x.content) && x.content.some(b => b && b.type === 'image')) }); return x; };
          return out && typeof out.then === 'function' ? out.then(done) : done(out); };
        /* a $6 limit for one answer (the chat's is $2, then the person presses Keep going): a long answer is measured whole, not cut */
        const ag = A.agentWith(send, { ...agentOpts, finalLook: true, run: timed, budget, model, effort }), t0 = performance.now();
        const res = await ag.ask(text, images ? { images } : {});
        const secs = (performance.now() - t0) / 1000;
        const img = await stripOf();
        /* the finished scene's problems: every shot (a coverage request makes three), the scan's whole count (it lists the 20 worst) */
        const shotIssues = [];
        const scanAll = () => { const sc = A.scan(), l = (Array.isArray(sc) ? sc : sc.issues || []).filter(f => f.kind !== 'frame' && f.kind !== 'note').map(f => f.text); return { list: l, n: l.length + Math.max(0, (sc.left || 0) - (sc.leftNotes || 0)) }; };
        const nShots = (S.state.shots || []).length, cur = S.state.shotId;
        if (nShots > 1) { for (let i = 1; i <= nShots; i++) { await A.run('manage_shot', { action: 'switch', shot: String(i) }); const x = scanAll(); shotIssues.push({ shot: i, n: x.n, list: x.list }); } const back = (S.state.shots || []).findIndex(s => s.id === cur); if (back >= 0) await A.run('manage_shot', { action: 'switch', shot: String(back + 1) }); }
        else { const x = scanAll(); shotIssues.push({ shot: 1, n: x.n, list: x.list }); }
        return { ok: res.ok, built: !!res.built, code: res.code || null, text: String(res.text || '').slice(0, 4000), secs, reqs, tools, times, shown, finalPic, finalFound, notes,
          shots: (S.state.shots || []).length || 1, pictures: (S.state.frames || []).length, items: S.state.objects.length, cameraKeys: S.state.camera.keys.length,
          issues: shotIssues.flatMap(x => x.list.map(t => (shotIssues.length > 1 ? 'Shot ' + x.shot + ': ' : '') + t)), problems: shotIssues.reduce((a, x) => a + x.n, 0), img, before };
      }, { text: q.text, effort: EFFORT, model: MODEL, flawed: !!q.flawed, dry: DRY, photo, idp: tag + '-' + q.n + '-', agentOpts: AGENT, budget: BUDGET })]).finally(() => clearTimeout(timer));
      /* the finished shot next to the photo, for the photo matches */
      if (q.photo) { const side = await page.evaluate(async () => { const l = await window.__shotref.ai.run('look_through_camera', { with_photo: 'side' }); const im = l.content && l.content.find(b => b.type === 'image'); return im ? im.source.data : null; }); if (side) fs.writeFileSync(path.join(OUT, q.n + '-' + q.key + '-side.jpg'), Buffer.from(side, 'base64')); }
      if (r.img) fs.writeFileSync(path.join(OUT, q.n + '-' + q.key + '.jpg'), Buffer.from(r.img, 'base64'));
      if (r.before && r.before.img) fs.writeFileSync(path.join(OUT, q.n + '-' + q.key + '-before.jpg'), Buffer.from(r.before.img, 'base64'));
      delete r.img; if (r.before) delete r.before.img;
      /* tokens by kind and dollars, as the chat prices them (the model that answered; a refusal's attempts at the model asked for) */
      const tok = { input: 0, write_5m: 0, write_1h: 0, read: 0, output: 0 }; let cost = 0;
      const addTok = u => { const w = +u.cache_creation_input_tokens || 0, h = Math.min(w, +(u.cache_creation && u.cache_creation.ephemeral_1h_input_tokens) || 0);
        tok.input += +u.input_tokens || 0; tok.write_1h += h; tok.write_5m += w - h; tok.read += +u.cache_read_input_tokens || 0; tok.output += +u.output_tokens || 0; };
      for (const x of r.reqs) {
        const u = x.usage; if (!u) continue;
        addTok(u);
        /* attempts a refusal handed on to another model: priced by aiReplyCost below, so counted in the tokens too */
        const its = Array.isArray(u.iterations) ? u.iterations : [], fb = its.findIndex(i => i && i.type === 'fallback_message');
        if (fb > 0) for (const i of its.slice(0, fb)) if (i && i.type === 'message') addTok(i);
        cost += aiReplyCost(u, MODEL, x.served);
      }
      const looks = Math.min(4, r.tools.filter(n => n === 'look_through_camera').length); /* a fifth look in one answer is answered "not run" (agent.js MAX_LOOKS) */
      const tSum = r.times.reduce((a, x) => a + x.ms, 0), tPic = r.times.filter(x => x.pic).reduce((a, x) => a + x.ms, 0);
      const out = { n: q.n, key: q.key, ok: r.ok, built: r.built, code: r.code, problems: r.problems, issues: r.issues, rounds: r.reqs.length, looks, finalCheck: { sentBack: r.finalFound, picture: r.finalPic }, shown: r.shown,
        tools: r.tools, changes: r.tools.filter(n => !READ_ONLY.has(n)).length, tokens: tok, cost: +cost.toFixed(4), secs: +r.secs.toFixed(1),
        apiSecs: +(r.reqs.reduce((a, x) => a + x.ms, 0) / 1000).toFixed(1), toolSecs: +(tSum / 1000).toFixed(1), pictureSecs: +(tPic / 1000).toFixed(1), toolTimes: r.times,
        requests: r.reqs.map(x => ({ id: x.id, ms: x.ms, effort: x.effort, stop: x.stop, code: x.code, served: x.served !== MODEL ? x.served : undefined })),
        shots: r.shots, pictures: r.pictures, items: r.items, cameraKeys: r.cameraKeys, before: r.before, answer: r.text };
      runs.push(out);
      console.log('  ' + (r.ok ? (r.built ? 'built' : 'answered without building') : 'FAILED ' + r.code) + ': ' + out.rounds + ' rounds, ' + looks + ' looks, ' + out.secs + ' s (API ' + out.apiSecs + ' s, ShotRef ' + out.toolSecs + ' s), out ' + tok.output + ' tokens, $' + out.cost.toFixed(3) + ', ' + out.problems + ' problems left');
      fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(summary(), null, 2)); /* after each request: a stopped run keeps what it measured */
      if (['key', 'credit', 'nokey', 'model'].includes(r.code)) { console.log('Stopped: ' + r.code + ' (the key, the credit or the model): the other requests would fail the same way.'); break; }
    }
    /* the usage log's timing for each request, read once at the end (the main process appends it without waiting): time to the first
       streamed event (first), to the first word of thinking or text (delta, where logged), the tries, the routine level a request ran at when lower (level), and each tool's time (tools) */
    let log = [];
    { await new Promise(res => setTimeout(res, 1500)); try { log = fs.readFileSync(logFile, 'utf8').split('\n').filter(l => l.includes('"' + tag + '-')).map(l => JSON.parse(l)); } catch (e) { console.log('The usage log could not be read: no timing from it.'); } }
    for (const r of runs) {
      for (const x of r.requests) { const l = log.find(y => y.id === x.id); if (l) { x.first = l.first; if (l.delta != null) x.delta = l.delta; if (l.tries) x.tries = l.tries; if (l.level) x.level = l.level; if (l.tools) x.tools = l.tools; } }
      r.first = r.requests.length && r.requests[0].first != null ? r.requests[0].first : null;
      r.delta = r.requests.length && r.requests[0].delta != null ? r.requests[0].delta : null;
    }
    if (runs.length) fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(summary(), null, 2));
    function summary() {
      const sum = k => +runs.reduce((a, r) => a + (typeof k === 'function' ? k(r) : r[k]), 0).toFixed(4);
      return { set: SET_NAME, name: NAME, when: new Date().toISOString(), model: MODEL, effort: EFFORT, agent: AGENT, budget: BUDGET, max: MAX, dry: DRY,
        totals: { requests: runs.length, ok: runs.filter(r => r.ok).length, built: runs.filter(r => r.built).length, problems: sum('problems'), rounds: sum('rounds'), looks: sum('looks'), shown: sum('shown'), cost: sum('cost'), secs: sum('secs'), apiSecs: sum('apiSecs'), toolSecs: sum('toolSecs'), pictureSecs: sum('pictureSecs'), output: sum(r => r.tokens.output) },
        runs };
    }
    if (!runs.length) { console.log('Nothing ran, so no report was written.'); return 1; }
    const s = summary();
    console.log('Total: ' + s.totals.built + '/' + s.totals.requests + ' built, ' + s.totals.problems + ' problems left, ' + s.totals.rounds + ' rounds, ' + s.totals.looks + ' looks, $' + s.totals.cost.toFixed(2) + ', ' + Math.round(s.totals.secs) + ' s. Report: ' + path.relative(ROOT, path.join(OUT, 'report.json')));
    return 0;
  } finally { killTree(app); try { await new Promise(res => setTimeout(res, 800)); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); } catch (e) { /* still locked: the temp folder is cleared later */ } }
}

/* two runs side by side: per request and in total, B against A (lower is better for every column) */
function compare() {
  const [a, b] = arg('compare').split(',');
  const load = n => { try { return JSON.parse(fs.readFileSync(path.join(BENCH, n, 'report.json'), 'utf8')); } catch (e) { console.log('No report for run "' + n + '" in dist/bench/.'); process.exit(2); } };
  const A = load(a), B = load(b);
  const cols = [['problems', 'Problems left', 0], ['rounds', 'Rounds', 0], ['looks', 'Looks', 0], ['shown', 'Pictures shown', 0], ['output', 'Output tokens', 0], ['cost', 'Dollars', 3], ['secs', 'Seconds', 0], ['first', 'First event (s)', 1], ['toolSecs', 'ShotRef (s)', 1]];
  const val = (r, k) => k === 'output' ? r.tokens.output : k === 'first' ? (r.first != null ? r.first / 1000 : null) : r[k];
  const f = (v, d) => v == null ? '-' : (+v).toFixed(d);
  const tagOf = R => R.dry ? ' **(dry run: no requests, numbers mean nothing)**' : '';
  const L = ['# ' + a + ' against ' + b, '', 'Set ' + A.set + (A.set !== B.set ? ' / ' + B.set + ' (different sets: compare with care)' : '') + '. A: ' + a + tagOf(A) + ' (' + A.model + ', ' + A.effort + (Object.keys(A.agent || {}).length ? ', ' + JSON.stringify(A.agent) : '') + '). B: ' + b + tagOf(B) + ' (' + B.model + ', ' + B.effort + (Object.keys(B.agent || {}).length ? ', ' + JSON.stringify(B.agent) : '') + ').', '', 'Each cell is A → B.', ''];
  L.push('| # | Request | ' + cols.map(c => c[1]).join(' | ') + ' |', '|' + '---|'.repeat(cols.length + 2));
  const ns = [...new Set(A.runs.map(r => r.n).concat(B.runs.map(r => r.n)))].sort((x, y) => x - y);
  for (const n of ns) {
    const ra = A.runs.find(r => r.n === n), rb = B.runs.find(r => r.n === n), key = (ra || rb).key;
    L.push('| ' + n + ' | ' + key + (ra && !ra.ok ? ' (A failed: ' + ra.code + ')' : '') + (rb && !rb.ok ? ' (B failed: ' + rb.code + ')' : '') + ' | ' + cols.map(([k, , d]) => f(ra && val(ra, k), d) + ' → ' + f(rb && val(rb, k), d)).join(' | ') + ' |');
  }
  /* totals over the requests both runs have, so a run that stopped early is not counted as cheaper */
  /* only requests both runs answered: a request that failed early is cheap and leaves the seed scene's few problems, which would flatter it */
  const both = ns.filter(n => A.runs.some(r => r.n === n && r.ok) && B.runs.some(r => r.n === n && r.ok));
  const tot = (R, k) => both.reduce((s, n) => s + (val(R.runs.find(r => r.n === n), k) || 0), 0); /* a missing time counts 0 in both columns' totals only where it is missing */
  L.push('| | **Total (' + both.length + ' answered in both)** | ' + cols.map(([k, , d]) => { const x = tot(A, k), y = tot(B, k); return f(x, d) + ' → ' + f(y, d) + (x ? ' (' + (y >= x ? '+' : '') + Math.round((y - x) / x * 100) + '%)' : ''); }).join(' | ') + ' |');
  L.push('', 'Problems left: what ShotRef\'s scan (check_shot) still finds in the finished shot. Rounds: requests to Anthropic. Looks: pictures the model asked for (the final check\'s picture is in Pictures shown). First event: how long the first request waited for Anthropic\'s first streamed event. ShotRef (s): time spent running tools, renders included. A run started within an hour of another reads the instructions and tools from the cache, so its first request is a little cheaper: run the two being compared the same way.');
  const out = L.join('\n') + '\n', file = path.join(BENCH, 'compare-' + a + '-vs-' + b + '.md');
  fs.writeFileSync(file, out); console.log(out); console.log('Written: ' + path.relative(ROOT, file));
}

if (arg('compare')) compare();
else run().then(code => process.exit(code || 0), e => { console.error(e); process.exit(1); });
