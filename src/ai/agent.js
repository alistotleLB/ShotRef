/* The AI assistant's conversation loop (Messages API, manual tool loop). Import-free: the caller hands in the pieces.
 * Design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 *
 *   const agent = createAgent({ engine, send, system, tools, sceneText })
 *   await agent.ask(text, { onText, onTool }) -> { ok, text, built, error?, code? }
 *     onText(delta)            streamed words of the answer
 *     onTool(name, result)     after each building action ({ ok, text })
 *   check() -> [problem text]  optional: the finished shot measured (no request); problems send the model back once per answer
 *   agent.stop()               stops: a reply still on its way runs no tools (the work so far is kept as one undo step)
 *   agent.reset()              a new conversation (a reply still on its way to the old one is dropped)
 *   agent.lastStep             the history position of the last answer's undo step (compare with the current one before an "Undo this")
 *
 * send(request, onText) is platform.ai.send: { system, messages, tools } -> { ok, message: { content, stop_reason, stop_details } }.
 * Assistant content goes back exactly as it came (thinking blocks included); every tool_use gets its tool_result in one user message.
 */
const MAX_ROUNDS = 30; /* tool rounds in one answer before it stops and says so */
const STEP_SLOW = 15 * 1000, STEP_LIMIT = 90 * 1000; /* a step that waits (a look renders) says so after 15 s and is given up after 90 s */
const MAX_MESSAGES = 380; /* under the main process's own trim (400), which this chat then never reaches */
const MAX_LOOKS = 4; /* looks through the camera in one answer (the prompt asks for the same) */
const MAX_PICTURES = 40, MAX_PICTURE_BYTES = 12 * 1024 * 1024; /* pictures kept in one chat, and their base64 size (the main process refuses requests over 24 MB); past either a look answers in words only */
const pictures = msgs => { let n = 0, bytes = 0; const add = b => { if (b && b.type === 'image') { n++; bytes += (b.source && typeof b.source.data === 'string' ? b.source.data.length : 0); } };
  for (const m of msgs) for (const b of Array.isArray(m.content) ? m.content : []) { add(b); if (b && b.type === 'tool_result' && Array.isArray(b.content)) b.content.forEach(add); }
  return { n, bytes }; };

export function createAgent({ engine, send, system: sys, tools, sceneText, model = () => undefined, check = null, stepSlow = STEP_SLOW, stepLimit = STEP_LIMIT }) {
  let messages = [], stopping = false, busy = false, lastStep = null, gen = 0, convModel = null; /* a conversation keeps its model */
  let system = null; /* fixed for the app's life (worked out on the first ask): an unchanged prefix is what the cache and the model's earlier thinking need */
  let seen = null; /* the scene as the model knows it in this conversation (whole or pieced from changes): later messages carry only what changed */
  let whole = null; /* the last scene text it got whole; a look_at_scene answers in one line only while nothing changed since */
  const SCENE_MAX = 60000;
  /* the scene for a new message: whole the first time, then the lines that changed (or a word that nothing did) */
  const sceneFor = cur => {
    const all = () => { whole = cur; return 'Current scene:\n' + cur; };
    if (seen == null) return all();
    if (cur === seen) return 'Scene: unchanged since you last saw it.';
    /* lines counted, so a repeated line removed or added shows; only the order changing sends it whole */
    const count = t => { const m = new Map(); for (const l of t.split('\n')) m.set(l, (m.get(l) || 0) + 1); return m; };
    const was = count(seen), now = count(cur), gone = [], added = [];
    for (const [l, k] of was) for (let i = now.get(l) || 0; i < k; i++) gone.push(l);
    for (const [l, k] of now) for (let i = was.get(l) || 0; i < k; i++) added.push(l);
    if (!gone.length && !added.length) return all(); /* only the order changed: the whole text says it plainly */
    const d = 'Scene changes since you last saw it (by the person or by you). Lines now gone:\n' + (gone.join('\n') || '(none)') + '\nLines now:\n' + (added.join('\n') || '(none)');
    return d.length < cur.length * 0.6 ? d : all();
  };
  /* a look_at_scene answer: one line when the model already has exactly this text whole, else the text as sent (cut to SCENE_MAX) */
  const sceneResult = text => { if (text === whole && seen === whole) return 'Unchanged since the scene text you last saw.'; const sent = text.slice(0, SCENE_MAX); seen = whole = sent; return sent; };

  const textOf = content => (Array.isArray(content) ? content : []).filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('').trim();
  /* tool calls that won't run still get an answer each, right after them (the API needs every tool_use answered) */
  const notRun = (uses, why) => ({ role: 'user', content: uses.map(u => ({ type: 'tool_result', tool_use_id: u.id, content: 'Not run: ' + why, is_error: true })) });

  async function ask(userText, { onText, onTool, onStatus, images } = {}) {
    if (busy) return { ok: false, code: 'busy', error: 'The assistant is still working on the last message.' };
    busy = true; stopping = false;
    if (!messages.length) convModel = model() || null; /* an empty chat takes the model chosen now */
    const status = (st, name) => { if (onStatus && live()) try { onStatus(st, name || null); } catch (e) { console.error(e); } };
    const g = gen, msgs = messages; /* this conversation; reset() starts another and this answer then leaves it alone */
    const live = () => g === gen;
    let built = false, said = '', start = msgs.length, looks = 0, afterTools = null, checked = false, kept = null, base = null; /* base: the problems the shot had before this answer changed anything */ /* kept: the finished answer the final check sent back, in case the follow-up fails */
    const steps = []; /* the undo steps this answer made (one per round that changed something), squashed into one at the end */
    const before = engine.step();
    /* the follow-up after the final check failed or was stopped: the finished answer stands, and the history goes back to it (the
       follow-up's own edits stay in the scene, and the next message shows them as changes) */
    /* only when nothing of the follow-up was answered (its note is the last message): the finished answer stands and the note goes. Once
       the follow-up has run anything, a stop or failure is reported as it is, with the history of what ran */
    const out = r => { if (!kept || !live() || msgs.length !== kept.len + 1) return r; msgs.length = kept.len; afterTools = kept.scene; return { ok: true, text: unfixed(), built }; };
    /* the finished answer, with what the final check found and nothing fixed: never a clean bill the shot didn't earn */
    const unfixed = () => (kept.text ? kept.text + '\n\n' : '') + '**Still to fix** (found by ShotRef\'s final check):\n' + kept.found.map(x => '- ' + x).join('\n');
    const commit = () => { const b = engine.step(); if (engine.finish()) { built = true; const s = engine.step(); if (s !== b) steps.push(s); } };
    /* nothing answered yet: take the message back, so trying again doesn't send it twice */
    let seenBefore0, wholeBefore0; /* set below: what the model had seen before this message, put back if the message is taken back */
    const unsend = () => { if (live() && msgs.length === start + 1) { msgs.length = start; seen = seenBefore0; whole = wholeBefore0; } };
    try {
      if (system == null) system = typeof sys === 'function' ? sys() : sys;
      const cur = sceneText(); seenBefore0 = seen; wholeBefore0 = whole;
      const first = [{ type: 'text', text: sceneFor(cur) }];
      seen = cur;
      for (const im of images || []) first.push(im);
      first.push({ type: 'text', text: String(userText || '').slice(0, 20000) });
      msgs.push({ role: 'user', content: first });
      for (let round = 0; round < MAX_ROUNDS; round++) {
        if (stopping || !live()) { unsend(); return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }); }
        if (round) commit(); /* between rounds: a hand edit made while the next request is out gets a step of its own */
        if (msgs.length > MAX_MESSAGES) { unsend(); return out({ ok: false, code: 'long', error: 'This chat is too long now. Start a new chat to carry on.', text: said, built }); } /* never trimmed: that would drop the only whole scene and the earlier thinking */
        status(round ? 'thinking' : 'sending');
        const res = await send({ system, messages: msgs, tools, ...(convModel ? { model: convModel } : {}) }, d => { if (!live()) return; said += d; if (onText) onText(d); }, ev => { if (ev && ev.status) status(ev.status, ev.name); });
        if (!live()) return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }); /* a new chat began meanwhile */
        if (!res || !res.ok) { unsend(); return out({ ok: false, code: res && res.code || 'other', error: res && res.error || 'No answer.', text: said, built }); }
        const m = res.message, content = Array.isArray(m.content) ? m.content : [];
        const uses = content.filter(b => b && b.type === 'tool_use');
        msgs.push({ role: 'assistant', content });
        if (stopping) { /* Stop was pressed while this reply was on its way: its tools don't run */
          if (uses.length) msgs.push(notRun(uses, 'the user pressed Stop.'));
          return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
        }
        if (m.stop_reason === 'refusal') {
          if (uses.length) msgs.push(notRun(uses, 'the answer was refused.'));
          return out({ ok: false, code: 'refusal', error: 'The assistant can\'t help with that request.', text: said, built });
        }
        if (m.stop_reason === 'model_context_window_exceeded') {
          if (uses.length) msgs.push(notRun(uses, 'the conversation is too long.'));
          return out({ ok: false, code: 'long', error: 'This chat is too long now. Start a new chat to carry on.', text: said, built });
        }
        if (m.stop_reason === 'max_tokens') {
          /* a cut-off answer: its tool calls may be incomplete, so none run; they are answered as not run */
          if (!uses.length) return { ok: true, text: (textOf(content) || said.trim()) + ' (The answer was cut off.)', built, cut: true }; /* the history ends on the assistant: the next message is the user's */
          msgs.push(notRun(uses, 'the answer was cut off. Try again with fewer items per call.'));
          said += '\n';
          continue;
        }
        if (m.stop_reason !== 'tool_use' || !uses.length) {
          if (uses.length) msgs.push(notRun(uses, 'the answer had ended.'));
          /* once per answer that built: the whole shot measured as it now stands (no pictures, no request), so the answer never calls a
             shot clean that is not. Problems send the model back once to fix them; its next words replace this answer */
          /* only problems this answer brought in: what the shot already had before it (a pose or tilt the person chose) is not sent back */
          const found = built && check && !checked && !uses.length && round < MAX_ROUNDS - 1 && msgs.length < MAX_MESSAGES - 1 ? (() => { checked = true; try { const had = new Map(); for (const x of base || []) had.set(x, (had.get(x) || 0) + 1); /* counted: a second finding worded like an old one is new */
            return (check() || []).filter(x => { const k = had.get(x) || 0; if (k) { had.set(x, k - 1); return false; } return true; }).slice(0, 12); } catch (e) { console.error('ShotRef AI: final check failed', e); return []; } })() : [];
          if (found.length && live() && !stopping) {
            kept = { len: msgs.length, text: textOf(content) || said.trim(), scene: afterTools, found, n: steps.length }; /* n: this answer's own undo steps so far (a hand edit or Undo meanwhile is not the answer's) */
            msgs.push({ role: 'user', content: [{ type: 'text', text: '(ShotRef, not the person: before your answer reaches them, the whole shot was measured as it now stands and has these problems:\n' + found.map(x => '- ' + x).join('\n') + '\nFix each one that is not intended (look again if it helps). Then write your whole answer to the person again: it replaces the one above. Name any problem you leave in on purpose, and why.)' }] });
            status('checking'); said = ''; /* the next words replace the answer, so the first draft is not their fallback */
            continue;
          }
          /* an empty last reply after the check: say what changed since, or that nothing did */
          const quiet = kept && !(textOf(content) || said.trim()) ? (steps.length !== kept.n ? 'I changed the shot after the final check (the list above shows what).' : unfixed()) : '';
          return { ok: true, text: textOf(content) || said.trim() || quiet, built };
        }
        /* before the first call that could change the shot: what the check would find already (once per answer, and only when it will be checked) */
        if (check && base == null && !checked && uses.some(u => u.name !== 'look_through_camera' && u.name !== 'look_at_scene' && u.name !== 'suggest_angles')) { try { base = check() || []; } catch (e) { base = []; } }
        const results = [];
        for (const u of uses) {
          status('running', u.name);
          const look = u.name === 'look_through_camera';
          if (look && ++looks > MAX_LOOKS) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Not run: you have looked ' + MAX_LOOKS + ' times in this answer. Finish with what you have, and say what still looks off.', is_error: true }); continue; }
          const run = engine.run(u.name, u.input); /* most calls answer at once; a look through the camera renders a picture first */
          let r = run;
          if (run && typeof run.then === 'function') {
            let slow = null, cut = null;
            r = await Promise.race([run, new Promise(res => { slow = setTimeout(() => status('step-slow', u.name), stepSlow); cut = setTimeout(() => res({ ok: false, text: 'That step took too long (over ' + Math.round(stepLimit / 1000) + ' s) and was given up. Carry on without it.', say: 'A step took too long', why: 'It ran for over ' + Math.round(stepLimit / 1000) + ' s, so it was skipped.', changed: false }), stepLimit); })]);
            clearTimeout(slow); clearTimeout(cut);
            if (r && r.ok === false && /took too long/.test(r.text) && engine.cancelSlow) engine.cancelSlow(); /* the given-up step renders nothing later */
          }
          if (!live()) return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
          if (stopping) { /* Stop (or another project) came while this call ran: it is answered, the rest are answered as not run */
            results.push({ type: 'tool_result', tool_use_id: u.id, content: u.name === 'look_at_scene' && r.ok ? sceneResult(String(r.text)) : String(r.text).slice(0, 60000), ...(r.ok ? {} : { is_error: true }) });
            msgs.push({ role: 'user', content: results.concat(notRun(uses.slice(uses.indexOf(u) + 1), 'the user pressed Stop.').content) });
            if (r.changed) built = true;
            return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
          }
          if (r.changed) built = true;
          if (onTool) try { onTool(u.name, r); } catch (e) { console.error(e); }
          /* content: plain text, or text and a picture (look_through_camera) */
          let content = Array.isArray(r.content) && r.content.length ? r.content : String(r.text).slice(0, 60000);
          if (u.name === 'look_at_scene' && r.ok) content = sceneResult(String(r.text)); /* no second copy of the same long text */
          const had = pictures(msgs.concat([{ content: results }, { content }]));
          if (Array.isArray(content) && (had.n > MAX_PICTURES || had.bytes > MAX_PICTURE_BYTES)) content = content.filter(b => b.type !== 'image').concat([{ type: 'text', text: '(No picture: this chat holds too many pictures. The numbers above still hold; a new chat shows pictures again.)' }]);
          results.push({ type: 'tool_result', tool_use_id: u.id, content, ...(r.ok ? {} : { is_error: true }) });
        }
        msgs.push({ role: 'user', content: results });
        if (results.length) afterTools = sceneText(); /* the scene as its own calls left it (a hand edit after this is news for the next message) */
        said += '\n';
      }
      return out({ ok: false, code: 'rounds', error: 'The assistant took too many steps and stopped. What it built so far is kept.', text: said, built });
    } finally {
      try {
        commit();
        /* what the model now believes is the scene after its own edits: the next message says what differs from that (an undo shows), and a look gives it whole */
        if (built && live() && afterTools != null) { seen = afterTools; whole = null; }
        /* "Undo this" only when the answer's steps are one step again and it is the newest (a change back to how things were makes none) */
        lastStep = steps.length && engine.squash(steps) ? engine.step() : null;
        if (lastStep === before) lastStep = null;
      } catch (e) { console.error('ShotRef AI: could not finish the answer', e); lastStep = null; }
      finally { busy = false; }
    }
  }

  return {
    ask,
    stop() { stopping = true; },
    reset() { gen++; messages = []; lastStep = null; convModel = null; seen = null; whole = null; },
    /* the model this conversation uses (null until its first message) */
    get model() { return convModel; },
    get busy() { return busy; },
    get messages() { return messages; },
    /* the undo step (a lasting history id) the last answer made: "Undo this" acts only while it is still the newest */
    get lastStep() { return lastStep; },
  };
}
