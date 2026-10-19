/**
 * Apply a configuration to a compiled scenario: produce the answer-key elements (relabelled,
 * remapped to WATTS buttons, lean overrides, split into sub-steps or merged with neighbours) and
 * a list of problems for the configuration panel. The animation data is shared untouched.
 */
import { LEAN_ORDER } from './catalog.js';
import { leanTotals, phaseSummary } from './timeline.js';

const round1 = (v) => Math.round(v * 10) / 10;

/**
 * Sub-steps of an element made contiguous: they start at the element start, end at its end and
 * leave no gaps (gaps are absorbed by the previous sub-step). `index` keeps the original position
 * so configuration overrides stay attached to the right sub-step.
 */
export function contiguousSubs(e) {
  const subs = (e.subs || []).map((s, index) => ({ ...s, index })).filter((s) => s.t1 > s.t0).sort((a, b) => a.t0 - b.t0);
  if (!subs.length) return [];
  subs[0].t0 = e.t0;
  for (let i = 1; i < subs.length; i++) {
    if (subs[i].t0 > subs[i - 1].t1) subs[i - 1].t1 = subs[i].t0;
    if (subs[i].t0 < subs[i - 1].t1) subs[i].t0 = subs[i - 1].t1;
  }
  subs[subs.length - 1].t1 = e.t1;
  return subs.filter((s) => s.t1 - s.t0 > 0.05).map((s) => ({ ...s, t0: round1(s.t0), t1: round1(s.t1), dur: round1(s.t1 - s.t0) }));
}

/**
 * @param base   compiled timeline (its `baseElements` come from the scenario script)
 * @param scnCfg configuration for this scenario: { elements: { [stepId]: override } }
 * @param catalog active catalogue index ({ tasks: Map })
 * @returns { elements, problems }
 */
export function applyMapping(base, scnCfg, catalog) {
  const ov = (scnCfg && scnCfg.elements) || {};
  const problems = [];
  const info = (task) => catalog.tasks.get(task) || null;
  const add = (level, elementId, message) => problems.push({ level, elementId, message });
  const known = new Set(base.baseElements.map((e) => e.id));
  for (const id of Object.keys(ov)) if (!known.has(id)) add('warning', id, `Saved settings for element "${id}" no longer match an element in this scenario (they are ignored).`);

  // 1. Resolve every base element with its overrides.
  const resolved = base.baseElements.map((e) => {
    const o = ov[e.id] || {};
    const task = o.task || e.task;
    const ti = info(task);
    if (!ti) add('error', e.id, `"${task}" is not a button in the WATTS catalogue.`);
    const catalogLean = ti ? ti.lean : null;
    const lean = o.lean || catalogLean || e.lean;
    if (o.lean && catalogLean && o.lean !== catalogLean) {
      add('warning', e.id, `Lean set to ${o.lean}, but WATTS records "${task}" as ${catalogLean} — students' WATTS lean totals will differ from the key here.`);
    }
    const altNames = o.alt || e.alt.map((a) => a.task);
    const alt = altNames.map((name) => {
      const ai = info(name);
      if (!ai) add('warning', e.id, `Accepted alternate "${name}" is not in the WATTS catalogue.`);
      return ai ? { task: name, category: ai.category, lean: ai.lean } : { task: name, category: '', lean: null };
    });
    const subs = contiguousSubs(e).map((s) => {
      const so = (o.subs || {})[s.index] || {};
      const sTask = so.task || null;
      const sInfo = sTask ? info(sTask) : null;
      if (sTask && !sInfo) add('error', e.id, `Sub-step "${so.label || s.label}" uses "${sTask}", which is not in the WATTS catalogue.`);
      return { ...s, label: so.label || s.label, baseLabel: s.label, task: sTask, lean: so.lean || (sInfo ? sInfo.lean : null) };
    });
    for (const i of Object.keys(o.subs || {})) {
      if (!subs.some((s) => String(s.index) === i)) add('warning', e.id, `Settings for sub-step ${Number(i) + 1} of "${e.element}" no longer match a sub-step.`);
    }
    let split = !!o.split;
    if (split && subs.length < 2) { add('warning', e.id, `"${o.label || e.element}" has no sub-steps to split into.`); split = false; }
    // The script's notes explain its own choice of button; they no longer apply once remapped.
    const remapped = !!o.task && o.task !== e.task;
    return {
      src: e, id: e.id, label: o.label || e.element, labelOverridden: !!o.label, task, category: ti ? ti.category : '(not in catalogue)', lean, catalogLean,
      inCatalog: !!ti, leanOverridden: !!(o.lean && o.lean !== catalogLean), alt, altLean: o.altLean || e.altLean || [],
      altLeanNote: o.alt || o.altLean || remapped ? '' : e.altLeanNote || '', phase: o.phase || e.phase, detail: o.detail ?? e.detail,
      note: o.note ?? (remapped ? '' : e.note), cue: e.cue, subs, split, mergeNext: !!o.mergeNext && !split,
    };
  });

  // 2. Split elements into their sub-steps.
  const expanded = [];
  for (const r of resolved) {
    if (!r.split) { expanded.push(r); continue; }
    r.subs.forEach((s, k) => {
      const task = s.task || r.task;
      const ti = info(task);
      const sameTask = task === r.task;
      expanded.push({
        ...r, id: `${r.id}#${s.index}`, parent: r.id, subIndex: s.index, label: s.label, labelOverridden: s.label !== s.baseLabel, task,
        category: ti ? ti.category : '(not in catalogue)', inCatalog: !!ti,
        lean: s.lean || (ti ? ti.lean : r.lean), catalogLean: ti ? ti.lean : null,
        alt: sameTask ? r.alt : [], altLean: sameTask ? r.altLean : [], altLeanNote: sameTask ? r.altLeanNote : '',
        detail: k === 0 ? r.detail : '', note: k === 0 ? r.note : '', subs: [], src: { ...r.src, t0: s.t0, t1: s.t1 },
        mergeNext: false, kind: 'sub',
      });
    });
  }

  // 3. Merge runs of "merge with next" (the first element's button and lean cover the whole run).
  const merged = [];
  for (let i = 0; i < expanded.length; i++) {
    const first = expanded[i];
    if (first.mergeNext && i === expanded.length - 1) add('warning', first.id, `"${first.label}" is the last element — there is nothing after it to merge with.`);
    if (!first.mergeNext || i === expanded.length - 1) { merged.push({ ...first, kind: first.kind || 'element', srcIds: [first.id] }); continue; }
    const group = [first];
    while (group[group.length - 1].mergeNext && i + 1 < expanded.length) group.push(expanded[++i]);
    const last = group[group.length - 1];
    const others = [...new Set(group.slice(1).map((g) => g.task).filter((t) => t !== first.task))];
    if (others.length) add('info', first.id, `"${first.label}" is merged with ${others.map((t) => `"${t}"`).join(', ')} time — the merged element is scored as "${first.task}" (${first.lean}).`);
    merged.push({
      ...first, kind: 'merged', id: `${first.id}+${group.length - 1}`, srcIds: group.map((g) => g.id),
      label: first.labelOverridden ? first.label : group.map((g) => g.label).join(' + '),
      detail: group.map((g) => g.detail).filter(Boolean).join(' '), note: group.map((g) => g.note).filter(Boolean).join(' '),
      src: { ...first.src, t1: last.src.t1 },
      subs: group.map((g) => ({ label: g.label, t0: g.src.t0, t1: g.src.t1, dur: round1(g.src.t1 - g.src.t0), task: g.task, lean: g.lean })),
    });
  }

  // 4. Number, time and check the final list.
  const elements = merged.map((m, k) => ({
    seq: k + 1, id: m.id, srcIds: m.srcIds, kind: m.kind, parent: m.parent || null,
    t0: round1(m.src.t0), t1: round1(m.src.t1), dur: round1(m.src.t1 - m.src.t0),
    task: m.task, category: m.category, lean: m.lean, catalogLean: m.catalogLean, inCatalog: m.inCatalog, leanOverridden: !!m.leanOverridden,
    element: m.label, detail: m.detail || '', phase: m.phase || '', cue: m.cue || '', note: m.note || '',
    alt: m.alt, altLean: m.altLean, altLeanNote: m.altLeanNote || '',
    subs: m.kind === 'merged' ? m.subs : (m.subs || []).map((s) => ({ label: s.label, t0: s.t0, t1: s.t1, dur: s.dur, task: s.task, lean: s.lean })),
  }));
  for (let k = 1; k < elements.length; k++) {
    if (elements[k].task === elements[k - 1].task) {
      add('info', elements[k].id, `Elements ${k} and ${k + 1} both use "${elements[k].task}" — students tap it again at the change (WATTS starts a new element on every tap).`);
    }
  }
  for (const e of elements) if (!LEAN_ORDER.includes(e.lean)) add('error', e.id, `"${e.element}" has no valid lean type.`);
  return { elements, problems };
}

/** The scenario as scored under a configuration: shares the animation, replaces the key. */
export function effectiveTimeline(base, scnCfg, catalog) {
  const { elements, problems } = applyMapping(base, scnCfg, catalog);
  return { ...base, elements, totals: leanTotals(elements), phases: phaseSummary(elements), problems };
}
