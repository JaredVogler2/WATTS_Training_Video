/**
 * Grade a trainee's WATTS time study against a scenario's answer key.
 *
 * Input rows come from a WATTS export (sheet "TimeStudyElements": TaskName, CategoryName,
 * CategoryType, StartTimestamp, EndTimestamp, DurationSecs), the older tablet "Timeline" sheet
 * (Task, Category, VA Type, Duration (sec)) or a CSV with the same headers. Timing is relative to
 * the first element; a small start offset (the trainee pressing Begin early or late) is found
 * automatically.
 */
import { findTask, normalizeLean, LEAN_ORDER } from './catalog.js';

const HEADERS = {
  task: ['taskname', 'task', 'element2', 'subtask'],
  category: ['categoryname', 'category', 'element1'],
  lean: ['categorytype', 'vatype', 'leantype', 'lean', 'type', 'classification'],
  start: ['starttimestamp', 'starttime', 'start'],
  end: ['endtimestamp', 'endtime', 'end'],
  dur: ['durationsecs', 'durationsec', 'duration', 'durations', 'secs', 'seconds'],
  durMin: ['durationmin', 'durationmins', 'minutes'],
  seq: ['sequencenum', 'seq', 'sequence', '#', 'no'],
};

const norm = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9#]+/g, '');

/** Pick the element sheet from a workbook-like { SheetNames, rows(name) } and parse it. */
export function parseWorkbookRows(sheets) {
  const order = ['TimeStudyElements', 'Timeline', 'Elements'];
  const names = Object.keys(sheets);
  const pick = order.map((o) => names.find((n) => n.toLowerCase() === o.toLowerCase())).find(Boolean);
  const candidates = pick ? [pick, ...names.filter((n) => n !== pick)] : names;
  for (const name of candidates) {
    const parsed = parseRows(sheets[name]);
    if (parsed.elements.length) return { ...parsed, sheet: name };
  }
  return { elements: [], warnings: ['No sheet with a task column and a duration or time column was found.'], sheet: null };
}

/** Parse an array-of-arrays (header row somewhere near the top) into study elements. */
export function parseRows(aoa) {
  const warnings = [];
  if (!Array.isArray(aoa) || !aoa.length) return { elements: [], warnings };
  let hdrIdx = -1;
  let cols = null;
  for (let r = 0; r < Math.min(aoa.length, 15); r++) {
    const row = (aoa[r] || []).map(norm);
    const find = (keys) => { for (const k of keys) { const i = row.indexOf(k); if (i >= 0) return i; } return -1; };
    const c = { task: find(HEADERS.task), category: find(HEADERS.category), lean: find(HEADERS.lean), start: find(HEADERS.start), end: find(HEADERS.end), dur: find(HEADERS.dur), durMin: find(HEADERS.durMin), seq: find(HEADERS.seq) };
    if (c.task >= 0 && (c.dur >= 0 || c.durMin >= 0 || (c.start >= 0 && c.end >= 0))) { hdrIdx = r; cols = c; break; }
  }
  if (hdrIdx < 0) return { elements: [], warnings };
  const raw = [];
  for (let r = hdrIdx + 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    const name = row[cols.task];
    if (name == null || String(name).trim() === '') continue;
    const start = cols.start >= 0 ? toSeconds(row[cols.start]) : null;
    const end = cols.end >= 0 ? toSeconds(row[cols.end]) : null;
    let dur = cols.dur >= 0 ? Number(row[cols.dur]) : NaN;
    if (!Number.isFinite(dur) && cols.durMin >= 0) dur = Number(row[cols.durMin]) * 60;
    if (!Number.isFinite(dur) && start != null && end != null) dur = end - start;
    if (!Number.isFinite(dur) || dur < 0) continue;
    const known = findTask(name);
    const lean = normalizeLean(cols.lean >= 0 ? row[cols.lean] : null) || (known && known.lean);
    if (!known) warnings.push(`"${name}" is not a WATTS catalogue task — compared by lean type only.`);
    raw.push({
      seq: cols.seq >= 0 ? Number(row[cols.seq]) : raw.length + 1,
      task: known ? known.task : String(name).trim(),
      category: known ? known.category : String((cols.category >= 0 && row[cols.category]) || ''),
      lean: lean || 'NVAN', start, end, dur,
    });
  }
  if (raw.every((e) => Number.isFinite(e.seq))) raw.sort((a, b) => a.seq - b.seq);
  // Build a timeline: timestamps when present (pauses become gaps), otherwise back-to-back durations.
  const useStamps = raw.length && raw.every((e) => e.start != null);
  const t0 = useStamps ? Math.min(...raw.map((e) => e.start)) : 0;
  let acc = 0;
  const elements = raw.map((e) => {
    const s = useStamps ? e.start - t0 : acc;
    acc = s + e.dur;
    return { task: e.task, category: e.category, lean: e.lean, t0: s, t1: s + e.dur, dur: e.dur };
  });
  return { elements, warnings: [...new Set(warnings)] };
}

/** Seconds from an ISO-ish timestamp, an Excel serial date, or a "hh:mm:ss" string. */
function toSeconds(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v.getTime() / 1000;
  if (typeof v === 'number') return v > 20000 ? v * 86400 : v; // Excel serial days vs plain seconds
  const s = String(v).trim();
  const hms = /^(\d{1,2}):(\d{2}):(\d{2}(?:\.\d+)?)\s*(AM|PM)?$/i.exec(s);
  if (hms) {
    let h = Number(hms[1]);
    if (hms[4]) { const pm = hms[4].toUpperCase() === 'PM'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
    return h * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  }
  const d = Date.parse(s.replace(' ', 'T'));
  return Number.isFinite(d) ? d / 1000 : null;
}

/** Merge consecutive taps of the same task (e.g. "Drilling Hole" tapped once per hole). */
export function mergeRepeats(elements) {
  const out = [];
  for (const e of elements) {
    const last = out[out.length - 1];
    if (last && last.task === e.task && e.t0 - last.t1 < 0.6) { last.t1 = e.t1; last.dur = last.t1 - last.t0; last.merged = (last.merged || 1) + 1; }
    else out.push({ ...e });
  }
  return out;
}

const accepts = (k, task, lean) => k.task === task || k.alt.some((a) => a.task === task) || (k.altLean || []).includes(lean);

function leanAt(list, t) {
  for (const e of list) if (t >= e.t0 && t < e.t1) return e;
  return null;
}

/** Fraction of the key's flow time where the trainee's lean type (and task) agree. */
function agreement(key, study, offset, dt = 0.1) {
  let lean = 0, task = 0, n = 0;
  const shifted = study.map((e) => ({ ...e, t0: e.t0 + offset, t1: e.t1 + offset }));
  let j = 0;
  for (const k of key) {
    for (let t = k.t0 + dt / 2; t < k.t1; t += dt) {
      while (j < shifted.length - 1 && shifted[j].t1 <= t) j++;
      let e = shifted[j] && t >= shifted[j].t0 && t < shifted[j].t1 ? shifted[j] : leanAt(shifted, t);
      n++;
      if (!e) continue;
      if (e.lean === k.lean) lean++;
      if (accepts(k, e.task, e.lean)) task++;
    }
  }
  return { lean: n ? lean / n : 0, task: n ? task / n : 0 };
}

/** Best start offset (seconds added to the trainee's times) within ±range. */
export function bestOffset(key, study, range = 20) {
  let best = { offset: 0, score: -1 };
  for (let o = -range; o <= range + 1e-9; o += 0.5) {
    const a = agreement(key, study, o, 0.25);
    const score = a.lean * 0.6 + a.task * 0.4 - Math.abs(o) * 0.0005;
    if (score > best.score) best = { offset: o, score };
  }
  // refine
  const base = best.offset;
  for (let o = base - 0.5; o <= base + 0.5 + 1e-9; o += 0.1) {
    const a = agreement(key, study, o, 0.1);
    const score = a.lean * 0.6 + a.task * 0.4 - Math.abs(o) * 0.0005;
    if (score > best.score) best = { offset: Math.round(o * 10) / 10, score };
  }
  return best.offset;
}

/**
 * Grade a parsed study against a compiled timeline. Returns per-element results, lean totals,
 * agreement metrics and an overall 0–100 score with its components.
 */
export function gradeStudy(tl, elements, { offset = null } = {}) {
  const key = tl.elements;
  const study = mergeRepeats(elements);
  const off = offset == null ? bestOffset(key, study) : offset;
  const shifted = study.map((e, i) => ({ ...e, idx: i, t0: e.t0 + off, t1: e.t1 + off }));
  const ag = agreement(key, study, off);

  const used = new Map();
  const results = key.map((k) => {
    let best = null, bestOv = 0;
    for (const e of shifted) {
      const ov = Math.min(k.t1, e.t1) - Math.max(k.t0, e.t0);
      if (ov > bestOv) { bestOv = ov; best = e; }
    }
    const cover = bestOv / k.dur;
    let status = 'missed';
    if (best && cover >= 0.4) {
      if (best.task === k.task) status = 'exact';
      else if (accepts(k, best.task, best.lean)) status = 'accepted';
      else if (best.lean === k.lean) status = 'same-lean';
      else status = 'wrong';
    }
    // A trainee element that best matches two key elements means they were lumped together.
    if (best && status !== 'missed') used.set(best.idx, (used.get(best.idx) || 0) + 1);
    const startErr = best && status !== 'missed' ? best.t0 - k.t0 : null;
    return {
      seq: k.seq, element: k.element, keyTask: k.task, keyLean: k.lean, keyT0: k.t0, keyDur: k.dur,
      task: best ? best.task : null, lean: best ? best.lean : null, t0: best ? best.t0 : null, dur: best ? best.dur : null,
      cover, status, startErr, studyIdx: best ? best.idx : null,
    };
  });
  for (const r of results) if (r.studyIdx != null && used.get(r.studyIdx) > 1 && r.status !== 'missed') r.lumped = true;
  const extra = shifted.filter((e) => !results.some((r) => r.studyIdx === e.idx) && e.dur >= 1.5);

  const totalsKey = Object.fromEntries(LEAN_ORDER.map((l) => [l, 0]));
  const totalsYou = Object.fromEntries(LEAN_ORDER.map((l) => [l, 0]));
  for (const k of key) totalsKey[k.lean] += k.dur;
  for (const e of study) if (totalsYou[e.lean] != null) totalsYou[e.lean] += e.dur;
  const keyTotal = key.reduce((s, k) => s + k.dur, 0);
  const youTotal = study.reduce((s, e) => s + e.dur, 0);

  const pts = { exact: 1, accepted: 1, 'same-lean': 0.5, wrong: 0, missed: 0 };
  const elementScore = results.reduce((s, r) => s + pts[r.status], 0) / results.length;
  const timed = results.filter((r) => r.startErr != null);
  const boundaryScore = timed.length ? timed.reduce((s, r) => s + Math.max(0, 1 - Math.abs(r.startErr) / 4), 0) / results.length : 0;
  const score = Math.round(100 * (0.5 * ag.lean + 0.3 * elementScore + 0.2 * boundaryScore));
  const meanAbsStart = timed.length ? timed.reduce((s, r) => s + Math.abs(r.startErr), 0) / timed.length : null;
  return {
    offset: off, score, leanAgreement: ag.lean, taskAgreement: ag.task, elementScore, boundaryScore, meanAbsStart,
    results, extra, studyCount: study.length, rawCount: elements.length, keyCount: key.length,
    totals: { key: totalsKey, you: totalsYou, keyTotal, youTotal },
    counts: Object.fromEntries(['exact', 'accepted', 'same-lean', 'wrong', 'missed'].map((s) => [s, results.filter((r) => r.status === s).length])),
  };
}

/**
 * A plausible trainee study generated from the key (reaction delays, one or two slips), used to
 * demonstrate grading without a real export. Deterministic for a given seed.
 */
export function sampleStudy(tl, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const slips = { 'Gathering Tools': 'Tool Retrieval', 'QA Buyoff': 'Torque Verification', 'Setting Up Equip': 'Setup/Positioning' };
  const out = [];
  let lag = 0.6 + rnd() * 0.6;
  tl.elements.forEach((k, i) => {
    const nextLag = 0.4 + rnd() * 1.3;
    const t0 = k.t0 + lag;
    const t1 = (tl.elements[i + 1] ? tl.elements[i + 1].t0 : k.t1) + nextLag;
    let task = k.task;
    if (slips[task] && rnd() < 0.5) task = slips[task];
    const info = findTask(task);
    // Occasionally a short walk is not tapped and gets lumped into the previous element.
    if (k.task === 'Walking/Travel' && k.dur <= 5 && rnd() < 0.5 && out.length) { out[out.length - 1].t1 = t1; out[out.length - 1].dur = out[out.length - 1].t1 - out[out.length - 1].t0; lag = nextLag; return; }
    out.push({ task, category: info.category, lean: info.lean, t0, t1, dur: t1 - t0 });
    lag = nextLag;
  });
  // WATTS times are relative to the trainee's first tap.
  const first = out[0].t0;
  return out.map((e) => ({ ...e, t0: e.t0 - first, t1: e.t1 - first }));
}
