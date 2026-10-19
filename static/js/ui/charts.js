/**
 * Small SVG chart builders for the answer key and grading views. Marks follow one spec: thin
 * bars, 2px surface gaps between touching fills, hairline axes, values in text colours (never
 * the series colour), and a hover/focus tooltip on every mark. Tables carry the same numbers.
 */
import { h } from './dom.js';
import { LEAN, LEAN_ORDER } from '../core/catalog.js';
import { mmss } from '../core/format.js';

const NS = 'http://www.w3.org/2000/svg';
const SURFACE = '#ffffff';

export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const c of children.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

// ── Tooltip ─────────────────────────────────────────────────────────────────────
let tipEl = null;
function tipNode() {
  if (!tipEl) { tipEl = h('div', { class: 'tip', role: 'tooltip', hidden: true }); document.body.append(tipEl); }
  return tipEl;
}
/** Attach a tooltip to a mark; `build` returns DOM nodes (value first, then label lines). */
export function tip(el, build) {
  el.setAttribute('tabindex', '0');
  el.setAttribute('data-tip', '1');
  const show = (x, y) => {
    const t = tipNode();
    t.replaceChildren(...build());
    t.hidden = false;
    const r = t.getBoundingClientRect();
    t.style.left = `${Math.min(window.innerWidth - r.width - 8, x + 14)}px`;
    t.style.top = `${Math.max(8, y - r.height - 10)}px`;
  };
  el.addEventListener('pointermove', (e) => show(e.clientX, e.clientY));
  el.addEventListener('pointerleave', () => { tipNode().hidden = true; });
  el.addEventListener('focus', () => { const b = el.getBoundingClientRect(); show(b.left + b.width / 2, b.top); });
  el.addEventListener('blur', () => { tipNode().hidden = true; });
}
export function hideTip() { if (tipEl) tipEl.hidden = true; }
export const tipValue = (text) => h('div', { class: 'tv', text });
export const tipKey = (color, text) => h('div', { class: 'tk' }, h('i', { style: { background: color } }), h('span', { text }));
export const tipLine = (text) => h('div', { class: 'tk', text });

/** Rect with only the right (data) end rounded, square at the baseline. */
function barPath(x, y, w, hgt, r = 4, roundLeft = false, roundRight = true) {
  const rr = Math.min(r, w / 2, hgt / 2);
  const rl = roundLeft ? rr : 0;
  const rrt = roundRight ? rr : 0;
  return `M${x + rl},${y} H${x + w - rrt} Q${x + w},${y} ${x + w},${y + rrt} V${y + hgt - rrt} Q${x + w},${y + hgt} ${x + w - rrt},${y + hgt} H${x + rl} Q${x},${y + hgt} ${x},${y + hgt - rl} V${y + rl} Q${x},${y} ${x + rl},${y} Z`;
}

const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const inkOn = (hex) => (luminance(hex) > 0.28 ? '#1a1a2e' : '#ffffff');

// ── Lean part-to-whole: one 100% stacked bar ───────────────────────────────────
export function leanStackedBar(totals, { width = 640, height = 30 } = {}) {
  const total = LEAN_ORDER.reduce((s, k) => s + totals[k], 0) || 1;
  const s = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Lean breakdown of the flow time' });
  let x = 0;
  const parts = LEAN_ORDER.filter((k) => totals[k] > 0);
  parts.forEach((k, i) => {
    const w = (totals[k] / total) * width;
    const gap = i < parts.length - 1 ? 2 : 0;
    const p = svg('path', { d: barPath(x, 0, Math.max(0.5, w - gap), height, 4, i === 0, i === parts.length - 1), fill: LEAN[k].color });
    tip(p, () => [tipValue(`${mmss(totals[k], true)} · ${((totals[k] / total) * 100).toFixed(1)}%`), tipKey(LEAN[k].color, `${k} — ${LEAN[k].name}`)]);
    s.append(p);
    const label = `${k} ${((totals[k] / total) * 100).toFixed(0)}%`;
    if (w > label.length * 7.2 + 14) s.append(svg('text', { x: x + 8, y: height / 2 + 4, style: `fill:${inkOn(LEAN[k].color)}`, 'font-weight': '600', 'pointer-events': 'none' }, label));
    x += w;
  });
  return s;
}

// ── Sequence Gantt with swimlanes ───────────────────────────────────────────────
/**
 * rows: [{ label, sub, bars: [{ t0, t1, color, label, tip: () => nodes, onClick }] }]
 * phases: optional [{ name, t0, t1 }] drawn as a band above the rows.
 */
export function gantt({ rows, phases = [], t0 = 0, t1, width = 1000, rowH = 26, labelW = 170 }) {
  const top = phases.length ? 30 : 6;
  const axisH = 24;
  const height = top + rows.length * (rowH + 10) + axisH;
  const plotW = width - labelW - 10;
  const X = (t) => labelW + ((t - t0) / (t1 - t0)) * plotW;
  const s = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Sequence of elements over time' });
  // grid + axis ticks
  const span = t1 - t0;
  const step = span > 600 ? 120 : span > 300 ? 60 : 30;
  for (let t = Math.ceil(t0 / step) * step; t <= t1 + 0.01; t += step) {
    s.append(svg('line', { class: 'ax', x1: X(t), x2: X(t), y1: top - 4, y2: height - axisH + 2 }));
    s.append(svg('text', { x: X(t), y: height - 6, 'text-anchor': 'middle' }, mmss(t)));
  }
  // phases
  phases.forEach((p, i) => {
    const x0 = X(p.t0), x1 = X(p.t1);
    s.append(svg('rect', { x: x0, y: 2, width: Math.max(1, x1 - x0 - 2), height: 18, rx: 3, fill: i % 2 ? '#E8EEF7' : '#F1F4F9' }));
    const name = p.name;
    if (x1 - x0 > name.length * 6.4 + 10) s.append(svg('text', { x: x0 + 6, y: 15, 'font-size': '11.5' }, name));
  });
  rows.forEach((row, i) => {
    const y = top + i * (rowH + 10);
    s.append(svg('text', { x: 0, y: y + rowH / 2 + 1, class: 'lbl-strong' }, row.label));
    if (row.sub) s.append(svg('text', { x: 0, y: y + rowH / 2 + 14, 'font-size': '11' }, row.sub));
    s.append(svg('line', { class: 'ax', x1: labelW, x2: width - 10, y1: y + rowH + 4, y2: y + rowH + 4 }));
    for (const b of row.bars) {
      const x0 = X(b.t0), w = Math.max(1, X(b.t1) - x0 - 2);
      const r = svg('rect', { x: x0, y, width: w, height: rowH, rx: Math.min(3, w / 2), fill: b.color, opacity: b.opacity ?? 1 });
      if (b.tip) tip(r, b.tip);
      if (b.onClick) { r.addEventListener('click', b.onClick); r.addEventListener('keydown', (e) => { if (e.key === 'Enter') b.onClick(); }); }
      s.append(r);
      if (b.label && w > b.label.length * 6.8 + 6) s.append(svg('text', { x: x0 + w / 2, y: y + rowH / 2 + 4, 'text-anchor': 'middle', style: `fill:${inkOn(b.color)}`, 'font-size': '11', 'font-weight': '600', 'pointer-events': 'none' }, b.label));
    }
  });
  return s;
}

// ── Horizontal stacked bars (phase × lean), shared seconds axis ────────────────
export function stackedRows(rows, { width = 560, labelW = 170, barH = 18, gap = 12 } = {}) {
  const max = Math.max(...rows.map((r) => LEAN_ORDER.reduce((s, k) => s + (r.lean[k] || 0), 0)), 1);
  const nice = niceMax(max);
  const plotW = width - labelW - 56;
  const height = rows.length * (barH + gap) + 26;
  const s = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Lean mix per phase' });
  const X = (v) => labelW + (v / nice) * plotW;
  for (let v = 0; v <= nice + 1e-6; v += nice / 4) {
    s.append(svg('line', { class: 'ax', x1: X(v), x2: X(v), y1: 0, y2: height - 22 }));
    s.append(svg('text', { x: X(v), y: height - 6, 'text-anchor': 'middle' }, mmss(v)));
  }
  rows.forEach((r, i) => {
    const y = i * (barH + gap) + 4;
    s.append(svg('text', { x: labelW - 10, y: y + barH / 2 + 4, 'text-anchor': 'end', class: 'lbl-strong' }, r.label));
    let acc = 0;
    const parts = LEAN_ORDER.filter((k) => r.lean[k] > 0);
    parts.forEach((k, j) => {
      const x0 = X(acc), w = X(acc + r.lean[k]) - x0;
      const last = j === parts.length - 1;
      const p = svg('path', { d: barPath(x0, y, Math.max(0.6, w - (last ? 0 : 2)), barH, 4, false, last), fill: LEAN[k].color });
      tip(p, () => [tipValue(`${mmss(r.lean[k], true)}`), tipKey(LEAN[k].color, `${k} in ${r.label}`)]);
      s.append(p);
      acc += r.lean[k];
    });
    s.append(svg('text', { x: X(acc) + 6, y: y + barH / 2 + 4 }, mmss(acc)));
  });
  return s;
}

// ── Simple horizontal bars, one hue (magnitude) ─────────────────────────────────
export function hbars(rows, { width = 560, labelW = 170, barH = 16, gap = 10, color = '#2c63c7', fmt = (v) => mmss(v) } = {}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  const plotW = width - labelW - 70;
  const height = rows.length * (barH + gap) + 4;
  const s = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Time by category' });
  rows.forEach((r, i) => {
    const y = i * (barH + gap) + 2;
    const w = Math.max(1, (r.value / max) * plotW);
    s.append(svg('text', { x: labelW - 10, y: y + barH / 2 + 4, 'text-anchor': 'end' }, r.label));
    const p = svg('path', { d: barPath(labelW, y, w, barH), fill: r.color || color });
    tip(p, () => [tipValue(fmt(r.value)), tipLine(r.tipLabel || r.label)]);
    s.append(p);
    s.append(svg('text', { x: labelW + w + 6, y: y + barH / 2 + 4, class: 'lbl-strong' }, fmt(r.value)));
  });
  return s;
}

// ── Grouped bars: key vs trainee per lean type ─────────────────────────────────
export function compareLean(key, you, { width = 560, labelW = 70 } = {}) {
  const max = Math.max(...LEAN_ORDER.map((k) => Math.max(key[k], you[k])), 1);
  const nice = niceMax(max);
  const barH = 12, groupGap = 14;
  const height = LEAN_ORDER.length * (barH * 2 + 3 + groupGap) + 24;
  const plotW = width - labelW - 60;
  const X = (v) => labelW + (v / nice) * plotW;
  const s = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Lean totals: answer key versus your study' });
  const defs = svg('defs');
  LEAN_ORDER.forEach((k) => {
    const pat = svg('pattern', { id: `hatch-${k}`, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      svg('rect', { width: 6, height: 6, fill: LEAN[k].color, opacity: 0.35 }), svg('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: LEAN[k].color, 'stroke-width': 2.5 }));
    defs.append(pat);
  });
  s.append(defs);
  for (let v = 0; v <= nice + 1e-6; v += nice / 4) {
    s.append(svg('line', { class: 'ax', x1: X(v), x2: X(v), y1: 0, y2: height - 20 }));
    s.append(svg('text', { x: X(v), y: height - 4, 'text-anchor': 'middle' }, mmss(v)));
  }
  LEAN_ORDER.forEach((k, i) => {
    const y = i * (barH * 2 + 3 + groupGap) + 2;
    s.append(svg('text', { x: 0, y: y + barH + 4, class: 'lbl-strong' }, k));
    const a = svg('path', { d: barPath(labelW, y, Math.max(1, X(key[k]) - labelW), barH), fill: LEAN[k].color });
    tip(a, () => [tipValue(mmss(key[k], true)), tipKey(LEAN[k].color, `${k} · answer key`)]);
    const b = svg('path', { d: barPath(labelW, y + barH + 3, Math.max(1, X(you[k]) - labelW), barH), fill: `url(#hatch-${k})` });
    tip(b, () => [tipValue(mmss(you[k], true)), tipKey(LEAN[k].color, `${k} · your study`)]);
    s.append(a, b);
    s.append(svg('text', { x: X(key[k]) + 6, y: y + barH - 2 }, mmss(key[k])));
    s.append(svg('text', { x: X(you[k]) + 6, y: y + barH * 2 + 1 }, mmss(you[k])));
  });
  return s;
}

/** Circular score meter. */
export function scoreRing(score) {
  const r = 46, c = 2 * Math.PI * r;
  const color = score >= 85 ? '#1E8A50' : score >= 65 ? '#C47C00' : '#C0392B';
  return svg('svg', { class: 'ring', viewBox: '0 0 110 110', role: 'img', 'aria-label': `Score ${score} out of 100` },
    svg('circle', { cx: 55, cy: 55, r, fill: 'none', stroke: '#E6EBF2', 'stroke-width': 10 }),
    svg('circle', { cx: 55, cy: 55, r, fill: 'none', stroke: color, 'stroke-width': 10, 'stroke-linecap': 'round', 'stroke-dasharray': `${(score / 100) * c} ${c}`, transform: 'rotate(-90 55 55)' }),
    svg('text', { x: 55, y: 62, 'text-anchor': 'middle', 'font-size': '26', 'font-weight': '700', style: 'fill:#1A1A2E' }, String(score)));
}

function niceMax(v) {
  const steps = [30, 60, 90, 120, 180, 240, 300, 360, 480, 600, 900, 1200];
  return steps.find((s) => s >= v) || Math.ceil(v / 300) * 300;
}

export { SURFACE };
