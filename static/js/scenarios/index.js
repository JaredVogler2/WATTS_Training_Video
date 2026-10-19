/**
 * Scenario registry. Add a scenario file here to make it appear in the library.
 *
 * `getTimeline(id)` returns the scenario as currently scored: the compiled animation (cached) with
 * the answer-key elements derived from the active configuration (see core/config.js). Call
 * `useConfig()` whenever the published configuration or a preview draft changes.
 */
import level1 from './level1.js';
import level2 from './level2.js';
import level3 from './level3.js';
import { compileScenario } from '../core/timeline.js';
import { effectiveTimeline } from '../core/mapping.js';
import { normalizeConfig, normalizeGrading, normalizeFeatures } from '../core/config.js';
import { setActiveCatalog, activeCatalog, catalogIndex } from '../core/catalog.js';

export const SCENARIOS = [level1, level2, level3];

const baseCache = new Map();
const effCache = new Map();
let current = null;
let version = 0;

/** The compiled animation and the script's own answer key (no configuration applied). */
export function getBaseTimeline(id) {
  if (!baseCache.has(id)) {
    const scn = SCENARIOS.find((s) => s.id === id);
    if (!scn) return null;
    baseCache.set(id, compileScenario(scn));
  }
  return baseCache.get(id);
}

/** Make a configuration active for every timeline, the catalogue and grading (null = defaults). */
export function useConfig(cfg) {
  current = cfg ? normalizeConfig(cfg) : null;
  setActiveCatalog(current && current.catalog);
  effCache.clear();
  version++;
}

export function activeConfig() {
  return current;
}

export function configVersion() {
  return version;
}

export function activeGrading() {
  return normalizeGrading(current && current.grading);
}

/** Optional features of the active configuration (e.g. { selfGrading }). */
export function activeFeatures() {
  return normalizeFeatures(current && current.features);
}

/** The scenario as scored under the active configuration. */
export function getTimeline(id) {
  if (!effCache.has(id)) {
    const base = getBaseTimeline(id);
    if (!base) return null;
    effCache.set(id, effectiveTimeline(base, current && current.scenarios[id], activeCatalog()));
  }
  return effCache.get(id);
}

/** The scenario as it would be scored under any configuration (used for live previews). */
export function timelineFor(id, cfg) {
  const base = getBaseTimeline(id);
  if (!base) return null;
  const c = normalizeConfig(cfg);
  return effectiveTimeline(base, c.scenarios[id], c.catalog ? catalogIndex(c.catalog) : catalogIndex(null));
}
