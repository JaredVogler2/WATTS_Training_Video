import test from 'node:test';
import assert from 'node:assert/strict';
import { getBaseTimeline, getTimeline, timelineFor, useConfig, activeGrading, SCENARIOS } from '../../static/js/scenarios/index.js';
import { normalizeConfig, emptyConfig, configJson, sameConfig, setOverride, setSubOverride, resetOverrides, renameTaskEverywhere, DEFAULT_GRADING } from '../../static/js/core/config.js';
import { defaultCatalogList, LEAN_ORDER, taskInfo } from '../../static/js/core/catalog.js';
import { gradeStudy, sampleStudy } from '../../static/js/core/grade.js';

const contiguous = (tl) => {
  let t = 0;
  for (const e of tl.elements) { assert.ok(Math.abs(e.t0 - t) < 0.11, `${e.id} starts at ${e.t0}, expected ${t}`); t = e.t1; }
  assert.ok(Math.abs(t - tl.duration) < 0.11, `ends at ${t}, flow ${tl.duration}`);
};
const leanSum = (tl) => LEAN_ORDER.reduce((s, k) => s + tl.totals[k], 0);
const cfgWith = (scn, step, o) => normalizeConfig({ scenarios: { [scn]: { elements: { [step]: o } } } });

test('the default configuration reproduces the scenario scripts exactly', () => {
  for (const s of SCENARIOS) {
    const base = getBaseTimeline(s.id);
    const tl = timelineFor(s.id, emptyConfig());
    assert.equal(tl.problems.filter((p) => p.level !== 'info').length, 0);
    assert.deepEqual(tl.elements.map((e) => [e.id, e.task, e.lean, e.t0, e.t1]), base.baseElements.map((e) => [e.id, e.task, e.lean, e.t0, e.t1]));
    assert.equal(tl.actors, base.actors, 'the animation data is shared, not copied');
  }
});

test('normalizeConfig drops junk, clamps grading and keeps valid overrides', () => {
  const c = normalizeConfig({
    schema: 9, junk: 1,
    grading: { weights: { lean: 500, elements: -3, boundaries: 'x' }, boundaryTolerance: 0, minCoverage: 400, credits: { lumped: 30 } },
    scenarios: { 'level-1': { elements: { 'cure-wait': { task: 'Waiting for Parts', lean: 'BOGUS', split: 0, alt: ['A', 'A', ''], subs: { 0: { label: 'x' }, nope: { label: 'y' } } }, empty: {} } }, bad: 3 },
    catalog: [{ name: 'Only', tasks: [['One', 'VA'], { name: 'Two', lean: 'XX' }, { name: 'One', lean: 'NVAN' }] }],
  });
  assert.equal(c.schema, 1);
  assert.equal(c.junk, undefined);
  assert.equal(c.grading.weights.lean, 100);
  assert.equal(c.grading.weights.elements, 0);
  assert.equal(c.grading.weights.boundaries, DEFAULT_GRADING.weights.boundaries);
  assert.equal(c.grading.boundaryTolerance, 0.5);
  assert.equal(c.grading.minCoverage, 95);
  assert.equal(c.grading.credits.lumped, 30);
  assert.equal(c.grading.credits.accepted, DEFAULT_GRADING.credits.accepted);
  assert.deepEqual(c.scenarios['level-1'].elements['cure-wait'], { task: 'Waiting for Parts', alt: ['A'], subs: { 0: { label: 'x' } } });
  assert.equal(c.scenarios['level-1'].elements.empty, undefined);
  assert.equal(c.scenarios.bad, undefined);
  assert.deepEqual(c.catalog, [{ name: 'Only', tasks: [{ name: 'One', lean: 'VA' }] }]);
});

test('setOverride / setSubOverride / resetOverrides add and clear fields cleanly', () => {
  let c = setOverride(emptyConfig(), 'level-1', 'cure-wait', 'task', 'Waiting for Parts');
  c = setOverride(c, 'level-1', 'cure-wait', 'lean', 'NVAD');
  c = setSubOverride(c, 'level-1', 'log-on', 1, 'label', 'Open the job');
  assert.deepEqual(c.scenarios['level-1'].elements['cure-wait'], { task: 'Waiting for Parts', lean: 'NVAD' });
  assert.deepEqual(c.scenarios['level-1'].elements['log-on'], { subs: { 1: { label: 'Open the job' } } });
  c = setOverride(c, 'level-1', 'cure-wait', 'lean', '');
  c = setSubOverride(c, 'level-1', 'log-on', 1, 'label', null);
  assert.deepEqual(c.scenarios['level-1'].elements, { 'cure-wait': { task: 'Waiting for Parts' } });
  c = resetOverrides(c, 'level-1', 'cure-wait');
  assert.deepEqual(c.scenarios, {});
  assert.ok(sameConfig(c, emptyConfig()));
  assert.ok(sameConfig({ ...emptyConfig(), meta: { updatedBy: 'a' } }, { ...emptyConfig(), meta: { updatedBy: 'b' } }), 'meta is not a change');
  assert.equal(configJson(c), configJson(normalizeConfig(JSON.parse(configJson(c)))), 'JSON round-trips');
});

test('remapping an element to another WATTS button moves its lean time', () => {
  const base = getTimeline('level-1');
  const tl = timelineFor('level-1', cfgWith('level-1', 'cure-wait', { task: 'Waiting for Parts' }));
  const cure = tl.elements.find((e) => e.id === 'cure-wait');
  assert.equal(cure.task, 'Waiting for Parts');
  assert.equal(cure.category, 'Delays');
  assert.equal(cure.lean, 'NVAD');
  assert.equal(tl.totals.NVAD - base.totals.NVAD, 60);
  assert.equal(base.totals.NVAN - tl.totals.NVAN, 60);
  assert.ok(Math.abs(leanSum(tl) - tl.duration) < 0.6);
  assert.equal(tl.problems.filter((p) => p.level === 'error').length, 0);
  assert.equal(cure.note, '', 'the script note explained the old button');
  assert.ok(base.elements.find((e) => e.id === 'cure-wait').note.length > 0);
});

test('a lean override is applied and flagged as differing from WATTS', () => {
  const tl = timelineFor('level-1', cfgWith('level-1', 'setup', { lean: 'NVAW' }));
  const e = tl.elements.find((x) => x.id === 'setup');
  assert.equal(e.lean, 'NVAW');
  assert.equal(e.catalogLean, 'NVAD');
  assert.ok(e.leanOverridden);
  assert.ok(tl.problems.some((p) => p.level === 'warning' && p.elementId === 'setup'));
});

test('splitting an element turns its sub-steps into elements with their own buttons', () => {
  const cfg = cfgWith('level-1', 'log-on', { split: true, subs: { 2: { task: 'Reading Work Instr' } } });
  const tl = timelineFor('level-1', cfg);
  const parts = tl.elements.filter((e) => e.parent === 'log-on');
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((p) => p.id), ['log-on#0', 'log-on#1', 'log-on#2']);
  assert.equal(parts[0].t0, 5);
  assert.equal(parts[2].t1, 25);
  assert.equal(parts[2].task, 'Reading Work Instr');
  assert.equal(parts[0].task, 'MES/System Entry');
  assert.equal(parts[0].element, 'Badge in');
  assert.equal(tl.elements.length, 27);
  contiguous(tl);
  assert.deepEqual(tl.elements.map((e) => e.seq), tl.elements.map((_, i) => i + 1));
  assert.ok(tl.problems.some((p) => p.level === 'info' && p.elementId === 'log-on#1'), 'two taps of the same button in a row are pointed out');
});

test('merging elements joins their time and labels and scores them as the first button', () => {
  const tl = timelineFor('level-1', cfgWith('level-1', 'walk-kiosk-start', { mergeNext: true }));
  const m = tl.elements[0];
  assert.equal(m.kind, 'merged');
  assert.deepEqual(m.srcIds, ['walk-kiosk-start', 'log-on']);
  assert.equal(m.t0, 0);
  assert.equal(m.t1, 25);
  assert.equal(m.task, 'Walking/Travel');
  assert.match(m.element, / \+ /);
  assert.equal(m.subs.length, 2);
  assert.equal(tl.elements.length, 24);
  contiguous(tl);
  assert.ok(tl.problems.some((p) => p.level === 'info' && /merged/.test(p.message)));
  const last = getBaseTimeline('level-1').baseElements.at(-1).id;
  assert.ok(timelineFor('level-1', cfgWith('level-1', last, { mergeNext: true })).problems.some((p) => p.level === 'warning'));
});

test('unknown buttons and stale overrides are reported', () => {
  const cfg = normalizeConfig({ scenarios: { 'level-2': { elements: { position: { task: 'Not A Button' }, 'gone-step': { label: 'x' }, fasten: { alt: ['Nope'] } } } } });
  const tl = timelineFor('level-2', cfg);
  assert.ok(tl.problems.some((p) => p.level === 'error' && p.elementId === 'position'));
  assert.ok(tl.problems.some((p) => p.level === 'warning' && p.elementId === 'gone-step'));
  assert.ok(tl.problems.some((p) => p.level === 'warning' && p.elementId === 'fasten'));
});

test('a custom catalogue changes categories and leans, and renames follow everywhere', () => {
  const list = defaultCatalogList();
  const delays = list.find((c) => c.name === 'Delays');
  delays.tasks.find((t) => t.name === 'Waiting for QA').name = 'Waiting for Quality';
  list.find((c) => c.name === 'Support').tasks.find((t) => t.name === 'MES/System Entry').lean = 'NVAW';
  const bases = SCENARIOS.map((s) => getBaseTimeline(s.id));
  let cfg = renameTaskEverywhere(normalizeConfig({ catalog: list }), 'Waiting for QA', 'Waiting for Quality', bases);
  cfg = normalizeConfig(cfg);
  for (const s of SCENARIOS) {
    const tl = timelineFor(s.id, cfg);
    assert.equal(tl.problems.filter((p) => p.level === 'error').length, 0, `${s.id}: ${JSON.stringify(tl.problems)}`);
    assert.ok(tl.elements.some((e) => e.task === 'Waiting for Quality'));
    assert.ok(!tl.elements.some((e) => e.task === 'Waiting for QA'));
    for (const e of tl.elements.filter((x) => x.task === 'MES/System Entry')) assert.equal(e.lean, 'NVAW');
  }
});

test('useConfig switches the active key, catalogue and grading rules for the whole app', () => {
  const list = defaultCatalogList();
  list[0].tasks.push({ name: 'Trainer Test Button', lean: 'VA' });
  try {
    useConfig({ catalog: list, grading: { boundaryTolerance: 6 }, scenarios: { 'level-1': { elements: { 'cure-wait': { task: 'Waiting for Parts' } } } } });
    assert.equal(getTimeline('level-1').elements.find((e) => e.id === 'cure-wait').task, 'Waiting for Parts');
    assert.equal(activeGrading().boundaryTolerance, 6);
    assert.ok(taskInfo('Trainer Test Button'));
    const tl = getTimeline('level-1');
    const g = gradeStudy(tl, tl.elements.map((e) => ({ ...e })), { settings: activeGrading() });
    assert.ok(g.score >= 99, `perfect study under the new key scores ${g.score}`);
    const sample = gradeStudy(tl, sampleStudy(tl, 5), { settings: activeGrading() });
    assert.ok(sample.score > 50 && sample.score < 100);
  } finally {
    useConfig(null);
  }
  assert.equal(getTimeline('level-1').elements.find((e) => e.id === 'cure-wait').task, 'Sealant Cure Check');
  assert.equal(taskInfo('Trainer Test Button'), null);
});

test('describeChanges lists element, sub-step, catalogue and grading changes in words', async () => {
  const { describeChanges } = await import('../../static/js/core/configDiff.js');
  const bases = SCENARIOS.map((s) => getBaseTimeline(s.id));
  assert.deepEqual(describeChanges(emptyConfig(), emptyConfig(), bases), []);
  const list = defaultCatalogList();
  list.find((c) => c.name === 'Quality').tasks.find((t) => t.name === 'Sealant Cure Check').lean = 'NVAD';
  list[0].tasks.push({ name: 'Brand New', lean: 'VA' });
  const to = normalizeConfig({
    catalog: list,
    grading: { boundaryTolerance: 6 },
    scenarios: { 'level-1': { elements: { 'cure-wait': { task: 'Waiting for Parts', lean: 'NVAD' }, 'log-on': { split: true, subs: { 1: { task: 'Reading Work Instr' } } } } } },
  });
  const texts = describeChanges(emptyConfig(), to, bases).map((c) => c.text);
  assert.ok(texts.some((t) => /Level 1 › #16 .*WATTS button Sealant Cure Check → Waiting for Parts/.test(t)), texts.join('\n'));
  assert.ok(texts.some((t) => /lean type from the button → NVAD/.test(t)));
  assert.ok(texts.some((t) => /#2 .*split into sub-steps/.test(t)));
  assert.ok(texts.some((t) => /sub-step "Log on & open job": WATTS button same as the element → Reading Work Instr/.test(t)));
  assert.ok(texts.includes('Button "Sealant Cure Check": lean type NVAN → NVAD'));
  assert.ok(texts.some((t) => /Added button "Brand New"/.test(t)));
  assert.ok(texts.includes('Element-change tolerance: 4 s → 6 s'));
  assert.equal(describeChanges(to, to, bases).length, 0);
  const renamedList = defaultCatalogList();
  renamedList.find((c) => c.name === 'Delays').tasks.find((t) => t.name === 'Waiting for Parts').name = 'Waiting for Material';
  const renamed = describeChanges(emptyConfig(), { catalog: renamedList }, bases).map((c) => c.text);
  assert.deepEqual(renamed, ['Renamed button "Waiting for Parts" → "Waiting for Material"']);
});

test('renaming a button back restores the script mapping without leftover overrides', () => {
  const bases = SCENARIOS.map((s) => getBaseTimeline(s.id));
  const there = renameTaskEverywhere(emptyConfig(), 'Gathering Tools', 'Gather Tools', bases);
  assert.ok(Object.keys(there.scenarios).length > 0);
  const back = renameTaskEverywhere(there, 'Gather Tools', 'Gathering Tools', bases);
  assert.deepEqual(back.scenarios, {});
  // An empty list is a real override: "no accepted alternates".
  const none = setOverride(emptyConfig(), 'level-1', 'gather-tools', 'alt', []);
  assert.deepEqual(none.scenarios['level-1'].elements['gather-tools'], { alt: [] });
  assert.deepEqual(timelineFor('level-1', none).elements.find((e) => e.id === 'gather-tools').alt, []);
});
