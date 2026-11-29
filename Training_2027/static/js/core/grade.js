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
import { normalizeGrading } from './config.js';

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

function elementAt(list, t) {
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
      const e = shifted[j] && t >= shifted[j].t0 && t < shifted[j].t1 ? shifted[j] : elementAt(shifted, t);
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
  const base = best.offset;
  for (let o = base - 0.5; o <= base + 0.5 + 1e-9; o += 0.1) {
    const a = agreement(key, study, o, 0.1);
    const score = a.lean * 0.6 + a.task * 0.4 - Math.abs(o) * 0.0005;
    if (score > best.score) best = { offset: Math.round(o * 10) / 10, score };
  }
  return best.offset;
}

const overlap = (a, b) => Math.max(0, Math.min(a.t1, b.t1) - Math.max(a.t0, b.t0));

/**
 * Pair the key's element changes with the trainee's taps: the in-order (non-crossing) matching
 * within ±tol that earns the most credit (1 on time, ½ at the limit). Greedy nearest-first pairing
 * would let one late tap steal the next change after a short element.
 */
function matchChanges(keyB, trB, tol) {
  const n = keyB.length, m = trB.length;
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const how = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 0 skip change · 1 skip tap · 2 pair
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (!i && !j) continue;
      let best = -Infinity, c = 0;
      if (i && dp[i - 1][j] > best) { best = dp[i - 1][j]; c = 0; }
      if (j && dp[i][j - 1] > best) { best = dp[i][j - 1]; c = 1; }
      if (i && j) {
        const d = trB[j - 1].t - keyB[i - 1].t;
        if (Math.abs(d) <= tol) { const v = dp[i - 1][j - 1] + 1 - Math.abs(d) / (2 * tol) + 1e-3; if (v > best) { best = v; c = 2; } }
      }
      dp[i][j] = best;
      how[i][j] = c;
    }
  }
  const kMatch = new Map(), tUsed = new Set();
  for (let i = n, j = m; i > 0 || j > 0;) {
    const c = how[i][j];
    if (c === 2) { kMatch.set(keyB[i - 1].i, trB[j - 1].t - keyB[i - 1].t); tUsed.add(trB[j - 1].j); i--; j--; }
    else if (c === 0) i--;
    else j--;
  }
  return { kMatch, tUsed };
}

/** The element of `list` that overlaps `k` the most (null when none does). */
function mainOf(k, list) {
  let best = null, bestOv = 0;
  for (const e of list) { const ov = overlap(k, e); if (ov > bestOv) { best = e; bestOv = ov; } }
  return best;
}

/**
 * Grade a parsed study against a timeline (the configured answer key in `tl.elements`).
 *
 *   1. Lean agreement   share of the key's time where the trainee's lean type matches.
 *   2. Elements         for each key element, the task the trainee recorded for most of it:
 *                       exact button, accepted alternate, same lean, wrong, missed (too little of
 *                       it recorded) or lumped (recorded as part of a neighbouring element).
 *   3. Element changes  each change between key elements must have a trainee tap within ±tolerance;
 *                       full credit on time, half at the limit; extra taps that match no change
 *                       count against it (re-tapping the same task can be ignored).
 *
 * `settings` are the grading rules from the configuration (see DEFAULT_GRADING in config.js).
 */
export function gradeStudy(tl, elements, { offset = null, settings = null } = {}) {
  const S = normalizeGrading(settings);
  const key = tl.elements;
  const raw = [...elements].sort((a, b) => a.t0 - b.t0);
  const study = mergeRepeats(raw);
  const off = offset == null ? bestOffset(key, study, S.alignRange) : offset;
  const shiftedRaw = raw.map((e, i) => ({ ...e, idx: i, t0: e.t0 + off, t1: e.t1 + off }));
  const shifted = study.map((e, i) => ({ ...e, idx: i, t0: e.t0 + off, t1: e.t1 + off }));
  const ag = agreement(key, study, off);
  const tol = S.boundaryTolerance;

  // ── Element changes (boundaries) ──
  const keyB = key.slice(0, -1).map((k, i) => ({ i, t: k.t1 }));
  const trB = [];
  for (let j = 0; j < shiftedRaw.length - 1; j++) {
    const a = shiftedRaw[j], b = shiftedRaw[j + 1];
    trB.push({ j, t: b.t0 > a.t1 + 0.05 ? b.t0 : a.t1, soft: S.ignoreRepeatTaps && a.task === b.task });
  }
  const { kMatch, tUsed } = matchChanges(keyB, trB, tol);
  const keyStart = key.length ? key[0].t0 : 0, keyEnd = key.length ? key[key.length - 1].t1 : 0;
  const extraTaps = trB.filter((tb) => !tUsed.has(tb.j) && !tb.soft && tb.t > keyStart + tol && tb.t < keyEnd - tol);
  const boundaryCredit = keyB.reduce((s, kb) => s + (kMatch.has(kb.i) ? Math.max(0, 1 - Math.abs(kMatch.get(kb.i)) / (2 * tol)) : 0), 0);
  const boundaryScore = keyB.length ? boundaryCredit / (keyB.length + 0.5 * extraTaps.length) : 1;

  // ── Elements ──
  const results = key.map((k, i) => {
    const byTask = new Map();
    let covered = 0;
    for (const e of shifted) {
      const ov = overlap(k, e);
      if (ov <= 0) continue;
      covered += ov;
      const cur = byTask.get(e.task) || { time: 0, lean: e.lean, task: e.task };
      cur.time += ov;
      byTask.set(e.task, cur);
    }
    const dom = [...byTask.values()].sort((a, b) => b.time - a.time)[0] || null;
    const coverage = covered / k.dur;
    let status = 'missed';
    if (dom && coverage * 100 >= S.minCoverage) {
      if (dom.task === k.task) status = 'exact';
      else if (accepts(k, dom.task, dom.lean)) status = 'accepted';
      else if (dom.lean === k.lean) status = 'same-lean';
      else status = 'wrong';
    }
    // Lumped: no tap separates this element from a neighbour — the single tap covering it is the
    // neighbour's (taps are taken before repeats merge, so re-tapping the same button is not lumping).
    if (status !== 'exact' && status !== 'accepted') {
      const tap = mainOf(k, shiftedRaw);
      for (const nb of [key[i - 1], key[i + 1]]) {
        if (!tap || !nb) continue;
        if (overlap(nb, tap) >= 0.5 * nb.dur && accepts(nb, tap.task, tap.lean)) { status = 'lumped'; break; }
      }
    }
    const main = mainOf(k, shifted);
    const startErr = i === 0 ? (shifted.length ? shifted[0].t0 - k.t0 : null) : (kMatch.has(i - 1) ? kMatch.get(i - 1) : null);
    return {
      seq: k.seq, id: k.id, element: k.element, keyTask: k.task, keyLean: k.lean, keyT0: k.t0, keyDur: k.dur,
      task: dom ? dom.task : null, lean: dom ? dom.lean : null, recorded: covered, coverage, status, startErr,
      studyIdx: main ? main.idx : null, yourT0: main ? main.t0 : null, yourDur: main ? main.dur : null,
      changeMatched: i === 0 ? true : kMatch.has(i - 1),
    };
  });
  const credit = { exact: 1, accepted: S.credits.accepted / 100, 'same-lean': S.credits.sameLean / 100, lumped: S.credits.lumped / 100, wrong: 0, missed: 0 };
  const elementScore = results.length ? results.reduce((s, r) => s + credit[r.status], 0) / results.length : 0;

  // Trainee elements that are not the main recording of any key element.
  const dominant = new Set(results.map((r) => r.studyIdx).filter((v) => v != null));
  const extra = shifted.filter((e) => !dominant.has(e.idx) && e.dur >= 1.5);

  const totalsKey = Object.fromEntries(LEAN_ORDER.map((l) => [l, 0]));
  const totalsYou = Object.fromEntries(LEAN_ORDER.map((l) => [l, 0]));
  for (const k of key) totalsKey[k.lean] += k.dur;
  for (const e of study) if (totalsYou[e.lean] != null) totalsYou[e.lean] += e.dur;
  const keyTotal = key.reduce((s, k) => s + k.dur, 0);
  const youTotal = study.reduce((s, e) => s + e.dur, 0);

  const w = S.weights;
  const wsum = w.lean + w.elements + w.boundaries;
  const score = Math.round((100 * (w.lean * ag.lean + w.elements * elementScore + w.boundaries * boundaryScore)) / wsum);
  const matchedErrs = [...kMatch.values()];
  return {
    offset: off, score, settings: S,
    leanAgreement: ag.lean, taskAgreement: ag.task, elementScore, boundaryScore,
    changes: { total: keyB.length, matched: kMatch.size, extra: extraTaps.length, meanAbsErr: matchedErrs.length ? matchedErrs.reduce((s, d) => s + Math.abs(d), 0) / matchedErrs.length : null },
    results, extra, extraTaps, aligned: shifted, studyCount: study.length, rawCount: raw.length, keyCount: key.length,
    totals: { key: totalsKey, you: totalsYou, keyTotal, youTotal },
    counts: Object.fromEntries(['exact', 'accepted', 'same-lean', 'lumped', 'wrong', 'missed'].map((st) => [st, results.filter((r) => r.status === st).length])),
  };
}

/**
 * A plausible trainee study generated from the key (reaction delays, one or two slips), used to
 * demonstrate grading without a real export. Deterministic for a given seed. `lookup` resolves
 * button names (the active catalogue by default).
 */
export function sampleStudy(tl, seed = 7, lookup = findTask) {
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
    if (slips[task] && rnd() < 0.5 && lookup(slips[task])) task = slips[task];
    const info = lookup(task) || { category: k.category, lean: k.lean };
    // Occasionally a short walk is not tapped and gets lumped into the previous element.
    if (k.task === 'Walking/Travel' && k.dur <= 5 && rnd() < 0.5 && out.length) { out[out.length - 1].t1 = t1; out[out.length - 1].dur = out[out.length - 1].t1 - out[out.length - 1].t0; lag = nextLag; return; }
    out.push({ task, category: info.category, lean: info.lean, t0, t1, dur: t1 - t0 });
    lag = nextLag;
  });
  // WATTS times are relative to the trainee's first tap.
  const first = out[0].t0;
  return out.map((e) => ({ ...e, t0: e.t0 - first, t1: e.t1 - first }));
}
