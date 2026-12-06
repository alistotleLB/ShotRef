/* The models the assistant can use (Settings, AI assistant, and the chat's header). Import-free.
 * electron/ai.cjs keeps its own copy of the ids (MODELS) and refuses any other: change both together.
 * A conversation keeps the model it started with (thinking is tied to the model), so a new choice applies from the next new chat.
 */
export const AI_MODELS = [
  { id: 'claude-opus-5-5', name: 'Opus 5.5', note: 'Recommended: careful and quick enough' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2', note: 'Most capable, about twice the price, slower' },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', note: 'Faster, about half the price' },
];
export const AI_DEFAULT_MODEL = AI_MODELS[0].id;
export const aiModelName = id => (AI_MODELS.find(m => m.id === id) || AI_MODELS[0]).name;

/* Anthropic's list prices, US dollars per million tokens (the claude-api skill's model table and caching notes, cached 2026-11-03):
   input, output, cache read, and a cache write (5-minute; a 1-hour write costs twice the input price). Check them when a model changes. */
export const AI_PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, read: 0.20, write: 5 },
  'claude-fable-5-2': { input: 8, output: 40, read: 0.20, write: 10 },
  'claude-sonnet-5-5': { input: 2, output: 10, read: 0.10, write: 2.5 },
  /* models a refused reply may fall back to (fallbacks: 'default'); never chosen in Settings. Cache prices: a tenth and 1.25 times the input */
  'claude-opus-5': { input: 5, output: 25, read: 0.50, write: 6.25 },
  'claude-opus-4-8': { input: 5, output: 25, read: 0.50, write: 6.25 },
  'claude-sonnet-5': { input: 2, output: 10, read: 0.20, write: 2.5 },
};
/* what one reply cost, in dollars, from its usage ({ input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens,
   cache_creation: { ephemeral_1h_input_tokens } }); an unknown model is priced as the default. An estimate. */
export function aiCost(usage, model) {
  if (!usage || typeof usage !== 'object') return 0;
  const p = AI_PRICES[model] || AI_PRICES[AI_DEFAULT_MODEL], n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
  const write = n(usage.cache_creation_input_tokens), hour = Math.min(write, n(usage.cache_creation && usage.cache_creation.ephemeral_1h_input_tokens));
  return (n(usage.input_tokens) * p.input + n(usage.output_tokens) * p.output + n(usage.cache_read_input_tokens) * p.read + (write - hour) * p.write + hour * p.input * 2) / 1e6;
}

/* what a whole reply cost, refusals included: the top-level usage is the attempt that answered, priced at the model that answered
   (served, the reply's model; a fallback after a refusal, or every later turn of a chat that fell back); usage.iterations lists every
   attempt, and the ones before the answering attempt that declined are priced at the model asked for (asked). An estimate: a decline
   before any words may be free, and this counts it. */
export function aiReplyCost(usage, asked, served) {
  if (!usage || typeof usage !== 'object') return 0;
  const its = Array.isArray(usage.iterations) ? usage.iterations : [], fb = its.findIndex(x => x && x.type === 'fallback_message');
  let c = aiCost(usage, AI_PRICES[served] ? served : asked);
  if (fb > 0) for (const x of its.slice(0, fb)) if (x && x.type === 'message') c += aiCost(x, AI_PRICES[x.model] ? x.model : asked);
  return c;
}
