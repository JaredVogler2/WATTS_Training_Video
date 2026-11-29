/** Scenario library (home page). */
import { h } from './dom.js';
import { LEAN, LEAN_ORDER } from '../core/catalog.js';
import { mmss } from '../core/format.js';

export function renderLibrary(root, timelines) {
  const page = h('div', { class: 'page' });
  page.append(
    h('section', { class: 'hero' },
      h('div', {},
        h('h1', { text: 'Practice WATTS time studies on animated jobs' }),
        h('p', { class: 'lede', text: 'Each scenario is a short, real-time animation of mechanics doing a job at an aircraft work stand. The class watches it and records a WATTS time study as they would on the shop floor; then the teacher walks through the answer key — every element, its WATTS element and sub-element, lean classification and time.' }),
        h('div', { class: 'legend-strip' }, LEAN_ORDER.map((k) => h('span', {}, h('i', { class: 'swatch', style: { background: LEAN[k].color } }), h('b', { text: k }), ` ${LEAN[k].name.replace('Non-Value Added — ', 'NVA ')}`))),
      ),
      h('ol', { class: 'steps' },
        h('li', {}, h('span', {}, h('strong', { text: 'Open WATTS ' }), '→ Perform Time Study on a tablet or second screen. Add the mechanics you will observe.')),
        h('li', {}, h('span', {}, h('strong', { text: 'Start a test ' }), 'below. Press ', h('strong', { text: 'Begin Study' }), ' in WATTS the moment the countdown shows START.')),
        h('li', {}, h('span', {}, h('strong', { text: 'Tap a task ' }), 'every time the work changes. Keep the video at 1× while timing.')),
        h('li', {}, h('span', {}, h('strong', { text: 'Review the answer key ' }), 'together and compare it with your WATTS study.')),
      ),
    ),
  );
  const grid = h('div', { class: 'scn-grid' });
  for (const tl of timelines) {
    const cast = Object.values(tl.actors).map((a) => h('span', { class: 'chip' }, h('i', { class: 'dot', style: { background: a.shirt } }), a.label || a.name));
    const thumb = h('div', { class: 'scn-thumb', style: { backgroundImage: `url(img/${tl.id}.jpg)` } },
      h('span', { class: 'scn-level', text: `LEVEL ${tl.level}` }),
      h('span', { class: 'scn-diff', text: tl.difficulty }));
    grid.append(h('article', { class: 'card scn-card', 'data-scenario': tl.id },
      thumb,
      h('div', { class: 'scn-body' },
        h('h3', { text: tl.title.replace(/^Level \d+ — /, '') }),
        h('p', { text: tl.subtitle }),
        h('div', { class: 'facts' },
          h('span', {}, 'Flow ', h('b', { text: mmss(tl.duration) })),
          h('span', {}, h('b', { text: String(tl.elements.length) }), ' elements'),
          h('span', {}, 'SOI ', h('b', { text: tl.soi }))),
        h('p', { text: tl.summary }),
        h('div', { class: 'cast' }, cast),
        h('div', { class: 'scn-actions' },
          h('a', { class: 'btn primary', href: `#/play/${tl.id}?mode=test` }, 'Start test'),
          h('a', { class: 'btn', href: `#/play/${tl.id}?mode=review` }, 'Watch with answers'),
          h('a', { class: 'btn ghost', href: `#/key/${tl.id}` }, 'Answer key')),
      )));
  }
  page.append(h('h2', { text: 'Scenarios', style: { fontSize: '20px', margin: '0 0 12px' } }), grid);
  root.append(page);
  return null;
}
