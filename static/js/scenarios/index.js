/** Scenario registry. Add a scenario file here to make it appear in the library. */
import level1 from './level1.js';
import level2 from './level2.js';
import level3 from './level3.js';
import { compileScenario } from '../core/timeline.js';

export const SCENARIOS = [level1, level2, level3];

const cache = new Map();

/** Compiled (timed) scenario by id, memoised. */
export function getTimeline(id) {
  if (!cache.has(id)) {
    const scn = SCENARIOS.find((s) => s.id === id);
    if (!scn) return null;
    cache.set(id, compileScenario(scn));
  }
  return cache.get(id);
}
