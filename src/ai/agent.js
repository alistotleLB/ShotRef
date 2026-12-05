/* The AI assistant's conversation loop (Messages API, manual tool loop). Import-free: the caller hands in the pieces.
 * Design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md.
 *
 *   const agent = createAgent({ engine, send, system, tools, sceneText })
 *   await agent.ask(text, { onText, onTool }) -> { ok, text, built, error?, code? }
 *     onText(delta)            streamed words of the answer
 *     onTool(name, result)     after each building action ({ ok, text })
 *   agent.stop()               stops after the current request (the work so far is kept as one undo step)
 *   agent.reset()              a new conversation
 *   agent.lastStep             the history position of the last answer's undo step (compare with the current one before an "Undo this")
 *
 * send(request, onText) is platform.ai.send: { system, messages, tools } -> { ok, message: { content, stop_reason, stop_details } }.
 * Assistant content goes back exactly as it came (thinking blocks included); every tool_use gets its tool_result in one user message.
 */
const MAX_ROUNDS = 30; /* tool rounds in one answer before it stops and says so */

export function createAgent({ engine, send, system, tools, sceneText }) {
  let messages = [], stopping = false, busy = false, lastStep = null;

  const textOf = content => (Array.isArray(content) ? content : []).filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('').trim();

  async function ask(userText, { onText, onTool, images } = {}) {
    if (busy) return { ok: false, code: 'busy', error: 'The assistant is still working on the last message.' };
    busy = true; stopping = false;
    let built = false, said = '';
    const first = [{ type: 'text', text: 'Current scene:\n' + sceneText() }];
    for (const im of images || []) first.push(im);
    first.push({ type: 'text', text: String(userText || '').slice(0, 20000) });
    const start = messages.length;
    messages.push({ role: 'user', content: first });
    /* nothing answered yet: take the message back, so trying again doesn't send it twice */
    const unsend = () => { if (messages.length === start + 1) messages.length = start; };
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        if (stopping) { unsend(); return { ok: false, code: 'cancelled', error: 'Stopped.', text: said, built }; }
        const res = await send({ system, messages, tools }, d => { said += d; if (onText) onText(d); });
        if (!res || !res.ok) { unsend(); return { ok: false, code: res && res.code || 'other', error: res && res.error || 'No answer.', text: said, built }; }
        const m = res.message;
        messages.push({ role: 'assistant', content: m.content });
        if (m.stop_reason === 'refusal') return { ok: false, code: 'refusal', error: 'The assistant can\'t help with that request.', text: said, built };
        const uses = (m.content || []).filter(b => b && b.type === 'tool_use');
        if (m.stop_reason === 'max_tokens') {
          /* a cut-off answer: its tool calls may be incomplete, so none run; they are answered as not run */
          if (!uses.length) return { ok: true, text: (textOf(m.content) || said.trim()) + ' (The answer was cut off.)', built, cut: true }; /* the history ends on the assistant: the next message is the user's */
          messages.push({ role: 'user', content: uses.map(u => ({ type: 'tool_result', tool_use_id: u.id, content: 'Not run: the answer was cut off. Try again with fewer items per call.', is_error: true })) });
          continue;
        }
        if (!uses.length || m.stop_reason !== 'tool_use') return { ok: true, text: textOf(m.content) || said.trim(), built };
        const results = [];
        for (const u of uses) {
          const r = engine.run(u.name, u.input);
          if (r.changed) built = true;
          if (onTool) try { onTool(u.name, r); } catch (e) { console.error(e); }
          results.push({ type: 'tool_result', tool_use_id: u.id, content: String(r.text).slice(0, 60000), ...(r.ok ? {} : { is_error: true }) });
        }
        messages.push({ role: 'user', content: results });
        said += '\n';
      }
      return { ok: false, code: 'rounds', error: 'The assistant took too many steps and stopped. What it built so far is kept.', text: said, built };
    } finally {
      /* lastStep only when this answer really made a new undo step (a change back to how things were makes none) */
      const before = engine.step();
      if (engine.finish()) { built = true; const s = engine.step(); lastStep = s !== before ? s : null; }
      busy = false;
    }
  }

  return {
    ask,
    stop() { stopping = true; },
    reset() { messages = []; },
    get busy() { return busy; },
    get messages() { return messages; },
    /* the undo step (history position) the last answer that built anything made: "Undo this" acts only while it is still the newest */
    get lastStep() { return lastStep; },
  };
}
