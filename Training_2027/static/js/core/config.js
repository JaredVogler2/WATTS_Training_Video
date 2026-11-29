/**
 * Trainer configuration: the editable layer between the animations and the answer keys.
 *
 * The animation (who does what, when) comes from the scenario scripts and never changes here.
 * The configuration decides how that timeline is *scored*: which WATTS button and lean type each
 * element (and sub-step) maps to, which alternates are accepted, whether an element is split into
 * its sub-steps or merged with the next one, the WATTS task catalogue itself, and the grading
 * rules. Configurations are plain JSON so they can be published to the server, downloaded and
 * committed, or previewed locally.
 *
 *   {
 *     schema: 1,
 *     features: { selfGrading: false },                           // optional answer-key extras
 *     catalog: null | [{ name, tasks: [{ name, lean }] }],         // null = built-in WATTS catalogue
 *     grading: { weights: { lean, elements, boundaries }, boundaryTolerance, minCoverage,
 *                credits: { accepted, sameLean, lumped }, alignRange, ignoreRepeatTaps },
 *     scenarios: { [scenarioId]: { elements: { [stepId]: ElementOverride } } },
 *     meta: { updatedAt, updatedBy, comment }
 *   }
 *
 *   ElementOverride = { label, task, lean, alt: [task], altLean: [lean], phase, detail, note,
 *                       split: bool, mergeNext: bool, subs: { [index]: { label, task, lean } } }
 *
 * Only fields that differ from the scenario script are stored, so later changes to the scripts
 * still flow through for everything that was not overridden.
 */
import { LEAN_ORDER } from './catalog.js';

export const CONFIG_SCHEMA = 1;

export const DEFAULT_GRADING = Object.freeze({
  weights: Object.freeze({ lean: 50, elements: 30, boundaries: 20 }),
  boundaryTolerance: 4, // seconds either side of a key element change
  minCoverage: 40, // % of a key element the trainee must have recorded to count it as captured
  credits: Object.freeze({ accepted: 100, sameLean: 50, lumped: 25 }), // % credit vs an exact match
  alignRange: 20, // seconds searched when aligning the trainee's first tap with START
  ignoreRepeatTaps: true, // re-tapping the same task is not an "extra" element change
});

/** Optional parts of the app. Self-grading (uploading a WATTS export) is off: the teacher reviews the key. */
export const DEFAULT_FEATURES = Object.freeze({ selfGrading: false });

const OVERRIDE_TEXT = ['label', 'phase', 'detail', 'note'];
const MAX_TEXT = 400;

export function emptyConfig() {
  return { schema: CONFIG_SCHEMA, features: { ...DEFAULT_FEATURES }, catalog: null, grading: cloneGrading(DEFAULT_GRADING), scenarios: {}, meta: {} };
}

export function normalizeFeatures(f) {
  const src = f && typeof f === 'object' ? f : {};
  return Object.fromEntries(Object.entries(DEFAULT_FEATURES).map(([k, d]) => [k, src[k] == null ? d : !!src[k]]));
}

function cloneGrading(g) {
  return { ...g, weights: { ...g.weights }, credits: { ...g.credits } };
}

const num = (v, lo, hi, dflt) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const str = (v) => (v == null ? null : String(v).slice(0, MAX_TEXT));
const isLean = (v) => LEAN_ORDER.includes(v);

export function normalizeGrading(g) {
  const d = DEFAULT_GRADING;
  const src = g && typeof g === 'object' ? g : {};
  const w = src.weights && typeof src.weights === 'object' ? src.weights : {};
  const c = src.credits && typeof src.credits === 'object' ? src.credits : {};
  const out = {
    weights: { lean: num(w.lean, 0, 100, d.weights.lean), elements: num(w.elements, 0, 100, d.weights.elements), boundaries: num(w.boundaries, 0, 100, d.weights.boundaries) },
    boundaryTolerance: num(src.boundaryTolerance, 0.5, 30, d.boundaryTolerance),
    minCoverage: num(src.minCoverage, 5, 95, d.minCoverage),
    credits: { accepted: num(c.accepted, 0, 100, d.credits.accepted), sameLean: num(c.sameLean, 0, 100, d.credits.sameLean), lumped: num(c.lumped, 0, 100, d.credits.lumped) },
    alignRange: num(src.alignRange, 0, 120, d.alignRange),
    ignoreRepeatTaps: src.ignoreRepeatTaps == null ? d.ignoreRepeatTaps : !!src.ignoreRepeatTaps,
  };
  if (out.weights.lean + out.weights.elements + out.weights.boundaries <= 0) out.weights = { ...d.weights };
  return out;
}

function normalizeOverride(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {};
  for (const k of OVERRIDE_TEXT) if (o[k] != null && o[k] !== '') out[k] = str(o[k]);
  if (o.task) out.task = str(o.task);
  if (isLean(o.lean)) out.lean = o.lean;
  if (Array.isArray(o.alt)) out.alt = [...new Set(o.alt.filter(Boolean).map(str))].slice(0, 30);
  if (Array.isArray(o.altLean)) out.altLean = [...new Set(o.altLean.filter(isLean))];
  if (o.split) out.split = true;
  if (o.mergeNext) out.mergeNext = true;
  if (o.subs && typeof o.subs === 'object') {
    const subs = {};
    for (const [i, s] of Object.entries(o.subs)) {
      if (!/^\d+$/.test(i) || !s || typeof s !== 'object') continue;
      const so = {};
      if (s.label) so.label = str(s.label);
      if (s.task) so.task = str(s.task);
      if (isLean(s.lean)) so.lean = s.lean;
      if (Object.keys(so).length) subs[i] = so;
    }
    if (Object.keys(subs).length) out.subs = subs;
  }
  return Object.keys(out).length ? out : null;
}

function normalizeCatalog(cat) {
  if (!Array.isArray(cat) || !cat.length) return null;
  const seen = new Set();
  const out = [];
  for (const c of cat.slice(0, 40)) {
    if (!c || !c.name) continue;
    const tasks = [];
    for (const t of (Array.isArray(c.tasks) ? c.tasks : []).slice(0, 60)) {
      const name = Array.isArray(t) ? t[0] : t && t.name;
      const lean = Array.isArray(t) ? t[1] : t && t.lean;
      if (!name || !isLean(lean) || seen.has(String(name))) continue;
      seen.add(String(name));
      tasks.push({ name: str(name), lean });
    }
    out.push({ name: str(c.name), tasks });
  }
  return out.length ? out : null;
}

/** Sanitise any JSON value into a valid configuration (unknown keys dropped, numbers clamped). */
export function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = emptyConfig();
  out.features = normalizeFeatures(src.features);
  out.catalog = normalizeCatalog(src.catalog);
  out.grading = normalizeGrading(src.grading);
  if (src.scenarios && typeof src.scenarios === 'object') {
    for (const [sid, sc] of Object.entries(src.scenarios)) {
      if (!sc || typeof sc !== 'object' || !sc.elements || typeof sc.elements !== 'object') continue;
      const elements = {};
      for (const [eid, o] of Object.entries(sc.elements)) {
        const n = normalizeOverride(o);
        if (n) elements[String(eid).slice(0, 80)] = n;
      }
      if (Object.keys(elements).length) out.scenarios[String(sid).slice(0, 80)] = { elements };
    }
  }
  if (src.meta && typeof src.meta === 'object') {
    for (const k of ['updatedAt', 'updatedBy', 'comment', 'source']) if (src.meta[k]) out.meta[k] = str(src.meta[k]);
  }
  return out;
}

/** Stable JSON for comparisons and downloads (keys sorted, meta excluded when asked). */
export function configJson(cfg, { withMeta = true } = {}) {
  const sort = (v) => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])]));
    return v;
  };
  const c = normalizeConfig(cfg);
  if (!withMeta) delete c.meta;
  return JSON.stringify(sort(c), null, 2);
}

export function sameConfig(a, b) {
  return configJson(a, { withMeta: false }) === configJson(b, { withMeta: false });
}

/**
 * Set or clear one override field (null, undefined, '' or false clears it; an empty list is kept,
 * e.g. "no accepted alternates" where the script has some). Returns a new config.
 */
export function setOverride(cfg, scenarioId, stepId, field, value) {
  const c = normalizeConfig(cfg);
  const sc = c.scenarios[scenarioId] || { elements: {} };
  const o = { ...(sc.elements[stepId] || {}) };
  const empty = value == null || value === '' || value === false;
  if (empty) delete o[field]; else o[field] = value;
  const n = normalizeOverride(o);
  if (n) sc.elements[stepId] = n; else delete sc.elements[stepId];
  if (Object.keys(sc.elements).length) c.scenarios[scenarioId] = sc; else delete c.scenarios[scenarioId];
  return c;
}

/** Set or clear one sub-step override field. */
export function setSubOverride(cfg, scenarioId, stepId, subIndex, field, value) {
  const c = normalizeConfig(cfg);
  const o = ((c.scenarios[scenarioId] || {}).elements || {})[stepId] || {};
  const subs = { ...(o.subs || {}) };
  const so = { ...(subs[subIndex] || {}) };
  if (value == null || value === '') delete so[field]; else so[field] = value;
  if (Object.keys(so).length) subs[subIndex] = so; else delete subs[subIndex];
  return setOverride(c, scenarioId, stepId, 'subs', Object.keys(subs).length ? subs : null);
}

/** Remove every override of one element (or of a whole scenario when stepId is omitted). */
export function resetOverrides(cfg, scenarioId, stepId = null) {
  const c = normalizeConfig(cfg);
  if (!c.scenarios[scenarioId]) return c;
  if (stepId == null) delete c.scenarios[scenarioId];
  else {
    delete c.scenarios[scenarioId].elements[stepId];
    if (!Object.keys(c.scenarios[scenarioId].elements).length) delete c.scenarios[scenarioId];
  }
  return c;
}

/**
 * Rename a task everywhere it is referenced (overrides, alternates and the defaults of the given
 * base timelines), so renaming a catalogue button never breaks a mapping.
 */
export function renameTaskEverywhere(cfg, oldName, newName, baseTimelines) {
  let c = normalizeConfig(cfg);
  for (const tl of baseTimelines) {
    for (const e of tl.baseElements) {
      const o = ((c.scenarios[tl.id] || {}).elements || {})[e.id] || {};
      // Renaming back to the script's own name clears the override instead of storing a copy.
      if ((o.task || e.task) === oldName) c = setOverride(c, tl.id, e.id, 'task', newName === e.task ? null : newName);
      const script = e.alt.map((a) => a.task);
      const alts = o.alt || script;
      if (alts.includes(oldName)) {
        const next = alts.map((a) => (a === oldName ? newName : a));
        c = setOverride(c, tl.id, e.id, 'alt', next.join('\n') === script.join('\n') ? null : next);
      }
      for (const [i, so] of Object.entries(o.subs || {})) if (so.task === oldName) c = setSubOverride(c, tl.id, e.id, i, 'task', newName);
    }
  }
  return c;
}
