/**
 * Form controls shared by the configuration panel and the answer key's "Edit mapping" mode.
 * Every control carries data-fk (a focus key) so focus survives a re-render.
 */
import { h } from './dom.js';
import { LEAN, LEAN_ORDER } from '../core/catalog.js';

const leanName = (k) => LEAN[k].name.replace('Non-Value Added — ', 'NVA ');

export function field(label, control, hint) {
  return h('label', { class: 'cfg-field' }, h('span', { class: 'cfg-label', text: label }), control, hint ? h('small', { class: 'help', text: hint }) : null);
}

export function textInput(value, { fk, label, changed, title, placeholder, onChange, multiline = false }) {
  const el = h(multiline ? 'textarea' : 'input', { class: `input${changed ? ' changed' : ''}`, 'data-fk': fk, 'aria-label': label, title, placeholder, rows: multiline ? 2 : null, type: multiline ? null : 'text' });
  el.value = value || '';
  el.addEventListener('change', () => onChange(el.value.trim()));
  if (!multiline) el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') el.blur(); });
  return el;
}

/** WATTS button picker: options grouped by category (WATTS element), each "Task · LEAN". */
export function taskSelect(index, value, { fk, label, changed, first = null, exclude = null, disabled = false, onChange }) {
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

export function leanSelect(value, fromLabel, { fk, label, changed, disabled = false, short = false, onChange }) {
  const sel = h('select', { class: `select${changed ? ' changed' : ''}`, 'data-fk': fk, 'aria-label': label, disabled },
    fromLabel ? h('option', { value: '', text: fromLabel }) : null,
    LEAN_ORDER.map((k) => h('option', { value: k, text: short ? k : `${k} — ${leanName(k)}` })));
  sel.value = value || '';
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

export function toggle(text, on, { fk, disabled = false, title, wrap = false, onChange }) {
  const box = h('input', { type: 'checkbox', 'data-fk': fk, disabled });
  box.checked = !!on;
  box.addEventListener('change', () => onChange(box.checked));
  return h('label', { class: `toggle${on ? ' on' : ''}${disabled ? ' off' : ''}${wrap ? ' wrap' : ''}`, title }, box, h('span', { text: text }));
}

export function numInput(value, { fk, label, min, max, step = 1, unit = '', changed, onChange }) {
  const el = h('input', { class: `input num${changed ? ' changed' : ''}`, type: 'number', min, max, step, 'data-fk': fk, 'aria-label': label, inputmode: 'decimal' });
  el.value = String(value);
  el.addEventListener('change', () => { const v = Number(el.value); if (Number.isFinite(v)) onChange(v); else el.value = String(value); });
  return h('span', { class: 'num-unit' }, el, unit ? h('span', { text: unit }) : null);
}

// ── Re-render safely ────────────────────────────────────────────────────────────────────────────
// A text field commits on blur, which happens on pointerdown on the next control. Rebuilding the
// page then would swallow that click, so re-renders wait until the pointer is released.

let pointerDown = false;
const waiting = [];
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  const release = () => { pointerDown = false; setTimeout(() => { while (waiting.length) waiting.shift()(); }, 0); };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
}

/** Run `fn` once any click in progress has finished (next tick otherwise). */
export function afterPointer(fn) {
  if (pointerDown) waiting.push(fn);
  else setTimeout(fn, 0);
}

/** Re-render something while keeping keyboard focus on the control with the same data-fk. */
export function keepingFocus(scope, render, fkOverride = null) {
  const active = document.activeElement;
  const fk = fkOverride || (active && active.dataset ? active.dataset.fk : null);
  render();
  if (!fk) return;
  const el = scope.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
}
