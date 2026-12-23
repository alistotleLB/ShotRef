/* The AI assistant's link to Anthropic: everything that is the same on the desktop and on the web. No Electron and no Node in here: the
 * desktop's main process (electron/ai.cjs) requires it, and the page (src/ai/web-link.js) bundles the same file, so a change to a model,
 * a limit, a retry or an error text reaches both. What differs is handed in as `host` (createLink): where the key is kept, how a client
 * is made, and where a usage line goes.
 *
 *   const link = createLink({
 *     readKey() -> key or null            writeKey(key, opts)     throws when it can't be kept
 *     client(key, opts) -> SDK client     sdk() -> the SDK's error classes, once it is loaded
 *     storeFailed                         what to say when writeKey throws
 *     cannotStore() -> why not, or null   (optional) asked before a key is checked
 *     keyless() -> true: send without a key (optional; the desktop tests' stand-in client)
 *     removedAt() -> any value            (optional) changes whenever the key is removed somewhere this copy may not have heard of yet
 *     quiet() -> watchdog times or null   (optional; tests)        log(use)   (optional) one line of numbers per request
 *   })
 *   link.send({ who, tell(ev) }, id, req)   one request; who: one at a time each; tell: the events while it streams
 *   link.cancel(who, id)   link.abortWhere(match, why)   link.setKey(key, opts)   link.keyRemoved()
 */

const MODEL = 'claude-opus-5-6'; /* the default, and the one a key is checked against */
/* the models the page may ask for (src/ai/models.js lists the same ids): request settings per model */
/* display titles: these models hide their thinking by default, and the stream then stays silent for as long as the model thinks, so a
   long think (a big scene at high effort, 3 minutes and more) looked like a stall to the watchdog below and was stopped (the 2026-12-07
   paid test, twice). Summaries fixed that until Opus 5.6 and Sonnet 5.6, whose summary comes only once the thinking is over. Titles
   (short "what it is doing" lines) and token counts (both betas below) stream while it thinks; the thinking costs the same either way */
const THINK = { type: 'adaptive', display: 'titles' };
const MODELS = {
  'claude-opus-5-6': { thinking: THINK },
  'claude-sonnet-5-6': { thinking: THINK },
  'claude-fable-5-2': { thinking: THINK }, /* thinking is always on; adaptive is the only setting it takes */
};
const MAX_TOKENS = 64000;
const EFFORTS = ['medium', 'high', 'xhigh', 'low']; /* the person picks medium, high or xhigh in Settings (high unless asked); low only from scripts */
/* the conversation's cache lives an hour, not five minutes: a person who watches the shot, edits by hand and then writes again
   usually takes longer than five minutes, and without it the whole chat is read in again at the full price (audit X2, 2026-12-07).
   Each new part of the chat costs 2x the input price to store instead of 1.25x. */
const CACHE = { type: 'ephemeral', ttl: '1h' };
/* old tool results (pictures, measurements) are cleared on Anthropic's side once a chat is long: what the person and the model said, the
   scene texts and the thinking stay. Server-side clearing is not an edit of the history, so earlier thinking stays valid (audit X7) */
const CLEAR = { type: 'clear_tool_uses_20250919', trigger: { type: 'input_tokens', value: 120000 }, keep: { type: 'tool_uses', value: 12 }, clear_at_least: { type: 'input_tokens', value: 30000 }, exclude_tools: ['look_at_scene', 'get_prompt'] };
/* mid-conversation-output-config: the agent's effort-only system messages (routine rounds at a lower effort without losing the cache) */
const BETAS = ['server-side-fallback-2026-07-01', 'context-management-2025-06-27', 'mid-conversation-output-config-2026-07-01', 'thinking-display-titles-2026-12-01', 'thinking-token-count-2026-05-13'];
const LIMITS = { system: 200000, messages: 400, json: 24 * 1024 * 1024, tools: 40 };

const BASE_URL = 'https://api.anthropic.com'; /* pinned: every client is made with it, and the web page's connect-src allows it */
/* the only pages the assistant's links open */
const PAGES = { account: 'https://platform.claude.com/', keys: 'https://platform.claude.com/settings/keys', billing: 'https://platform.claude.com/settings/billing' }; /* account: the console home, where a newcomer signs up, then finds keys and billing */
/* a reply is never retried inside the SDK: its waits (a rate limit's retry-after) send nothing, which the watchdog below took for a stall.
   Busy answers come back at once as 'busy' (with Anthropic's wait), and the chat counts down and sends again where the person sees it */
const STREAM = { maxRetries: 0 };
const CHECK = { timeout: 15 * 1000, maxRetries: 0 }; /* a key check never hangs: one try, 15 s */

/* the kind of error Anthropic named, also for one sent inside a reply that had already begun (the SDK then gives no status) */
function errType(e) {
  if (!e) return null;
  if (typeof e.type === 'string' && e.type) return e.type;
  const b = e.error && typeof e.error === 'object' ? e.error : null;
  return (b && b.error && typeof b.error.type === 'string' && b.error.type) || (b && typeof b.type === 'string' && b.type !== 'error' && b.type) || null;
}
/* seconds Anthropic asked us to wait before trying again (the retry-after header), or null */
function waitOf(e) {
  try { const h = e && e.headers, v = h && (typeof h.get === 'function' ? h.get('retry-after') : h['retry-after']); const s = parseFloat(v); return Number.isFinite(s) && s > 0 ? Math.min(600, Math.ceil(s)) : null; } catch (err) { return null; }
}
/* plain words for what went wrong (never the key) */
function plain(e, sdk) {
  const A = sdk || {}, st = e && e.status, ty = errType(e), wait = waitOf(e);
  const busy = msg => ({ code: 'busy', error: msg, ...(wait ? { wait } : {}) });
  if ((A.AuthenticationError && e instanceof A.AuthenticationError) || st === 401 || ty === 'authentication_error') return { code: 'key', error: 'Anthropic did not accept the API key. Check it in Settings, Assistant and models.' };
  if ((A.PermissionDeniedError && e instanceof A.PermissionDeniedError) || st === 403 || ty === 'permission_error') return { code: 'key', error: 'This API key is not allowed to use the assistant\'s model.' };
  if ((A.RateLimitError && e instanceof A.RateLimitError) || st === 429 || ty === 'rate_limit_error') return busy('Too many requests for this API key just now.');
  if (st === 402 || ty === 'billing_error' || /credit balance/i.test(String(e && e.message))) return { code: 'credit', error: 'The API account is out of credit. Add credit at platform.claude.com.' };
  if (st === 529 || st === 503 || ty === 'overloaded_error') return busy('Anthropic is very busy right now.');
  if (st === 500 || st === 502 || st === 504 || ty === 'api_error') return busy('Anthropic had a problem on its side.');
  if ((A.NotFoundError && e instanceof A.NotFoundError) || st === 404 || ty === 'not_found_error') return { code: 'model', error: 'This model isn\'t available to your API key, or Anthropic has retired it. Choose another model in Settings, Assistant and models.' };
  /* a building step whose input the SDK could not read (tools stream their input as it is written) */
  if (/Unable to parse tool parameter JSON/i.test(String(e && e.message))) return { code: 'other', error: 'The assistant wrote a building step ShotRef couldn\'t read.', retryable: true };
  if ((A.APIUserAbortError && e instanceof A.APIUserAbortError) || (e && e.name === 'AbortError')) return { code: 'cancelled', error: 'Stopped.' };
  if ((A.APIConnectionTimeoutError && e instanceof A.APIConnectionTimeoutError) || (e && !st && /timed? ?out/i.test(String(e.message)))) return { code: 'offline', error: 'Anthropic did not answer in time. Check the internet connection and try again.' };
  /* a connection that failed, or dropped in the middle of a reply */
  const NET = /ENOTFOUND|ECONNREFUSED|ECONNRESET|ECONNABORTED|ETIMEDOUT|EPIPE|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR|socket hang up|terminated|fetch failed|network/i;
  const cause = e && e.cause, causeCode = cause && (cause.code || (cause.cause && cause.cause.code));
  if ((A.APIConnectionError && e instanceof A.APIConnectionError) || (e && !st && (NET.test(String(e.message)) || NET.test(String(causeCode || '')) || NET.test(String(cause && cause.message || ''))))) return { code: 'offline', error: 'Could not reach Anthropic, or the connection dropped. Check the internet connection and try again.' };
  /* the conversation or its pictures are over the API's size limits */
  if (st === 413 || ((st === 400 || !st) && /prompt is too long|too many tokens|context (window|length)|request_too_large|too large|exceeds? the maximum|maximum (context|size|number)|too long/i.test(String(e && e.message)))) return { code: 'long', error: 'This chat is too long for the assistant now. Start a new chat.' };
  if (st === 400 || ty === 'invalid_request_error') return { code: 'request', error: 'Anthropic refused the request (' + shortMsg(e) + ').' };
  return { code: 'other', error: 'The assistant ran into a problem (' + shortMsg(e) + ').', retryable: true };
}
/* the error's own words, not the JSON around them (and never a key, should one ever stand in them) */
function shortMsg(e) {
  const b = e && e.error && typeof e.error === 'object' ? e.error : null;
  const m = (b && b.error && typeof b.error.message === 'string' && b.error.message) || (b && typeof b.message === 'string' && b.message) || String(e && e.message || e || 'unknown');
  return m.replace(/sk-ant-[\w-]+/g, 'sk-ant-…').replace(/^\d{3}\s+/, '').replace(/\s+/g, ' ').slice(0, 160);
}

/* the page's request, checked: only these fields go out, the model and limits are ours */
function cleanRequest(req) {
  if (!req || typeof req !== 'object') throw new Error('bad request');
  const system = typeof req.system === 'string' ? req.system.slice(0, LIMITS.system) : '';
  let messages = Array.isArray(req.messages) ? req.messages : [];
  if (messages.length > LIMITS.messages) {
    /* drop the oldest turns, starting again at a user message the person wrote (never at tool results, whose calls would be gone) */
    const fresh = m => m && m.role === 'user' && !(Array.isArray(m.content) && m.content.some(b => b && b.type === 'tool_result'));
    let i = messages.length - LIMITS.messages; while (i < messages.length && !fresh(messages[i])) i++;
    messages = messages.slice(i);
  }
  if (!messages.length || messages[0].role !== 'user') throw new Error('the conversation must start with the user');
  /* an effort-only system message (the agent's routine rounds): nothing but empty content and one of the efforts */
  for (const m of messages) if (m && typeof m === 'object' && 'output_config' in m) {
    const oc = m.output_config;
    if (m.role !== 'system' || Object.keys(m).sort().join() !== 'content,output_config,role' || !Array.isArray(m.content) || m.content.length || !oc || typeof oc !== 'object' || Object.keys(oc).join() !== 'effort' || !EFFORTS.includes(oc.effort)) throw new Error('an effort message is not valid');
  }
  const tools = (Array.isArray(req.tools) ? req.tools : []).slice(0, LIMITS.tools)
    .filter(t => t && typeof t.name === 'string' && t.input_schema && typeof t.input_schema === 'object')
    .map(t => ({ name: t.name, description: String(t.description || ''), input_schema: t.input_schema, eager_input_streaming: true }));
  if (JSON.stringify({ system, messages, tools }).length > LIMITS.json) throw new Error('the conversation is too long');
  const model = Object.prototype.hasOwnProperty.call(MODELS, req.model) ? req.model : MODEL;
  const effort = EFFORTS.includes(req.effort) ? req.effort : 'high'; /* high unless asked (Settings, Assistant and models, Effort; scripts/ai-effort.cjs compares) */
  let level = null; for (const m of messages) if (m && m.output_config) level = m.output_config.effort; /* the conversation's latest per-message effort, for the log */
  return { system, messages, tools, model, effort, level, timing: timingOf(req.timing, new Set(tools.map(t => t.name).concat('final_look'))) };
}
/* the agent's timing for the usage log: names of this request's own tools (or final_look; never a word the model made up) and whole
   milliseconds (numbers only: a missing gap stays missing, never 0), anything else dropped; more: calls past the 60 listed */
const ms = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), 3600000) : null);
function timingOf(t, names) {
  if (!t || typeof t !== 'object') return null;
  const tools = (Array.isArray(t.tools) ? t.tools : []).slice(0, 60).filter(x => x && typeof x.n === 'string' && names.has(x.n) && ms(x.ms) != null)
    .map(x => ({ n: x.n, ms: ms(x.ms), ...(Number.isInteger(x.pic) && x.pic > 0 ? { pic: Math.min(x.pic, 20) } : {}) }));
  const gap = ms(t.gap), more = Number.isInteger(t.more) && t.more > 0 ? Math.min(t.more, 100000) : 0;
  return tools.length || gap != null || more ? { tools, gap, more } : null;
}

/* the watchdog: a reply that goes quiet (no stream events but pings) gets a "still waiting" status after QUIET.warn and is stopped
   after QUIET.stop, so nobody waits on the SDK's 10-minute timeout. A request that has sent nothing at all (not even its start) is
   stopped sooner, after QUIET.first, and sent once more by itself (status 'retrying'): nothing reached the chat, so the second try
   can't repeat anything. A reply that went quiet after it started is not retried. Tests shorten it (host.quiet). */
const QUIET = { warn: 60 * 1000, first: 90 * 1000, stop: 3 * 60 * 1000, total: 12 * 60 * 1000 }; /* total: no single reply runs longer, even while events keep coming */
const STALL_TRIES = 2; /* a request that never started is sent at most this many times */

const reqId = e => { try { return (e && (e.requestID || e.request_id || (e.headers && typeof e.headers.get === 'function' && e.headers.get('request-id')))) || null; } catch (err) { return null; } };
const NUMS = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'];
function useNumbers(u) {
  if (!u || typeof u !== 'object') return null;
  const o = {}; for (const k of NUMS) if (Number.isFinite(+u[k])) o[k] = +u[k];
  const cc = u.cache_creation; if (cc && typeof cc === 'object') { if (Number.isFinite(+cc.ephemeral_1h_input_tokens)) o.write_1h = +cc.ephemeral_1h_input_tokens; if (Number.isFinite(+cc.ephemeral_5m_input_tokens)) o.write_5m = +cc.ephemeral_5m_input_tokens; }
  if (Array.isArray(u.iterations) && u.iterations.some(x => x && x.type === 'fallback_message')) o.fallback = true;
  return o;
}

/* one thinking title ("Outlining the camera move.\n") as a line for the chat's working line: plain, no full stop, about 90 characters at
   most. null for an empty one */
function titleLine(s) {
  const line = String(s).replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim().replace(/[.…]+$/, '');
  if (line.length < 3) return null;
  return line.length > 90 ? line.slice(0, 89).replace(/\s+\S*$/, '') + '…' : line;
}

/* Memory between chats, the part every version shares: at most MEM_MAX notes of MEM_LEN characters; whatever the page sends or a store
   holds is checked and repaired here */
const MEM_MAX = 30, MEM_LEN = 300;
const newNoteId = () => 'p' + Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16)).join(''); /* a label for the list, not a secret */
function cleanMem(j) {
  const ids = new Set(), notes = [];
  for (const n of Array.isArray(j && j.notes) ? j.notes : []) {
    if (notes.length >= MEM_MAX || !n || typeof n.text !== 'string' || !n.text.trim()) continue;
    let id = typeof n.id === 'string' && /^[\w-]{1,24}$/.test(n.id) ? n.id : newNoteId();
    while (ids.has(id)) id = newNoteId();
    ids.add(id); notes.push({ id, text: n.text.trim().replace(/\s+/g, ' ').slice(0, MEM_LEN) });
  }
  return { version: 1, on: !(j && j.on === false), notes };
}

function createLink(host) {
  const words = e => plain(e, host.sdk && host.sdk());
  const log = r => { if (host.log) host.log(r); };
  const running = new Map(); /* id -> { stream, who, why } (for cancel) */
  /* stop the running requests that match; why (a code) is what they answer instead of 'cancelled'. They leave the map at once, so the
     window's next message isn't refused as one still in flight. */
  function abortWhere(match, why) {
    for (const [id, r] of [...running]) {
      if (!match(r)) continue;
      r.why = r.why || why; running.delete(id);
      try { r.stream.abort(); } catch (e) { /* already over */ }
    }
  }
  function cancel(who, id) { /* why: a stall's resend never follows a Stop */
    const r = running.get(String(id));
    if (r && r.who === who) { r.why = r.why || 'cancelled'; try { r.stream.abort(); } catch (err) { /* already over */ } }
  }
  /* the key is gone: every request still running with it stops, and a key check still under way is not kept afterwards (keyGen) */
  let keyGen = 0, checkSeq = 0; /* checkSeq: the newest key check; an older one still running keeps nothing */
  function keyRemoved() { keyGen++; abortWhere(() => true, 'nokey'); }
  async function send(to, id, req) {
    if (running.has(id)) return { ok: false, code: 'inflight', error: 'That request is already running.' };
    if ([...running.values()].some(r => r.who === to.who)) return { ok: false, code: 'inflight', error: 'The assistant is still answering the last message.' }; /* one at a time per window */
    const key = host.readKey();
    if (!key && !(host.keyless && host.keyless())) return { ok: false, code: 'nokey', error: 'Add your Anthropic API key in Settings, Assistant and models.' };
    let body;
    try { body = cleanRequest(req); } catch (e) { return /too long/.test(e.message) ? { ok: false, code: 'long', error: 'This chat is too long for the assistant now. Start a new chat.' } : { ok: false, code: 'request', error: 'The request was not valid (' + e.message + ').' }; }
    const params = {
      model: body.model, max_tokens: MAX_TOKENS,
      ...MODELS[body.model], output_config: { effort: body.effort },
      betas: BETAS, fallbacks: 'default',
      context_management: { edits: [CLEAR] },
      cache_control: CACHE,
      /* one fixed breakpoint after the system prompt (tools come before it, so both are cached and shared by every chat), plus the automatic one for the conversation's tail */
      ...(body.system ? { system: [{ type: 'text', text: body.system, cache_control: CACHE }] } : {}), messages: body.messages, tools: body.tools,
    };
    let dog = null, stalled = false, entry = null, waited = 0;
    /* what the reply used so far, for a reply that ends in an error or a stop: billed all the same, so the chat counts it (audit E4).
       message_start gives the input side; message_delta the output so far; before that, the streamed characters and the thinking's token counts give a floor */
    let use = null, useOut = 0, chars = 0, thought = 0, served = null, firstAt = 0, deltaAt = 0, tries = 0; /* firstAt: the first event; deltaAt: the first word of thinking, text or a tool's input */
    const t0 = Date.now();
    const sofar = () => {
      if (!use && !chars && !thought) return null;
      const u = { ...(use || {}) }, est = Math.round(chars / 3.5 + thought);
      u.output_tokens = Math.max(useOut, +u.output_tokens || 0, est);
      return u;
    };
    const fail = (r, e) => { const u = sofar(); log({ id, model: body.model, served, effort: body.effort, level: body.level, ms: Date.now() - t0, first: firstAt ? firstAt - t0 : null, delta: deltaAt ? deltaAt - t0 : null, timing: body.timing, tries, code: r.code, usage: u, est: true, req: reqId(e) }); return u ? { ...r, usage: u, ...(served ? { model: served } : {}) } : r; };
    try {
      const tell = ev => to.tell({ id, ...ev });
      const Q = (host.quiet && host.quiet()) || QUIET;
      entry = { stream: null, who: to.who, why: null };
      running.set(id, entry);
      for (tries = 1; ; tries++) {
        stalled = false;
        const stream = host.client(key).beta.messages.stream(params, STREAM);
        entry.stream = stream;
        const began = Date.now(); let last = began, warned = false, beat = last, got = false; /* got: any event but a ping yet */
        let title = null, said = null, saidAt = 0; /* the thinking's latest title, and the one last sent (at most one a second) */
        const say = () => { if (title && title !== said) { said = title; saidAt = Date.now(); tell({ type: 'status', status: 'thought', name: title }); } };
        dog = setInterval(() => {
          const q = Date.now() - last, limit = got ? Q.stop : (Q.first || Q.stop);
          if (q >= limit || (Q.total && Date.now() - began >= Q.total)) { stalled = q >= limit ? 'quiet' : 'long'; waited = q; clearInterval(dog); try { stream.abort(); } catch (e) { /* already over */ } }
          else if (q >= Q.warn && !warned) { warned = true; tell({ type: 'status', status: 'quiet' }); }
        }, Math.max(50, Math.min(1000, Q.warn / 4)));
        stream.on('text', delta => { got = true; tell({ type: 'text', text: String(delta) }); });
        /* what it is doing, for the chat's working line: thinking, or which tool it is writing a call for */
        stream.on('streamEvent', ev => {
          if (ev && ev.type === 'message_start' && ev.message) { if (ev.message.usage) use = { ...ev.message.usage }; if (typeof ev.message.model === 'string') served = ev.message.model; }
          else if (ev && ev.type === 'message_delta' && ev.usage) { const o = +ev.usage.output_tokens; if (Number.isFinite(o)) useOut = Math.max(useOut, o); const d = {}; for (const [k, v] of Object.entries(ev.usage)) if (v != null && k !== 'output_tokens') d[k] = v; use = { ...(use || {}), ...d }; } /* a null in the delta never hides message_start's numbers */
          else if (ev && ev.type === 'content_block_delta' && ev.delta) { const d = ev.delta, n = String(d.text || d.partial_json || '').length, k = +d.estimated_tokens > 0 ? +d.estimated_tokens : 0; chars += n; thought += k; if (!deltaAt && (n || k || d.thinking)) deltaAt = Date.now(); } /* a word, not an empty or signature delta */
          if (ev && ev.type !== 'ping') { got = true; last = Date.now(); if (!firstAt) firstAt = last; if (warned) { warned = false; tell({ type: 'status', status: 'resumed' }); } else if (last - beat > 20000) { beat = last; tell({ type: 'beat' }); } } /* the page's own guard hears it is alive through long thinking or a big tool input */
          if (ev && ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'thinking_delta' && typeof ev.delta.thinking === 'string') {
            title = titleLine(ev.delta.thinking) || title; /* each title comes whole, in an event of its own; the events between them are empty */
            if (Date.now() - saidAt >= 1000) say();
            return;
          }
          if (ev && ev.type === 'content_block_stop' && title) { /* the block's last title, even inside the one-a-second limit */
            say(); title = null;
            return;
          }
          if (!ev || ev.type !== 'content_block_start' || !ev.content_block) return;
          const b = ev.content_block;
          if (b.type === 'thinking' || b.type === 'redacted_thinking') { title = null; tell({ type: 'status', status: 'thinking' }); }
          else if (b.type === 'tool_use' && typeof b.name === 'string') tell({ type: 'status', status: 'tool', name: b.name.slice(0, 40) });
          else if (b.type === 'text') tell({ type: 'status', status: 'writing' });
        });
        try {
          const m = await stream.finalMessage();
          if (entry.why) { if (m && m.usage) use = { ...m.usage }; throw Object.assign(new Error('stopped'), { name: 'AbortError' }); } /* stopped, or the key removed, as the reply finished: not an answer any more */
          log({ id, model: body.model, served: typeof m.model === 'string' ? m.model : served, effort: body.effort, level: body.level, ms: Date.now() - t0, first: firstAt ? firstAt - t0 : null, delta: deltaAt ? deltaAt - t0 : null, timing: body.timing, tries, stop: m.stop_reason, usage: m.usage || null, cleared: m.context_management && m.context_management.applied_edits || null, req: m.id });
          return { ok: true, message: { id: m.id, model: typeof m.model === 'string' ? m.model : null, content: m.content, stop_reason: m.stop_reason, stop_details: m.stop_details || null, usage: m.usage || null } }; /* model: the one that answered (a fallback after a refusal may differ from the one asked for) */
        } catch (e) {
          clearInterval(dog);
          /* never started (no answer at all, or the connection failed before anything came), not stopped by the person or a closing
             window meanwhile: send it once more */
          const netFail = !stalled && words(e).code === 'offline';
          if ((stalled === 'quiet' || netFail) && !got && tries < STALL_TRIES && running.get(id) === entry && !entry.why) {
            console.error('ShotRef AI:', netFail ? 'the connection failed before the reply began' : 'no answer at all for ' + Math.round(waited / 1000) + ' s', '- sending it again');
            tell({ type: 'status', status: 'retrying' });
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      if (stalled) { console.error('ShotRef AI: no answer for', Math.round(waited / 1000), 's, stopped'); return fail(stalled === 'long' ? { ok: false, code: 'toolong', error: 'One reply ran for over 12 minutes, so the assistant stopped it.' } : { ok: false, code: 'stalled', error: 'Anthropic stopped answering, so the assistant stopped waiting.' }, e); }
      if (entry && entry.why === 'nokey') return fail({ ok: false, code: 'nokey', error: 'The API key was removed, so the assistant stopped.' }, e);
      if (!entry || !entry.why) console.error('ShotRef AI: request failed', e && e.status, errType(e), shortMsg(e));
      return fail({ ok: false, ...words(e) }, e);
    } finally { clearInterval(dog); if (entry && running.get(id) === entry) running.delete(id); }
  }

  /* a key is checked with the smallest possible request before it is kept */
  async function setKey(key, opts) {
    key = typeof key === 'string' ? key.trim() : '';
    if (!/^sk-ant-[\w-]{20,}$/.test(key)) return { ok: false, error: 'That does not look like an Anthropic API key (it starts with sk-ant-).' };
    const no = host.cannotStore ? host.cannotStore() : null;
    if (no) return { ok: false, error: no };
    const gen = keyGen, seq = ++checkSeq, stamp = host.removedAt ? host.removedAt() : null;
    const overtaken = () => (seq !== checkSeq ? { ok: false, error: 'Another key was entered after this one, so this one was not kept.' }
      : gen !== keyGen || (host.removedAt && host.removedAt() !== stamp) ? { ok: false, error: 'The key was removed while it was being checked, so it was not kept.' } : null);
    try {
      /* free: proves the key works and may use one of the models (the default first); one try each, 15 s at most (CHECK) */
      let ok = false, lastErr = null;
      const c = host.client(key, CHECK);
      for (const id of [MODEL, ...Object.keys(MODELS).filter(m => m !== MODEL)]) {
        try { await c.models.retrieve(id, {}, CHECK); ok = true; break; } catch (e) { if (!lastErr || lastErr.status !== 403) lastErr = e; if (!(e && (e.status === 404 || e.status === 403))) break; } /* a model this key may not use (403) or can't see (404): try the next */
      }
      if (!ok) throw lastErr;
    } catch (e) {
      const p = words(e), st = e && e.status;
      if (st === 404) return { ok: false, error: 'This key can\'t use any of the assistant\'s models.' };
      const A = (host.sdk && host.sdk()) || {};
      if ((A.APIConnectionTimeoutError && e instanceof A.APIConnectionTimeoutError) || (e && !st && /timed? ?out/i.test(String(e.message)))) return { ok: false, error: 'Couldn\'t reach Anthropic to check the key (no answer in 15 seconds). Check the internet connection and try again.' };
      /* only "too many requests" shows the key itself was accepted; anything else leaves it unchecked, so it isn't kept */
      if (st !== 429) return { ok: false, error: p.code === 'key' || p.code === 'offline' || p.code === 'credit' ? p.error : 'Couldn\'t check the key with Anthropic just now. Try again in a moment.' };
    }
    const late = overtaken(); if (late) return late; /* nothing between this and the write */
    try { host.writeKey(key, opts); return { ok: true }; }
    catch (e) { console.error('ShotRef AI: could not store the key', e && (e.code || e.name)); return { ok: false, error: host.storeFailed }; }
  }
  return { send, cancel, abortWhere, setKey, keyRemoved };
}

module.exports = { MODEL, MODELS, PAGES, BASE_URL, createLink, plain, cleanRequest, cleanMem, useNumbers };
