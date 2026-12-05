/* Which features this copy of ShotRef offers. The one place a Pro licence check will go later
 * (design: docs/superpowers/specs/2026-12-05-ai-assistant-design.md, "Pro later").
 *
 *   hasFeature('assistant')   the AI assistant: needs the desktop app (its main process talks to the API; the page never does)
 *
 * Projects made with a feature stay ordinary project data: turning a feature off never stops a file from opening.
 */
import { platform } from './platform.js';

const FEATURES = {
  assistant: () => platform.kind === 'desktop' && platform.ai.available(),
};

export function hasFeature(name) {
  const f = FEATURES[name];
  try { return !!(f && f()); } catch (e) { return false; }
}
