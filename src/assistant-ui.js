/* The AI assistant's chat popup (desktop and web; behind hasFeature('assistant'), so a Pro switch turns the whole thing off).
 * Design (approved by Ali, 5 Dec 2026): docs/superpowers/specs/2026-12-05-ai-chat-popup-design.md.
 *
 *   const ui = createAssistantUI(host)   ->  { launcher, el, toggle(), open(), hide(), isOpen(), tick(), keyChanged() }
 *   host: agent (src/ai/agent.js), ai (platform.ai: status, setKey, cancel, open), whereSaved() ("on this computer" or "in this browser"), undo(), historyAt() (a token of the newest undo step),
 *         contextLine() ("Car chase · Shot 1"), projectKey() (changes when another project opens), blocked() (tour, practice, export,
 *         recording: the popup steps aside), openSettings(), toast(msg, ms, kind), models ([{ id, name, note }]), getModel(), setModel(id),
 *         reference(dataUrl|null) (the photo look_through_camera can lay over the frame),
 *         place() (the shot this answer, or the last one, works on, as a token a card keeps), placeOf(token) -> { at: 'here' (it is on screen) | 'away'
 *         (another shot is) | 'take' (another take is) | 'gone', name }, play(token), preview(pose|null, token) (an angle shown in the camera
 *         picture, on its own shot only), addAngle(angle, token) -> { name, id } of the new shot or null, nextShotName(),
 *         link (optional, the connector: another AI app builds here on the person's own plan): available(), status(), install(), showFile(),
 *         open(name), watch(fn(status)), busy() (that app has a turn open), client() (its name)
 *
 * Everything from the assistant or the project goes into the page as text (textContent); only **bold** becomes <b>, built as nodes.
 * A final line "Choices: A | B | C" in the assistant's reply becomes tap-to-answer buttons (the system prompt asks for it).
 */
import DUO_PIC from './assets/claude-duo.webp';
import { keyKeeping } from './ai/key-field.js';
const SVG = {
  chat: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  tick: 'M3 8.5l3 3 7-7',
  x: 'M4 4l8 8M12 4l-8 8',
  photo: 'M3.5 3h9A1.5 1.5 0 0 1 14 4.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5v-7A1.5 1.5 0 0 1 3.5 3zM2.5 12l4-4 3 3 2-2 2.5 2.5',
  send: 'M8 13V3M4 7l4-4 4 4',
  stop: 'M5 5h6v6H5z',
  undo: 'M5 4L2 7l3 3M2 7h7a4 4 0 0 1 0 8H7',
  play: 'M5 3.5v9l7.5-4.5z',
  warn: 'M8 2l6.5 11.5h-13zM8 6.5v3M8 11.6v.1',
  edit: 'M10.5 3l2.5 2.5L6 12.5H3.5V10z',
  copy: 'M6 6h7v7.5H6zM3.5 10.5V3h7',
  back: 'M9.5 3.5L5 8l4.5 4.5',
};
/* the Claude steps' picture: the two windows from Ali's mockup (docs/mockups/connector-setup/ali-mockup.webp), cut out with
   a see-through background; the build puts it in the page as a data: URL (claude.ai allows no blob: images) */
const duoPicture = () => el('img.aiDuo', { src: DUO_PIC, alt: 'You type in Claude. Claude builds in ShotRef.', width: '272', height: '83', draggable: 'false' });
const LINK_ASK = 'In ShotRef, put two people talking at a caf\u00e9 table and slowly push the camera in.';
const NS = 'http://www.w3.org/2000/svg';
function icon(name, cls) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', SVG[name]); s.append(p);
  if (name === 'photo') { const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', '6'); c.setAttribute('cy', '6.5'); c.setAttribute('r', '1.2'); s.append(c); }
  return s;
}
/* el('div.cls', { attrs, on: { click } }, ...children): children are nodes or plain text */
function el(tag, attrs, ...kids) {
  const [t, ...cls] = tag.split('.');
  const n = document.createElement(t);
  if (cls.length) n.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'on') for (const [ev, f] of Object.entries(v)) n.addEventListener(ev, f);
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}
const spinner = () => el('span.aiSpin', { 'aria-hidden': 'true' });
const backBtn = go => el('button.aiLine.aiBack', { type: 'button', on: { click: go } }, icon('back'), 'Back');

/* the assistant's words: paragraphs, **bold** and "Choices:" lines. Returns nodes; never markup. */
const CHOICE_RE = /^\s*choices\s*:\s*(.+)$/i;
function bolded(line) {
  const out = [], parts = line.split('**');
  parts.forEach((s, i) => { if (s) out.push(i % 2 ? el('b', { text: s }) : document.createTextNode(s)); });
  return out;
}
export function parseReply(text) {
  const blocks = [];
  for (const para of String(text || '').replace(/\r/g, '').split(/\n\s*\n/)) {
    let lines = [];
    const flush = () => { if (lines.length) blocks.push({ kind: 'p', lines }); lines = []; };
    for (const ln of para.split('\n')) {
      const m = CHOICE_RE.exec(ln);
      if (m) { flush(); const ch = m[1].split('|').map(s => s.replace(/\*\*/g, '').trim()).filter(Boolean).slice(0, 6); if (ch.length) blocks.push({ kind: 'choices', choices: ch }); }
      else if (ln.trim()) lines.push(ln.trim());
    }
    flush();
  }
  return blocks;
}

/* the working line: what the assistant is doing right now */
const TOOL_WORDS = {
  look_at_scene: 'Reading the scene', look_through_camera: 'Checking the frame', look_from_above: 'Checking the layout', add_items: 'Placing items', change_items: 'Adjusting items',
  remove_items: 'Removing items', seat_person: 'Seating someone', set_path: 'Setting a path', add_action: 'Setting an action', make_model: 'Making a model', find_model: 'Finding a model',
  set_camera: 'Placing the camera', set_camera_move: 'Setting the camera move', set_scene: 'Setting the scene', add_shot: 'Adding a shot', suggest_angles: 'Picturing angles',
  mount_camera: 'Mounting the camera', camera_feel: 'Setting the camera feel', set_focus: 'Setting the focus',
  manage_shot: 'Working on the shots', check_shot: 'Checking the shot', try_cameras: 'Trying camera angles', get_prompt: 'Reading the prompt', group_items: 'Grouping items',
  set_plate: 'Setting the location photo', manage_take: 'Working on the takes', take_picture: 'Taking a picture', checkpoint: 'Keeping a checkpoint', remember: 'Keeping a note', make_options: 'Making options',
};
const statusWords = (st, name) => st === 'tool' || st === 'running' ? (TOOL_WORDS[name] || 'Working') + '…' : st === 'writing' ? 'Writing…' : st === 'quiet' ? 'Still waiting on Anthropic…' : st === 'retrying' ? 'No answer from Anthropic, asking again…' : st === 'step-slow' ? 'Still working on that step…' : st === 'checking' ? 'Checking the finished shot…' : st === 'thought' && name ? name.replace(/[.!?…\s]+$/, '') + '…' : st === 'sending' ? 'Reading your message…' : 'Thinking…';
const LINKS = { account: 'Set up your Anthropic account', billing: 'Add credit' };
const STARTERS = ['Two cops chase a runner between parked cars at sunset, low angle', 'A couple argues across a kitchen table, slow push in'];
const IMG_MAX = 1568; /* long side sent to the model */
const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PER_MSG = 5; /* photos in one message */
const MAX_CHARS = 20000; /* the longest message (the agent sends no more) */
const OPTIONS_ASK = '(Show me options: make 2 or 3 clearly different versions of this with make_options, one take each.)\n\n'; /* the Options toggle's request, read before the message */
const BUSY_TRIES = 3; /* "Anthropic is busy" retries by itself this many times, then waits for Try again */
/* what an answer or a chat cost: about, to the cent */
const money = (d, lower) => { const s = d < 0.01 ? 'Under 1¢' : 'About $' + d.toFixed(2); return lower ? s[0].toLowerCase() + s.slice(1) : s; };

export function createAssistantUI(host) {
  const { agent, ai } = host;
  const conn = host.link && host.link.available() ? host.link : null; /* the connector: only where the desktop app offers it */
  let open = false, view = null /* 'setup' | 'chat' */, unseen = false, pending = [] /* the photos waiting in the box */, photos = [] /* every photo sent in this chat: photos[i] is Photo i + 1 */, project = host.projectKey();
  let run = null; /* the answer being built: { list, count } */
  let wasBlocked = false, busyTimer = null, resetAfter = false, photoSeq = 0, decoding = 0, ready = false; /* ready: the last answer built a shot (the launcher says so while hidden) */
  let parked = null; /* the busy card's own look at its shot: stops its countdown once another shot, take or project is in front, and keeps its words true */
  let busyTries = 0; /* automatic retries of the current message while Anthropic is busy */
  let blindSaid = false; /* this chat already said it has stopped sending pictures */

  /* ---- launcher (top bar) ---- */
  const lText = el('span', { text: 'Assistant' }), lIcon = icon('chat'), lDot = el('span.aiDot', { hidden: true, 'aria-hidden': 'true' });
  const launcher = el('button', { type: 'button', id: 'bAssist', title: 'Assistant: build a scene from a description or a photo (Ctrl+K)', 'aria-expanded': 'false', on: { click: () => toggle() } }, lIcon, lText, lDot);

  /* ---- popup ---- */
  const btnNew = el('button.aiHb', { type: 'button', hidden: true, title: 'Start a new chat (the scene stays as it is)', on: { click: () => newChat() } }, 'New chat'); /* shown with the chat (a key saved) */
  const btnHide = el('button.aiHb', { type: 'button', title: 'Hide the assistant (the chat keeps going; Ctrl+K brings it back)', on: { click: () => hide() } }, 'Hide');
  const ctx = el('div.aiCtx', { hidden: true });
  const models = host.models || [];
  const modelSel = el('select.aiModel', { hidden: true, 'aria-label': 'Model', title: 'Which Claude model answers. A new choice applies from the next new chat.', on: { change: () => { host.setModel(modelSel.value); paintCtx(); } } },
    ...models.map(m => el('option', { value: m.id, text: m.name })));
  const stText = el('span', { text: 'Thinking…' }), stTime = el('span.aiTime');
  const stCost = el('span.aiRun', { title: 'About what this answer has cost so far on your Anthropic account' }); /* counts up as each reply comes in */
  const statusLine = el('div.aiStatus', { hidden: true, role: 'status' }, spinner(), stText, stCost, stTime);
  const body = el('div.aiBody');
  const thread = el('div.aiThread', { role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  const box = el('textarea.aiText', { rows: '1', 'aria-label': 'Message to the assistant', placeholder: 'Describe a scene, or paste or drop photos', spellcheck: 'true', maxlength: String(MAX_CHARS) });
  const longNote = el('p.aiNote.aiLong', { hidden: true, role: 'status', text: 'A message can be up to 20,000 characters. Anything past that was left out.' });
  const file = el('input', { type: 'file', accept: IMG_TYPES.join(','), multiple: true, hidden: true });
  const btnPhoto = el('button.aiIb', { type: 'button', title: 'Add photos (up to 5; you can also paste them)', 'aria-label': 'Add photos', on: { click: () => file.click() } }, icon('photo'));
  /* Show me options: on, the next message asks for 2 or 3 versions to try (make_options); it turns off once that message is sent */
  const btnOpts = el('button.aiOpt', { type: 'button', 'aria-pressed': 'false', title: 'Show me options: the next message asks for 2 or 3 versions to try, each as a take', on: { click: () => setOpts(btnOpts.getAttribute('aria-pressed') !== 'true') } }, 'Options');
  function setOpts(on) { btnOpts.setAttribute('aria-pressed', on ? 'true' : 'false'); btnOpts.classList.toggle('on', on); }
  const optionsAsk = () => { const on = btnOpts.getAttribute('aria-pressed') === 'true'; setOpts(false); return on ? OPTIONS_ASK : ''; }; /* once: the toggle turns off as the message goes */
  const btnSend = el('button.aiSend', { type: 'button', title: 'Send (Enter)', 'aria-label': 'Send', on: { click: () => submit() } }, icon('send'));
  const btnStop = el('button.aiStop', { type: 'button', hidden: true, on: { click: () => stop() } }, icon('stop'), 'Stop');
  const att = el('div.aiAtt', { hidden: true });
  const comp = el('div.aiComp', null, att, longNote, el('div.aiBox', null, btnPhoto, btnOpts, box, btnSend, btnStop), file); /* one row: the box grows only as the text does */
  const drop = el('div.aiDrop', { hidden: true }, icon('photo', 'big'), 'Drop photos here', el('small', { text: 'JPG, PNG or WebP, up to 5' }));
  const title = el('b', { text: 'Assistant' }), chatSum = el('span.aiSum', { hidden: true }); /* what this chat has cost so far */
  /* Chat | Memory (memory between chats; not on the setup screen) */
  const tabChat = el('button', { type: 'button', role: 'tab', id: 'aiTabChat', 'aria-controls': 'aiPanel', 'aria-selected': 'true', on: { click: () => showPage('chat') } }, 'Chat');
  const tabMem = el('button', { type: 'button', role: 'tab', id: 'aiTabMem', 'aria-controls': 'aiPanel', 'aria-selected': 'false', tabindex: '-1', title: 'What the assistant remembers between chats', on: { click: () => showPage('memory') } }, 'Memory');
  const tabs = el('div.aiTabs', { role: 'tablist', 'aria-label': 'Assistant pages', hidden: true, on: { keydown: e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); e.stopPropagation();
    const to = page === 'chat' && !tabMem.disabled ? 'memory' : 'chat'; showPage(to); (to === 'chat' ? tabChat : tabMem).focus();
  } } }, tabChat, tabMem);
  const pop = el('section', { id: 'assistant', role: 'dialog', 'aria-label': 'Assistant', hidden: true },
    el('header', null, title, chatSum, models.length > 1 ? modelSel : null, btnNew, btnHide), tabs, ctx, body, statusLine, comp, drop); /* the working line sits just above the message box, where the eye is after sending (Ali, 2026-12-05) */
  document.body.append(pop);

  /* ---- placement: over the right panel, between the top bar and the timeline ---- */
  function place() {
    const top = document.getElementById('top'), tl = document.getElementById('tl');
    const t = top ? top.getBoundingClientRect().bottom : 0, b = tl && tl.offsetParent ? tl.getBoundingClientRect().top : innerHeight;
    pop.style.bottom = Math.max(6, innerHeight - b + 6) + 'px';
    pop.style.maxHeight = Math.max(240, b - t - 12) + 'px';
  }
  addEventListener('resize', () => { if (open) place(); });
  /* the timeline grows and shrinks (Tracks open, Still mode): stay above it */
  if (typeof ResizeObserver === 'function') { const tl = document.getElementById('tl'); if (tl) new ResizeObserver(() => { if (open) place(); }).observe(tl); }

  /* ---- open, hide ---- */
  /* the box or button to use next takes the keyboard once it is drawn, never from a window that opened over the assistant meanwhile (Escape would close
     the assistant behind Settings and leave Settings open) */
  const focusSoon = get => setTimeout(() => { if (open && !document.querySelector('.modal:not(.hidden)')) get().focus(); }, 0);
  async function show() {
    pop.hidden = false; open = true; unseen = false; place(); paintLauncher();
    if (!agent.busy) await setView(); /* a key saved or removed in Settings meanwhile */
    if (view === 'chat') focusSoon(() => box);
  }
  function hide() { if (host.preview) host.preview(null); open = false; pop.hidden = true; paintLauncher(); if (pop.contains(document.activeElement)) launcher.focus(); }
  function toggle() { if (host.blocked()) return; if (open) hide(); else show(); }

  /* setup (no key) or the chat */
  async function setView() {
    const st = await ai.status();
    if (view === 'link') return; /* the Claude steps stay until Back */
    if (!st.hasKey) { if (view !== 'setup' && view !== 'ways') (conn ? showWays : showSetup)(st); return; }
    if (view === 'chat') return;
    view = 'chat'; modelSel.hidden = btnNew.hidden = false; tabs.hidden = !host.memory; page = 'chat'; paintTabs(); body.replaceChildren(thread); comp.hidden = false;
    if (!thread.childElementCount) emptyState();
    else if (thread.querySelector('.aiMe')) { paintCtx(); ctx.hidden = false; }
  }

  /* the screens before the chat: nothing to pick or restart yet */
  const bare = () => { comp.hidden = true; ctx.hidden = true; tabs.hidden = true; modelSel.hidden = btnNew.hidden = true; body.removeAttribute('role'); body.removeAttribute('aria-labelledby'); };
  /* no key yet, and this copy can link to the Claude app: the two ways in */
  function showWays(st) {
    view = 'ways'; bare();
    const plan = el('button.aiPrimary', { type: 'button', on: { click: () => showLink() } }, 'Use your Claude plan');
    body.replaceChildren(el('div.aiEmpty.aiSetup', null,
      el('h3', { text: 'Describe a shot, get a scene' }),
      el('p.aiEx', { text: 'Try: "Two people talk across a caf\u00e9 table. Slow push-in on her."' }),
      el('h4', { text: 'Two ways to use it' }),
      el('div.aiWay', null, plan, el('p', { text: 'You chat in the Claude desktop app, and Claude builds here while you watch. No API key.' })),
      el('div.aiWay', null, el('button.aiLine', { type: 'button', on: { click: () => showSetup(st) } }, 'Use an API key'), el('p', { text: 'You chat right here in ShotRef. Anthropic bills you for each request.' }))));
    focusSoon(() => plan);
  }
  /* the Claude steps (also from Settings, with or without a key): add ShotRef to the Claude app, then ask Claude for a shot */
  let linkPaint = null;
  async function showLink() {
    if (!conn || host.blocked()) return;
    if (agent.busy) { host.toast('Wait for this answer to finish.', null, 'bad'); return; }
    if (!open) { pop.hidden = false; open = true; unseen = false; place(); paintLauncher(); }
    const st = await conn.status();
    view = 'link'; bare(); page = 'chat';
    const state = el('p.aiLinkState', { role: 'status' });
    let was = !!st.connected;
    linkPaint = s => {
      if (view !== 'link') return;
      const on = !!s.connected && !s.error;
      state.classList.toggle('aiBad', !!s.error);
      if (s.error) state.replaceChildren(s.error);
      else if (s.on && !s.connected) state.replaceChildren(spinner(), 'Waiting for Claude to connect\u2026');
      else state.replaceChildren();
      state.hidden = !state.firstChild;
      /* connected: a small badge takes the Add button's place, and the install notes have done their job */
      badge.hidden = !on; for (const b of [add, getApp]) if (b) b.hidden = on; howTo.hidden = on; step1.classList.toggle('done', on);
      if (on) { msg.textContent = ''; msg.classList.remove('aiBad'); }
      if (s.connected && !was) host.toast((s.client || 'Claude') + ' is connected to ShotRef.', 3500, 'ok');
      was = !!s.connected; byHand.hidden = !s.file || on;
    };
    const msg = el('p.aiNote', { role: 'status' });
    const install = async btn => {
      btn.disabled = true; msg.classList.remove('aiBad'); msg.textContent = 'Getting the connector ready\u2026';
      const r = await conn.install(); btn.disabled = false;
      if (!r || !r.ok) { msg.classList.add('aiBad'); msg.textContent = (r && r.error) || 'Couldn\'t add ShotRef to Claude.'; return; }
      const where = r.downloads === false ? 'The connector file, ShotRef.mcpb, is saved in ShotRef\'s own folder: use Show the file.' : 'The connector file, ShotRef.mcpb, is in your Downloads folder.';
      msg.textContent = r.how === 'opened' ? '' /* the waiting line says it */ : r.how === 'failed' ? 'Claude didn\'t start. Open Claude yourself and add the file by hand. ' + where : where;
      linkPaint(await conn.status());
    };
    const add = el('button.aiPrimary', { type: 'button', on: { click: () => install(add) } }, 'Add ShotRef to Claude');
    const getApp = st.claude ? null : el('button.aiPrimary', { type: 'button', on: { click: () => conn.open('claude') } }, 'Get the Claude app');
    const badge = el('span.aiBadge', { hidden: true }, icon('tick'), 'Connected');
    const howTo = el('p', { text: 'The Claude desktop app opens and asks to install ShotRef. Choose Install.' });
    const byHand = el('p.aiNote', { hidden: !st.file }, 'If Claude doesn\'t ask: in Claude, open Settings, then Extensions, and drop the file in. ', el('button.aiLink', { type: 'button', on: { click: () => conn.showFile() } }, 'Show the file'));
    const noApp = el('button.aiLine', { type: 'button', on: { click: () => install(noApp) } }, 'I have it: get the connector file');
    const step1 = st.claude
      ? el('li', null, el('b', { text: 'Add ShotRef to Claude' }), el('div.aiBtns', null, add, badge), howTo, msg, byHand, state)
      : el('li', null, el('b', { text: 'Get the Claude desktop app' }), el('p', { text: 'ShotRef didn\'t find it on this computer. It is free to download; building with it uses your Claude plan.' }),
        el('div.aiBtns', null, getApp, badge, el('button.aiLine', { type: 'button', on: { click: () => showLink() } }, 'Check again'), noApp), msg, byHand, state);
    const ask = el('span', { text: LINK_ASK });
    const copy = el('button.aiLine', { type: 'button', on: { click: async () => {
      try { await navigator.clipboard.writeText(LINK_ASK); host.toast('Copied. Paste it into Claude.', null, 'ok'); copy.replaceChildren(icon('tick'), 'Copied'); clearTimeout(copy.t); copy.t = setTimeout(() => copy.replaceChildren(icon('copy'), 'Copy'), 1800); }
      catch (e) { const r = document.createRange(); r.selectNodeContents(ask); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); host.toast('Press Ctrl+C to copy it.', null, 'info'); }
    } } }, icon('copy'), 'Copy');
    body.replaceChildren(el('div.aiEmpty.aiSetup.aiLinkSetup', null,
      el('h3', { text: 'Use ShotRef with your Claude plan' }),
      el('p', { text: 'You type in the Claude desktop app. Claude builds your scene here, and you watch it happen.' }),
      duoPicture(),
      el('ol.aiSteps', null, step1,
        el('li', null, el('b', { text: 'Ask Claude for a shot' }), el('div.aiAsk', null, ask, copy),
          el('p', { text: 'The first time, Claude asks before it uses ShotRef. Choose "Always allow", or it asks again for each kind of step.' }))),
      el('div.aiBtns', null, backBtn(async () => { view = null; linkPaint = null; await setView(); }))));
    linkPaint(st);
    focusSoon(() => (st.claude ? add : body.querySelector('button')));
  }
  if (conn) conn.watch(s => { if (linkPaint) linkPaint(s); });
  /* who is building from outside right now ("Claude"), or null */
  const linkBusy = () => (conn && conn.busy() ? conn.client() || 'Claude' : null);
  /* true (and says why) while that app has a turn open: ShotRef's own assistant waits, whichever way it was asked (Send, a choice, Try again) */
  const linkHold = () => { const who = linkBusy(); if (who) host.toast(who + ' is building in this scene. Wait for it to finish.', null, 'bad'); return !!who; };

  function showSetup(st) {
    view = 'setup'; bare();
    const inp = el('input.aiKey', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', id: 'aiKeyIn' });
    const msg = el('p.aiNote', { role: 'status' }), keep = keyKeeping(st, 'aiNote', () => { save.textContent = keep.save(); });
    const save = el('button.aiPrimary', { type: 'button', on: { click: async () => {
      if (!inp.value.trim()) { msg.textContent = 'Paste your key first.'; inp.focus(); return; }
      const wait = on => { save.disabled = inp.disabled = on; keep.lock(on); }; /* what is being checked can't change under it */
      wait(true); msg.textContent = 'Checking the key…';
      const r = await ai.setKey(inp.value, keep.opts()); wait(false);
      if (r && r.ok) { inp.value = ''; host.toast(keep.saved(), 3500, 'ok'); view = null; await setView(); focusSoon(() => box); }
      else { msg.textContent = (r && r.error) || keep.failed(); if (open && inp.isConnected && document.activeElement === document.body) inp.focus(); }
    } } }, keep.save());
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') save.click(); });
    /* what it does, an example, the three steps, what it costs (wording approved by Ali, 2026-12-09, UX 1.13 item 25) */
    body.replaceChildren(el('div.aiEmpty.aiSetup', null,
      el('h3', { text: 'Describe a shot, get a scene' }),
      el('p.aiEx', { text: 'Try: "Two people talk across a café table. Slow push-in on her."' }),
      el('h4', { text: 'Before you start' }),
      el('ol.aiSteps', null, el('li', { text: 'Create an Anthropic account.' }), el('li', { text: 'Add some credit to it.' }), el('li', { text: 'Create a key and paste it below.' })),
      el('p.aiCostLine', { text: 'Anthropic bills you for each request: about $1 for a typical one on the default model, less for small changes.' }),
      el('label', { for: 'aiKeyIn', text: 'API key' }), inp, keep.tick ? keep.el : null,
      el('div.aiBtns', null, save, link('account')), msg,
      keep.tick ? null : keep.el,
      conn ? el('div.aiBtns', null, backBtn(() => showWays(st))) : null));
    focusSoon(() => inp);
  }
  const link = name => el('button.aiLink', { type: 'button', on: { click: () => ai.open(name) } }, LINKS[name]);

  /* ---- the Memory page (docs/superpowers/specs/2026-12-08-ai-memory-design.md) ---- */
  let page = 'chat';
  function paintTabs() {
    for (const [t, p] of [[tabChat, 'chat'], [tabMem, 'memory']]) { t.setAttribute('aria-selected', String(page === p)); t.setAttribute('tabindex', page === p ? '0' : '-1'); }
    if (view === 'chat') { body.id = 'aiPanel'; body.setAttribute('role', 'tabpanel'); body.setAttribute('aria-labelledby', page === 'chat' ? 'aiTabChat' : 'aiTabMem'); }
  }
  function showPage(p) {
    if (view !== 'chat' || p === page) return;
    page = p; paintTabs();
    if (p === 'memory') { comp.hidden = true; ctx.hidden = true; paintMemory(); }
    else { body.replaceChildren(thread); comp.hidden = false; if (thread.querySelector('.aiMe')) { paintCtx(); ctx.hidden = false; } scroll(); if (mayFocus()) box.focus(); }
  }
  if (host.memory) host.memory.watch(() => { if (page === 'memory' && view === 'chat' && !memEditing) paintMemory(); });
  let memEditing = false;
  function memSection(about, head, where, empty) {
    const M = host.memory, list = M.list(about);
    const rows = list.map(n => {
      const txt = el('span.aiMemT', { text: n.text });
      const row = el('li.aiMemRow', null, txt);
      const edit = el('button.aiIb', { type: 'button', title: 'Edit this note', 'aria-label': 'Edit: ' + n.text, 'data-sec': about, on: { click: () => {
        memEditing = true;
        const inp = el('input.aiMemIn', { type: 'text', maxlength: '300', 'aria-label': 'Edit the note', value: n.text, 'data-sec': about });
        let done = false;
        const end = keep => { if (done) return; done = true; memEditing = false; if (keep && inp.value.trim() !== n.text) M.edit(about, n.id, inp.value); paintMemory(); };
        inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
        inp.addEventListener('blur', () => end(true));
        row.replaceChildren(inp); inp.focus(); inp.select();
      } } }, icon('edit'));
      const del = el('button.aiIb', { type: 'button', title: 'Remove this note', 'aria-label': 'Remove: ' + n.text, 'data-sec': about, on: { click: () => M.remove(about, n.id) } }, icon('x'));
      row.append(el('span.aiMemBtns', null, edit, del));
      return row;
    });
    const add = el('input.aiMemIn', { type: 'text', maxlength: '300', placeholder: 'Add a note', 'aria-label': 'Add a note ' + (about === 'person' ? 'about you' : 'for this project') });
    const msg = el('p.aiNote', { role: 'status', hidden: true });
    add.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key !== 'Enter' || !add.value.trim()) return;
      const r = M.add(about, add.value);
      if (r.error) { msg.textContent = r.error; msg.hidden = false; return; }
      add.value = ''; paintMemory(); const again = body.querySelector('.aiMemIn[data-about="' + about + '"]'); if (again) again.focus();
    });
    add.setAttribute('data-about', about);
    return el('section.aiMemSec', null, el('h4', null, head, el('small', { text: ' \u00b7 ' + where })),
      rows.length ? el('ul.aiMemList', null, rows) : el('p.aiNote', { text: empty }), add, msg);
  }
  function paintMemory() {
    const M = host.memory; if (!M) return;
    const typed = {}; for (const i of body.querySelectorAll('.aiMemIn[data-about]')) typed[i.getAttribute('data-about')] = i.value;
    const fe = document.activeElement && body.contains(document.activeElement) ? document.activeElement : null;
    const focused = fe ? fe.getAttribute('data-about') || fe.getAttribute('data-sec') : null, swFocus = !!fe && fe.id === 'aiMemOn';
    const on = M.on();
    const sw = el('input', { type: 'checkbox', id: 'aiMemOn', checked: on, on: { change: () => M.setOn(sw.checked), keydown: e => e.stopPropagation() } }); /* Space is the switch's, never Play */
    const forget = el('button.aiLink.aiForget', { type: 'button', on: { click: async () => {
      if (await host.confirm('Forget everything?', 'This removes every note about you ' + host.whereSaved() + ' and every note for this project. It can\'t be undone. A chat that already saw them keeps them until you start a new chat.', 'Forget everything')) M.clear();
    } } }, 'Forget everything');
    const any = M.list('person').length || M.list('project').length;
    body.replaceChildren(el('div.aiMem' + (on ? '' : '.off'), null,
      el('label.aiMemSw', { for: 'aiMemOn' }, el('span', { text: 'Remember between chats' }), sw),
      M.damaged && M.damaged() ? el('p.aiNote.aiBad', { role: 'status', text: M.damaged() === 'locked' ? 'Your notes about you couldn\'t be read, so memory is off until ShotRef starts again.' : 'Your notes about you couldn\'t be read, so memory was turned off. The old notes were kept beside the new ones.' }) : null,
      on ? null : el('p.aiNote', { text: 'Off: the assistant doesn\'t read these notes or keep new ones. A chat that already saw them keeps them until you start a new chat.' }),
      memSection('person', 'About you', host.whereSaved(), 'Nothing yet. Tell the assistant how you like to work, or add a note here.'),
      memSection('project', 'This project', 'saved in the file', 'Nothing yet. Notes about this project travel with its file.'),
      any ? forget : null));
    for (const i of body.querySelectorAll('.aiMemIn[data-about]')) { const v = typed[i.getAttribute('data-about')]; if (v) i.value = v; }
    if (swFocus) { const s = body.querySelector('#aiMemOn'); if (s) s.focus(); }
    else if (focused) { const i = body.querySelector('.aiMemIn[data-about="' + focused + '"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }
  }
  /* the chat's line when the assistant keeps a note: what, where, and Undo */
  function memLine(turn, m) {
    const where = m.about === 'person' ? 'Remembered about you: ' : 'Remembered for this project: ';
    const t = el('span', { text: where + '\u201c' + m.text + '\u201d' });
    const undoB = el('button.aiLink', { type: 'button', on: { click: () => { host.memory.remove(m.about, m.id); t.textContent = 'Forgot it.'; undoB.remove(); } } }, 'Undo');
    turn.append(el('p.aiMemLine', null, t, ' ', undoB));
  }

  function emptyState() {
    ctx.hidden = true;
    const fill = t => () => { box.value = t; box.focus(); autoGrow(); };
    thread.replaceChildren(el('div.aiEmpty', null,
      el('h3', { text: 'What\'s the shot?' }),
      el('p', { text: 'Describe it in your own words, or drop a location photo. I\'ll ask if anything\'s unclear, then build it on the stage.' }),
      el('div.aiStarters', null,
        ...STARTERS.map(t => el('button', { type: 'button', on: { click: fill(t) } }, icon('chat'), el('span', { text: t }))),
        el('button', { type: 'button', on: { click: () => file.click() } }, icon('photo'), el('span', { text: 'Rebuild a location from a photo' })))));
  }

  function newChat(note) {
    if (agent.busy) return;
    if (page !== 'chat') showPage('chat');
    agent.reset(); run = null; ready = false; blindSaid = false; if (host.preview) host.preview(null); clearPending(); stopCountdown(); parked = null; photos = []; if (host.reference) host.reference([]);
    thread.replaceChildren(); emptyState();
    if (note) thread.prepend(el('p.aiNote.aiSys', { text: note }));
    paintCost();
    if (mayFocus()) box.focus();
  }
  /* the box takes focus by itself only when the person is already in the popup (or nowhere): never away from the stage or a panel */
  const mayFocus = () => { const a = document.activeElement; return open && view === 'chat' && (!a || a === document.body || pop.contains(a)); };
  /* what this chat has cost so far: beside the title (updated after every reply, also while an answer runs), and in New chat's tooltip */
  function paintCost(busy = agent.busy) {
    const c = agent.cost, t = c == null ? '' : 'This chat so far: ' + money(c, true) + ' on your Anthropic account';
    btnNew.title = (busy ? 'New chat (after this answer)' : 'Start a new chat (the scene stays as it is)') + (t ? '. ' + t : '');
    chatSum.hidden = c == null; chatSum.textContent = c == null ? '' : c < 0.01 ? '<1¢' : '$' + c.toFixed(2); chatSum.title = t;
  }

  /* ---- the thread ---- */
  const scroll = () => { body.scrollTop = body.scrollHeight; };
  /* while words stream in, the thread follows them only if the person hasn't scrolled up to read */
  const nearBottom = () => body.scrollHeight - body.scrollTop - body.clientHeight <= 40;
  const follow = f => { const pin = nearBottom(); f(); if (pin) scroll(); };
  function startThread() {
    const e = thread.querySelector('.aiEmpty'); if (e) e.remove();
    paintCtx(); ctx.hidden = false;
  }
  /* project · shot · the model this chat uses (and what the next chat will use, when another is picked) */
  function paintCtx() {
    modelSel.value = host.getModel ? host.getModel() : modelSel.value;
    const name = id => (models.find(m => m.id === id) || {}).name || '';
    const now = agent.model, next = host.getModel ? host.getModel() : null;
    ctx.textContent = host.contextLine() + (now && next && next !== now ? ' · ' + name(now) + ' here, ' + name(next) + ' from the next new chat' : ''); /* the header's select already names the model */
  }
  /* a photo with its number, the one the person and the assistant call it by */
  const numbered = (im, ...more) => el('figure', { title: im.name || null }, el('img', { src: im.url, alt: im.n ? 'Photo ' + im.n : 'Photo' }), im.n ? el('span.aiNum', { text: String(im.n), 'aria-hidden': 'true' }) : null, ...more);
  function meBubble(text, imgs) {
    const b = el('div.aiMe', null, imgs && imgs.length ? el('div.aiPics' + (imgs.length === 1 ? '.one' : ''), null, ...imgs.map(im => numbered(im))) : null);
    const t = el('div.aiMeText', { text });
    b.append(t); thread.append(b);
    if (text.split('\n').length > 8 || text.length > 600) {
      t.classList.add('clip');
      b.append(el('button.aiLink', { type: 'button', on: { click: e => { t.classList.remove('clip'); e.currentTarget.remove(); } } }, 'Show all'));
    }
  }
  /* write the assistant's words into a block */
  function paintText(node, text, live) {
    node.replaceChildren();
    for (const b of parseReply(text)) {
      if (b.kind === 'p') { const p = el('p'); b.lines.forEach((ln, i) => { if (i) p.append(el('br')); p.append(...bolded(ln)); }); node.append(p); }
      else if (!live) node.append(el('div.aiChips', null, ...b.choices.map(c => el('button', { type: 'button', on: { click: () => { if (!agent.busy) send(c, null, false, false, optionsAsk()); } } }, c))));
    }
    node.hidden = !node.childElementCount;
  }

  /* the build list: one line per change, ticked once it's on the stage */
  function makeList(into) {
    const head = el('span', { text: 'Building' }), sub = el('small'), ol = el('ol'), ft = el('div.aiFt', { hidden: true });
    const now = el('li.now', null, spinner(), el('span', { text: stText.textContent || 'Working…' }));
    ol.append(now);
    const box = el('div.aiList', null, el('div.aiHd', null, head, sub), ol, ft);
    into.append(box);
    return { box, head, sub, ol, ft, now, done: 0, bad: 0 };
  }
  /* a failed call shows why under it; when the same kind of call then works, it was a first try the assistant fixed, so it goes quiet */
  function listLine(L, r, name) {
    const ok = r.ok;
    const li = el('li', { class: ok ? 'done' : 'bad' }, icon(ok ? 'tick' : 'x'), el('span', { text: r.say || (ok ? 'Done' : 'Couldn\'t do that') }));
    if (!ok && r.why) { li.append(el('small.aiWhy', { text: r.why })); li.dataset.tool = name || ''; }
    if (ok && name) for (const b of L.ol.querySelectorAll('li.bad[data-tool="' + name + '"]')) { b.className = 'fixed'; b.firstChild.replaceWith(icon('tick')); const w = b.querySelector('.aiWhy'); if (w) w.textContent = 'Fixed on the next try. ' + w.textContent; }
    L.ol.insertBefore(li, L.now);
    if (ok) L.done++; else L.bad++;
    L.sub.textContent = L.done + (L.done === 1 ? ' change' : ' changes');
  }
  function closeList(L, res, moved, at) {
    L.now.remove();
    const stopped = !res.ok && (res.code === 'cancelled' || res.code === 'rounds' || res.built);
    L.head.textContent = stopped ? 'Stopped' : res.built ? 'Shot ready' : 'Not built';
    L.box.classList.toggle('ready', !stopped && !!res.built);
    const step = res.built && !moved ? agent.lastStep : null, n = L.done + (L.done === 1 ? ' change' : ' changes');
    L.sub.textContent = !res.built ? 'nothing changed' : step != null ? n + ' · one undo step' : n;
    /* Play shot first and clear: watching it is what comes next */
    if (res.built && !moved && host.play) { const b = el('button.aiPlay', { type: 'button', on: { click: () => { host.play(at); refreshPlay(); } } }, icon('play'), 'Play shot'); b._at = at; L.ft.append(b); }
    if (step != null) {
      const u = el('button.aiQuiet', { type: 'button', on: { click: () => { if (!agent.busy && host.historyAt() === step) { host.undo(); refreshUndo(); box.focus(); } } } }, icon('undo'), 'Undo this');
      u.dataset.undo = '1'; u._step = step;
      L.ft.append(u);
    }
    /* a clean build: the result and its actions first, the changes one click away (a failure that was never fixed keeps the list open) */
    if (!stopped && res.built && !L.ol.querySelector('li.bad')) {
      L.ol.hidden = true;
      const more = el('button.aiQuiet.aiMore', { type: 'button', 'aria-expanded': 'false', on: { click: () => { L.ol.hidden = !L.ol.hidden; more.setAttribute('aria-expanded', String(!L.ol.hidden)); more.textContent = L.ol.hidden ? 'Changes' : 'Hide changes'; } } }, 'Changes');
      L.ft.append(more);
    }
    if (res.cost != null) L.ft.append(el('span.aiCost', { text: money(res.cost), title: 'About what this answer cost on your Anthropic account' }));
    L.ft.hidden = !L.ft.childElementCount; refreshUndo(); refreshPlay();
  }
  /* a result card's own shot: played wherever the person is now; off, saying why, while it is not in this take or is gone */
  const offWhy = w => (w.at === 'take' ? 'This shot is in ' + w.name + '. Open that take first' : w.at === 'gone' ? 'This shot was deleted' : null);
  function refreshPlay() {
    for (const b of thread.querySelectorAll('.aiPlay')) { const w = host.placeOf(b._at), no = offWhy(w); b.disabled = !!no; b.title = no || (w.at === 'away' ? 'Open ' + w.name + ' and play it from the start' : 'Play the shot from the start'); }
  }
  /* suggest_angles: a row per angle (its picture, name and why). Pointing at a row (or focusing it) shows it in the camera picture; only its
     own button adds it, as a new shot */
  function angleBlock(into, angles) {
    const at = host.place(); /* the shot they were made for */
    const rows = angles.map(a => {
      const add = el('button.aiLine', { type: 'button', on: { click: () => {
        if (agent.busy || isAdded(add)) return;
        const got = host.addAngle(a, at); if (!got) return;
        add.dataset.shot = got.id || ''; add.dataset.name = got.name; refreshAngles();
      } } });
      const pv = () => { if (!agent.busy) host.preview({ ...a.pose, name: a.name }, at); }, off = e => { if (!e.relatedTarget || !row.contains(e.relatedTarget)) host.preview(null); };
      const row = el('div.aiAngle', { tabindex: '0', 'aria-label': a.name + (a.why ? '. ' + a.why : '') + '. Preview in the camera picture', on: { mouseenter: pv, focusin: pv, mouseleave: off, focusout: off } },
        el('img', { src: a.img, alt: '' }), el('div', null, el('b', { text: a.name }), a.why ? el('span', { text: a.why }) : null, add));
      return row;
    });
    const block = el('div.aiAngles', null, el('p.aiNote'), ...rows); block._at = at; into.append(block);
    refreshAngles();
  }
  /* added while its shot exists: an Undo makes the card addable again, a Redo brings "Added" back */
  const isAdded = b => !!b.dataset.name && (!host.hasShot || !b.dataset.shot || host.hasShot(b.dataset.shot));
  function refreshAngles() {
    const nm = host.nextShotName ? host.nextShotName() : 'a new shot';
    for (const c of thread.querySelectorAll('.aiAngles')) {
      const w = host.placeOf(c._at), no = offWhy(w), n = c.querySelectorAll('.aiAngle').length, note = c.firstChild;
      const t = n + ' camera angles. ' + (no ? no + '.' : w.at === 'away' ? 'Open ' + w.name + ' to preview them.' : 'Point at one to preview it in the camera picture.');
      if (note.textContent !== t) note.textContent = t;
      for (const b of c.querySelectorAll('.aiAngle .aiLine')) { b._off = !!no; b.title = no || ''; }
    }
    for (const b of thread.querySelectorAll('.aiAngle .aiLine')) {
      const on = isAdded(b), t = on ? 'Added as ' + b.dataset.name : 'Add as ' + nm;
      b.disabled = on || agent.busy || b._off; b.classList.toggle("added", on);
      if (b.textContent !== t) b.replaceChildren(...(on ? [icon('tick')] : []), t);
    }
  }
  function refreshUndo() {
    for (const u of thread.querySelectorAll('.aiFt button[data-undo]')) {
      const ok = !agent.busy && host.historyAt() === u._step;
      u.disabled = !ok; u.title = ok ? 'Undo everything this answer built' : agent.busy ? 'Wait for this answer to finish' : 'Undo the later changes first';
    }
  }

  /* ---- errors, inline ---- */
  const ERR = {
    offline: ['Couldn\'t reach Anthropic', 'Check your internet connection, then try again.'],
    credit: ['Your Anthropic account is out of credit', 'Add credit on Anthropic\'s site, then try again.'],
    busy: ['Anthropic is busy right now', ''],
    key: ['Anthropic didn\'t accept the API key', 'Check the key in Settings, then try again.'],
    nokey: ['No API key yet', 'Add your Anthropic API key to use the assistant.'],
    model: ["This model isn't available", "Your API key can't use it, or Anthropic has retired it. Choose another model at the top of this window, then start a new chat."],
    refusal: ['I can\'t help with that one.', 'Try describing the scene a different way.'],
    stalled: ['Anthropic stopped answering', 'It went quiet, so I stopped waiting. Try again; if it keeps happening, check status.anthropic.com.'],
    long: ['This chat is full', 'Start a new chat to carry on. The scene stays as it is.'],
    inflight: ['ShotRef is still finishing your last message', 'Wait a moment, then try again.'],
    budget: ['Paused to keep the cost down', ''],
    toolong: ['That reply ran too long', 'One reply went on for over 12 minutes, so I stopped it. Try a smaller step, or try again.'],
    nolink: ['The assistant lost its connection', 'ShotRef heard nothing back for 4 minutes, so it stopped waiting. Try again; if it keeps happening, close ShotRef and open it again.'],
  };
  /* again: send it again (or carry on from where it stopped); carry: "Keep going" after the cost pause */
  function errorCard(res, again, carry) {
    const [title, text] = ERR[res.code] || ['Something went wrong', String(res.error || 'The assistant ran into a problem.')];
    const changed = res.built ? ' What\'s built stays, or undo it in one go.' : ' Nothing on the stage changed.';
    const quiet = res.code === 'refusal' || (res.code === 'long' && !res.built); /* "the scene stays as it is" already says it */
    const p = el('p', { text: (text ? text + ' ' : '') + (quiet ? '' : changed.trim()) });
    const btns = el('div.aiBtns');
    const card = el('div.aiErr', { role: 'alert' }, el('b', null, icon('warn'), title), p, btns);
    const tryBtn = (label, go = again) => el('button.aiLine', { type: 'button', on: { click: () => { if (agent.busy || host.blocked() || linkHold()) return; stopCountdown(); card.remove(); go(); } } }, label);
    if (res.code === 'credit') btns.append(el('button.aiLine', { type: 'button', on: { click: () => ai.open('billing') } }, 'Add credit'), tryBtn('Try again'));
    else if (res.code === 'key' || res.code === 'nokey') btns.append(el('button.aiLine', { type: 'button', on: { click: () => host.openSettings() } }, 'Open Settings'), tryBtn('Try again'));
    else if (res.code === 'long' || res.code === 'model') btns.append(el('button.aiLine', { type: 'button', on: { click: () => { if (!agent.busy) newChat(); } } }, 'New chat'));
    else if (res.code === 'budget') {
      const lim = typeof res.limit === 'number' ? res.limit : 2;
      const spent = typeof res.spent === 'number' ? res.spent : res.cost; /* with the tries before it (a retry carries the limit on) */
      p.textContent = 'This answer has cost ' + (spent != null ? money(spent, true) : 'over $' + lim.toFixed(2)) + ' so far, more than the $' + lim.toFixed(2) + ' set for one answer, so I paused.' + changed;
      btns.append(tryBtn('Keep going', carry || again));
    } else if (res.code === 'busy' && busyTries < BUSY_TRIES) {
      let n = Math.round(Math.min(120, Math.max(20, typeof res.wait === 'number' ? res.wait : 20))); const t = el('span', { text: String(n) }); /* Anthropic's own "retry after" when it gives one */
      const retry = () => { busyTries++; again(); }, btn = tryBtn('Try now', retry), at = host.place(); let still = true;
      /* the countdown is for the shot the message was about: once that is not the one in front it stops for good (coming back doesn't start it
         again), and the message waits for a click. It rests while the scene is taken (an export, Compare, a tour, a recording): the shot in
         front may not be the person's then, and nothing may be sent. True when it has stopped or rests */
      parked = () => {
        if (host.blocked()) return true;
        const w = host.placeOf(at); if (still && w.at === 'here') return false;
        if (still) { still = false; stopCountdown(); btn.textContent = 'Try again'; }
        const s = 'I stopped trying when you opened another ' + (w.at === 'take' ? 'take' : 'shot') + '.' + (w.at === 'away' ? ' Try again still works on ' + w.name + '.' : w.at === 'here' ? '' : ' Try again works on the shot you have open now.') + (res.built ? changed : '');
        if (p.textContent !== s) p.textContent = s;
        return true;
      };
      p.replaceChildren('Trying again in ', t, ' s.', res.built ? changed : ''); btns.append(btn);
      busyTimer = setInterval(() => { if ((parked && parked()) || (n <= 1 && linkBusy())) return; /* (another app is building: the retry waits for it) */ n--; t.textContent = String(n); if (n <= 0) { stopCountdown(); if (agent.busy) { p.textContent = 'Not retried: a newer message went first.'; return; } card.remove(); retry(); } }, 1000);
    } else if (res.code === 'busy') { p.textContent = 'It\'s still busy after ' + BUSY_TRIES + ' tries. Wait a minute, then try again.' + changed; btns.append(tryBtn('Try again')); }
    else if (res.code === 'request') { if (res.retryable) btns.append(tryBtn('Try again')); }
    else if (res.code !== 'refusal') btns.append(tryBtn('Try again'));
    btns.hidden = !btns.childElementCount;
    return card;
  }
  function stopCountdown() { if (busyTimer) { clearInterval(busyTimer); busyTimer = null; } }
  /* a newer message goes first: older error cards can't retry any more (they'd act on a newer conversation) */
  function retireErrors() {
    stopCountdown(); parked = null;
    for (const c of thread.querySelectorAll('.aiErr')) { const b = c.querySelector('.aiBtns'); if (b && !b.hidden) { b.hidden = true; c.append(el('p.aiNote', { text: 'Not retried: a newer message went first.' })); } }
  }

  /* ---- sending ---- */
  /* again: a retry or Keep going of the last answer: it stays on that answer's shot and its cost limit carries on, unless renew (Keep going) */
  /* extra: words the assistant reads before the message but the chat doesn't show (the Options toggle's request) */
  async function send(text, imgs, again = false, renew = false, extra = '') {
    text = String(text || '').trim();
    imgs = imgs && imgs.length ? imgs : null;
    if ((!text && !imgs) || agent.busy || linkHold()) return;
    if (imgs && !again) { for (const im of imgs) { photos.push(im); im.n = photos.length; } if (host.reference) host.reference(photos.map(p => p.url)); } /* numbered for the whole chat */
    if (!again) busyTries = 0; /* a new message gets its own automatic retries */
    retireErrors();
    startThread();
    for (const c of thread.querySelectorAll('.aiChips')) c.remove(); /* an answered question's choices go */
    if (!again) meBubble(text, imgs);
    const bubble = again ? null : thread.lastElementChild;
    const turn = el('div.aiAi'); thread.append(turn);
    const pre = el('div.aiTxt', { hidden: true }); turn.append(pre);
    let cur = pre, buf = '', L = null, lastSt = null, before = null;
    let thought = null, shownTh = null, reviewing = false, drafts = null, draftText = ''; /* drafts: the words hidden while the finished shot is checked */ /* the thinking's latest heading, the last one put in the build list, and the final check running */
    run = { get count() { return L ? L.done : 0; } };
    const ms0 = agent.messages, n0 = ms0.length - (ms0.length && ms0[ms0.length - 1].role === 'system' ? 1 : 0), proj = project, /* the ask takes a trailing ShotRef note off first */ live0 = () => turn.isConnected;
    setBusy(true); scroll();
    /* each photo goes with its number, so "photo 2 is the car" reads the same to the assistant as to the person */
    const images = imgs ? imgs.flatMap(im => [{ type: 'text', text: 'Photo ' + im.n + ':' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: im.b64 } }]) : undefined;
    let res;
    try { res = await agent.ask(extra + (text || (imgs && imgs.length > 1 ? 'Build a scene from these photos.' : 'Build a scene from this photo.')), {
      images, continue: again, renew,
      onCost: c => { if (!live0()) return; stCost.textContent = c >= 0.01 ? '$' + c.toFixed(2) + ' so far' : ''; paintCost(); },
      onStatus: (st, name) => {
        if (st === 'thought') thought = name;
        if (st === 'checking') reviewing = true;
        if (st === 'checking' && live0()) { /* the finished shot is being checked: the draft words step aside (the build list stays); they come back if the answer stands */
          if (!drafts) { drafts = [...turn.querySelectorAll('.aiTxt')]; draftText = buf; for (const b of drafts) b.hidden = true; cur = el('div.aiTxt', { hidden: true }); turn.append(cur); }
          buf = '';
        }
        if (st === 'resumed') { if (!before) return; [st, name] = before; before = null; } else if (st === 'quiet') before = before || lastSt; else lastSt = [st, name]; /* back from a quiet spell: what it was doing before */
        stText.textContent = statusWords(st, name); if (L) L.now.lastChild.textContent = stText.textContent; },
      onText: d => follow(() => { buf += d; if (reviewing && /^[\s\p{P}\p{S}]*(o|ok([^\p{L}\p{N}][\s\S]*)?)?$/iu.test(buf)) return; paintText(cur, buf, true); }), /* the check's "OK" (or "OK, it reads well") never shows: the answer stands, and the final paint shows whatever does */
      onTool: (name, r) => {
        if (r && r.ok && r.mem && host.memory) follow(() => memLine(turn, r.mem));
        const angles = name === 'suggest_angles' && r && r.ok && Array.isArray(r.angles);
        if (!r || (!r.say && !angles)) return; /* look_at_scene says nothing */
        follow(() => {
          if (angles) { const old = turn.querySelector('.aiAngles'); angleBlock(turn, r.angles); if (old) old.remove(); } /* asked again in the same answer (one angle fixed): the new set replaces the old */
          else {
            if (!L) L = makeList(turn);
            /* the plan step that led to this change, once, above it: what it set out to do reads with what it did */
            if (r.ok && thought && thought !== shownTh) { L.ol.insertBefore(el('li.th', { text: thought.replace(/[.!?…\s]+$/, '') }), L.now); shownTh = thought; }
            listLine(L, r, name);
          }
          /* the words after the list start in a block of their own; words between two rounds stay where they were said */
          if (cur === pre || buf.trim()) { if (cur !== pre) paintText(cur, buf, false); cur = el('div.aiTxt', { hidden: true }); turn.append(cur); }
          buf = ''; paintText(cur, '', true);
        });
        paintLauncher();
      },
    }); } catch (e) { console.error('ShotRef AI: the answer failed', e); res = { ok: false, code: 'other', error: 'The assistant ran into a problem (' + String(e && e.message || e).slice(0, 200) + ').', built: false, cost: null }; }
    run = null;
    const pin = nearBottom();
    const moved = proj !== project || resetAfter; /* another project opened meanwhile: nothing here to undo */
    if (L) closeList(L, res, moved, host.place());
    if (res.ok && drafts && drafts.length && String(res.text).trim() === draftText.trim()) { /* the answer stood the check: its words come back where they were said */
      cur.remove(); cur = drafts[drafts.length - 1];
      for (const b of drafts) b.hidden = !b.childElementCount;
      paintText(cur, res.text, false);
    } else if (res.ok) { if (drafts) for (const b of drafts) b.remove(); paintText(cur, res.text, false); }
    else {
      paintText(cur, buf, false);
      if (res.code === 'cancelled' && !res.built && agent.messages.length === n0 && bubble && !again) {
        /* stopped before any answer: the message was never sent, so it goes back into the box */
        if (!box.value.trim() && !pending.length && !decoding) { bubble.remove(); turn.remove(); box.value = text; autoGrow(); if (imgs) restorePending(unnumber(imgs)); if (extra) setOpts(true); }
        else { turn.append(el('p.aiNote', { text: 'Stopped before it was sent.' }), el('div.aiBtns', null, el('button.aiLine', { type: 'button', on: { click: e => { if (agent.busy) return; e.currentTarget.parentNode.remove(); send(text, imgs, true, false, extra); } } }, 'Send it again'))); }
      } else if (res.code === 'cancelled' || res.code === 'rounds') {
        turn.append(el('p.aiNote', { text: res.code === 'rounds' ? 'I hit my step limit, so I stopped there. What\'s built stays, or undo it in one go.' : 'Stopped. ' + (res.built ? 'What\'s built stays.' : 'Nothing on the stage changed.') }));
      } else {
        /* part of it was answered (and maybe built): carry on from there instead of asking for it all again */
        const partial = agent.messages.length > n0;
        /* the key went before anything was said or built: the message waits in the box for a key. Once the answer had begun, the turn
           (its build list and Undo this) stays, with the key card under it */
        if (res.code === 'nokey' && !partial && !res.built && !(res.text && res.text.trim()) && !L) { setBusy(false); if (bubble) bubble.remove(); turn.remove(); if (!box.value.trim()) { box.value = text; autoGrow(); } if (imgs && !pending.length) restorePending(unnumber(imgs)); view = null; return setView(); }
        turn.append(errorCard(res, () => partial ? send('Please carry on from where you stopped.', null, true) : send(text, imgs, true, false, extra), () => partial ? send('Carry on.', null, true, true) : send(text, imgs, true, true, extra))); /* paused before anything was answered: Keep going sends the message itself */
      }
    }
    if (res.blind && !blindSaid && turn.isConnected) { /* the chat holds as many pictures as one request can carry: it goes on without looking */
      blindSaid = true;
      turn.append(el('p.aiNote', { text: 'This chat holds too many pictures, so I can no longer look at the shot. Start a new chat to let me see it again; the scene stays as it is.' }),
        el('div.aiBtns', null, el('button.aiLine', { type: 'button', on: { click: () => { if (!agent.busy) newChat(); } } }, 'New chat')));
    }
    if (turn.isConnected && !turn.querySelector('.aiTxt:not([hidden]), .aiList, .aiErr, .aiNote')) turn.remove();
    setBusy(false);
    if (resetAfter) { resetAfter = false; newChat('New project, new chat.'); }
    ready = !!(res.ok && res.built);
    if (!open) unseen = true;
    paintLauncher(); refreshUndo(); if (pin) scroll();
    if (mayFocus()) box.focus();
  }
  function submit() {
    if (agent.busy || decoding) return;
    if (linkHold()) return; /* the message stays in the box */
    const t = box.value, imgs = pending.slice();
    if (!t.trim() && !imgs.length) return;
    const extra = optionsAsk();
    box.value = ''; autoGrow(); clearPending();
    send(extra ? t.slice(0, MAX_CHARS - extra.length) : t, imgs, false, false, extra); /* the request and the message together stay within the limit */
  }
  function stop() { agent.stop(); ai.cancel(); }
  /* the working line above the message box: what it is doing and for how long (the seconds count, nothing else moves but the spinner) */
  let stTimer = null, stStart = 0;
  function working(on) {
    statusLine.hidden = !on; clearInterval(stTimer); stTimer = null;
    if (!on) return;
    stText.textContent = 'Reading your message…'; stStart = Date.now(); stTime.textContent = ''; stCost.textContent = '';
    stTimer = setInterval(() => { const s = Math.round((Date.now() - stStart) / 1000); stTime.textContent = s >= 3 ? s + ' s' : ''; }, 1000);
  }
  function setBusy(on) {
    working(on);
    if (on && host.preview) host.preview(null);
    btnSend.hidden = on; btnStop.hidden = !on; btnNew.disabled = on; btnPhoto.disabled = on; btnOpts.disabled = on;
    if (on && page === 'memory') showPage('chat'); /* an automatic retry while the Memory page is open: back to the answer */
    tabMem.disabled = on; tabMem.title = on ? 'Wait for this answer to finish' : 'What the assistant remembers between chats';
    if (host.busy) host.busy(on); /* the options bar under the stage waits while an answer runs */
    if (on) drop.hidden = true; /* no photo goes in while an answer runs */
    paintCost(on);
    box.placeholder = on ? 'Type your next note' : thread.querySelector('.aiChips') ? 'Answer, or tap a choice' : thread.querySelector('.aiList') ? 'Ask for a change to this shot' : 'Describe a scene, or paste or drop photos';
    paintSend();
    for (const b of thread.querySelectorAll('.aiChips button')) b.disabled = on;
    refreshAngles();
    if (!box.value) autoGrow(); /* the placeholder changed */
  }

  /* ---- photos ---- */
  /* photos from the button, a drop or a paste: up to PER_MSG wait in the box, shrunk to what the model reads, in the order given */
  async function takePhotos(list) {
    const fs = [...(list || [])].filter(Boolean);
    if (!fs.length) return;
    const ok = fs.filter(f => IMG_TYPES.includes(f.type)), room = PER_MSG - pending.length - decoding;
    if (!ok.length) { host.toast('Use a JPG, PNG or WebP photo.', null, 'bad'); return; }
    if (room <= 0) { host.toast('Up to ' + PER_MSG + ' photos in one message. Send these first, then add more.', null, 'bad'); return; }
    const use = ok.slice(0, room);
    if (ok.length > room) host.toast('Up to ' + PER_MSG + ' photos in one message: the first ' + room + ' were added.', 4000, 'bad');
    else if (ok.length < fs.length) host.toast('Only JPG, PNG and WebP photos were added.', 4000, 'bad');
    const my = photoSeq; decoding += use.length; btnSend.disabled = true; /* Send waits for the photos, so a caption never goes without them */
    const got = await Promise.all(use.map(async f => {
      try {
        const bmp = await createImageBitmap(f), k = Math.min(1, IMG_MAX / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); if (bmp.close) bmp.close();
        const url = c.toDataURL('image/jpeg', 0.85);
        return { url, b64: url.slice(url.indexOf(',') + 1), name: f.name || 'photo' };
      } catch (e) { return null; }
    }));
    if (my !== photoSeq) return; /* removed or a new chat meanwhile */
    decoding = Math.max(0, decoding - use.length); if (!decoding) btnSend.disabled = false;
    if (got.some(x => !x)) host.toast(got.length > 1 ? 'Couldn\'t read one of those photos.' : 'Couldn\'t read that photo.', null, 'bad');
    const fresh = got.filter(Boolean); if (!fresh.length) return;
    restorePending(pending.concat(fresh));
    if (view === 'chat') { const e = thread.querySelector('.aiEmpty'); if (e) startThread(); box.focus(); }
  }
  /* the box's photos, numbered as they will be once sent */
  function restorePending(imgs) {
    pending = imgs.slice(0, PER_MSG); setTimeout(paintSend, 0);
    att.replaceChildren(...pending.map((im, i) => {
      const n = photos.length + i + 1;
      return numbered({ ...im, n }, el('button.aiIb.aiX', { type: 'button', title: 'Remove photo ' + n, 'aria-label': 'Remove photo ' + n, on: { click: () => { restorePending(pending.filter(x => x !== im)); if (!pending.length && !decoding) clearPending(); } } }, icon('x')));
    }));
    att.hidden = !pending.length;
  }
  function clearPending() { pending = []; setTimeout(paintSend, 0); photoSeq++; decoding = 0; btnSend.disabled = false; att.hidden = true; att.replaceChildren(); }
  /* a message that went back into the box was never sent: its photos give their numbers back */
  function unnumber(imgs) {
    if (photos.length >= imgs.length && imgs.every((im, i) => photos[photos.length - imgs.length + i] === im)) photos.length -= imgs.length;
    if (host.reference) host.reference(photos.map(p => p.url));
    return imgs.map(({ url, b64, name }) => ({ url, b64, name }));
  }
  file.addEventListener('change', () => { takePhotos(file.files); file.value = ''; });
  /* a pasted picture (a screenshot, or a photo copied from a browser or a folder) joins the box like a dropped one */
  pop.addEventListener('paste', e => {
    const fs = [...((e.clipboardData && e.clipboardData.files) || [])].filter(f => /^image\//.test(f.type));
    const text = e.clipboardData && [...(e.clipboardData.types || [])].includes('text/plain');
    if (!fs.length || text || view !== 'chat') return; /* plain text pastes as usual, also cells or text copied with a picture of them */
    e.preventDefault(); e.stopPropagation();
    if (agent.busy || btnPhoto.disabled) { host.toast('Paste the photo once this answer is done.', null, 'bad'); return; }
    takePhotos(fs);
  });
  const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  pop.addEventListener('dragover', e => {
    if (!hasFiles(e) || view !== 'chat') return;
    e.preventDefault(); e.stopPropagation(); /* never the stage's location photo */
    if (agent.busy || btnPhoto.disabled) { e.dataTransfer.dropEffect = 'none'; drop.hidden = true; return; } /* no drop while an answer runs */
    drop.hidden = false;
  });
  pop.addEventListener('dragleave', e => { if (!pop.contains(e.relatedTarget)) drop.hidden = true; });
  pop.addEventListener('drop', e => {
    drop.hidden = true;
    if (!hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation(); /* never the stage's location photo */
    if (view === 'chat' && !agent.busy) takePhotos(e.dataTransfer.files);
  });

  /* ---- keys: the popup's own; the app's shortcuts never see them ---- */
  const paintSend = () => btnSend.classList.toggle('idle', !box.value.trim() && !pending.length); /* Send stays quiet until there is something to send */
  const autoGrow = () => { paintSend(); longNote.hidden = box.value.length < MAX_CHARS; /* the box stops at 20,000 characters and says so */ box.style.height = 'auto'; box.style.height = Math.min(160, Math.max(60, Math.round(pop.clientHeight * 0.25)), box.scrollHeight) + 'px'; }; /* at most a quarter of the popup */
  paintSend();
  box.addEventListener('input', autoGrow);
  pop.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (k === 'escape') { e.preventDefault(); e.stopPropagation(); hide(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'k') { e.preventDefault(); e.stopPropagation(); hide(); return; }
    if (e.target === box) {
      if (k === 'enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
      if (k !== 'tab') e.stopPropagation();
    }
  });

  /* ---- launcher state, and a slow tick for what changes elsewhere (undo, project, tour) ---- */
  function paintLauncher() {
    launcher.classList.toggle('on', open);
    launcher.setAttribute('aria-expanded', String(open));
    const who = agent.busy ? null : linkBusy(); /* another app building here shows whether the window is open or not */
    const working = (agent.busy && !open) || !!who;
    if (working) { lIcon.replaceWith(lIcon.__spin || (lIcon.__spin = spinner())); lText.textContent = who ? who + ' is building\u2026' : stText.textContent || 'Working…'; }
    else { if (lIcon.__spin && lIcon.__spin.parentNode) lIcon.__spin.replaceWith(lIcon); lText.textContent = unseen && !open && ready ? 'Shot ready' : 'Assistant'; }
    lDot.hidden = !(unseen && !open && !agent.busy);
  }
  function tick() {
    const blocked = host.blocked();
    if (blocked && agent.busy) stop(); /* the tour, practice stage or an export takes over the scene: the answer ends here */
    if (blocked && host.preview) host.preview(null);
    if (blocked && open) { wasBlocked = true; pop.hidden = true; }
    else if (!blocked && wasBlocked) { wasBlocked = false; if (open) { pop.hidden = false; place(); } }
    launcher.disabled = blocked;
    const p = host.projectKey();
    if (p !== project) {
      project = p;
      box.value = ''; autoGrow(); clearPending(); /* a draft or photo belongs to the project it was made for */
      if (agent.busy) { stop(); resetAfter = true; }
      else if (thread.querySelector('.aiMe')) newChat('New project, new chat.');
      else if (!ctx.hidden) paintCtx();
      if (page === 'memory' && view === 'chat' && !memEditing) paintMemory(); /* this project's notes now */
    } else if (!ctx.hidden) paintCtx();
    if (host.getModel && document.activeElement !== modelSel && modelSel.value !== host.getModel()) modelSel.value = host.getModel(); /* a pick made in Settings */
    if (parked) parked();
    if (thread.querySelector('.aiFt button[data-undo]')) refreshUndo();
    if (thread.querySelector('.aiPlay')) refreshPlay();
    if (thread.querySelector('.aiAngle')) refreshAngles();
    paintLauncher();
  }
  setInterval(tick, 500);

  /* another tab removed or added the key: the setup or the chat, whichever is true now (an answer under way ends by itself first) */
  const keyChanged = () => { if (open && !agent.busy && view !== 'link') setView(); };
  return { launcher, el: pop, toggle, open: show, hide, isOpen: () => open, tick, send, showLink, keyChanged };
}
