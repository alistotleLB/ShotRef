/* The AI assistant's link to Anthropic for the web page: the same shape as the desktop preload's window.shotrefDesktop.ai, so platform.ai
 * (src/platform.js) uses either one. Sending, retries, limits and error texts are electron/ai-core.cjs, shared with the desktop; this file
 * is only where the web differs: the page makes the request itself, and the browser keeps the key.
 *
 * Where the key is kept:
 *   hosted (https, or localhost), "Remember the key in this browser" ticked    localStorage, so every ShotRef tab here has it
 *   hosted, unticked                                                          this tab's memory: gone when it closes or reloads (not
 *                                                                             sessionStorage: "Reopen closed tab" would bring the key back
 *                                                                             on a shared computer)
 *   opened from a file, or on a plain http address                            always this tab only: Chrome shares storage between local files
 * The key lives in this closure and that one place and nowhere else: never in a project, an autosave, an undo step, the recent list, the
 * console, an error text or window.__shotref. Removing it in one tab removes it in all of them, and stops what they are sending.
 * Tests stand in for the SDK's client with window.__shotrefAiClient (models.retrieve, beta.messages.stream).
 */
import { BaseAnthropic } from '@anthropic-ai/sdk/client';
import * as SdkErrors from '@anthropic-ai/sdk/error';
import { Messages } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { Models } from '@anthropic-ai/sdk/resources/models';
import core from '../../electron/ai-core.cjs';

const KEY = 'shotref.aiKey', GONE = 'shotref.aiKeyGone', MEM = 'shotref.aiMemory';
const store = {
  get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
  drop(k) { try { window.localStorage.removeItem(k); } catch (e) { /* see left() */ } },
  /* what is still there: 'none' only when the browser let us look; 'unknown' when it refused */
  left(k) { try { return window.localStorage.getItem(k) === null ? 'none' : 'some'; } catch (e) { return 'unknown'; } },
};

export const AI_HOST = core.BASE_URL;
/* hosted: the page has an address of its own (https, or this computer's own test server), so what the browser keeps is ShotRef's alone */
export function createWebAiLink({ hosted }) {
  let tabKey = null, wrote = null; /* wrote: the key this tab stored last: { key, stamp (the removal known then), at } */
  const readKey = () => tabKey || (hosted ? store.get(KEY) : null) || null; /* read each time: a key removed in another tab is gone here at once */
  function writeKey(key, opts) {
    if (hosted && !(opts && opts.remember === false)) {
      window.localStorage.setItem(KEY, key); tabKey = null; wrote = { key, stamp: store.get(GONE), at: Date.now() };
      return;
    }
    if (hosted) { store.drop(KEY); if (store.left(KEY) === 'some') throw new Error('the old key could not be removed'); } /* 'unknown': no storage for this page at all, so this tab's memory is the only place */
    tabKey = key;
  }
  const testClient = () => { const c = window.__shotrefAiClient; return c && c.beta && c.beta.messages && c.models ? c : null; };
  /* only the two parts of the SDK the assistant uses: the whole of it would add another 240 KB to the page */
  function client(key, opts) {
    const t = testClient(); if (t) return t;
    const c = new BaseAnthropic({ apiKey: key, authToken: null, baseURL: core.BASE_URL, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 10 * 60 * 1000, ...(opts || {}) });
    return { models: new Models(c), beta: { messages: new Messages(c) } };
  }
  const link = core.createLink({
    readKey, writeKey, client, sdk: () => SdkErrors,
    removedAt: () => store.get(GONE), /* read again right before a key is stored: a removal in another tab may not have reached this one as an event yet */
    storeFailed: 'This browser would not keep the key. Untick "Remember the key in this browser" and try again.',
    quiet: () => { const q = window.__shotrefAiQuiet; return q && typeof q.stop === 'number' ? q : null; },
  });
  const listeners = new Set(), who = {};
  const tell = ev => { for (const f of listeners) f(ev); };
  const forget = () => { tabKey = null; link.keyRemoved(); };
  /* a removal heard of only after this tab had stored its key (the two crossed): that key goes too. Never one stored well before (the
     removal took it already; what is there now was entered since) */
  const crossed = stamp => { if (wrote && wrote.stamp !== stamp && wrote.at >= parseFloat(stamp) - 2000 && store.get(KEY) === wrote.key) store.drop(KEY); };
  window.addEventListener('storage', e => {
    if (e.key === GONE && e.newValue) { forget(); if (hosted) crossed(e.newValue); tell({ type: 'changed', what: 'gone' }); } /* Remove key in another tab, for keys of either kind */
    else if (hosted && (e.key === KEY || e.key === null)) { const none = !readKey(); if (none) link.keyRemoved(); tell({ type: 'changed', what: none ? 'gone' : 'key' }); }
    if (e.key === MEM) tell({ type: 'changed', what: 'memory' }); /* another tab wrote a note: this one's next write must not lose it */
  });

  const readMem = () => {
    const text = store.get(MEM);
    if (text == null) return core.cleanMem(null);
    try { return core.cleanMem(JSON.parse(text)); } catch (e) {
      /* unreadable: the text is kept beside it, and memory stays off until the person turns it on again */
      try { if (store.get(MEM + '.damaged') == null) window.localStorage.setItem(MEM + '.damaged', text); window.localStorage.setItem(MEM, JSON.stringify(core.cleanMem({ on: false }))); } catch (err) { /* full: it stays as it is */ }
      return { ...core.cleanMem({ on: false }), damaged: 'kept' };
    }
  };
  return {
    /* remember: this page may keep the key for good; kept: where the key is now; file: opened from disk (the setup explains why it can't) */
    async status() { const k = readKey(); return { hasKey: !!k, canStore: true, remember: hosted, kept: !k ? null : k === tabKey ? 'tab' : 'browser', file: location.protocol === 'file:' }; },
    setKey: (key, opts) => link.setKey(key, opts),
    async clearKey() {
      forget();
      /* the stamp stays (a time and a few random digits, nothing about the key) and comes first: a tab checking a key compares it */
      try { window.localStorage.setItem(GONE, Date.now() + '.' + String(Math.random()).slice(2, 8)); } catch (e) { /* no storage: no other tab has the key either */ }
      if (!hosted) return { ok: true };
      store.drop(KEY);
      return store.left(KEY) === 'none' ? { ok: true } : { ok: false, error: 'The browser didn\'t let ShotRef remove the key. Clear this site\'s data in the browser\'s settings instead.' };
    },
    send: (id, req) => link.send({ who, tell }, String(id), req),
    cancel: id => link.cancel(who, id),
    onEvent(cb) { listeners.add(cb); },
    async open(name) {
      const url = Object.prototype.hasOwnProperty.call(core.PAGES, name) ? core.PAGES[name] : null;
      if (!url) return false;
      window.open(url, '_blank', 'noopener,noreferrer'); return true;
    },
    async memory() { return readMem(); },
    async setMemory(m) { try { const c = core.cleanMem(m); window.localStorage.setItem(MEM, JSON.stringify(c)); return c; } catch (e) { return null; } },
  };
}
