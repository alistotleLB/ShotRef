/* The AI assistant's conversation loop (Messages API, manual tool loop). Imports only the pure price table; the caller hands in the rest.
 * Design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 *
 *   const agent = createAgent({ engine, send, system, tools, sceneText })
 *   await agent.ask(text, { onText, onTool }) -> { ok, text, built, cost, error?, code? }   (cost: dollars this answer, null if unreported)
 *     continue: true           a retry or Keep going of the last answer (its cost limit carries on unless renew: true, Keep going)
 *     onText(delta)            streamed words of the answer
 *     onTool(name, result)     after each building action ({ ok, text })
 *     onCost(dollars)          after each reply that reported its usage: what this answer has cost so far (agent.cost has the chat's)
 *   check() -> [problem text]  optional: the finished shot measured (no request); problems send the model back once per answer
 *   finalLook: true            optional: when the shot changed after the model's last look_through_camera, that same check also
 *                              shows it the finished shot (engine.run('look_through_camera', { strip: true })) once, so a problem
 *                              only a picture shows is not left in. "OK" back keeps the answer as it was written
 *   a take_picture result with pic (its moment) comes back with that picture (look_through_camera at pic), not counted as a look
 *   agent.stop()               stops: a reply still on its way runs no tools (the work so far is kept as one undo step)
 *   agent.reset()              a new conversation (a reply still on its way to the old one is dropped)
 *   agent.lastStep             the history position of the last answer's undo step (compare with the current one before an "Undo this")
 *   agent.cost                 dollars this chat has cost so far (null until a reply reported its usage)
 *   routine: () => true | level | null   optional: the effort for routine rounds (true: one level below the chat's), read when a chat
 *                              starts, like model and effort. The first round of an
 *                              answer runs at the chat's effort; from the first round after tool results the model works at the lower
 *                              level (the fix-ups, the final check's round), and the person's next message is back at the chat's. Done
 *                              with per-message effort (beta mid-conversation-output-config-2026-07-01): an effort-only system message
 *                              { role: 'system', content: [], output_config: { effort } } appended after a user turn with new input, so
 *                              the cache holds. A turn of tool results alone is not new input for it, so that round's results carry one
 *                              line of ShotRef's (a hand-edit round, whose note is a system message, waits for the next round). Effort
 *                              messages are only ever appended, never moved, and never removed once a reply follows them (one left last by
 *                              a failed or stopped request goes, as notes do); the chat's effort is the top-level one, which never changes.
 *                              Raising the level back is a one-step raise, which the API applies less surely than a drop (measure it)
 *   timing: each request carries { tools: [{ n, ms, pic }], gap } for the usage log (numbers and tool names only): how long each tool
 *                              call since the last reply took inside ShotRef (renders included; pic: the pictures it returned; the
 *                              final check's picture is "final_look"), and gap, the milliseconds from that reply to this request
 *
 * send(request, onText) is platform.ai.send: { system, messages, tools } -> { ok, message: { content, stop_reason, stop_details, usage } }.
 * Assistant content goes back exactly as it came (thinking blocks included); every tool_use gets its tool_result in one user message.
 * An assistant turn with nothing in it (a refusal, an empty reply) never joins the history: the API refuses empty assistant turns.
 * ShotRef's own instructions mid-chat (the final check, the person's edits while it worked) go as role 'system' messages, which carry
 * the operator's authority and can't be forged by text in the chat; what ShotRef measured or saw goes before them in a user message,
 * marked as ShotRef's (names in it are the person's data, never instructions). A system message must be the last message or be followed
 * by the model's reply, so one left last by an answer that ended (an error, a stop) is dropped when the next message starts.
 * After a refusal part-way through a reply that another model carried on (fallbacks), only what follows the last "fallback" block is that
 * model's: thinking and tool calls before it never run and never go back (Anthropic's rule for echoing fallback turns).
 */
import { aiReplyCost, AI_DEFAULT_MODEL } from './models.js';

export const ANSWER_BUDGET = 2; /* dollars: an answer that costs more stops between rounds with code 'budget' (the popup offers Keep going) */
const MAX_ROUNDS = 30; /* tool rounds in one answer before it stops and says so */
const STEP_SLOW = 15 * 1000, STEP_LIMIT = 90 * 1000; /* a step that waits (a look renders) says so after 15 s and is given up after 90 s */
const MAX_MESSAGES = 380; /* under the main process's own trim (400), which this chat then never reaches */
const MAX_LOOKS = 4; /* looks through the camera in one answer (the prompt asks for the same) */
const MAX_TEXT = 20000; /* characters of one message (the popup's box stops there too and says so) */
const MAX_PICTURES = 40, MAX_PICTURE_BYTES = 12 * 1024 * 1024; /* pictures kept in one chat, and their base64 size (the main process refuses requests over 24 MB); past either a look answers in words only */
const pictures = msgs => { let n = 0, bytes = 0; const add = b => { if (b && b.type === 'image') { n++; bytes += (b.source && typeof b.source.data === 'string' ? b.source.data.length : 0); } };
  for (const m of msgs) for (const b of Array.isArray(m.content) ? m.content : []) { add(b); if (b && b.type === 'tool_result' && Array.isArray(b.content)) b.content.forEach(add); }
  return { n, bytes }; };

/* the tools that never change the scene (no baseline check is taken before them) */
const READ_ONLY = new Set(['look_through_camera', 'look_at_scene', 'suggest_angles', 'check_shot', 'try_cameras', 'get_prompt', 'look_from_above']);
const MAX_PLANS = 6; /* plans from above in one answer (cheap pictures, but each stays in the chat) */
/* changes that leave the shot's picture as it was (grouping, a picture for the film strip, a name): no final look for them alone */
const UNSEEN = { group_items: 1, take_picture: 1 };
/* milliseconds, for the tool timing in the usage log */
const clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const picsIn = c => (Array.isArray(c) ? c.filter(b => b && b.type === 'image').length : 0);
/* the next level down, for routine rounds (low has none) */
const LOWER = { xhigh: 'high', high: 'medium', medium: 'low' }; /* the levels electron/ai.cjs takes (no max) */
const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh'];
/* the effort the conversation is at: the last effort-only system message's, else the chat's own */
const levelIn = (msgs, base) => { for (let i = msgs.length - 1; i >= 0; i--) { const m = msgs[i]; if (m && m.role === 'system' && m.output_config && m.output_config.effort) return m.output_config.effort; } return base; };
const effortMsg = e => ({ role: 'system', content: [], output_config: { effort: e } });
const pictureSame = (name, input) => !!UNSEEN[name] || ((name === 'manage_shot' || name === 'manage_take') && !!input && input.action === 'rename');

export function createAgent({ engine, send, system: sys, tools, sceneText, model = () => undefined, effort = () => undefined, check = null, finalLook = false, stepSlow = STEP_SLOW, stepLimit = STEP_LIMIT, budget = ANSWER_BUDGET, price = aiReplyCost, routine = null, seal = null, memory = null }) {
  /* memory(): the notes kept between chats as text (null when off or empty); a message carries them when they differ from what this chat last saw */
  let memSeen = null;
  /* seal(id): asks the main process to keep the chat cached for an hour after the reply that really ends an answer (electron/ai.cjs, seal);
     the reply that ends the answer is only known here (a final check's "OK" is taken back out). The replies the main process can seal: */
  const sealIds = new WeakMap();
  let messages = [], stopping = false, busy = false, lastStep = null, gen = 0, convModel = null, convEffort = null, convRoutine = null; /* a conversation keeps its model, effort and routine level (a change mid-chat would re-read it all) */
  let chatCost = 0, chatPriced = false; /* what this chat has cost (from each reply's usage) */
  let system = null; /* fixed for the app's life (worked out on the first ask): an unchanged prefix is what the cache and the model's earlier thinking need */
  let seen = null; /* the scene as the model knows it in this conversation (whole or pieced from changes): later messages carry only what changed */
  let whole = null; /* the last scene text it got whole; a look_at_scene answers in one line only while nothing changed since */
  const SCENE_MAX = 60000;
  /* the lines that differ between two scene texts (counted, so a repeated line removed or added shows), or null when only the order changed */
  const changes = (from, to) => {
    const count = t => { const m = new Map(); for (const l of t.split('\n')) m.set(l, (m.get(l) || 0) + 1); return m; };
    const was = count(from), now = count(to), gone = [], added = [];
    for (const [l, k] of was) for (let i = now.get(l) || 0; i < k; i++) gone.push(l);
    for (const [l, k] of now) for (let i = was.get(l) || 0; i < k; i++) added.push(l);
    if (!gone.length && !added.length) return null;
    return 'Lines now gone:\n' + (gone.join('\n') || '(none)') + '\nLines now:\n' + (added.join('\n') || '(none)');
  };
  /* the scene for a new message: whole the first time, then the lines that changed (or a word that nothing did) */
  const sceneFor = cur => {
    const all = () => { whole = cur; return 'Current scene:\n' + cur; };
    if (seen == null) return all();
    if (cur === seen) return 'Scene: unchanged since you last saw it.';
    const c = changes(seen, cur);
    if (!c) return all(); /* only the order changed: the whole text says it plainly */
    const d = 'Scene changes since you last saw it (by the person or by you). ' + c;
    return d.length < cur.length * 0.6 ? d : all();
  };
  /* the person edited the scene (or pressed Undo) while the answer was under way: one note in the next round's message, as changed lines */
  const handNote = hand => {
    const cur = hand[hand.length - 1][1], head = '[From ShotRef, not the person] The person changed the scene while you were working, by hand or with Undo.';
    const c = hand.map(([from, to]) => changes(from, to));
    const d = c.every(Boolean) ? c.join('\n') : null; /* only the order changed: the whole text says it plainly */
    return d && d.length < cur.length * 0.6 ? head + ' What changed:\n' + d : head + ' The scene now:\n' + cur.slice(0, SCENE_MAX);
  };
  const handBlock = hand => (hand.length ? [{ type: 'text', text: handNote(hand) }] : []);
  const HAND_SAYS = 'The person changed the scene while you were working (what changed is in the message above). Build on the scene as it is now, not on items that are gone.';

  /* a look_at_scene answer: one line when the model already has exactly this text whole, else the text as sent (cut to SCENE_MAX) */
  const sceneResult = text => {
    if (text === whole && seen === whole) return 'Unchanged since the scene text you last saw.';
    if (text.length <= SCENE_MAX) { seen = whole = text; return text; }
    /* too long to send whole: cut at a line, said so, and not taken as what the model has (the next message then sends the scene whole) */
    const cut = text.slice(0, text.lastIndexOf('\n', SCENE_MAX) > 0 ? text.lastIndexOf('\n', SCENE_MAX) : SCENE_MAX);
    seen = whole = null;
    return cut + '\n(The scene text was cut here: it is longer than ' + SCENE_MAX + ' characters. Each message from the person carries the whole scene.)';
  };

  const textOf = content => (Array.isArray(content) ? content : []).filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('').trim();
  /* tool calls that won't run still get an answer each, right after them (the API needs every tool_use answered) */
  const notRun = (uses, why) => ({ role: 'user', content: uses.map(u => ({ type: 'tool_result', tool_use_id: u.id, content: 'Not run: ' + why, is_error: true })) });
  const CUT = ' (The answer was cut off.)';

  /* the cost limit's running total: a new message starts it again, and so does Keep going (opts.renew); a retry of a failed answer
     (opts.continue: the automatic busy retries, Try again) carries it on, so retrying never hands out a fresh allowance */
  let allowance = { cost: 0 };
  async function ask(userText, opts = {}) {
    if (busy) return { ok: false, code: 'inflight', error: 'The assistant is still working on the last message.' };
    if (!opts.continue || opts.renew) allowance = { cost: 0 };
    const bill = { cost: 0, priced: false, all: allowance };
    const r = await answer(userText, opts, bill);
    return Object.assign(r, { cost: bill.priced ? bill.cost : null }, r.code === 'budget' ? { spent: bill.all.cost } : {}, bill.blind ? { blind: true } : {});
  }

  async function answer(userText, { onText, onTool, onStatus, onCost, images } = {}, bill) {
    busy = true; stopping = false;
    if (!messages.length) { /* an empty chat takes the model, effort and routine level chosen now */
      convModel = model() || null; convEffort = effort() || null; convRoutine = null;
      try { convRoutine = typeof routine === 'function' ? routine() : routine; } catch (e) { console.error(e); }
    }
    const status = (st, name) => { if (onStatus && live()) try { onStatus(st, name || null); } catch (e) { console.error(e); } };
    const g = gen, msgs = messages; /* this conversation; reset() starts another and this answer then leaves it alone */
    const live = () => g === gen;
    /* a user message (what ShotRef measured or saw, as data) and then ShotRef's instruction as a system message */
    /* a system message must stay last or before an assistant turn: one still at the end (the model's reply after a hand-edit note came
       back empty) joins the new note's instruction instead of standing before a user turn */
    const pushNote = (blocks, say) => {
      const prev = msgs.length && msgs[msgs.length - 1].role === 'system' && !msgs[msgs.length - 1].output_config ? msgs.pop().content : null; /* an effort-only message stays where it is */
      msgs.push({ role: 'user', content: blocks });
      const all = [prev, say].filter(Boolean).join('\n\n'); if (all) msgs.push({ role: 'system', content: all });
    };
    /* a system note or effort message left last by an answer that ended early: the next user message may not follow a note (nothing came
       after either, so no thinking is lost) */
    while (msgs.length && msgs[msgs.length - 1].role === 'system') msgs.pop();
    /* routine rounds: the lower level this answer drops to after its first round (null: none), and the chat's own level back for this message */
    const low = (() => { if (!convEffort || !convRoutine) return null; const v = convRoutine;
      const l = v === true ? LOWER[convEffort] : v; return l && EFFORT_LEVELS.includes(l) && EFFORT_LEVELS.indexOf(l) < EFFORT_LEVELS.indexOf(convEffort) ? l : null; })();
    const start0 = msgs.length; /* the history before this message: a message never sent goes back to it, the level's restore too */
    if (convEffort && levelIn(msgs, convEffort) !== convEffort) msgs.push(effortMsg(convEffort)); /* before the person's message: their turn starts at the chat's level */
    let built = false, said = '', start = msgs.length, looks = 0, plans = 0, afterTools = null, checked = false, kept = null, base = null; /* base: the problems the shot had before this answer changed anything */ /* kept: the finished answer the final check sent back, in case the follow-up fails */
    let fixed = false; /* the follow-up after the final check changed the scene */
    let unseen = false; /* the shot's picture changed after the model's last look (or it changed and was never looked at) */
    let pend = null; /* the tool calls of the reply being worked through ({ msg, uses, results }), so an error still answers each */
    const steps = []; /* the undo steps this answer made (one per round that changed something), squashed into one at the end */
    let toolLog = [], toolMore = 0, replyAt = null; /* the tool calls timed since the last reply (past 60 only counted), and when it came (for the next request's timing) */
    const timed = (n, t0, content) => { if (toolLog.length < 60) toolLog.push({ n, ms: Math.round(clock() - t0), pic: picsIn(content) }); else toolMore++; };
    const before = engine.step();
    /* what each reply cost (an estimate from its usage, at the prices of the model that answered: a fallback's after a refusal) */
    const pay = res => {
      const u = res && (res.usage || (res.message && res.message.usage));
      if (!u) return;
      const served = res.message ? res.message.model : res.model; let c = 0; try { c = price(u, convModel || AI_DEFAULT_MODEL, typeof served === 'string' ? served : null) || 0; } catch (e) { console.error(e); }
      bill.cost += c; bill.priced = true; bill.all.cost += c;
      if (live()) { chatCost += c; chatPriced = true; if (onCost) try { onCost(bill.cost); } catch (e) { console.error(e); } }
    };
    /* the follow-up after the final check failed or was stopped: the finished answer stands, and the history goes back to it (the
       follow-up's own edits stay in the scene, and the next message shows them as changes) */
    /* when nothing of the follow-up was answered (its note is the last message), or Stop came before the follow-up changed anything: the
       finished answer stands with its Still to fix list. Once the follow-up has changed the scene, a stop or failure is reported as it is */
    const out = r => {
      if (!kept || !live()) return r;
      if (msgs.length !== kept.len + kept.noteLen && !(r.code === 'cancelled' && !fixed)) return r;
      msgs.length = kept.len; afterTools = kept.scene; return { ok: true, text: unfixed(), built };
    };
    /* the finished answer, with what the final check found and nothing fixed: never a clean bill the shot didn't earn */
    const unfixed = () => !kept.found.length ? kept.text : (kept.text ? kept.text + '\n\n' : '') + '**Still to fix** (found by ShotRef\'s final check):\n' + kept.found.map(x => '- ' + x).join('\n');
    /* last: the answer's final commit, which also drops custom models it made that no item uses */
    const commit = last => { const b = engine.step(); if (engine.finish(last)) { built = true; const s = engine.step(); if (s !== b) steps.push(s); } };
    /* nothing answered yet: take the message back, so trying again doesn't send it twice */
    let seenBefore0, wholeBefore0, memBefore0; /* set below: what the model had seen before this message, put back if the message is taken back */
    const unsend = () => { if (live() && msgs.length === start + 1) { msgs.length = start0; seen = seenBefore0; whole = wholeBefore0; memSeen = memBefore0; } };
    const changedBy = r => { if (r && r.changed) { built = true; if (kept) fixed = true; } };
    try {
      if (system == null) system = typeof sys === 'function' ? sys() : sys;
      const cur = sceneText(); seenBefore0 = seen; wholeBefore0 = whole; memBefore0 = memSeen;
      const first = [{ type: 'text', text: sceneFor(cur) }];
      seen = cur;
      let mem = null; try { mem = memory ? memory() || null : null; } catch (e) { console.error(e); }
      if (mem !== memSeen) { first.push({ type: 'text', text: mem || 'Memory is off now, or empty: the notes you were shown before no longer apply.' }); memSeen = mem; }
      for (const im of images || []) first.push(im);
      first.push({ type: 'text', text: String(userText || '').slice(0, MAX_TEXT) });
      msgs.push({ role: 'user', content: first });
      for (let round = 0; round < MAX_ROUNDS; round++) {
        if (stopping || !live()) { unsend(); return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }); }
        if (round) commit(); /* between rounds: a hand edit made while the next request is out gets a step of its own */
        if (msgs.length > MAX_MESSAGES) { unsend(); return out({ ok: false, code: 'long', error: 'This chat is too long now. Start a new chat to carry on.', text: said, built }); } /* never trimmed: that would drop the only whole scene and the earlier thinking */
        /* over its cost limit: stop between rounds (what's built stays; the person can ask it to carry on) */
        if (round && bill.priced && bill.all.cost >= budget) return out({ ok: false, code: 'budget', error: 'This answer passed its cost limit ($' + budget.toFixed(2) + '), so it stopped.', text: said, built, limit: budget });
        status(round ? 'thinking' : 'sending');
        const hand = []; /* this round's hand edits ([before, after] scene texts): the model hears about them in this round's message */
        const watch = from => { const now = sceneText(); if (now !== from) { hand.push([from, now]); if (engine.handEdited) engine.handEdited(); } }; /* older checkpoints can't undo the person's change */
        const sent = sceneText();
        const timing = { tools: toolLog, gap: replyAt == null ? null : Math.round(clock() - replyAt), ...(toolMore ? { more: toolMore } : {}) }; toolLog = []; toolMore = 0;
        const res = await send({ system, messages: msgs, tools, ...(convModel ? { model: convModel } : {}), ...(convEffort ? { effort: convEffort } : {}), timing }, d => { if (!live()) return; said += d; if (onText) try { onText(d); } catch (e) { console.error(e); } }, ev => { if (ev && ev.status) status(ev.status, ev.name); });
        pay(res);
        replyAt = clock();
        if (live() && res && res.ok && !stopping) watch(sent); /* changed by the person while the model was thinking (a stopped answer has no next round to tell) */
        if (!live()) return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }); /* a new chat began meanwhile */
        if (!res || !res.ok) { unsend(); return out({ ok: false, code: res && res.code || 'other', error: res && res.error || 'No answer.', text: said, built, ...(res && res.retryable ? { retryable: true } : {}), ...(res && res.wait ? { wait: res.wait } : {}) }); }
        const m = res.message || {};
        let content = Array.isArray(m.content) ? m.content : [];
        /* declined part-way and carried on by another model: the thinking and tool calls before the last switch point were the declined
           model's, half written; they never run and never go back (the switch point stays where it is; its text goes back as said) */
        let fb = -1; content.forEach((b, i) => { if (b && b.type === 'fallback') fb = i; });
        if (fb > 0) { const head = content.slice(0, fb).filter(b => !(b && /^(thinking|redacted_thinking|tool_use|server_tool_use)$/.test(b.type))); content = head.concat(content.slice(fb)); fb = head.length; }
        const mine = fb >= 0 ? content.slice(fb) : content; /* the words of the model that answered */
        const uses = content.filter(b => b && b.type === 'tool_use');
        /* refused: the refused turn never joins the history, and when nothing of this answer was answered the message goes too, so the
           next message works */
        if (m.stop_reason === 'refusal') {
          unsend();
          return out({ ok: false, code: 'refusal', error: 'The assistant can\'t help with that request.', text: said, built });
        }
        const cut = m.stop_reason === 'max_tokens' && !uses.length;
        if (cut) while (content.length && /thinking$/.test(String(content[content.length - 1] && content[content.length - 1].type))) content = content.slice(0, -1); /* an unfinished thinking block goes */
        const empty = !uses.length && !textOf(content);
        if (!empty) { msgs.push({ role: 'assistant', content }); if (res.seal && content === m.content) sealIds.set(msgs[msgs.length - 1], res.seal); } /* sealable only as it came */
        if (stopping) { /* Stop was pressed while this reply was on its way: its tools don't run */
          if (uses.length) msgs.push(notRun(uses, 'the user pressed Stop.'));
          else if (empty) unsend();
          return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
        }
        if (m.stop_reason === 'model_context_window_exceeded') {
          if (uses.length) msgs.push(notRun(uses, 'the conversation is too long.'));
          else if (empty) unsend();
          return out({ ok: false, code: 'long', error: 'This chat is too long now. Start a new chat to carry on.', text: said, built });
        }
        if (m.stop_reason === 'max_tokens' && uses.length) {
          /* a cut-off answer: its tool calls may be incomplete, so none run; they are answered as not run */
          msgs.push(notRun(uses, 'the answer was cut off. Try again with fewer items per call.'));
          said += '\n';
          continue;
        }
        if (m.stop_reason !== 'tool_use' || !uses.length) {
          if (uses.length) msgs.push(notRun(uses, 'the answer had ended.'));
          const text = textOf(mine) || textOf(content) || said.trim(), said0 = text ? text + (cut ? CUT : '') : (cut ? CUT.trim() : '');
          /* once per answer that built: the whole shot measured as it now stands (no pictures, no request), so the answer never calls a
             shot clean that is not. Problems send the model back once to fix them; its next words replace this answer */
          /* only problems this answer brought in: what the shot already had before it (a pose or tilt the person chose) is not sent back */
          const can = built && !checked && !uses.length && round < MAX_ROUNDS - 1 && msgs.length < MAX_MESSAGES - 1;
          const found = can && check ? (() => { checked = true; try { const had = new Map(); for (const x of base || []) had.set(x, (had.get(x) || 0) + 1); /* counted: a second finding worded like an old one is new */
            return (check() || []).filter(x => { const k = had.get(x) || 0; if (k) { had.set(x, k - 1); return false; } return true; }).slice(0, 12); } catch (e) { console.error('ShotRef AI: final check failed', e); return []; } })() : [];
          /* and when the shot changed after its last look: the finished shot as a picture (the strip), so what only a picture shows is judged too */
          let pic = null;
          if (can && finalLook && unseen && live() && !stopping) {
            checked = true; status('checking');
            let cutoff = null; const f0 = clock();
            try {
              const r = await Promise.race([engine.run('look_through_camera', { strip: true }), new Promise(res => { cutoff = setTimeout(() => res(null), stepLimit); })]);
              /* the picture and its frame list only: the strip's own scan report would bring back problems the shot had before this answer (a tilt
                 the person chose), which the measured list above leaves out on purpose */
              const im = r && r.ok && Array.isArray(r.content) ? r.content.find(b => b && b.type === 'image') : null;
              if (im) { const at = String(r.text).indexOf('\nThe shot over time'); const c = [{ type: 'text', text: at >= 0 ? String(r.text).slice(at + 1) : 'The shot over time:' }, im];
                const had = pictures(msgs.concat([{ content: c }])); if (had.n <= MAX_PICTURES && had.bytes <= MAX_PICTURE_BYTES) pic = c; else bill.blind = true; }
              if (!r && engine.cancelSlow) engine.cancelSlow(); /* given up: the strip renders nothing later */
            } catch (e) { console.error('ShotRef AI: the final look failed', e); } finally { clearTimeout(cutoff); timed('final_look', f0, pic); } /* failed or given up too; pic: the picture it sends, if any */
            if (!live()) return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }); /* a new chat began meanwhile */
            if (stopping) { /* stopped meanwhile: the finished answer stands as it is, with what the measuring found */
              pic = null;
              if (found.length) { kept = { len: msgs.length, text: said0, scene: afterTools, found, n: steps.length, noteLen: 2 }; return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }); }
            }
          }
          if ((found.length || pic) && live() && !stopping) {
            kept = { len: msgs.length, text: said0, scene: afterTools, found, n: steps.length, look: !!pic, noteLen: 2 }; /* n: this answer's own undo steps so far (a hand edit or Undo meanwhile is not the answer's) */
            /* what ShotRef measured and the picture, as data in a user message; what to do with them, as ShotRef's system message */
            const data = [];
            if (found.length) data.push({ type: 'text', text: '[From ShotRef, not the person] The whole finished shot, measured as it now stands, has these problems:\n' + found.map(x => '- ' + x).join('\n') });
            if (pic) data.push({ type: 'text', text: '[From ShotRef, not the person] The finished shot as the person will see it:' }, ...pic);
            data.push(...handBlock(hand));
            const judge = 'Judge it as they will: someone cut by the edge or hidden, something right in front of the lens, a crooked, empty or cluttered frame';
            const say = found.length
              ? 'Before your answer reaches the person, ShotRef measured the finished shot: the problems are listed in the message above. Fix each one that is not intended (look again if it helps).' + (pic ? ' Also look at the finished shot above (you changed it after your last look). ' + judge + ', and fix what looks off.' : '') + (hand.length ? ' ' + HAND_SAYS : '') + ' Then write your whole answer to the person again: it replaces your last one. Name any problem you leave in on purpose, and why.'
              : 'Before your answer reaches the person, look at the finished shot in the message above (you changed it after your last look). ' + judge + '.' + (hand.length ? ' ' + HAND_SAYS : '') + ' If something is off, fix it, then write your whole answer to the person again: it replaces your last one. If it is right as it is, reply with only: OK';
            pushNote(data, say);
            status('checking'); said = ''; /* the next words replace the answer, so the first draft is not their fallback */
            continue;
          }
          /* "OK" straight after a look-only note: the shot passed and the answer stands as it was written. A bare OK takes the note and
             the OK out of the history; "OK, but ..." with nothing changed keeps them, and what follows the OK is added to the answer, so a
             caveat is never lost (audit E6). A bare OK after a fix still leaves the written answer (better than "OK") */
          const okRest = /^\W*ok\b[\s,.;:!-]*/i.exec(text), rest = okRest ? text.slice(okRest[0].length).trim() : '';
          if (kept && kept.look && !kept.found.length && okRest && (!rest || (steps.length === kept.n && !fixed))) {
            if (!rest) { msgs.length = kept.len; afterTools = kept.scene; return { ok: true, text: kept.text, built }; }
            return { ok: true, text: (kept.text ? kept.text + '\n\n' : '') + rest[0].toUpperCase() + rest.slice(1), built };
          }
          /* an empty reply straight after the check's note: the note goes and the finished answer stands, with what is left to fix */
          if (empty && kept && msgs.length === kept.len + kept.noteLen) return out({ ok: true, text: '', built });
          /* an empty last reply after the check: say what changed since, or that nothing did */
          const quiet = kept && !said0 ? (steps.length !== kept.n || fixed ? 'I changed the shot after the final check (the list above shows what).' : unfixed()) : '';
          return { ok: true, text: said0 || quiet, built, ...(cut ? { cut: true } : {}) };
        }
        /* before the first call that could change the shot: what the check would find already (once per answer, and only when it will be checked) */
        if (check && base == null && !checked && uses.some(u => !READ_ONLY.has(u.name))) { try { base = check() || []; } catch (e) { base = []; } }
        const results = [];
        pend = { msg: msgs[msgs.length - 1], uses, results };
        for (const u of uses) {
          status('running', u.name);
          const look = u.name === 'look_through_camera';
          if (u.name === 'look_from_above' && plans >= MAX_PLANS) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Not run: you have drawn the plan ' + MAX_PLANS + ' times in this answer. Use check_shot or the scene text.', is_error: true }); continue; }
          if (look && ++looks > MAX_LOOKS) { results.push({ type: 'tool_result', tool_use_id: u.id, content: 'Not run: you have looked ' + MAX_LOOKS + ' times in this answer. Finish with what you have, and say what still looks off.', is_error: true }); continue; }
          const t0 = clock();
          const run = engine.run(u.name, u.input); /* most calls answer at once; a look through the camera renders a picture first */
          let r = run;
          if (run && typeof run.then === 'function') {
            let slow = null, cutoff = null; const s0 = sceneText(); /* a step that waits changes nothing itself: a change meanwhile is the person's */
            try {
              r = await Promise.race([run, new Promise(res => { slow = setTimeout(() => status('step-slow', u.name), stepSlow); cutoff = setTimeout(() => res({ ok: false, text: 'That step took too long (over ' + Math.round(stepLimit / 1000) + ' s) and was given up. Carry on without it.', say: 'A step took too long', why: 'It ran for over ' + Math.round(stepLimit / 1000) + ' s, so it was skipped.', changed: false }), stepLimit); })]);
            } finally { clearTimeout(slow); clearTimeout(cutoff); }
            if (live() && !stopping) watch(s0);
            if (r && r.ok === false && /took too long/.test(r.text) && engine.cancelSlow) engine.cancelSlow(); /* the given-up step renders nothing later */
          }
          if (!r || typeof r !== 'object') throw new Error('the ' + u.name + ' step gave no result');
          if (!live()) return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
          if (stopping) { /* Stop (or another project) came while this call ran: it is answered, the rest are answered as not run */
            results.push({ type: 'tool_result', tool_use_id: u.id, content: u.name === 'look_at_scene' && r.ok ? sceneResult(String(r.text)) : String(r.text).slice(0, 60000), ...(r.ok ? {} : { is_error: true }) });
            msgs.push({ role: 'user', content: results.concat(notRun(uses.slice(uses.indexOf(u) + 1), 'the user pressed Stop.').content) });
            pend = null;
            changedBy(r);
            return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
          }
          changedBy(r);
          if (u.name === 'look_from_above' && r.ok) plans++; /* a refused plan draws nothing and spends nothing */
          if (r.ok && r.changed && !pictureSame(u.name, u.input)) unseen = true;
          /* a switch to another shot: the final check measures that shot, so what it had before this answer is measured again */
          if (check && !checked && ((u.name === 'manage_shot' || u.name === 'manage_take') && r.ok && r.changed && u.input && u.input.action === 'switch' || r.switched)) { try { base = check() || []; } catch (e) { base = []; } } /* a take switch too: another whole scene */
          if (onTool) try { onTool(u.name, r); } catch (e) { console.error(e); }
          /* content: plain text, or text and a picture (look_through_camera) */
          let content = Array.isArray(r.content) && r.content.length ? r.content : String(r.text).slice(0, 60000);
          if (u.name === 'look_at_scene' && r.ok) content = sceneResult(String(r.text)); /* no second copy of the same long text */
          /* a storyboard picture just taken comes back as the picture too (the camera at its moment, the scene as the picture holds it),
             so the model judges each frame as the person will see it in the strip. A render that fails or is slow leaves the words alone */
          const shown = r.ok && r.pic != null && live() && !stopping ? await (async () => {
            let cutoff = null; const s0 = sceneText(); /* a hand edit while it renders is the person's, and told as such */
            try {
              const p = await Promise.race([engine.run('look_through_camera', { t: r.pic }), new Promise(res => { cutoff = setTimeout(() => res(null), stepLimit); })]);
              if (live() && !stopping) watch(s0);
              if (!p && engine.cancelSlow) engine.cancelSlow();
              const img = p && p.ok && Array.isArray(p.content) ? p.content.find(b => b && b.type === 'image') : null;
              return img ? [{ type: 'text', text: String(r.text) + '\nThis is that picture, as the person will see it in the strip (replace it if something is off). ' + String(p.text) }, img] : null;
            } catch (e) { console.error('ShotRef AI: the picture could not be shown', e); return null; } finally { clearTimeout(cutoff); }
          })() : null;
          if (shown) content = shown;
          if (!live()) return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
          if (stopping) { /* Stop came while the picture rendered: this call is answered, the rest are answered as not run */
            results.push({ type: 'tool_result', tool_use_id: u.id, content: String(r.text).slice(0, 60000) });
            msgs.push({ role: 'user', content: results.concat(notRun(uses.slice(uses.indexOf(u) + 1), 'the user pressed Stop.').content) });
            pend = null;
            return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built });
          }
          const had = pictures(msgs.concat([{ content: results }, { content }]));
          let failed = !r.ok;
          if (Array.isArray(content) && content.some(b => b && b.type === 'image') && (had.n > MAX_PICTURES || had.bytes > MAX_PICTURE_BYTES)) {
            /* a plan is only its picture: refused (and not counted) rather than its legend with nothing to read it against */
            if (u.name === 'look_from_above') { content = 'Not drawn: this chat holds too many pictures (a new chat shows them again). Use check_shot or the scene text.'; failed = true; if (r.ok) plans--; }
            else content = content.filter(b => b.type !== 'image').concat([{ type: 'text', text: '(No picture: this chat holds too many pictures. The numbers above still hold; a new chat shows pictures again.)' }]);
            bill.blind = true;
          }
          results.push({ type: 'tool_result', tool_use_id: u.id, content, ...(failed ? { is_error: true } : {}) });
          timed(u.name, t0, content); /* the call and its picture, if any */
          if ((look || shown) && r.ok && Array.isArray(content) && content.some(b => b && b.type === 'image')) unseen = false; /* it has seen the shot as it is now */
        }
        /* the first round of tool results without a hand edit drops to the routine level: its line of ShotRef's makes it a turn with new input,
           which the effort message right after it needs to apply now (a hand-edit round's note is a system message: it waits a round) */
        const drop = !!low && !hand.length && levelIn(msgs, convEffort) !== low && !(msgs.length && msgs[msgs.length - 1].role === 'system' && !msgs[msgs.length - 1].output_config); /* never with a note pushNote would move after the results */
        pushNote(results.concat(handBlock(hand), drop ? [{ type: 'text', text: '[From ShotRef, not the person] End of the results of this round.' }] : []), hand.length ? HAND_SAYS : null); /* tool results first, then what the person changed, then ShotRef's word on it */
        if (drop) msgs.push(effortMsg(low));
        pend = null;
        if (results.length) afterTools = sceneText(); /* the scene as its own calls left it (a hand edit after this is news for the next message) */
        said += '\n';
      }
      return out({ ok: false, code: 'rounds', error: 'The assistant took too many steps and stopped. What it built so far is kept.', text: said, built });
    } catch (e) {
      /* anything unexpected: every open tool call is answered (the history stays valid), the answer ends, and the popup leaves its busy state */
      console.warn('ShotRef AI: the answer stopped on an error', e);
      if (live()) {
        if (pend && msgs[msgs.length - 1] === pend.msg) {
          const done = new Set(pend.results.map(x => x.tool_use_id));
          msgs.push({ role: 'user', content: pend.results.concat(notRun(pend.uses.filter(u => !done.has(u.id)), 'ShotRef ran into a problem.').content) });
        } else unsend();
      }
      if (stopping) return out({ ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }); /* ended from outside (its shot went): a stop, not a fault */
      return out({ ok: false, code: 'other', error: 'ShotRef ran into a problem (' + String(e && e.message || e || 'unknown').slice(0, 200) + ').', text: said, built });
    } finally {
      try {
        commit(true);
        /* what the model now believes is the scene after its own edits: the next message says what differs from that (an undo shows), and a look gives it whole */
        if (built && live() && afterTools != null) { seen = afterTools; whole = null; }
        /* "Undo this" only when the answer's steps are one step again and it is the newest (a change back to how things were makes none) */
        lastStep = steps.length && engine.squash(steps) ? engine.step() : null;
        if (lastStep === before) lastStep = null;
        /* the chat ends on a whole reply: keep it cached for an hour (what that costs joins the answer's cost) */
        const end = live() && seal ? sealIds.get(msgs[msgs.length - 1]) : null;
        if (end) Promise.resolve(seal(end)).then(r => { if (r && r.usage) pay({ usage: r.usage, model: r.model }); }).catch(e => console.error(e));
      } catch (e) { console.error('ShotRef AI: could not finish the answer', e); lastStep = null; }
      finally { busy = false; }
    }
  }

  return {
    ask,
    stop() { stopping = true; },
    reset() { gen++; messages = []; lastStep = null; memSeen = null; convModel = null; convEffort = null; convRoutine = null; seen = null; whole = null; chatCost = 0; chatPriced = false; },
    /* the model this conversation uses (null until its first message) */
    get model() { return convModel; },
    /* the effort this conversation uses (null until its first message, or when none was chosen) */
    get effort() { return convEffort; },
    get busy() { return busy; },
    get messages() { return messages; },
    /* dollars this chat has cost so far (an estimate; null until a reply reported its usage) */
    get cost() { return chatPriced ? chatCost : null; },
    /* the undo step (a lasting history id) the last answer made: "Undo this" acts only while it is still the newest */
    get lastStep() { return lastStep; },
  };
}
