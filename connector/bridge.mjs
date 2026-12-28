/* ShotRef's connector bridge: the small program another AI app (the Claude desktop app) runs to reach ShotRef. It speaks MCP over
 * stdio to that app and one JSON object a line over a named pipe to ShotRef (electron/connector.cjs has the pipe's messages).
 * Built to one file (scripts/build-connector.mjs): dist/connector/bridge.cjs, and packed with manifest.json as ShotRef.mcpb.
 * Design: docs/plans/2026-12-10-mcp-connector.md.
 *
 * Kept small on purpose: an installed copy stays as it is while ShotRef updates itself. So the tools come from the running ShotRef
 * (the list built in here only answers while ShotRef is closed), and everything a tool does happens in ShotRef.
 *   - Starting up, and listing tools, never opens ShotRef. A tool call does, when ShotRef is closed.
 *   - It opens ShotRef through Windows Explorer: started straight from an app Windows packages (the Claude app is one), ShotRef would
 *     get that app's private copy of its settings folder. For the same reason this program only ever reads ShotRef's files.
 *   - stdout carries the protocol only; anything to say goes to stderr (the other app keeps it in its log).
 *   - It believes a pipe is ShotRef only after the other end has proved that it has the key in ShotRef's connector file, and proves the
 *     same before any call (electron/connector.cjs: who is on the other end). A ShotRef up to 1.19.0 shows the key itself: then it is shown back. The program path in that file is used only if it is a local .exe.
 * Environment (tests): SHOTREF_CONNECTOR_PIPE (the pipe), SHOTREF_CONNECTOR_STATE (ShotRef's connector file),
 * SHOTREF_CONNECTOR_LAUNCH (a JSON array: the command that opens ShotRef), SHOTREF_CONNECTOR_WAIT (ms to wait for ShotRef to open).
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AI_TOOLS } from '../src/ai/tools.js';
import { linkTools, LINK_INSTRUCTIONS } from '../src/ai/connector.js';

const VERSION = typeof __BRIDGE_VERSION__ === 'string' ? __BRIDGE_VERSION__ : '0.0.0';
const PROTOCOL = 1;
/* the same name ShotRef works out (electron/connector.cjs): a fingerprint of the user name, so any alphabet gives its own name */
const PIPE = process.env.SHOTREF_CONNECTOR_PIPE || '\\\\.\\pipe\\shotref-connector-' + createHash('sha256').update(String(os.userInfo().username || 'user').toLowerCase()).digest('hex').slice(0, 16);
const STATE = process.env.SHOTREF_CONNECTOR_STATE || path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'ShotRef', 'shotref-connector.json');
const OPEN_WAIT = Number(process.env.SHOTREF_CONNECTOR_WAIT) || 45 * 1000;
const CALL_LIMIT = 6 * 60 * 1000; /* ShotRef answers or refuses within 5 minutes itself */
const HELLO_WAIT = 4000; /* how long the other end of the pipe has to show it is ShotRef */
const MAX_LINE = 64 * 1024 * 1024; /* one answer from ShotRef (a few pictures at most) */
const log = (...a) => { try { process.stderr.write('[shotref] ' + a.join(' ') + '\n'); } catch (e) { /* closed */ } };
const say = text => ({ content: [{ type: 'text', text }], isError: true });

let tools = linkTools(AI_TOOLS); /* until ShotRef gives its own */
let sock = null, connecting = null, opened = 0, seq = 0, started = false;
let stranger = null; /* why the last program found on the pipe was not believed to be ShotRef (null: none, or it was ShotRef) */
const pending = new Map();

const server = new Server({ name: 'shotref', title: 'ShotRef', version: VERSION }, { capabilities: { tools: { listChanged: true } }, instructions: LINK_INSTRUCTIONS });

const title = n => { const s = String(n).replace(/_/g, ' '); return s[0].toUpperCase() + s.slice(1); };
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: tools.map(t => ({ name: t.name, title: title(t.name), description: t.description, inputSchema: t.input_schema && t.input_schema.type === 'object' ? t.input_schema : { type: 'object', properties: {} },
    /* ShotRef marks its own tools: read-only ones, the ones that only ever add (the rest can replace or remove work; all of it can be
       undone there), and the ones that reach outside this computer (openWorld: find_model; a ShotRef older than that field sends none) */
    annotations: { title: title(t.name), readOnlyHint: !!t.readOnly, destructiveHint: !t.readOnly && t.destructive !== false, idempotentHint: false, openWorldHint: t.openWorld === true } })),
}));
server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
  const name = req.params && req.params.name, input = (req.params && req.params.arguments) || {};
  const why = await ensure();
  if (why) return say(why);
  if (extra && extra.signal && extra.signal.aborted) return say('Cancelled before it was sent to ShotRef: nothing was changed.'); /* the app gave up while ShotRef was opening */
  const r = await call(name, input, extra && extra.signal);
  return { content: r.content, isError: !r.ok };
});
server.oninitialized = () => { started = true; hello(); };

const readState = () => { try { const j = JSON.parse(fs.readFileSync(STATE, 'utf8')); return j && typeof j === 'object' ? j : null; } catch (e) { return null; } };
const clientName = () => { try { const c = server.getClientVersion(); return c ? { name: String(c.name || ''), version: String(c.version || '') } : null; } catch (e) { return null; } };
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const proofOf = (key, side, mine, app) => createHmac('sha256', key).update('shotref-link:' + side + ':' + mine + ':' + app).digest('hex'); /* as electron/connector.cjs */
const send = obj => { try { if (sock && !sock.destroyed) sock.write(JSON.stringify(obj) + '\n'); } catch (e) { /* gone */ } };
const hello = () => send({ op: 'hello', v: PROTOCOL, bridge: VERSION, client: clientName() });

function onMessage(m) {
  if (m.op === 'hello') {
    if (Array.isArray(m.tools) && m.tools.length && JSON.stringify(m.tools) !== JSON.stringify(tools)) {
      tools = m.tools;
      if (started) server.sendToolListChanged().catch(() => {});
    }
  } else if (m.op === 'result') {
    const p = pending.get(m.id); if (!p) return;
    pending.delete(m.id); clearTimeout(p.t);
    const content = (Array.isArray(m.content) ? m.content : []).filter(b => b && ((b.type === 'text' && typeof b.text === 'string') || (b.type === 'image' && typeof b.data === 'string' && typeof b.mimeType === 'string')));
    p.res({ ok: m.ok === true, content: content.length ? content : [{ type: 'text', text: 'ShotRef gave no answer to that step.' }] });
  }
}

/* one try at the pipe: true when ShotRef is there with its link on, and it is ShotRef. The pipe's name can be taken by any program
   while ShotRef is closed (another Windows account's too), so nothing is believed until the other end has proved that it has the key from
   ShotRef's own connector file, which only this Windows user's programs can read. Then this program proves the same, and calls can go. */
function connect() {
  if (sock) return Promise.resolve(true);
  if (connecting) return connecting;
  connecting = new Promise(res => {
    const s = net.connect(PIPE), nonce = randomBytes(32).toString('hex');
    let buf = '', done = false, trusted = false, wait = null;
    const end = ok => { if (!done) { done = true; connecting = null; clearTimeout(wait); res(ok); } };
    const no = why => { stranger = why; log(why); try { s.destroy(); } catch (e) { /* gone */ } end(false); };
    s.setEncoding('utf8');
    s.once('connect', () => { try { s.write(JSON.stringify({ op: 'hello', v: PROTOCOL, bridge: VERSION, client: clientName(), nonce }) + '\n'); } catch (e) { /* gone */ } wait = setTimeout(() => no('the program on ShotRef\'s link did not say who it is'), HELLO_WAIT); });
    s.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        let m = null; try { m = JSON.parse(line); } catch (e) { log('a message from ShotRef could not be read'); continue; }
        if (!m || typeof m !== 'object') continue;
        if (!trusted) {
          if (m.op !== 'hello') continue;
          const st = readState(), key = st && typeof st.key === 'string' ? st.key : null;
          if (!key) return no('ShotRef\'s connector file could not be read, so its link could not be checked');
          const proves = typeof m.proof === 'string' && typeof m.nonce === 'string';
          if (!(proves ? same(m.proof, proofOf(key, 'app', nonce, m.nonce)) : typeof m.key === 'string' && same(m.key, key))) return no('the program on ShotRef\'s link is not ShotRef');
          trusted = true; stranger = null; sock = s;
          send(proves ? { op: 'auth', proof: proofOf(key, 'bridge', nonce, m.nonce) } : { op: 'auth', key }); /* the key itself only to an older ShotRef, which has just shown it */
          onMessage(m);
          end(true);
        } else onMessage(m);
      }
      if (buf.length > MAX_LINE) { log('a message from ShotRef was too long'); s.destroy(); }
    });
    const gone = () => {
      if (sock === s) {
        sock = null;
        for (const [id, p] of pending) { pending.delete(id); clearTimeout(p.t); p.res({ ok: false, content: [{ type: 'text', text: 'ShotRef was closed before it answered. Call look_at_scene to open it again and carry on.' }] }); }
      }
      end(false);
    };
    s.on('error', gone); s.on('close', gone);
  });
  return connecting;
}

/* opens ShotRef; false when this computer has no ShotRef this program can find */
function openShotRef(st) {
  let cmd = null;
  if (process.env.SHOTREF_CONNECTOR_LAUNCH) { try { const j = JSON.parse(process.env.SHOTREF_CONNECTOR_LAUNCH); if (Array.isArray(j) && j.length) cmd = j.map(String); } catch (e) { /* not a command */ } }
  if (!cmd) {
    const local = process.env.LOCALAPPDATA || '';
    /* only a program on one of this computer's own drives: never a document, a script or a network path, whatever the file says */
    const exe = [st && typeof st.exe === 'string' ? st.exe : null, local ? path.join(local, 'Programs', 'ShotRef', 'ShotRef.exe') : null].find(f => { try { return !!f && /^[a-zA-Z]:\\/.test(f) && /\.exe$/i.test(f) && fs.statSync(f).isFile(); } catch (e) { return false; } });
    if (!exe) return false;
    cmd = process.platform === 'win32' ? ['explorer.exe', exe] : [exe];
  }
  try { spawn(cmd[0], cmd.slice(1), { detached: true, stdio: 'ignore' }).on('error', e => log('could not open ShotRef:', e && e.code)).unref(); }
  catch (e) { log('could not open ShotRef:', e && e.code); return false; }
  opened = Date.now();
  return true;
}

/* null when ShotRef is ready for a call; else the reason, in words for the other app to pass on */
async function ensure() {
  if (await connect()) return null;
  if (stranger) return 'ShotRef\'s link could not be trusted (' + stranger + '), so nothing was sent. Ask the person to open ShotRef, then try again. If it keeps happening, they can turn the link off and on again in ShotRef: Settings, Assistant and models.';
  const st = readState();
  if (st && st.on === false) return 'ShotRef\'s link to this app is turned off. Ask the person to open ShotRef and, in Settings > Assistant, turn on "Use with Claude or another app". Then try again.';
  if (Date.now() - opened > OPEN_WAIT && !openShotRef(st)) return 'ShotRef is not open, and it could not be opened from here. Ask the person to open ShotRef, then try again.';
  const until = Date.now() + OPEN_WAIT;
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, 400));
    if (await connect()) return null;
    if (stranger) return 'ShotRef\'s link could not be trusted (' + stranger + '), so nothing was sent. Ask the person to open ShotRef, then try again.';
  }
  return 'ShotRef did not open in time. Ask the person to open ShotRef and check that Settings > Assistant has "Use with Claude or another app" turned on. Then try again.';
}

/* signal: the other app's cancel, passed on by the call's id: ShotRef leaves a step out that has not started, and answers either way */
function call(name, input, signal) {
  return new Promise(res => {
    const id = ++seq;
    const t = setTimeout(() => { if (pending.delete(id)) res({ ok: false, content: [{ type: 'text', text: 'ShotRef did not answer that step in time.' }] }); }, CALL_LIMIT);
    pending.set(id, { res, t });
    if (!sock) { pending.delete(id); clearTimeout(t); res({ ok: false, content: [{ type: 'text', text: 'ShotRef was closed before this step could be sent. Call look_at_scene to open it again and carry on.' }] }); return; } /* closed in the moment since it was checked */
    send({ op: 'call', id, name, input });
    if (signal) signal.addEventListener('abort', () => { if (pending.has(id)) send({ op: 'cancel', id }); }, { once: true });
  });
}

process.stdin.on('close', () => process.exit(0));
process.stdin.on('end', () => process.exit(0));
server.connect(new StdioServerTransport())
  .then(() => connect()) /* ShotRef's own tool list, when it is open; never opens it */
  .catch(e => { log('could not start:', e && e.message); process.exit(1); });
