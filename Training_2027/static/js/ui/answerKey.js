/**
 * Answer key: headline numbers, lean breakdown, sequence (Gantt) per person, phase breakdown,
 * WATTS category distribution, the element table with sub-steps and accepted alternates, the
 * WATTS-style task summary, mechanics/labour and coaching notes. The teacher can switch on
 * "Edit mapping" to change an element's WATTS element › sub-element and lean classification in
 * place; optional self-grading scores an uploaded WATTS export.
 */
import { h } from './dom.js';
import { LEAN, LEAN_ORDER, activeCatalog } from '../core/catalog.js';
import { mmss, pct } from '../core/format.js';
import { leanStackedBar, gantt, stackedRows, hbars, compareLean, scoreRing, tipValue, tipKey, tipLine, hideTip } from './charts.js';
import { parseWorkbookRows, gradeStudy, sampleStudy } from '../core/grade.js';
import { activeGrading, activeFeatures, getBaseTimeline } from '../scenarios/index.js';
import { setOverride, setSubOverride } from '../core/config.js';
import { describeSource, hasLocalChanges, effectiveConfig, saveLocal } from './configStore.js';
import { taskSelect, leanSelect, textInput } from './controls.js';

const REVEAL_KEY = 'watts-trainer.revealed';
const EDIT_KEY = 'watts-trainer.edit-mapping';

function editingOn() {
  try { return sessionStorage.getItem(EDIT_KEY) === '1'; } catch { return false; }
}
function setEditing(on) {
  try { if (on) sessionStorage.setItem(EDIT_KEY, '1'); else sessionStorage.removeItem(EDIT_KEY); } catch { /* storage blocked */ }
}

/**
 * Where an answer-key element's mapping is stored: the scenario step it comes from and, for a
 * split element, the sub-step index (a merged element is edited through its first part).
 */
function mappingSource(tl, e) {
  const src = e.srcIds[0];
  const [stepId, sub] = src.split('#');
  const step = getBaseTimeline(tl.id).baseElements.find((b) => b.id === stepId);
  return { step, subIndex: sub == null ? null : Number(sub) };
}

/** Change one mapping field of an answer-key element; it applies at once in this browser. */
function editMapping(tl, e, field, value) {
  const { step, subIndex } = mappingSource(tl, e);
  if (!step) return;
  const cfg = effectiveConfig();
  const o = ((cfg.scenarios[tl.id] || {}).elements || {})[step.id] || {};
  if (subIndex == null) {
    const script = { task: step.task, label: step.element }[field];
    saveLocal(setOverride(cfg, tl.id, step.id, field, value && value !== script ? value : null));
  } else {
    const sub = (step.subs || [])[subIndex] || {};
    const script = { task: o.task || step.task, label: sub.label }[field];
    saveLocal(setSubOverride(cfg, tl.id, step.id, subIndex, field, value && value !== script ? value : null));
  }
}

export function renderAnswerKey(root, tl, { reveal = false, rerender = null } = {}) {
  let revealed = reveal;
  try { revealed = revealed || JSON.parse(sessionStorage.getItem(REVEAL_KEY) || '[]').includes(tl.id); } catch { /* storage blocked */ }
  if (!revealed) {
    const gate = h('div', { class: 'page' }, h('div', { class: 'card gate' },
      h('h1', { text: `Answer key — ${tl.title}` }),
      h('p', { class: 'lede', text: 'Show the key once everyone has finished recording their WATTS study. It lists every element, its WATTS element and sub-element, the lean classification and the exact times.' }),
      h('div', { class: 'row', style: { justifyContent: 'center' } },
        h('button', { class: 'btn primary', type: 'button', text: 'Show the answer key', onclick: () => {
          try { const list = JSON.parse(sessionStorage.getItem(REVEAL_KEY) || '[]'); list.push(tl.id); sessionStorage.setItem(REVEAL_KEY, JSON.stringify(list)); } catch { /* ignore */ }
          root.replaceChildren(); renderAnswerKey(root, tl, { reveal: true, rerender });
        } }),
        h('a', { class: 'btn', href: `#/play/${tl.id}?mode=test` }, 'Play the test'))));
    root.append(gate);
    return null;
  }

  const page = h('div', { class: 'page', 'data-key': tl.id });
  const editing = editingOn() && !!rerender;
  const index = activeCatalog();
  const t = tl.totals;
  const flowMin = tl.duration / 60;
  const mech = tl.mechanics;
  const watch = (seq) => { const e = tl.elements[seq - 1]; location.hash = `#/play/${tl.id}?mode=review&t=${Math.max(0, e.t0 - 0.5).toFixed(1)}`; };

  // ── Header ─────────────────────────────────────────
  page.append(h('div', { class: 'key-head' },
    h('div', {},
      h('div', { class: 'sub', text: 'Answer key', style: { fontWeight: '700', color: 'var(--blue)', letterSpacing: '.06em', textTransform: 'uppercase', fontSize: '12.5px' } }),
      h('h1', { text: tl.title }),
      h('p', { class: 'lede', text: tl.summary, style: { marginBottom: '6px' } }),
      h('div', { class: 'meta' },
        h('span', {}, 'SOI ', h('b', { text: tl.soi })), h('span', {}, 'Line ', h('b', { text: tl.line })),
        h('span', {}, 'Primary ', h('b', { text: `${tl.actors[tl.primary].name} (${tl.actors[tl.primary].shirtName.toLowerCase()})` })),
        h('span', {}, 'Times are seconds from START'),
        h('span', { class: hasLocalChanges() ? 'key-src local' : 'key-src' }, 'Mapping ', h('b', { text: describeSource({ short: true }) }), ' ', h('a', { class: 'no-print', href: `#/config/elements/${tl.id}`, text: 'configure' })))),
    h('div', { class: 'row no-print' },
      h('button', { class: `btn${editing ? ' on' : ''}`, type: 'button', 'aria-pressed': String(editing), 'data-fk': 'key-edit', text: editing ? 'Done editing' : 'Edit mapping', onclick: () => { setEditing(!editing); if (rerender) rerender(); } }),
      h('a', { class: 'btn primary', href: `#/play/${tl.id}?mode=review` }, 'Watch with answers'),
      h('a', { class: 'btn', href: `#/play/${tl.id}?mode=test` }, 'Retake test'),
      h('button', { class: 'btn', type: 'button', text: 'Download CSV', onclick: () => downloadCsv(tl) }),
      h('button', { class: 'btn', type: 'button', text: 'Print / PDF', onclick: () => window.print() }))));

  // ── Tiles ──────────────────────────────────────────
  const tile = (l, v, d) => h('div', { class: 'card tile' }, h('div', { class: 'l', text: l }), h('div', { class: 'v', text: v }), d ? h('div', { class: 'd', text: d }) : null);
  page.append(h('div', { class: 'tiles' },
    tile('Total flow time', mmss(tl.duration), `${flowMin.toFixed(2)} min of critical flow`),
    tile('Elements', String(tl.elements.length), `${tl.phases.length} phases`),
    tile('Value added', pct(t.pct.VA, 0), `${mmss(t.VA)} of ${mmss(tl.duration)}`),
    tile('Total labor', `${mech.laborMin.toFixed(2)} min`, mech.rows.some((r) => r.role === 'Partial Assist') ? 'Flow × primary + partial assist' : 'Flow × 1 primary mechanic')));

  // ── Lean breakdown + mechanics ─────────────────────
  const leanCard = h('section', { class: 'card card-pad' },
    h('h2', { text: 'Lean breakdown' }),
    h('p', { class: 'sub', text: 'Share of the primary mechanic\'s flow time by WATTS lean type.' }));
  const barWrap = h('div');
  leanCard.append(barWrap, h('div', { class: 'lean-legend' }, LEAN_ORDER.map((k) => h('div', {},
    h('i', { class: 'swatch', style: { background: LEAN[k].color } }), h('strong', { text: `${k} — ${LEAN[k].name.replace('Non-Value Added — ', '')}` }),
    h('b', { text: mmss(t[k]) }), h('span', { style: { gridColumn: 2 }, text: `${pct(t.pct[k])} · ${tl.elements.filter((e) => e.lean === k).length} elements` })))));
  const mechCard = h('section', { class: 'card card-pad' },
    h('h2', { text: 'Mechanics & labor' }),
    h('p', { class: 'sub', text: 'Who to add in WATTS before you begin, and the labor the study supports.' }),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Person' }), h('th', { text: 'WATTS role' }), h('th', { class: 'num', text: 'Time' }))),
      h('tbody', {},
        mech.rows.map((r) => h('tr', {},
          h('td', {}, h('span', { class: 'chip' }, h('i', { class: 'dot', style: { background: tl.actors[r.actor].shirt } }), `${r.name} · ${r.shirt}`), h('div', { class: 'el-detail', text: `BEMSID ${r.bemsid} (training)` })),
          h('td', {}, h('b', { text: r.role }), r.intervals ? h('div', { class: 'el-detail', text: r.intervals.map((iv) => `Assist ${mmss(iv.t0)} → ${mmss(iv.t1)} (in the work area)`).join('; ') }) : h('div', { class: 'el-detail', text: 'Critical flow — the elements follow this person' })),
          h('td', { class: 'num', text: r.role === 'Partial Assist' ? `${r.assistMins.toFixed(2)} min` : `${mech.flowMin.toFixed(2)} min` }))),
        mech.others.map((o) => h('tr', {},
          h('td', {}, h('span', { class: 'chip' }, h('i', { class: 'dot', style: { background: tl.actors[o.actor].shirt } }), o.name)),
          h('td', { colspan: 2 }, h('span', { class: 'el-detail', text: o.role }))))))),
    h('div', { class: 'formula', text: `Total labor = critical flow ${mech.flowMin.toFixed(2)} min × ${mech.critical} critical-flow mechanic${mech.critical > 1 ? 's' : ''}` +
      mech.rows.filter((r) => r.role === 'Partial Assist').map((r) => ` + ${r.assistMins.toFixed(2)} min partial assist`).join('') + ` = ${mech.laborMin.toFixed(2)} min` }));
  page.append(h('div', { class: 'grid-2', style: { marginBottom: '18px' } }, leanCard, mechCard));

  // ── Sequence (Gantt) ───────────────────────────────
  const ganttCard = h('section', { class: 'card card-pad', style: { marginBottom: '18px' } },
    h('h2', { text: 'Sequence breakdown' }),
    h('p', { class: 'sub', text: 'Every element in order, by person. Hover for details; click an element to watch it.' }));
  const ganttLegend = h('div', { class: 'chart-legend' },
    LEAN_ORDER.map((k) => h('span', {}, h('i', { class: 'swatch', style: { background: LEAN[k].color } }), k)),
    Object.values(tl.actors).filter((a) => a.id !== tl.primary).map((a) => h('span', {}, h('i', { class: 'swatch', style: { background: a.shirt } }), `${a.name} at the job`)));
  const ganttWrap = h('div', { class: 'table-wrap' });
  ganttCard.append(ganttLegend, ganttWrap);
  page.append(ganttCard);

  // ── Phase + category ───────────────────────────────
  const phaseCard = h('section', { class: 'card card-pad' }, h('h2', { text: 'Phase breakdown' }), h('p', { class: 'sub', text: 'Time per phase of the job, split by lean type.' }));
  const phaseWrap = h('div');
  phaseCard.append(phaseWrap, h('div', { class: 'table-wrap' }, h('table', { class: 'data', style: { marginTop: '10px' } },
    h('thead', {}, h('tr', {}, h('th', { text: 'Phase' }), h('th', { text: 'Elements' }), h('th', { class: 'num', text: 'Start' }), h('th', { class: 'num', text: 'Time' }), h('th', { class: 'num', text: 'VA' }))),
    h('tbody', {}, tl.phases.map((p) => h('tr', {}, h('td', { text: p.name }), h('td', { text: `${p.elements[0]}–${p.elements[p.elements.length - 1]}` }), h('td', { class: 'num', text: mmss(p.t0) }), h('td', { class: 'num', text: mmss(p.dur, true) }), h('td', { class: 'num', text: pct((p.lean.VA || 0) / p.dur, 0) })))))));
  const catRows = index.list.map((c) => ({ label: c.name, value: tl.elements.filter((e) => e.category === c.name).reduce((s, e) => s + e.dur, 0) })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value);
  const catCard = h('section', { class: 'card card-pad' }, h('h2', { text: 'WATTS category distribution' }), h('p', { class: 'sub', text: 'Flow time by WATTS task category (the grid panel you tap in).' }));
  const catWrap = h('div');
  catCard.append(catWrap);
  page.append(h('div', { class: 'grid-2', style: { marginBottom: '18px' } }, phaseCard, catCard));

  // ── Element table ──────────────────────────────────
  const maxDur = Math.max(...tl.elements.map((e) => e.dur));
  const tbody = h('tbody');
  let showSubs = false;
  const subRows = [];
  for (const e of tl.elements) {
    const altText = [...e.alt.map((a) => `${a.task} (${a.lean})`), ...(e.altLean || []).map((l) => `any ${l} button`)].join(' · ');
    const fk = (f) => `key:${e.id}:${f}`;
    const { step } = mappingSource(tl, e);
    const label = editing ? h('div', {},
      textInput(e.element, { fk: fk('label'), label: `Element ${e.seq} label`, onChange: (v) => editMapping(tl, e, 'label', v) }),
      h('span', { class: 'print-only el-name', text: e.element }),
      h('a', { class: 'tog no-print', href: `#/config/elements/${tl.id}?step=${encodeURIComponent(step ? step.id : '')}`, text: 'Split, merge, alternates…' })) : h('div', { class: 'el-name', text: e.element });
    const watts = editing ? h('td', { class: 'watts-btn' },
      taskSelect(index, e.task, { fk: fk('task'), label: `Element ${e.seq} WATTS element and sub-element`, onChange: (v) => editMapping(tl, e, 'task', v) }),
      h('span', { class: 'print-only' }, h('span', { class: 'cat', text: e.category }), h('b', { text: e.task })))
      : h('td', { class: 'watts-btn' }, h('span', { class: 'cat', text: e.category }), h('b', { text: e.task }));
    const lean = editing ? h('td', {},
      leanSelect(e.leanOverridden ? e.lean : '', `As button (${e.catalogLean || e.lean})`, { fk: fk('lean'), label: `Element ${e.seq} lean classification`, onChange: (v) => editMapping(tl, e, 'lean', v || null) }),
      h('span', { class: `print-only lean ${e.lean}`, text: e.lean }))
      : h('td', {}, h('span', { class: `lean ${e.lean}`, text: e.lean }), e.leanOverridden ? h('div', { class: 'el-detail', text: `WATTS records this button as ${e.catalogLean}` }) : null);
    tbody.append(h('tr', { 'data-seq': String(e.seq), class: editing ? 'editing' : null },
      h('td', { class: 'num', text: String(e.seq) }),
      h('td', {},
        label,
        e.detail ? h('div', { class: 'el-detail', text: e.detail }) : null,
        e.note ? h('div', { class: 'el-note', text: e.note }) : null),
      watts,
      lean,
      h('td', { class: 'num', text: mmss(e.t0, true) }),
      h('td', { class: 'num', text: mmss(e.t1, true) }),
      h('td', { class: 'num' }, h('div', { class: 'durbar' }, h('span', { text: `${e.dur.toFixed(1)} s` }), h('i', { style: { width: `${Math.max(3, (e.dur / maxDur) * 90)}px`, background: LEAN[e.lean].color } }))),
      h('td', { class: 'alts' }, altText || '—', e.altLeanNote ? h('div', { text: e.altLeanNote }) : null),
      h('td', { class: 'no-print' }, h('button', { class: 'btn small', type: 'button', text: '▶ Watch', onclick: () => watch(e.seq) }))));
    for (const s of e.subs) {
      const tr = h('tr', { class: 'sub', hidden: true },
        h('td', {}), h('td', { text: `↳ ${s.label}` }), h('td', {}), h('td', {}),
        h('td', { class: 'num', text: mmss(s.t0, true) }), h('td', { class: 'num', text: mmss(s.t1, true) }), h('td', { class: 'num', text: `${s.dur.toFixed(1)} s` }), h('td', {}), h('td', { class: 'no-print' }));
      subRows.push(tr);
      tbody.append(tr);
    }
  }
  const subToggle = h('button', { class: 'btn small no-print', type: 'button', text: 'Show sub-steps', onclick: () => {
    showSubs = !showSubs;
    subRows.forEach((r) => { r.hidden = !showSubs; });
    subToggle.textContent = showSubs ? 'Hide sub-steps' : 'Show sub-steps';
  } });
  page.append(h('section', { class: `card card-pad${editing ? ' key-editing' : ''}`, id: 'key-elements', style: { marginBottom: '18px' } },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } },
      h('div', {}, h('h2', { text: 'Elements — WATTS element › sub-element, lean classification and times' }),
        h('p', { class: 'sub', text: 'The WATTS button (sub-element) to tap for each element, under its WATTS element (category). Accepted alternates are also fine; where an alternate has another lean classification, the lean totals in WATTS differ from the key.' })),
      subToggle),
    editing ? h('div', { class: 'edit-note no-print' },
      h('span', {}, h('b', { text: 'Editing the mapping. ' }), 'Changes apply at once in this browser — this table, the charts and the player\'s review labels. Split, merge, accepted alternates and sub-steps are under ', h('a', { href: `#/config/elements/${tl.id}`, text: 'Configuration' }), '.'),
      h('button', { class: 'btn small', type: 'button', text: 'Done editing', onclick: () => { setEditing(false); if (rerender) rerender(); } })) : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num', text: '#' }), h('th', { text: 'Element (what you see)' }), h('th', { text: 'WATTS element › sub-element' }), h('th', { text: 'Lean' }),
        h('th', { class: 'num', text: 'Start' }), h('th', { class: 'num', text: 'End' }), h('th', { class: 'num', text: 'Duration' }), h('th', { text: 'Also accepted' }), h('th', { class: 'no-print', text: '' }))),
      tbody,
      h('tfoot', {}, h('tr', {}, h('td', {}), h('td', {}, h('b', { text: 'Total flow' })), h('td', {}), h('td', {}), h('td', {}), h('td', {}), h('td', { class: 'num' }, h('b', { text: `${tl.duration.toFixed(1)} s` })), h('td', { colspan: 2 })))))));

  // ── WATTS task summary ─────────────────────────────
  const byTask = new Map();
  for (const e of tl.elements) {
    if (!byTask.has(e.task)) byTask.set(e.task, { task: e.task, category: e.category, lean: e.lean, time: 0, count: 0 });
    const r = byTask.get(e.task); r.time += e.dur; r.count++;
  }
  const taskRows = [...byTask.values()].sort((a, b) => b.time - a.time);
  page.append(h('section', { class: 'card card-pad', style: { marginBottom: '18px' } },
    h('h2', { text: 'Task summary (as WATTS "View Analysis" shows it)' }),
    h('p', { class: 'sub', text: 'Your WATTS analysis should match this table if every element was tapped with the expected button.' }),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Task' }), h('th', { text: 'Category' }), h('th', { text: 'Classification' }), h('th', { class: 'num', text: 'Time (min)' }), h('th', { class: 'num', text: '%' }), h('th', { class: 'num', text: 'Count' }))),
      h('tbody', {}, taskRows.map((r) => h('tr', {}, h('td', { text: r.task }), h('td', { text: r.category }), h('td', {}, h('span', { class: `lean ${r.lean}`, text: r.lean })),
        h('td', { class: 'num', text: (r.time / 60).toFixed(2) }), h('td', { class: 'num', text: pct(r.time / tl.duration) }), h('td', { class: 'num', text: String(r.count) }))))))));

  // ── Coaching notes ─────────────────────────────────
  page.append(h('div', { class: 'grid-2', style: { marginBottom: '18px' } },
    h('section', { class: 'card card-pad' }, h('h2', { text: 'What this level practises' }), h('ul', { class: 'obs' }, tl.objectives.map((o) => h('li', { text: o })))),
    h('section', { class: 'card card-pad' }, h('h2', { text: 'Lean observations' }), h('p', { class: 'sub', text: 'Improvement opportunities an IE would raise from this study.' }), h('ul', { class: 'obs' }, tl.observations.map((o) => h('li', { text: o }))))));

  // ── Optional self-grading ──────────────────────────
  if (activeFeatures().selfGrading) page.append(gradingSection(tl));

  root.append(page);

  // Charts depend on the rendered width.
  const drawCharts = () => {
    hideTip();
    const w = (el) => Math.max(320, Math.floor(el.clientWidth || 600));
    barWrap.replaceChildren(leanStackedBar(t, { width: w(barWrap) }));
    ganttWrap.replaceChildren(buildGantt(tl, w(ganttWrap), watch));
    phaseWrap.replaceChildren(stackedRows(tl.phases.map((p) => ({ label: p.name, lean: p.lean })), { width: w(phaseWrap) }));
    catWrap.replaceChildren(hbars(catRows, { width: w(catWrap), labelW: 150, color: '#2c63c7' }));
  };
  drawCharts();
  let timer = 0;
  const onResize = () => { clearTimeout(timer); timer = setTimeout(drawCharts, 150); };
  window.addEventListener('resize', onResize);
  return () => { window.removeEventListener('resize', onResize); hideTip(); };
}

function buildGantt(tl, width, watch) {
  const primary = tl.actors[tl.primary];
  const rows = [{
    label: primary.name, sub: 'Primary — elements',
    bars: tl.elements.map((e) => ({
      t0: e.t0, t1: e.t1, color: LEAN[e.lean].color, label: String(e.seq),
      tip: () => [tipValue(`#${e.seq} ${e.element}`), tipKey(LEAN[e.lean].color, `${e.category} › ${e.task} (${e.lean})`), tipLine(`${mmss(e.t0, true)} → ${mmss(e.t1, true)} · ${e.dur.toFixed(1)} s`)],
      onClick: () => watch(e.seq),
    })),
  }];
  for (const r of tl.mechanics.rows.filter((m) => m.role === 'Partial Assist')) {
    const a = tl.actors[r.actor];
    rows.push({
      label: a.name, sub: 'Partial assist — in work area',
      bars: r.intervals.map((iv) => ({ t0: Math.max(0, iv.t0), t1: iv.t1 ?? tl.duration, color: a.shirt, label: `${r.assistMins.toFixed(2)} min`,
        tip: () => [tipValue(`${r.assistMins.toFixed(2)} min partial assist`), tipKey(a.shirt, `${a.name} enters ${mmss(iv.t0)} · leaves ${mmss(iv.t1)}`)] })),
    });
  }
  if (tl.actors.qa) {
    const qa = tl.actors.qa;
    const bars = [];
    for (const s of qa.segs) {
      if (s.t1 <= 0 || s.t0 >= tl.duration) continue;
      const t0 = Math.max(0, s.t0), t1 = Math.min(tl.duration, s.t1);
      if (s.kind === 'walk') bars.push({ t0, t1, color: '#8FB3E8', label: 'walk', tip: () => [tipValue(`QA walking ${mmss(t0)} → ${mmss(t1)}`), tipKey('#8FB3E8', s.walk.to === 'qa_desk' ? 'Back to the QA desk' : 'To the job')] });
      else if (s.pose === 'inspect') bars.push({ t0, t1, color: qa.shirt, label: 'inspect', tip: () => [tipValue(`QA inspecting ${mmss(t0)} → ${mmss(t1)}`), tipKey(qa.shirt, `${(t1 - t0).toFixed(1)} s at the job`)] });
    }
    rows.push({ label: qa.name, sub: 'Walks to the job and inspects', bars });
  }
  return gantt({ rows, phases: tl.phases, t0: 0, t1: tl.duration, width: Math.max(width, 720) });
}

function downloadCsv(tl) {
  const head = ['Seq', 'Phase', 'Element', 'WATTS Category', 'WATTS Task', 'Lean', 'Start (s)', 'End (s)', 'Duration (s)', 'Start (m:ss)', 'Also accepted', 'Notes'];
  const esc = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = tl.elements.map((e) => [e.seq, e.phase, e.element, e.category, e.task, e.lean, e.t0.toFixed(1), e.t1.toFixed(1), e.dur.toFixed(1), mmss(e.t0, true),
    [...e.alt.map((a) => `${a.task} (${a.lean})`), ...(e.altLean || []).map((l) => `any ${l}`)].join('; '), e.note]);
  const csv = [head, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${tl.soi}_${tl.id}_answer_key.csv` });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ── Grading section ─────────────────────────────────────────────────────────────

let xlsxPromise = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxPromise) {
    xlsxPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/xlsx.mini.min.js';
      s.onload = () => resolve(window.XLSX);
      s.onerror = () => reject(new Error('Could not load the spreadsheet reader.'));
      document.head.append(s);
    });
  }
  return xlsxPromise;
}

async function readStudyFile(file) {
  const XLSX = await loadXlsx();
  const isCsv = /\.csv$/i.test(file.name) || file.type === 'text/csv';
  const wb = isCsv ? XLSX.read(await file.text(), { type: 'string', raw: true }) : XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const sheets = {};
  for (const name of wb.SheetNames) sheets[name] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
  return parseWorkbookRows(sheets);
}

function gradingSection(tl) {
  const out = h('div');
  const input = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', class: 'sr-only', id: `file-${tl.id}` });
  const status = h('p', { class: 'sub', 'aria-live': 'polite' });
  const drop = h('div', { class: 'drop' },
    h('p', { style: { margin: '0 0 10px' } }, h('b', { text: 'Drop your WATTS export here' }), ' (.xlsx from Export Excel, or .csv)'),
    h('div', { class: 'row', style: { justifyContent: 'center' } },
      h('label', { class: 'btn primary', for: `file-${tl.id}`, text: 'Choose file…' }),
      h('button', { class: 'btn', type: 'button', text: 'Try a sample study', onclick: () => show(sampleStudy(tl), 'Sample study (simulated student)', []) })),
    input);
  const card = h('section', { class: 'card card-pad no-print', id: 'grade' },
    h('h2', { text: 'Grade your WATTS study' }),
    h('p', { class: 'sub', text: 'Upload the Excel file from WATTS (Complete Study → Export Excel). It is read in your browser only — nothing is sent anywhere.' }),
    drop, status, out);
  const handle = async (file) => {
    if (!file) return;
    status.textContent = `Reading ${file.name}…`;
    try {
      const parsed = await readStudyFile(file);
      if (!parsed.elements.length) { status.textContent = 'No time-study elements were found in that file. Use the WATTS Excel export (sheet "TimeStudyElements").'; out.replaceChildren(); return; }
      show(parsed.elements, `${file.name} · sheet "${parsed.sheet}"`, parsed.warnings);
    } catch (err) {
      console.error(err);
      status.textContent = `Could not read ${file.name}: ${err.message}`;
    }
  };
  input.addEventListener('change', () => handle(input.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handle(e.dataTransfer.files[0]); });

  function show(elements, source, warnings, offset = null) {
    const g = gradeStudy(tl, elements, { offset, settings: activeGrading() });
    status.textContent = `Graded: ${source} — ${g.rawCount} elements recorded${g.studyCount !== g.rawCount ? ` (${g.studyCount} after merging repeated taps)` : ''}.`;
    out.replaceChildren(renderGrade(tl, g, warnings, (o) => show(elements, source, warnings, o)));
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return card;
}

function renderGrade(tl, g, warnings, regrade) {
  const S = g.settings;
  const wsum = S.weights.lean + S.weights.elements + S.weights.boundaries;
  const share = (k) => Math.round((100 * S.weights[k]) / wsum);
  const wrap = h('div', { class: 'stack', style: { marginTop: '18px' } });
  const stat = (label, value, note) => h('div', {}, h('div', { class: 'l', text: label, style: { fontSize: '13px', color: 'var(--text-3)' } }), h('div', { text: value, style: { fontSize: '20px', fontWeight: '600' } }), note ? h('div', { class: 'el-detail', text: note }) : null);
  const range = Math.max(20, S.alignRange);
  const offset = h('input', { type: 'range', min: -range, max: range, step: 0.5, value: g.offset, 'aria-label': 'Start offset in seconds', style: { width: '220px' } });
  offset.addEventListener('change', () => regrade(Number(offset.value)));
  const parts = [
    S.weights.lean ? `${share('lean')}% lean agreement` : null,
    S.weights.elements ? `${share('elements')}% element matches` : null,
    S.weights.boundaries ? `${share('boundaries')}% element-change timing (±${S.boundaryTolerance} s)` : null,
  ].filter(Boolean);
  wrap.append(h('div', { class: 'score' }, scoreRing(g.score),
    h('div', { class: 'stack', style: { gap: '10px' } },
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' } },
        stat('Lean agreement (by time)', pct(g.leanAgreement, 0)),
        stat('Elements matched', `${g.counts.exact + g.counts.accepted} / ${g.keyCount}`, g.counts.lumped || g.counts.missed ? `${g.counts.lumped} lumped · ${g.counts.missed} missed` : null),
        stat('Element changes caught', `${g.changes.matched} / ${g.changes.total}`, g.changes.extra ? `${g.changes.extra} extra tap${g.changes.extra > 1 ? 's' : ''}` : null),
        stat('Avg change timing', g.changes.meanAbsErr == null ? '—' : `${g.changes.meanAbsErr.toFixed(1)} s`),
        stat('Your flow time', mmss(g.totals.youTotal))),
      h('div', { class: 'row', style: { fontSize: '13px', color: 'var(--text-2)' } },
        h('span', { text: `Aligned by ${g.offset >= 0 ? '+' : ''}${g.offset.toFixed(1)} s (your first tap vs START)` }), offset),
      h('p', { class: 'sub', style: { margin: 0 }, text: `Score = ${parts.join(' + ')}. Graded with: ${describeSource()}.` }))));
  if (warnings && warnings.length) wrap.append(h('ul', { class: 'warnings' }, warnings.slice(0, 6).map((w) => h('li', { text: w }))));

  // Sequence comparison (the student's elements already moved onto the key's clock)
  const seqWrap = h('div', { class: 'table-wrap' });
  const key = { label: 'Answer key', sub: `${g.keyCount} elements`, bars: tl.elements.map((e) => ({ t0: e.t0, t1: e.t1, color: LEAN[e.lean].color, label: String(e.seq), tip: () => [tipValue(`#${e.seq} ${e.task}`), tipKey(LEAN[e.lean].color, `${e.lean} · ${e.dur.toFixed(1)} s`)] })) };
  const you = { label: 'Your study', sub: `${g.studyCount} elements`, bars: [] };
  for (const r of g.aligned) {
    const t0 = Math.max(0, r.t0), t1 = Math.min(tl.duration, r.t1);
    if (t1 <= t0) continue;
    const color = LEAN[r.lean] ? LEAN[r.lean].color : '#999';
    you.bars.push({ t0, t1, color, tip: () => [tipValue(r.task), tipKey(color, `${r.lean} · ${r.dur.toFixed(1)} s · starts ${mmss(r.t0, true)}${r.merged ? ` · ${r.merged} taps` : ''}`)] });
  }
  seqWrap.append(gantt({ rows: [key, you], t0: 0, t1: tl.duration, width: 1100, rowH: 24 }));
  wrap.append(h('div', {}, h('h3', { text: 'Sequence: answer key vs your study', style: { margin: '0 0 6px', fontSize: '16px' } }), seqWrap));

  // Lean totals
  const leanTable = h('table', { class: 'data' },
    h('thead', {}, h('tr', {}, h('th', { text: 'Lean' }), h('th', { class: 'num', text: 'Key' }), h('th', { class: 'num', text: 'Yours' }), h('th', { class: 'num', text: 'Difference' }))),
    h('tbody', {}, LEAN_ORDER.map((k) => {
      const d = g.totals.you[k] - g.totals.key[k];
      return h('tr', {}, h('td', {}, h('span', { class: `lean ${k}`, text: k })), h('td', { class: 'num', text: mmss(g.totals.key[k], true) }), h('td', { class: 'num', text: mmss(g.totals.you[k], true) }), h('td', { class: 'num', text: `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)} s` }));
    })));
  wrap.append(h('div', { class: 'grid-2' },
    h('div', {}, h('h3', { text: 'Lean totals', style: { margin: '0 0 6px', fontSize: '16px' } }),
      h('div', { class: 'chart-legend' }, h('span', {}, h('i', { class: 'swatch', style: { background: '#5A6474' } }), 'Answer key (solid)'), h('span', {}, h('i', { class: 'swatch', style: { background: 'repeating-linear-gradient(45deg,#5A6474 0 2px,#cfd5dc 2px 5px)' } }), 'Your study (hatched)')),
      compareLean(g.totals.key, g.totals.you, { width: 520 })),
    h('div', { class: 'table-wrap' }, leanTable)));

  // Element-by-element
  const label = { exact: 'Exact', accepted: 'Accepted', 'same-lean': 'Right lean, other task', wrong: 'Wrong task', lumped: 'Lumped with a neighbour', missed: 'Missed' };
  const credit = { exact: 100, accepted: S.credits.accepted, 'same-lean': S.credits.sameLean, lumped: S.credits.lumped, wrong: 0, missed: 0 };
  wrap.append(h('div', {}, h('h3', { text: 'Element by element', style: { margin: '0 0 6px', fontSize: '16px' } }),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num', text: '#' }), h('th', { text: 'Element' }), h('th', { text: 'Expected' }), h('th', { text: 'You tapped' }), h('th', { text: 'Result' }), h('th', { class: 'num', text: 'Change timing' }), h('th', { class: 'num', text: 'Key / yours' }))),
      h('tbody', {}, g.results.map((r) => h('tr', {},
        h('td', { class: 'num', text: String(r.seq) }),
        h('td', { text: r.element }),
        h('td', {}, h('b', { text: r.keyTask }), ' ', h('span', { class: `lean ${r.keyLean}`, text: r.keyLean })),
        h('td', {}, r.task ? h('span', {}, r.task, ' ', h('span', { class: `lean ${r.lean}`, text: r.lean })) : '—'),
        h('td', {}, h('span', { class: `st ${r.status}`, text: label[r.status] }),
          r.status === 'exact' && r.coverage >= 0.9 ? null : h('div', { class: 'el-detail', text: [r.status === 'exact' ? '' : `${Math.round(credit[r.status])}% credit`, r.coverage < 0.9 ? `${pct(Math.min(1, r.coverage), 0)} recorded` : ''].filter(Boolean).join(' · ') })),
        h('td', { class: 'num', text: r.seq === 1 ? (r.startErr == null ? '—' : `${r.startErr >= 0 ? '+' : '−'}${Math.abs(r.startErr).toFixed(1)} s`) : r.changeMatched ? `${r.startErr >= 0 ? '+' : '−'}${Math.abs(r.startErr).toFixed(1)} s` : 'not tapped' }),
        h('td', { class: 'num', text: `${r.keyDur.toFixed(1)} / ${r.yourDur == null ? '—' : r.yourDur.toFixed(1)} s` }))))))));
  if (g.extra.length) wrap.append(h('p', { class: 'sub', text: `Extra elements in your study that match nothing in the key: ${g.extra.map((e) => `${e.task} at ${mmss(e.t0)}`).join(', ')} (video clock).` }));
  return wrap;
}
