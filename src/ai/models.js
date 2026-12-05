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
