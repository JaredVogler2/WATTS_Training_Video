/**
 * Plain-language list of what one configuration changes compared with another — shown before
 * publishing ("Level 1 › Wait for sealant cure: WATTS button Sealant Cure Check → Waiting for
 * Parts") and used to count a draft's changes.
 */
import { catalogIndex } from './catalog.js';
import { normalizeConfig, normalizeGrading, normalizeFeatures } from './config.js';
import { contiguousSubs } from './mapping.js';

export const GRADING_FIELDS = [
  ['weights.lean', 'Score weight — lean agreement', ''],
  ['weights.elements', 'Score weight — element matches', ''],
  ['weights.boundaries', 'Score weight — element-change timing', ''],
  ['boundaryTolerance', 'Element-change tolerance', ' s'],
  ['minCoverage', 'Minimum share of an element recorded', ' %'],
  ['credits.accepted', 'Credit for an accepted alternate', ' %'],
  ['credits.sameLean', 'Credit for the right lean, other button', ' %'],
  ['credits.lumped', 'Credit for an element lumped into a neighbour', ' %'],
  ['alignRange', 'Start alignment search', ' s'],
  ['ignoreRepeatTaps', 'Ignore repeated taps of the same button', ''],
];

const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
const fmt = (v, unit) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : `${v}${unit}`);
const list = (a) => (a && a.length ? a.join(', ') : 'none');
const q = (s) => `"${s}"`;

function catalogChanges(from, to) {
  const out = [];
  if (JSON.stringify(from.catalog) === JSON.stringify(to.catalog)) return out;
  const a = catalogIndex(from.catalog), b = catalogIndex(to.catalog);
  const catsA = new Set(a.list.map((c) => c.name)), catsB = new Set(b.list.map((c) => c.name));
  for (const c of catsB) if (!catsA.has(c)) out.push(`Added category ${q(c)}`);
  for (const c of catsA) if (!catsB.has(c)) out.push(`Removed category ${q(c)}`);
  // A button that disappeared where a new one appeared (same category, same place) was renamed.
  const renamed = new Map();
  for (const cb of b.list) {
    const ca = a.list.find((c) => c.name === cb.name);
    if (!ca) continue;
    cb.tasks.forEach((t, i) => {
      const o = ca.tasks[i];
      if (o && o.name !== t.name && !b.tasks.has(o.name) && !a.tasks.has(t.name)) renamed.set(t.name, o.name);
    });
  }
  const gone = new Set(renamed.values());
  for (const [name, t] of b.tasks) {
    const old = a.tasks.get(renamed.get(name) || name);
    if (!old) out.push(`Added button ${q(name)} (${t.category}, ${t.lean})`);
    else {
      if (renamed.has(name)) out.push(`Renamed button ${q(renamed.get(name))} → ${q(name)}`);
      if (old.category !== t.category) out.push(`Moved button ${q(name)}: ${old.category} → ${t.category}`);
      if (old.lean !== t.lean) out.push(`Button ${q(name)}: lean type ${old.lean} → ${t.lean}`);
    }
  }
  for (const [name, t] of a.tasks) if (!b.tasks.has(name) && !gone.has(name)) out.push(`Removed button ${q(name)} (${t.category})`);
  return out.map((text) => ({ area: 'catalog', text }));
}

function gradingChanges(from, to) {
  const a = normalizeGrading(from.grading), b = normalizeGrading(to.grading);
  return GRADING_FIELDS.filter(([path]) => get(a, path) !== get(b, path))
    .map(([path, label, unit]) => ({ area: 'grading', text: `${label}: ${fmt(get(a, path), unit)} → ${fmt(get(b, path), unit)}` }));
}

/** The value of each editable field of a step under an override (script value when not overridden). */
export function stepValues(e, o = {}) {
  const remapped = !!o.task && o.task !== e.task; // the script's note explains its own button
  return {
    label: o.label || e.element,
    task: o.task || e.task,
    lean: o.lean || '',
    phase: o.phase ?? e.phase,
    detail: o.detail ?? e.detail,
    note: o.note ?? (remapped ? '' : e.note),
    alt: o.alt || e.alt.map((x) => x.task),
    altLean: o.altLean || e.altLean || [],
    split: !!o.split,
    mergeNext: !!o.mergeNext,
  };
}

const STEP_FIELDS = [
  ['label', (v) => q(v), 'label'],
  ['task', (v) => v, 'WATTS button'],
  ['lean', (v) => v || 'from the button', 'lean type'],
  ['alt', list, 'accepted alternates'],
  ['altLean', (v) => list(v.map((l) => `any ${l}`)), 'accepted lean types'],
  ['split', (v) => (v ? 'split into sub-steps' : 'one element'), 'split'],
  ['mergeNext', (v) => (v ? 'merged with the next element' : 'separate'), 'merge'],
  ['phase', (v) => q(v), 'phase'],
  ['detail', (v) => (v ? q(v) : 'none'), 'detail'],
  ['note', (v) => (v ? q(v) : 'none'), 'note'],
];

function elementChanges(from, to, bases) {
  const out = [];
  for (const tl of bases) {
    const fa = (from.scenarios[tl.id] || {}).elements || {};
    const fb = (to.scenarios[tl.id] || {}).elements || {};
    const short = tl.title.replace(/ — .*/, '');
    tl.baseElements.forEach((e, i) => {
      const oa = fa[e.id] || {}, ob = fb[e.id] || {};
      if (JSON.stringify(oa) === JSON.stringify(ob)) return;
      const va = stepValues(e, oa), vb = stepValues(e, ob);
      const where = `${short} › #${i + 1} ${e.element}`;
      for (const [k, show, name] of STEP_FIELDS) {
        if (JSON.stringify(va[k]) === JSON.stringify(vb[k])) continue;
        if (k === 'note' && oa.note == null && ob.note == null) continue; // dropped with a remap: not a change of its own
        const text = k === 'split' || k === 'mergeNext' ? `${where}: ${show(vb[k])}` : `${where}: ${name} ${show(va[k])} → ${show(vb[k])}`;
        out.push({ area: 'elements', scenario: tl.id, stepId: e.id, text });
      }
      for (const s of contiguousSubs(e)) {
        const sa = (oa.subs || {})[s.index] || {}, sb = (ob.subs || {})[s.index] || {};
        const label = sb.label || s.label;
        if ((sa.label || s.label) !== label) out.push({ area: 'elements', scenario: tl.id, stepId: e.id, text: `${where} › sub-step ${q(sa.label || s.label)} renamed ${q(label)}` });
        if ((sa.task || '') !== (sb.task || '')) out.push({ area: 'elements', scenario: tl.id, stepId: e.id, text: `${where} › sub-step ${q(label)}: WATTS button ${sa.task || 'same as the element'} → ${sb.task || 'same as the element'}` });
        if ((sa.lean || '') !== (sb.lean || '')) out.push({ area: 'elements', scenario: tl.id, stepId: e.id, text: `${where} › sub-step ${q(label)}: lean type ${sa.lean || 'from the button'} → ${sb.lean || 'from the button'}` });
      }
    });
  }
  return out;
}

const FEATURE_LABELS = { selfGrading: 'Self-grading (students upload a WATTS export to the answer key)' };

function featureChanges(from, to) {
  const a = normalizeFeatures(from.features), b = normalizeFeatures(to.features);
  return Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => ({ area: 'grading', text: `${FEATURE_LABELS[k] || k}: ${a[k] ? 'on' : 'off'} → ${b[k] ? 'on' : 'off'}` }));
}

/** Every difference between two configurations, as { area, text, scenario?, stepId? }. */
export function describeChanges(from, to, bases) {
  const a = normalizeConfig(from), b = normalizeConfig(to);
  return [...elementChanges(a, b, bases), ...catalogChanges(a, b), ...featureChanges(a, b), ...gradingChanges(a, b)];
}
