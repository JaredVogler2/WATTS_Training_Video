/**
 * Configuration panel (#/config): how every scenario is scored, without touching the animations.
 *
 *   Elements    per scenario and element: label, WATTS element › sub-element (the button), lean
 *               type, accepted alternates, split into sub-steps (each with its own button and lean)
 *               or merge with the next element
 *   Catalogue   the WATTS buttons themselves: categories, task names and their lean types
 *   Grading     score weights, element-change tolerance and partial credits
 *   Publish     review the draft, publish it to everyone, download / import JSON, history
 *
 * Every edit is saved at once as a draft in this browser (configStore.js); "Preview" applies the
 * draft to this browser's player, answer keys and grader before it is published.
 */
import { h } from './dom.js';
import { LEAN, LEAN_ORDER, catalogIndex, defaultCatalogList } from '../core/catalog.js';
import { mmss, pct } from '../core/format.js';
import { SCENARIOS, getBaseTimeline, timelineFor } from '../scenarios/index.js';
import { normalizeConfig, emptyConfig, setOverride, setSubOverride, resetOverrides, renameTaskEverywhere, configJson, normalizeGrading, DEFAULT_GRADING } from '../core/config.js';
import { contiguousSubs } from '../core/mapping.js';
import { describeChanges, stepValues, GRADING_FIELDS } from '../core/configDiff.js';
import { gradeStudy, sampleStudy } from '../core/grade.js';
import * as store from './configStore.js';

const TABS = [
  ['elements', 'Elements & lean'],
  ['catalog', 'WATTS catalogue'],
  ['grading', 'Grading rules'],
  ['publish', 'Review & publish'],
];
const KEY_STORE = 'watts-trainer.admin-key';
const bases = () => SCENARIOS.map((s) => getBaseTimeline(s.id));
const shortTitle = (tl) => tl.title.replace(/ — .*/, '');
const clone = (v) => JSON.parse(JSON.stringify(v));
const sameList = (a, b) => (a || []).join('\n') === (b || []).join('\n');
const leanName = (k) => LEAN[k].name.replace('Non-Value Added — ', 'NVA ');
/** replaceChildren without the "null" text nodes it would make of skipped (null/false) parts. */
const put = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));

// ── Small form controls (every control carries data-fk so focus survives a re-render) ─────────

function field(label, control, hint) {
  return h('label', { class: 'cfg-field' }, h('span', { class: 'cfg-label', text: label }), control, hint ? h('small', { class: 'help', text: hint }) : null);
}

function textInput(value, { fk, label, changed, title, placeholder, onChange, multiline = false }) {
  const el = h(multiline ? 'textarea' : 'input', { class: `input${changed ? ' changed' : ''}`, 'data-fk': fk, 'aria-label': label, title, placeholder, rows: multiline ? 2 : null, type: multiline ? null : 'text' });
  el.value = value || '';
  el.addEventListener('change', () => onChange(el.value.trim()));
  if (!multiline) el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') el.blur(); });
  return el;
}

function taskSelect(index, value, { fk, label, changed, first = null, exclude = null, disabled = false, onChange }) {
  const sel = h('select', { class: `select${changed ? ' changed' : ''}`, 'data-fk': fk, 'aria-label': label, disabled });
  if (first) sel.append(h('option', { value: '', text: first }));
  if (value && !index.tasks.has(value)) sel.append(h('option', { value, text: `⚠ ${value} (not in the catalogue)` }));
  for (const c of index.list) {
    const g = h('optgroup', { label: c.name });
    for (const t of c.tasks) if (!exclude || !exclude.has(t.name)) g.append(h('option', { value: t.name, text: `${t.name} · ${t.lean}` }));
    if (g.children.length) sel.append(g);
  }
  sel.value = value || '';
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function leanSelect(value, fromLabel, { fk, label, changed, disabled = false, short = false, onChange }) {
  const sel = h('select', { class: `select${changed ? ' changed' : ''}`, 'data-fk': fk, 'aria-label': label, disabled },
    fromLabel ? h('option', { value: '', text: fromLabel }) : null,
    LEAN_ORDER.map((k) => h('option', { value: k, text: short ? k : `${k} — ${leanName(k)}` })));
  sel.value = value || '';
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function toggle(text, on, { fk, disabled = false, title, wrap = false, onChange }) {
  const box = h('input', { type: 'checkbox', 'data-fk': fk, disabled });
  box.checked = !!on;
  box.addEventListener('change', () => onChange(box.checked));
  return h('label', { class: `toggle${on ? ' on' : ''}${disabled ? ' off' : ''}${wrap ? ' wrap' : ''}`, title }, box, h('span', { text: text }));
}

function numInput(value, { fk, label, min, max, step = 1, unit = '', changed, onChange }) {
  const el = h('input', { class: `input num${changed ? ' changed' : ''}`, type: 'number', min, max, step, 'data-fk': fk, 'aria-label': label, inputmode: 'decimal' });
  el.value = String(value);
  el.addEventListener('change', () => { const v = Number(el.value); if (Number.isFinite(v)) onChange(v); else el.value = String(value); });
  return h('span', { class: 'num-unit' }, el, unit ? h('span', { text: unit }) : null);
}

function leanBar(totals) {
  const bar = h('div', { class: 'mini-lean', role: 'img', 'aria-label': LEAN_ORDER.map((k) => `${k} ${pct(totals.pct[k], 0)}`).join(', ') });
  for (const k of LEAN_ORDER) if (totals[k] > 0) bar.append(h('i', { style: { flexGrow: String(totals[k]), background: LEAN[k].color }, title: `${k} ${mmss(totals[k], true)} (${pct(totals.pct[k])})` }));
  return bar;
}

function download(name, text, type = 'application/json') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function problemLine(p, onGo) {
  return h('div', { class: `problem ${p.level}` },
    h('b', { text: p.level === 'error' ? 'Error' : p.level === 'warning' ? 'Check' : 'Note' }), ' ', p.message,
    onGo ? h('button', { class: 'tog', type: 'button', text: 'Show', onclick: onGo }) : null);
}

/** Every use of each button name under a configuration: { button, alternate, sub } entries. */
function taskUsage(cfg) {
  const map = new Map();
  const add = (name, kind, text) => { if (!map.has(name)) map.set(name, []); map.get(name).push({ kind, text }); };
  for (const tl of bases()) {
    const ov = (cfg.scenarios[tl.id] || {}).elements || {};
    tl.baseElements.forEach((e, i) => {
      const v = stepValues(e, ov[e.id]);
      const where = `${shortTitle(tl)} #${i + 1} ${v.label}`;
      add(v.task, 'button', where);
      for (const a of v.alt) add(a, 'alternate', `${where} (accepted alternate)`);
      for (const so of Object.values((ov[e.id] || {}).subs || {})) if (so.task) add(so.task, 'sub', `${where} (sub-step)`);
    });
  }
  return map;
}

// ── Page ──────────────────────────────────────────────────────────────────────────────────────

export function renderConfigPanel(root, { tab = 'elements', scenario = null, step = null } = {}) {
  if (!TABS.some(([id]) => id === tab)) tab = 'elements';
  const ctx = { cfg: store.workingConfig(), scenario, step, expanded: new Set(), render: () => {}, focusAfter: null };
  const page = h('div', { class: 'page cfg-page', 'data-config-tab': tab });
  const status = h('section', { class: 'card cfg-status' });
  const flash = h('div', { class: 'cfg-flash', role: 'status', 'aria-live': 'polite' });
  const tabs = h('nav', { class: 'tabs', 'aria-label': 'Configuration sections' });
  const body = h('div', { class: 'cfg-body' });
  page.append(
    h('div', { class: 'cfg-head' },
      h('div', {},
        h('h1', { text: 'Configuration' }),
        h('p', { class: 'lede', text: 'Decide how each scenario is scored: the WATTS element and sub-element (button) and the lean type of every element and sub-step, which alternates are accepted, the WATTS catalogue itself and the grading rules. The animations never change — answer keys and grading follow these settings.' }))),
    status, tabs, flash, body);
  root.append(page);

  let flashTimer = 0;
  ctx.flash = (text, kind = 'ok') => {
    flash.replaceChildren(h('span', { class: `cfg-flash-msg ${kind}`, text }));
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => flash.replaceChildren(), 5000);
  };

  // Re-render after the browser has moved focus and finished any click, so a click on another
  // control in the same row is not lost when the row is rebuilt.
  let pending = false, pointerDown = false;
  const flushSoon = () => setTimeout(() => { if (pending && !pointerDown) { pending = false; renderAll(); } }, 0);
  const onDown = () => { pointerDown = true; };
  const onUp = () => { pointerDown = false; if (pending) flushSoon(); };
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onUp, true);
  ctx.commit = (next, message) => {
    ctx.cfg = normalizeConfig(next);
    store.saveDraft(ctx.cfg);
    if (message) ctx.flash(message);
    pending = true;
    if (!pointerDown) flushSoon();
  };

  ctx.refresh = () => renderAll();
  function renderAll() {
    const active = document.activeElement;
    const fk = ctx.focusAfter || (active && active.dataset ? active.dataset.fk : null);
    ctx.focusAfter = null;
    renderStatus();
    renderTabs();
    ctx.render();
    if (fk) {
      const el = page.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
      if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (ctx.selectAll && el.select) el.select(); }
    }
    ctx.selectAll = false;
  }

  function renderStatus() {
    const st = store.configStatus();
    const changes = describeChanges(store.publishedConfig(), ctx.cfg, bases());
    const server = st.server;
    const who = !server ? 'No settings service here (static hosting): download the JSON to keep changes.'
      : server.canPublish ? `You can publish${server.user ? ` (signed in as ${server.user})` : ''}.`
        : server.authModes.includes('key') ? 'Publishing needs the admin key.'
          : server.authModes.includes('posit') ? 'Only trainer administrators can publish.'
            : 'Publishing is turned off on this server.';
    const preview = toggle('Preview draft in this browser', st.previewing, {
      fk: 'preview', disabled: !changes.length,
      title: 'Use the draft for the player, answer keys and grading in this browser only',
      onChange: (on) => { store.setPreview(on); renderStatus(); ctx.flash(on ? 'Previewing: the answer keys and grading in this browser now use your draft.' : 'Preview off: this browser uses the published configuration again.'); },
    });
    put(status,
      h('div', { class: 'cfg-status-main' },
        h('div', {}, h('span', { class: 'cfg-label', text: 'In use for everyone' }), h('b', { text: store.describeSource() }), h('div', { class: 'help', text: who })),
        h('div', {}, h('span', { class: 'cfg-label', text: 'Your draft' }),
          h('b', { class: changes.length ? 'draft-yes' : '', text: changes.length ? `${changes.length} unpublished change${changes.length > 1 ? 's' : ''}` : 'No changes' }),
          h('div', { class: 'help', text: changes.length ? (st.stale ? 'The published configuration changed after you started this draft — review before publishing.' : 'Saved in this browser as you edit.') : 'Edits are saved as a draft in this browser.' }))),
      h('div', { class: 'row' }, preview,
        tab !== 'publish' ? h('a', { class: `btn small${changes.length ? ' primary' : ''}`, href: '#/config/publish', text: 'Review & publish' }) : null,
        changes.length ? h('button', { class: 'btn small', type: 'button', text: 'Discard draft', onclick: () => {
          if (!confirm('Discard all unpublished changes in this browser?')) return;
          store.discardDraft();
          ctx.cfg = store.workingConfig();
          renderAll();
          ctx.flash('Draft discarded.');
        } }) : null));
  }

  function renderTabs() {
    const changes = describeChanges(store.publishedConfig(), ctx.cfg, bases());
    const count = (area) => changes.filter((c) => c.area === area).length;
    tabs.replaceChildren(...TABS.map(([id, label]) => {
      const n = id === 'publish' ? changes.length : count(id);
      const href = id === 'elements' ? `#/config/elements/${ctx.scenario || SCENARIOS[0].id}` : `#/config/${id}`;
      return h('a', { href, 'aria-current': id === tab ? 'page' : null }, label, n ? h('span', { class: 'count', text: String(n) }) : null);
    }));
  }

  if (tab === 'elements') elementsTab(ctx, body);
  else if (tab === 'catalog') catalogTab(ctx, body);
  else if (tab === 'grading') gradingTab(ctx, body);
  else publishTab(ctx, body);
  renderStatus();
  renderTabs();

  const off = store.onConfigChange(() => { renderStatus(); renderTabs(); });
  return () => {
    off();
    clearTimeout(flashTimer);
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('pointerup', onUp, true);
    document.removeEventListener('pointercancel', onUp, true);
  };
}

// ── Elements ──────────────────────────────────────────────────────────────────────────────────

function elementsTab(ctx, body) {
  const scn = SCENARIOS.find((s) => s.id === ctx.scenario) || SCENARIOS[0];
  ctx.scenario = scn.id;
  const base = getBaseTimeline(scn.id);
  const picker = h('div', { class: 'seg-tabs', role: 'group', 'aria-label': 'Scenario' },
    SCENARIOS.map((s) => h('a', { class: 'btn small', href: `#/config/elements/${s.id}`, 'aria-current': s.id === scn.id ? 'true' : null, text: getBaseTimeline(s.id).title })));
  const list = h('div', { class: 'cfg-list' });
  const colhead = h('div', { class: 'cfg-colhead', 'aria-hidden': 'true' }, h('span', { text: '#' }), h('span', { text: 'Element (what trainees see)' }), h('span', { text: 'WATTS element › sub-element (button)' }), h('span', { text: 'Lean classification' }));
  const aside = h('aside', { class: 'card card-pad cfg-preview', 'aria-label': 'Answer key preview' });
  const tools = h('div', { class: 'row cfg-tools' },
    h('button', { class: 'btn small', type: 'button', text: 'Expand all', onclick: () => { base.baseElements.forEach((e) => ctx.expanded.add(e.id)); ctx.render(); } }),
    h('button', { class: 'btn small', type: 'button', text: 'Collapse all', onclick: () => { ctx.expanded.clear(); ctx.render(); } }),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn small ghost', type: 'button', text: 'Reset this scenario to the script', onclick: () => {
      if (!confirm(`Remove every element setting for ${base.title}? The script's own mapping is used again.`)) return;
      ctx.commit(resetOverrides(ctx.cfg, scn.id), `${shortTitle(base)} reset to the script.`);
    } }));
  body.append(
    picker,
    h('p', { class: 'sub cfg-intro', text: 'Each row is one element of the animation, in order. Choose the WATTS button trainees should tap (its category is the WATTS element, the button the sub-element) and, only if needed, a lean type that differs from the button\'s. Split an element to score its sub-steps separately, or merge it with the next one. Blue marks show what differs from the scenario script.' }),
    h('div', { class: 'cfg-layout' }, h('div', { class: 'cfg-main' }, tools, colhead, list), aside));

  ctx.render = () => {
    const index = catalogIndex(ctx.cfg.catalog);
    const tl = timelineFor(scn.id, ctx.cfg);
    list.replaceChildren(...base.baseElements.map((e, i) => stepRow(ctx, scn.id, base, e, i, tl, index)));
    renderPreview(ctx, aside, scn.id, base, tl);
  };
  if (ctx.step && base.baseElements.some((e) => e.id === ctx.step)) ctx.expanded.add(ctx.step);
  ctx.render();
  if (ctx.step) {
    const el = document.getElementById(`cfg-${ctx.step}`);
    if (el) requestAnimationFrame(() => { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); });
  }
}

function stepRow(ctx, scnId, base, e, i, tl, index) {
  const o = ((ctx.cfg.scenarios[scnId] || {}).elements || {})[e.id] || {};
  const v = stepValues(e, o);
  const subs = contiguousSubs(e);
  const fk = (f) => `${e.id}:${f}`;
  const set = (f, value) => ctx.commit(setOverride(ctx.cfg, scnId, e.id, f, value));
  const setSub = (k, f, value) => ctx.commit(setSubOverride(ctx.cfg, scnId, e.id, k, f, value));
  const ti = index.tasks.get(v.task);
  const own = (p) => p.elementId === e.id || p.elementId.startsWith(`${e.id}#`) || p.elementId.startsWith(`${e.id}+`);
  const probs = tl.problems.filter(own);
  const eff = tl.elements.filter((x) => x.srcIds.some((s) => s === e.id || s.startsWith(`${e.id}#`)));
  const last = i === base.baseElements.length - 1;
  const edited = Object.keys(o).length > 0;
  const open = ctx.expanded.has(e.id);

  let scored = '';
  if (o.split && eff.length > 1) scored = `Scored as ${eff.length} elements, #${eff[0].seq}–#${eff[eff.length - 1].seq}`;
  else if (eff[0] && eff[0].kind === 'merged' && eff[0].srcIds[0] !== e.id && !eff[0].srcIds[0].startsWith(`${e.id}#`)) scored = `Merged into answer-key element #${eff[0].seq}`;
  else if (eff[0] && eff[0].kind === 'merged') scored = `Answer-key element #${eff[0].seq} (with the next ${eff[0].srcIds.length - 1})`;
  else if (eff[0]) scored = `Answer-key element #${eff[0].seq}`;

  const label = textInput(v.label, { fk: fk('label'), label: `Element ${i + 1} label`, changed: !!o.label, title: o.label ? `Script: ${e.element}` : null, onChange: (val) => set('label', val && val !== e.element ? val : null) });
  const task = taskSelect(index, v.task, { fk: fk('task'), label: `Element ${i + 1} WATTS button`, changed: !!o.task, onChange: (val) => set('task', val && val !== e.task ? val : null) });
  if (o.task) task.title = `Script: ${e.task}`;
  const lean = leanSelect(o.lean || '', `As button${ti ? ` (${ti.lean})` : ''}`, { fk: fk('lean'), label: `Element ${i + 1} lean classification`, changed: !!o.lean, onChange: (val) => set('lean', val || null) });
  const effLean = o.lean || (ti ? ti.lean : e.lean);
  const split = subs.length < 2 && !o.split ? null : toggle(`Split into ${subs.length}`, !!o.split, {
    fk: fk('split'), title: `Score its ${subs.length} sub-steps as separate elements`,
    onChange: (on) => { if (on) ctx.expanded.add(e.id); set('split', on || null); },
  });
  const merge = toggle('Merge with next', !!o.mergeNext, {
    fk: fk('merge'), disabled: last || !!o.split,
    title: last ? 'The last element has nothing after it' : o.split ? 'Turn off Split first' : `Score it together with "${base.baseElements[i + 1].element}" as one element`,
    onChange: (on) => set('mergeNext', on || null),
  });
  const more = h('button', { class: 'btn small ghost cfg-more-btn', type: 'button', 'aria-expanded': String(open), 'data-fk': fk('more'), text: open ? 'Less ▴' : 'More ▾',
    onclick: () => { if (ctx.expanded.has(e.id)) ctx.expanded.delete(e.id); else ctx.expanded.add(e.id); ctx.focusAfter = fk('more'); ctx.refresh(); } });

  const alsoText = [...v.alt, ...v.altLean.map((l) => `any ${l}`)].join(', ');
  const row = h('article', { class: `cfg-el${edited ? ' edited' : ''}${probs.some((p) => p.level === 'error') ? ' has-error' : ''}`, id: `cfg-${e.id}`, 'data-step': e.id },
    h('div', { class: 'cfg-el-top' },
      h('div', { class: 'cfg-seq', title: `Step id: ${e.id}` }, h('b', { text: String(i + 1) }), h('i', { class: 'swatch', style: { background: LEAN[effLean] ? LEAN[effLean].color : '#999' } })),
      field('Element', label),
      field('WATTS element › sub-element', task),
      field('Lean classification', lean)),
    h('div', { class: 'cfg-meta' },
      h('span', { class: 'num', text: `${mmss(e.t0, true)} → ${mmss(e.t1, true)} · ${e.dur.toFixed(1)} s` }),
      h('span', { text: `${ti ? ti.category : 'Not in the catalogue'} › ${v.task}` }),
      h('span', { text: scored }),
      alsoText ? h('span', { text: `Also accepted: ${alsoText}` }) : null,
      h('a', { href: `#/play/${scnId}?mode=review&t=${Math.max(0, e.t0 - 0.5).toFixed(1)}`, text: '▶ Watch' }),
      edited ? h('button', { class: 'tog', type: 'button', text: 'Reset to script', onclick: () => ctx.commit(resetOverrides(ctx.cfg, scnId, e.id), `"${e.element}" reset to the script.`) }) : null,
      h('span', { class: 'cfg-flags' }, split, merge, more)),
    probs.map((p) => problemLine(p)));
  if (!open) return row;

  // ── Details: alternates, sub-steps, text ──
  const script = e.alt.map((a) => a.task);
  const setAlt = (next) => set('alt', sameList(next, script) ? null : next);
  const chips = v.alt.map((name) => h('span', { class: `alt-chip${index.tasks.has(name) ? '' : ' bad'}` },
    h('span', { text: index.tasks.has(name) ? `${name} · ${index.tasks.get(name).lean}` : `⚠ ${name}` }),
    h('button', { type: 'button', 'aria-label': `Stop accepting ${name}`, 'data-fk': fk(`alt-x-${name}`), text: '×', onclick: () => { ctx.focusAfter = fk('alt-add'); setAlt(v.alt.filter((x) => x !== name)); } })));
  const addAlt = taskSelect(index, '', { fk: fk('alt-add'), label: 'Add an accepted alternate', first: '+ Accept another button…', exclude: new Set([v.task, ...v.alt]), onChange: (val) => { if (val) setAlt([...v.alt, val]); } });
  const anyLean = LEAN_ORDER.map((k) => toggle(`any ${k} button`, v.altLean.includes(k), { fk: fk(`any-${k}`), onChange: (on) => {
    const next = LEAN_ORDER.filter((l) => (l === k ? on : v.altLean.includes(l)));
    set('altLean', sameList(next, e.altLean) ? null : next);
  } }));
  const details = h('div', { class: 'cfg-details' },
    h('div', { class: 'cfg-block' },
      h('h4', { text: 'Also accepted when grading' }),
      h('p', { class: 'help', text: 'Trainees who tap one of these instead get the "accepted" credit. An alternate with another lean type changes their lean totals, so the lean score still notices.' }),
      h('div', { class: 'row' }, chips.length ? chips : h('span', { class: 'help', text: 'No alternates.' }), addAlt),
      h('div', { class: 'row', style: { marginTop: '8px' } }, anyLean),
      e.altLeanNote && !o.alt && !o.altLean ? h('p', { class: 'help', text: `Script note: ${e.altLeanNote}` }) : null));

  if (subs.length) {
    const rows = subs.map((s, k) => {
      const so = (o.subs || {})[s.index] || {};
      const subTask = so.task || v.task;
      const sti = index.tasks.get(subTask);
      return h('tr', {},
        h('td', { class: 'num', text: `${i + 1}.${k + 1}` }),
        h('td', {}, textInput(so.label || s.label, { fk: fk(`sub${s.index}-label`), label: `Sub-step ${k + 1} label`, changed: !!so.label, title: so.label ? `Script: ${s.label}` : null, onChange: (val) => setSub(s.index, 'label', val && val !== s.label ? val : null) })),
        h('td', { class: 'num', text: `${mmss(s.t0, true)} · ${s.dur.toFixed(1)} s` }),
        h('td', {}, taskSelect(index, so.task || '', { fk: fk(`sub${s.index}-task`), label: `Sub-step ${k + 1} WATTS button`, first: `Same as the element (${v.task})`, changed: !!so.task, disabled: !o.split, onChange: (val) => setSub(s.index, 'task', val || null) })),
        h('td', {}, leanSelect(so.lean || '', `As button${sti ? ` (${sti.lean})` : ''}`, { fk: fk(`sub${s.index}-lean`), label: `Sub-step ${k + 1} lean classification`, changed: !!so.lean, disabled: !o.split, onChange: (val) => setSub(s.index, 'lean', val || null) })));
    });
    details.append(h('div', { class: 'cfg-block' },
      h('h4', { text: `Sub-steps (${subs.length})` }),
      h('p', { class: 'help', text: o.split ? 'Each sub-step is scored as its own element. Give a sub-step its own button when trainees should tap a different one for it.' : 'Listed under the element in the answer key. Turn on Split to score each sub-step as its own element, with its own button and lean type.' }),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data cfg-subs' },
        h('thead', {}, h('tr', {}, h('th', { class: 'num', text: '#' }), h('th', { text: 'Sub-step' }), h('th', { class: 'num', text: 'Start · time' }), h('th', { text: 'WATTS element › sub-element' }), h('th', { text: 'Lean' }))),
        h('tbody', {}, rows)))));
  }
  details.append(h('div', { class: 'cfg-block form-grid' },
    field('Phase', textInput(v.phase, { fk: fk('phase'), label: 'Phase', changed: o.phase != null, onChange: (val) => set('phase', val && val !== e.phase ? val : null) })),
    field('Detail (under the element in the key)', textInput(v.detail, { fk: fk('detail'), label: 'Detail', multiline: true, changed: o.detail != null, onChange: (val) => set('detail', val && val !== e.detail ? val : null) })),
    field('Coaching note', textInput(v.note, { fk: fk('note'), label: 'Coaching note', multiline: true, changed: o.note != null, onChange: (val) => set('note', val && val !== e.note ? val : null) }))));
  row.append(details);
  return row;
}

function renderPreview(ctx, aside, scnId, base, tl) {
  const scriptTl = timelineFor(scnId, { ...emptyConfig(), catalog: ctx.cfg.catalog });
  const t = tl.totals;
  const delta = (k) => {
    const d = t[k] - scriptTl.totals[k];
    return Math.abs(d) < 0.05 ? null : h('small', { class: 'delta', title: 'Change compared with the scenario script', text: `${d > 0 ? '+' : '−'}${mmss(Math.abs(d), true)} vs script` });
  };
  const errors = tl.problems.filter((p) => p.level === 'error').length;
  const warnings = tl.problems.filter((p) => p.level === 'warning').length;
  const go = (p) => () => {
    const id = p.elementId.split(/[#+]/)[0];
    const el = document.getElementById(`cfg-${id}`);
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); }
  };
  const previewKey = h('button', { class: 'btn small', type: 'button', text: store.hasDraft() ? 'Preview in the answer key' : 'Open the answer key', onclick: () => {
    if (store.hasDraft()) store.setPreview(true);
    location.hash = `#/key/${scnId}?reveal=1`;
  } });
  put(aside,
    h('h2', { text: 'Answer key as scored' }),
    h('p', { class: 'sub', text: `${tl.elements.length} elements${tl.elements.length !== base.baseElements.length ? ` (script: ${base.baseElements.length})` : ''} · flow ${mmss(tl.duration)}` }),
    leanBar(t),
    h('div', { class: 'mini-legend' }, LEAN_ORDER.map((k) => h('div', {}, h('span', { class: `lean ${k}`, text: k }), h('b', { class: 'num', text: mmss(t[k], true) }), h('span', { text: pct(t.pct[k], 0) }), delta(k)))),
    h('div', { class: 'row', style: { margin: '10px 0' } }, previewKey,
      h('span', { class: `chip ${errors ? 'bad' : warnings ? 'warn' : 'ok'}`, text: errors ? `${errors} error${errors > 1 ? 's' : ''}` : warnings ? `${warnings} to check` : 'No problems' })),
    tl.problems.length ? h('div', { class: 'cfg-problems' }, tl.problems.slice().sort((a, b) => ['error', 'warning', 'info'].indexOf(a.level) - ['error', 'warning', 'info'].indexOf(b.level)).map((p) => problemLine(p, go(p)))) : null,
    h('div', { class: 'table-wrap' }, h('table', { class: 'data cfg-eff' },
      h('thead', {}, h('tr', {}, h('th', { class: 'num', text: '#' }), h('th', { text: 'Element · button' }), h('th', { text: 'Lean' }), h('th', { class: 'num', text: 'Time' }))),
      h('tbody', {}, tl.elements.map((x) => h('tr', { class: x.kind === 'sub' ? 'is-sub' : x.kind === 'merged' ? 'is-merged' : '' },
        h('td', { class: 'num', text: String(x.seq) }),
        h('td', {}, h('div', { class: 'el-name', text: `${x.kind === 'sub' ? '↳ ' : ''}${x.element}` }), h('div', { class: 'el-detail', text: x.inCatalog ? `${x.category} › ${x.task}` : `⚠ ${x.task}` })),
        h('td', {}, h('span', { class: `lean ${x.lean}`, text: x.lean }), x.leanOverridden ? h('div', { class: 'el-detail', text: `button: ${x.catalogLean}` }) : null),
        h('td', { class: 'num', text: `${x.dur.toFixed(1)} s` })))))));
}

// ── WATTS catalogue ───────────────────────────────────────────────────────────────────────────

function catalogTab(ctx, body) {
  const wrap = h('div');
  const isCustom = () => !!ctx.cfg.catalog;
  const toolbar = h('div', { class: 'row cfg-tools' });
  body.append(
    h('p', { class: 'sub cfg-intro', text: 'The WATTS Perform Time Study button grid: each category (WATTS element) holds buttons (sub-elements), and every button has a fixed lean type. When the true time-study elements change in WATTS, change them here: every answer key and the grader follow, and renaming a button updates every element that uses it.' }),
    toolbar, wrap);

  const listOf = () => (ctx.cfg.catalog ? clone(ctx.cfg.catalog) : defaultCatalogList());
  const commitList = (next, renames = [], message) => {
    let cfg = { ...ctx.cfg, catalog: JSON.stringify(next) === JSON.stringify(defaultCatalogList()) ? null : next };
    for (const [from, to] of renames) cfg = renameTaskEverywhere(cfg, from, to, bases());
    ctx.commit(cfg, message);
  };
  const uniqueTask = (list, base) => {
    const names = new Set(list.flatMap((c) => c.tasks.map((t) => t.name)));
    let n = base, k = 2;
    while (names.has(n)) n = `${base} ${k++}`;
    return n;
  };

  ctx.render = () => {
    const list = listOf();
    const index = catalogIndex(list);
    const usage = taskUsage(ctx.cfg);
    put(toolbar,
      h('span', { class: 'chip', text: isCustom() ? `Custom catalogue · ${index.tasks.size} buttons in ${list.length} categories` : `Built-in WATTS catalogue · ${index.tasks.size} buttons in ${list.length} categories` }),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', type: 'button', text: '+ Add category', 'data-fk': 'cat-add', onclick: () => {
        const next = listOf();
        let name = 'New category', k = 2;
        while (next.some((c) => c.name === name)) name = `New category ${k++}`;
        next.push({ name, tasks: [] });
        ctx.focusAfter = `cat${next.length - 1}-name`;
        ctx.selectAll = true;
        commitList(next, [], `Added category "${name}".`);
      } }),
      isCustom() ? h('button', { class: 'btn small ghost', type: 'button', text: 'Reset to the built-in catalogue', onclick: () => {
        if (!confirm('Go back to the built-in WATTS catalogue? Elements mapped to buttons that only exist in your custom catalogue will show errors until remapped.')) return;
        ctx.commit({ ...ctx.cfg, catalog: null }, 'Built-in WATTS catalogue restored.');
      } }) : null);

    put(wrap, h('div', { class: 'cat-grid' }, list.map((c, ci) => {
      const rows = c.tasks.map((t, ti) => {
        const uses = usage.get(t.name) || [];
        const asButton = uses.filter((u) => u.kind !== 'alternate').length;
        const asAlt = uses.length - asButton;
        const nameIn = textInput(t.name, { fk: `cat${ci}-t${ti}-name`, label: `Button name in ${c.name}`, onChange: (val) => {
          if (!val || val === t.name) { ctx.render(); return; }
          if (index.tasks.has(val)) { ctx.flash(`There is already a button called "${val}".`, 'bad'); ctx.render(); return; }
          const next = listOf();
          next[ci].tasks[ti].name = val;
          commitList(next, [[t.name, val]], uses.length ? `Renamed "${t.name}" to "${val}" and updated ${uses.length} element setting${uses.length > 1 ? 's' : ''}.` : `Renamed "${t.name}" to "${val}".`);
        } });
        const leanSel = leanSelect(t.lean, null, { fk: `cat${ci}-t${ti}-lean`, label: `Lean classification of ${t.name}`, short: true, onChange: (val) => {
          const next = listOf();
          next[ci].tasks[ti].lean = val;
          commitList(next, [], asButton ? `"${t.name}" is now ${val}: ${asButton} element${asButton > 1 ? 's' : ''} that use it change lean type (unless they set their own).` : `"${t.name}" is now ${val}.`);
        } });
        const move = h('select', { class: 'select', 'data-fk': `cat${ci}-t${ti}-move`, 'aria-label': `Category of ${t.name}` }, list.map((cc, k) => h('option', { value: String(k), text: cc.name })));
        move.value = String(ci);
        move.addEventListener('change', () => {
          const to = Number(move.value);
          const next = listOf();
          const [task] = next[ci].tasks.splice(ti, 1);
          next[to].tasks.push(task);
          commitList(next, [], `Moved "${t.name}" to ${next[to].name}.`);
        });
        return h('tr', { 'data-task': t.name },
          h('td', {}, nameIn),
          h('td', {}, leanSel),
          h('td', {}, move),
          h('td', { class: 'num' }, uses.length ? h('span', { class: 'chip', title: uses.map((u) => u.text).join('\n'), text: [asButton ? String(asButton) : '', asAlt ? `${asAlt} alt.` : ''].filter(Boolean).join(' + ') }) : h('span', { class: 'help', text: '—' })),
          h('td', {}, h('button', { class: 'btn small ghost', type: 'button', 'aria-label': `Delete ${t.name}`, title: `Delete ${t.name}`, text: '×', onclick: () => {
            if (uses.length && !confirm(`"${t.name}" is used ${uses.length} time${uses.length > 1 ? 's' : ''}:\n${uses.slice(0, 8).map((u) => `• ${u.text}`).join('\n')}\n\nDelete it anyway? Those elements will show an error until you choose another button.`)) return;
            const next = listOf();
            next[ci].tasks.splice(ti, 1);
            commitList(next, [], `Deleted "${t.name}".`);
          } })));
      });
      const catName = textInput(c.name, { fk: `cat${ci}-name`, label: 'Category name', onChange: (val) => {
        if (!val || val === c.name) { ctx.render(); return; }
        if (list.some((x, k) => k !== ci && x.name === val)) { ctx.flash(`There is already a category called "${val}".`, 'bad'); ctx.render(); return; }
        const next = listOf();
        next[ci].name = val;
        commitList(next, [], `Category renamed to "${val}".`);
      } });
      return h('section', { class: 'card card-pad cat-card', 'data-category': c.name },
        h('div', { class: 'row', style: { flexWrap: 'nowrap' } },
          h('div', { style: { flex: '1', minWidth: '0' } }, field('WATTS element (category)', catName)),
          h('button', { class: 'btn small ghost', type: 'button', disabled: c.tasks.length > 0, title: c.tasks.length ? 'Move or delete its buttons first' : 'Delete this category', text: 'Delete', onclick: () => {
            const next = listOf();
            next.splice(ci, 1);
            commitList(next, [], `Deleted category "${c.name}".`);
          } })),
        h('div', { class: 'table-wrap' }, h('table', { class: 'data cat-table' },
          h('thead', {}, h('tr', {}, h('th', { text: 'Sub-element (button)' }), h('th', { text: 'Lean' }), h('th', { text: 'Category' }), h('th', { class: 'num', text: 'Used' }), h('th', { text: '' }))),
          h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 5, class: 'help', text: 'No buttons yet.' }))))),
        h('button', { class: 'btn small', type: 'button', 'data-fk': `cat${ci}-add`, text: '+ Add button', onclick: () => {
          const next = listOf();
          const name = uniqueTask(next, 'New button');
          const leans = next[ci].tasks.map((t) => t.lean);
          next[ci].tasks.push({ name, lean: leans.sort((a, b) => leans.filter((l) => l === b).length - leans.filter((l) => l === a).length)[0] || 'NVAN' });
          ctx.focusAfter = `cat${ci}-t${next[ci].tasks.length - 1}-name`;
          ctx.selectAll = true;
          commitList(next, [], `Added "${name}" to ${c.name} — give it its WATTS name.`);
        } }));
    })));
  };
  ctx.render();
}

// ── Grading rules ─────────────────────────────────────────────────────────────────────────────

function gradingTab(ctx, body) {
  const wrap = h('div', { class: 'stack' });
  body.append(h('p', { class: 'sub cfg-intro', text: 'How an uploaded WATTS study is scored against the answer key. The score combines three parts; the weights are relative (they do not need to add up to 100).' }), wrap);
  const tryState = { scenario: ctx.scenario || SCENARIOS[0].id };

  ctx.render = () => {
    const g = normalizeGrading(ctx.cfg.grading);
    const pub = normalizeGrading(store.publishedConfig().grading);
    const setG = (path, value) => {
      const next = clone(g);
      const keys = path.split('.');
      let o = next;
      for (const k of keys.slice(0, -1)) o = o[k];
      o[keys[keys.length - 1]] = value;
      ctx.commit({ ...ctx.cfg, grading: normalizeGrading(next) });
    };
    const get = (o, path) => path.split('.').reduce((v, k) => v[k], o);
    const num = (path, opts) => numInput(get(g, path), { fk: `g-${path}`, changed: get(g, path) !== get(DEFAULT_GRADING, path), onChange: (v) => setG(path, v), ...opts });
    const wsum = g.weights.lean + g.weights.elements + g.weights.boundaries || 1;
    const share = (k) => h('small', { class: 'help', text: `= ${Math.round((100 * g.weights[k]) / wsum)} % of the score` });
    const edited = GRADING_FIELDS.filter(([p]) => get(g, p) !== get(DEFAULT_GRADING, p)).length;

    const repeat = toggle('Re-tapping the same button is not an extra element change', g.ignoreRepeatTaps, { fk: 'g-ignoreRepeatTaps', wrap: true, onChange: (on) => setG('ignoreRepeatTaps', on) });
    put(wrap,
      h('section', { class: 'card card-pad' },
        h('h2', { text: 'Score weights' }),
        h('div', { class: 'form-grid' },
          field('Lean agreement', h('div', {}, num('weights.lean', { label: 'Weight of lean agreement', min: 0, max: 100 }), share('lean')), 'Share of the flow time where the trainee\'s lean type matches the key.'),
          field('Element matches', h('div', {}, num('weights.elements', { label: 'Weight of element matches', min: 0, max: 100 }), share('elements')), 'For each key element, the button the trainee recorded for most of it.'),
          field('Element-change timing', h('div', {}, num('weights.boundaries', { label: 'Weight of element-change timing', min: 0, max: 100 }), share('boundaries')), 'Whether each change between elements was tapped on time.'))),
      h('section', { class: 'card card-pad' },
        h('h2', { text: 'Element changes' }),
        h('div', { class: 'form-grid' },
          field('Tolerance', num('boundaryTolerance', { label: 'Element-change tolerance in seconds', min: 0.5, max: 30, step: 0.5, unit: 's either side' }), 'A tap this close to a change counts. Full credit when on time, half at the limit.'),
          field('Repeated taps', repeat, 'Trainees often tap the same button once per hole or fastener. When this is on, those taps are not penalised; other taps that match no change in the key cost half a change each.'))),
      h('section', { class: 'card card-pad' },
        h('h2', { text: 'Element matches' }),
        h('div', { class: 'form-grid' },
          field('Minimum recorded', num('minCoverage', { label: 'Minimum share of an element recorded', min: 5, max: 95, unit: '% of the element' }), 'Less than this and the element counts as missed.'),
          field('Accepted alternate', num('credits.accepted', { label: 'Credit for an accepted alternate', min: 0, max: 100, unit: '% credit' }), 'An "also accepted" button instead of the key\'s button.'),
          field('Right lean, other button', num('credits.sameLean', { label: 'Credit for right lean other button', min: 0, max: 100, unit: '% credit' }), 'A button that is not accepted but has the key\'s lean type.'),
          field('Lumped into a neighbour', num('credits.lumped', { label: 'Credit for a lumped element', min: 0, max: 100, unit: '% credit' }), 'No tap separated this element from the one before or after.'))),
      h('section', { class: 'card card-pad' },
        h('h2', { text: 'Alignment' }),
        h('div', { class: 'form-grid' },
          field('Start search', num('alignRange', { label: 'Start alignment search range in seconds', min: 0, max: 120, unit: 's either side' }), 'The grader lines up the trainee\'s first tap with START by searching this far either way (trainees press Begin Study a little early or late).')),
        edited ? h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn small ghost', type: 'button', text: 'Reset grading rules to the defaults', onclick: () => ctx.commit({ ...ctx.cfg, grading: normalizeGrading(null) }, 'Grading rules reset to the defaults.') })) : null),
      tryCard(ctx, tryState, pub, g));
  };
  ctx.render();
}

function tryCard(ctx, tryState, pubRules, draftRules) {
  const published = store.publishedConfig();
  const pubTl = timelineFor(tryState.scenario, published);
  const draftTl = timelineFor(tryState.scenario, ctx.cfg);
  const scriptTl = timelineFor(tryState.scenario, emptyConfig());
  const idx = catalogIndex(null);
  const lookup = (n) => idx.tasks.get(n) || null;
  const studies = [
    ['Taps exactly the script\'s key', scriptTl.elements.map((e) => ({ ...e }))],
    ['Taps exactly your draft\'s key', draftTl.elements.map((e) => ({ ...e }))],
    ['Trainee A', sampleStudy(scriptTl, 3, lookup)],
    ['Trainee B', sampleStudy(scriptTl, 7, lookup)],
    ['Trainee C', sampleStudy(scriptTl, 11, lookup)],
  ];
  const sel = h('select', { class: 'select', 'data-fk': 'try-scn', 'aria-label': 'Scenario to try', style: { maxWidth: '320px' } }, SCENARIOS.map((s) => h('option', { value: s.id, text: getBaseTimeline(s.id).title })));
  sel.value = tryState.scenario;
  sel.addEventListener('change', () => { tryState.scenario = sel.value; ctx.render(); });
  const cell = (g) => h('td', { class: 'num' }, h('b', { text: String(g.score) }), h('div', { class: 'el-detail', text: `lean ${pct(g.leanAgreement, 0)} · ${g.counts.exact + g.counts.accepted}/${g.keyCount} el. · ${g.changes.matched}/${g.changes.total} changes` }));
  return h('section', { class: 'card card-pad' },
    h('h2', { text: 'Try the rules' }),
    h('p', { class: 'sub', text: 'Simulated studies (taps a second or so late, the odd slip or lumped walk) graded with the published configuration and with your draft — including any element mapping changes.' }),
    sel,
    h('div', { class: 'table-wrap', style: { marginTop: '10px' } }, h('table', { class: 'data' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Study' }), h('th', { class: 'num', text: 'Published' }), h('th', { class: 'num', text: 'Your draft' }))),
      h('tbody', {}, studies.map(([name, study]) => {
        const a = gradeStudy(pubTl, study, { settings: pubRules });
        const b = gradeStudy(draftTl, study, { settings: draftRules });
        return h('tr', {}, h('td', { text: name }), cell(a), cell(b));
      })))));
}

// ── Review & publish ──────────────────────────────────────────────────────────────────────────

function publishTab(ctx, body) {
  const wrap = h('div', { class: 'stack' });
  body.append(wrap);
  let lastResult = null;
  let history = null;
  let historyLoaded = false;
  let commentText = '';
  let keyText = '';
  try { keyText = sessionStorage.getItem(KEY_STORE) || ''; } catch { /* storage blocked */ }

  ctx.render = () => {
    const st = store.configStatus();
    const server = st.server;
    const published = store.publishedConfig();
    const changes = describeChanges(published, ctx.cfg, bases());
    const scnTitle = new Map(bases().map((tl) => [tl.id, tl.title]));
    const allProblems = SCENARIOS.flatMap((s) => timelineFor(s.id, ctx.cfg).problems.map((p) => ({ ...p, scenario: s.id })));
    const errors = allProblems.filter((p) => p.level === 'error');

    // What changes
    const groups = [['elements', 'Elements'], ['catalog', 'WATTS catalogue'], ['grading', 'Grading rules']];
    const changeCard = h('section', { class: 'card card-pad' },
      h('h2', { text: changes.length ? `Your draft: ${changes.length} change${changes.length > 1 ? 's' : ''}` : 'Your draft: no changes' }),
      h('p', { class: 'sub', text: changes.length ? 'Compared with the configuration everyone uses now.' : 'Make changes on the other tabs; they are saved here as a draft until you publish them.' }),
      st.stale ? problemLine({ level: 'warning', message: 'The published configuration changed after you started this draft. Check the list below — publishing replaces the published version with your draft.' }) : null,
      groups.map(([area, label]) => {
        const items = changes.filter((c) => c.area === area);
        if (!items.length) return null;
        return h('div', { class: 'cfg-block' }, h('h4', { text: `${label} (${items.length})` }),
          h('ul', { class: 'change-list' }, items.map((c) => h('li', {}, c.text, c.stepId ? h('a', { class: 'tog edit-link', href: `#/config/elements/${c.scenario}?step=${encodeURIComponent(c.stepId)}`, text: 'edit' }) : null))));
      }),
      errors.length ? h('div', { class: 'cfg-block' }, h('h4', { text: `Errors to fix before publishing (${errors.length})` }),
        errors.map((p) => problemLine({ ...p, message: `${scnTitle.get(p.scenario)}: ${p.message}` }))) : null);

    // Publish
    const comment = h('textarea', { class: 'input', rows: 2, 'data-fk': 'pub-comment', placeholder: 'What changed and why (shown in the history)', 'aria-label': 'Change comment' });
    comment.value = commentText;
    comment.addEventListener('input', () => { commentText = comment.value; });
    const keyInput = h('input', { class: 'input', type: 'password', autocomplete: 'off', 'data-fk': 'pub-key', placeholder: 'Admin key', 'aria-label': 'Admin key', style: { maxWidth: '360px' } });
    keyInput.value = keyText;
    keyInput.addEventListener('input', () => { keyText = keyInput.value; });
    const needKey = server && !server.canPublish && server.authModes.includes('key');
    const canTry = server && (server.canPublish || server.authModes.includes('key'));
    const publishBtn = h('button', { class: 'btn primary', type: 'button', 'data-fk': 'pub-go', disabled: !changes.length || !canTry || errors.length > 0, text: 'Publish to everyone' });
    const result = h('div', { 'aria-live': 'polite' }, lastResult ? problemLine({ level: lastResult.ok ? 'info' : 'error', message: lastResult.message }) : null);
    publishBtn.addEventListener('click', async () => {
      const key = keyInput.value.trim();
      publishBtn.disabled = true;
      publishBtn.textContent = 'Publishing…';
      const res = await store.publishConfig(ctx.cfg, { comment: comment.value.trim(), adminKey: key });
      try { if (res.ok && key) sessionStorage.setItem(KEY_STORE, key); else if (res.status === 403 && key) sessionStorage.removeItem(KEY_STORE); } catch { /* ignore */ }
      if (res.status === 409) {
        lastResult = { ok: false, message: `${res.message} Your draft is kept: review the list of changes (now compared with their version) and publish again if it is still right.` };
        await store.reloadPublished();
      } else lastResult = res;
      if (res.ok) {
        ctx.cfg = store.workingConfig();
        commentText = '';
        store.fetchHistory().then((items) => { history = items; historyLoaded = true; ctx.refresh(); });
      }
      ctx.refresh();
      if (res.ok) ctx.flash('Published.');
    });
    let publishBody;
    if (!server) {
      publishBody = h('div', {},
        h('p', { text: 'This copy of the trainer is served as static files, so there is no settings service to publish to. Download the configuration and add it to the app instead (see "Keep it with the app" below).' }),
        h('button', { class: 'btn primary', type: 'button', text: 'Download trainer-config.json', onclick: () => download('trainer-config.json', configJson(ctx.cfg)) }));
    } else if (!canTry) {
      publishBody = h('p', { text: server.authModes.includes('posit') ? `Only trainer administrators can publish${server.user ? ` — you are signed in as ${server.user}` : ''}. Ask to be added to WATTS_TRAINER_ADMINS (or a group in WATTS_TRAINER_ADMIN_GROUPS), or download the JSON and send it to an administrator.` : 'Publishing is turned off on this server. An administrator can turn it on by setting WATTS_TRAINER_ADMIN_KEY (or WATTS_TRAINER_ADMINS on Posit Connect) in the content\'s environment variables. You can still download the JSON.' });
    } else {
      publishBody = h('div', { class: 'stack', style: { gap: '10px' } },
        field('Comment', comment),
        needKey ? field('Admin key', keyInput, 'Set by the server administrator (WATTS_TRAINER_ADMIN_KEY). Kept for this browser tab only.') : null,
        h('div', { class: 'row' }, publishBtn, errors.length ? h('span', { class: 'help', text: 'Fix the errors above first.' }) : !changes.length ? h('span', { class: 'help', text: 'Nothing to publish.' }) : null),
        result);
    }
    const persist = server && !server.persistent ? problemLine({ level: 'warning', message: 'This server keeps published settings in the app folder, which is replaced when the app is redeployed. Set WATTS_TRAINER_DATA_DIR to a persistent folder, or also commit the downloaded JSON to the repository.' }) : null;
    const publishCard = h('section', { class: 'card card-pad' },
      h('h2', { text: 'Publish' }),
      h('p', { class: 'sub', text: `In use now: ${store.describeSource()}.${published.meta && published.meta.comment ? ` “${published.meta.comment}”` : ''}` }),
      persist, publishBody);

    // Files
    const fileIn = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', id: 'cfg-import' });
    fileIn.addEventListener('change', async () => {
      const f = fileIn.files[0];
      fileIn.value = '';
      if (!f) return;
      try {
        const cfg = normalizeConfig(JSON.parse(await f.text()));
        if (store.hasDraft() && !confirm('Replace your current draft with the imported configuration?')) return;
        ctx.commit(cfg, `Imported ${f.name} as your draft.`);
      } catch (err) {
        ctx.flash(`Could not read ${f.name}: ${err.message}`, 'bad');
      }
    });
    const filesCard = h('section', { class: 'card card-pad' },
      h('h2', { text: 'Files' }),
      h('p', { class: 'sub', text: 'Configurations are plain JSON: keep a copy, send it to someone, or move it between servers.' }),
      h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', text: changes.length ? 'Download draft' : 'Download configuration', onclick: () => download('trainer-config.json', configJson(ctx.cfg)) }),
        changes.length ? h('button', { class: 'btn', type: 'button', text: 'Download published', onclick: () => download('trainer-config.published.json', configJson(published)) }) : null,
        h('label', { class: 'btn', for: 'cfg-import', text: 'Import JSON…' }), fileIn,
        h('button', { class: 'btn ghost', type: 'button', text: 'Start from the built-in defaults', onclick: () => {
          if (!confirm('Replace your draft with the built-in defaults (the scenario scripts as written, the built-in WATTS catalogue and default grading)?')) return;
          ctx.commit(emptyConfig(), 'Draft set to the built-in defaults.');
        } })));

    // History
    const historyCard = server && server.history ? h('section', { class: 'card card-pad' }, h('h2', { text: 'History' }),
      h('p', { class: 'sub', text: 'Every published version. Load one into your draft to compare it or publish it again.' }),
      !historyLoaded ? h('p', { class: 'help', text: 'Loading…' })
        : !history || !history.length ? h('p', { class: 'help', text: 'Nothing has been published on this server yet.' })
          : h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
            h('thead', {}, h('tr', {}, h('th', { text: 'Published' }), h('th', { text: 'By' }), h('th', { text: 'Comment' }), h('th', { text: '' }))),
            h('tbody', {}, history.map((it) => h('tr', {},
              h('td', { class: 'num', text: it.updatedAt ? store.formatWhen(it.updatedAt) : it.id }),
              h('td', { text: it.updatedBy || '—' }),
              h('td', { text: it.comment || '' }),
              h('td', {}, it.current ? h('span', { class: 'chip ok', text: 'in use' }) : h('button', { class: 'btn small', type: 'button', text: 'Load into draft', onclick: async () => {
                const cfg = await store.fetchHistoryItem(it.id);
                if (!cfg) { ctx.flash('Could not load that version.', 'bad'); return; }
                if (store.hasDraft() && !confirm('Replace your current draft with this version?')) return;
                ctx.commit(cfg, `Loaded the version from ${it.updatedAt ? store.formatWhen(it.updatedAt) : it.id} into your draft.`);
              } })))))))) : null;

    const repoCard = h('section', { class: 'card card-pad' },
      h('h2', { text: 'Keep it with the app' }),
      h('p', { class: 'sub', text: 'To make a configuration part of the deployed app (or to use one with static hosting):' }),
      h('ol', { class: 'obs' },
        h('li', {}, 'Download it (above) and save it in the repository as ', h('code', { text: 'static/config/trainer-config.json' }), '.'),
        h('li', {}, 'Run ', h('code', { text: 'python scripts/write_manifest.py' }), ', commit and redeploy.'),
        h('li', { text: 'The app then uses it whenever nothing has been published on the server.' })));

    put(wrap, changeCard, publishCard, filesCard, historyCard, repoCard);
  };
  ctx.render();
  if (store.configStatus().server && store.configStatus().server.history) {
    store.fetchHistory().then((items) => { history = items; historyLoaded = true; ctx.refresh(); });
  }
}
