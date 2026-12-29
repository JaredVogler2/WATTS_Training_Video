import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { getTimeline } from '../../static/js/scenarios/index.js';
import { parseRows, parseWorkbookRows, gradeStudy, sampleStudy, mergeRepeats } from '../../static/js/core/grade.js';

const toWattsRows = (els, startMs = Date.UTC(2026, 9, 19, 14, 0, 0)) => [
  ['ElementID', 'TimeStudyID', 'SOI', 'SequenceNum', 'TaskName', 'CategoryName', 'CategoryType', 'StartTimestamp', 'EndTimestamp', 'DurationSecs'],
  ...els.map((e, i) => ['', 'TS-1', 'TRN-101', i + 1, e.task, e.category, e.lean,
    new Date(startMs + e.t0 * 1000).toISOString().replace('Z', ''), new Date(startMs + e.t1 * 1000).toISOString().replace('Z', ''), +(e.dur).toFixed(3)]),
];

test('a perfect study (the key itself) scores 100 with zero offset', () => {
  const tl = getTimeline('level-1');
  const g = gradeStudy(tl, tl.elements.map((e) => ({ ...e })));
  assert.equal(g.offset, 0);
  assert.equal(g.counts.exact, tl.elements.length);
  assert.ok(g.score >= 99, `score ${g.score}`);
});

test('WATTS TimeStudyElements rows parse with timestamps and are graded', () => {
  const tl = getTimeline('level-2');
  const study = sampleStudy(tl, 3);
  const parsed = parseWorkbookRows({ TimeStudyRecords: [['TimeStudyID'], ['TS-1']], TimeStudyElements: toWattsRows(study) });
  assert.equal(parsed.sheet, 'TimeStudyElements');
  assert.equal(parsed.elements.length, study.length);
  assert.ok(Math.abs(parsed.elements[3].t0 - study[3].t0) < 0.01);
  const g = gradeStudy(tl, parsed.elements);
  assert.ok(Math.abs(g.offset) < 3, `offset ${g.offset}`);
  assert.ok(g.leanAgreement > 0.85, `lean agreement ${g.leanAgreement}`);
  assert.ok(g.score > 70 && g.score < 100, `score ${g.score}`);
});

test('tablet Timeline sheet (durations only) parses back-to-back', () => {
  const rows = [['#', 'Start Time', 'End Time', 'Duration (sec)', 'Duration (min)', 'Category', 'Task', 'VA Type'],
    [1, '10:00:00 AM', '10:00:05 AM', 5, 0.083, 'Material Handling', 'Walking/Travel', 'NVAW'],
    [2, '10:00:05 AM', '10:00:25 AM', 20, 0.333, 'Support', 'MES/System Entry', 'NVAN']];
  const p = parseRows(rows);
  assert.equal(p.elements.length, 2);
  assert.equal(p.elements[1].t0, 5);
  assert.equal(p.elements[1].lean, 'NVAN');
});

test('repeated taps of the same task merge (one tap per hole)', () => {
  const m = mergeRepeats([{ task: 'Drilling Hole', t0: 0, t1: 5, dur: 5 }, { task: 'Drilling Hole', t0: 5, t1: 10, dur: 5 }, { task: 'Walking/Travel', t0: 10, t1: 12, dur: 2 }]);
  assert.equal(m.length, 2);
  assert.equal(m[0].dur, 10);
});

test('a wrong lean choice is flagged and lowers lean agreement', () => {
  const tl = getTimeline('level-1');
  const study = tl.elements.map((e) => (e.task === 'Waiting for QA' ? { ...e, task: 'Walking/Travel', lean: 'NVAW', category: 'Material Handling' } : { ...e }));
  const g = gradeStudy(tl, study, { offset: 0 });
  const waits = g.results.filter((r) => r.keyTask === 'Waiting for QA');
  assert.ok(waits.every((r) => r.status === 'wrong'));
  assert.ok(g.leanAgreement < 1);
});

test('cure wait recorded as a Delays button is accepted (alternate lean)', () => {
  const tl = getTimeline('level-1');
  const study = tl.elements.map((e) => (e.task === 'Sealant Cure Check' ? { ...e, task: 'Waiting for Parts', lean: 'NVAD', category: 'Delays' } : { ...e }));
  const g = gradeStudy(tl, study, { offset: 0 });
  assert.equal(g.results.find((r) => r.keyTask === 'Sealant Cure Check').status, 'accepted');
});

test('an untapped element is lumped into its neighbor, not "wrong"', () => {
  const tl = getTimeline('level-1');
  // The trainee never taps "Waiting for QA": the walk back runs on until QA starts.
  const study = [];
  for (const e of tl.elements) {
    if (e.id === 'wait-ipi') { study[study.length - 1].t1 = e.t1; study[study.length - 1].dur = e.t1 - study[study.length - 1].t0; continue; }
    study.push({ ...e });
  }
  const g = gradeStudy(tl, study, { offset: 0 });
  assert.equal(g.results.find((r) => r.id === 'wait-ipi').status, 'lumped');
  assert.equal(g.results.find((r) => r.id === 'walk-back-ipi').status, 'exact');
  assert.equal(g.changes.matched, g.changes.total - 1, 'one element change was not tapped');
  assert.ok(g.boundaryScore < 1 && g.elementScore < 1);
});

test('element changes are matched within the tolerance; extra taps cost boundary credit', () => {
  const tl = getTimeline('level-2');
  const late = tl.elements.map((e, i) => ({ ...e, t0: i ? e.t0 + 3 : e.t0, t1: e.t1 + 3, dur: 0 }));
  late.forEach((e) => { e.dur = e.t1 - e.t0; });
  const strict = gradeStudy(tl, late, { offset: 0, settings: { boundaryTolerance: 2 } });
  const loose = gradeStudy(tl, late, { offset: 0, settings: { boundaryTolerance: 6 } });
  // (a few late taps still land within 2 s of the *next* change after a short element)
  assert.ok(strict.changes.matched <= 3, `strict matched ${strict.changes.matched}`);
  assert.equal(loose.changes.matched, loose.changes.total);
  assert.ok(Math.abs(loose.changes.meanAbsErr - 3) < 0.01);
  assert.ok(loose.boundaryScore > strict.boundaryScore);

  // Splitting a key element in two with a different button adds an extra element change.
  const perfect = tl.elements.map((e) => ({ ...e }));
  const fasten = perfect.findIndex((e) => e.id === 'fasten');
  const f = perfect[fasten];
  const mid = (f.t0 + f.t1) / 2;
  perfect.splice(fasten, 1, { ...f, t1: mid, dur: mid - f.t0 }, { ...f, task: 'Torquing Fastener', t0: mid, dur: f.t1 - mid });
  const g = gradeStudy(tl, perfect, { offset: 0 });
  assert.equal(g.changes.extra, 1);
  assert.ok(g.boundaryScore < 1);
  assert.equal(g.results.find((r) => r.id === 'fasten').status, 'exact', 'the button used for most of it still counts');
});

test('grading weights and credits come from the settings', () => {
  const tl = getTimeline('level-1');
  const study = tl.elements.map((e) => (e.task === 'Gathering Tools' ? { ...e, task: 'Tool Retrieval', lean: 'NVAW', category: 'Material Handling' } : { ...e }));
  const full = gradeStudy(tl, study, { offset: 0 });
  assert.equal(full.counts.accepted, 2);
  const noAlt = gradeStudy(tl, study, { offset: 0, settings: { credits: { accepted: 0 } } });
  assert.ok(noAlt.elementScore < full.elementScore);
  const leanOnly = gradeStudy(tl, study, { offset: 0, settings: { weights: { lean: 100, elements: 0, boundaries: 0 } } });
  assert.equal(leanOnly.score, Math.round(leanOnly.leanAgreement * 100));
});

// Frozen from Training_2028 on aeba40e. A change in the video must never
// introduce new default answers or silently drop an accepted alternate.
const keys = JSON.parse(readFileSync(new URL('../fixtures/answers-2028.json', import.meta.url)));
for (const [level, key] of Object.entries(keys)) {
  test(`${level} retains the complete answer key and accepts every alternate task`, () => {
    const tl = getTimeline(level);
    const answers = tl.elements.map(({ id, element, category, task, lean, alt, altLean }) =>
      ({ id, element, category, task, lean, alt, altLean }));
    assert.deepEqual(answers, key);
    const study = tl.elements.map((e, i) => ({ ...e, ...key[i] }));
    const result = gradeStudy(tl, study);
    assert.equal(result.score, 100);
    assert.equal(result.counts.exact, key.length);
    assert.equal(result.changes.matched, key.length - 1);
    assert.equal(result.offset, 0);
    for (const [i, answer] of key.entries()) {
      for (const alternate of answer.alt) {
        const attempt = study.map((e, j) => i === j ? { ...e, ...alternate } : e);
        const status = gradeStudy(tl, attempt).results[i].status;
        assert.equal(status, 'accepted', `${answer.id} with ${alternate.task}`);
      }
    }
  });
}
