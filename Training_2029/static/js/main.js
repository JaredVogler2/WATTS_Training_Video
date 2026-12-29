/**
 * App shell: hash router for the scenario library, the player, the answer key, the guide and the
 * configuration panel. Hash routes keep every link working under the sub-path Posit Connect
 * serves the app from.
 *
 *   #/                                library
 *   #/play/<id>?mode=test             player (mode=test|review, optional t=<seconds>)
 *   #/key/<id>                        answer key
 *   #/guide                           how to use
 *   #/config[/<tab>[/<scenario>]]     configuration (tab = elements|catalog|grading|publish)
 */
import { SCENARIOS, getTimeline, getBaseTimeline, useConfig, activeGrading } from './scenarios/index.js';
import { renderLibrary } from './ui/library.js';
import { renderGuide } from './ui/guide.js';
import { renderAnswerKey } from './ui/answerKey.js';
import { h } from './ui/dom.js';
import { afterPointer } from './ui/controls.js';
import * as configStore from './ui/configStore.js';

const view = document.getElementById('view');
const banner = document.getElementById('banner');
let cleanup = null;
let currentPage = null;
let navigation = 0;

function parseHash() {
  const hsh = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = hsh.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { parts, params: new URLSearchParams(query) };
}

/** A reminder (outside the configuration panel) that this browser uses its own mapping changes. */
function renderBanner() {
  const on = configStore.hasLocalChanges() && currentPage !== 'config';
  banner.hidden = !on;
  if (!on) { banner.replaceChildren(); return; }
  const canSave = configStore.saveAccess().available;
  banner.replaceChildren(
    h('span', {}, h('b', { text: 'Answer-key mapping changed in this browser' }), canSave ? ' — not saved for everyone yet.' : ' — other computers still use the shared mapping.'),
    h('a', { class: 'btn small', href: '#/config/save', text: canSave ? 'Save for everyone' : 'Save & share' }),
    h('button', { class: 'btn small ghost', type: 'button', text: 'Discard changes', onclick: () => {
      if (confirm('Discard this browser\'s mapping changes and use the shared mapping again?')) configStore.discardLocal();
    } }));
}

async function route({ keepScroll = false } = {}) {
  const nav = ++navigation; // a newer navigation wins if this one is still loading a module
  const scrollY = window.scrollY;
  const focusKey = keepScroll && document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  document.body.classList.remove('playing');
  view.innerHTML = '';
  const { parts, params } = parseHash();
  const [page, id, sub] = parts;
  currentPage = page || 'library';
  renderBanner();
  for (const a of document.querySelectorAll('[data-nav]')) {
    const on = (a.dataset.nav === 'library' && (!page || page === 'key')) || a.dataset.nav === page;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  try {
    if (page === 'play' && id) {
      const tl = getTimeline(id);
      if (!tl) return notFound(id);
      const { renderPlayer } = await import('./ui/player.js');
      if (nav !== navigation) return;
      cleanup = renderPlayer(view, tl, { mode: params.get('mode') === 'review' ? 'review' : 'test', t: params.has('t') ? Number(params.get('t')) : null, autoplay: params.get('autoplay') === '1' });
      document.title = `${tl.title} · WATTS Time Study Trainer`;
    } else if (page === 'key' && id) {
      const tl = getTimeline(id);
      if (!tl) return notFound(id);
      cleanup = renderAnswerKey(view, tl, { reveal: params.get('reveal') === '1', rerender: () => route({ keepScroll: true }) });
      document.title = `Answer key · ${tl.title}`;
    } else if (page === 'guide') {
      cleanup = renderGuide(view);
      document.title = 'How to use · WATTS Time Study Trainer';
    } else if (page === 'config') {
      const { renderConfigPanel } = await import('./ui/configPanel.js');
      if (nav !== navigation) return;
      cleanup = renderConfigPanel(view, { tab: id || 'elements', scenario: sub || null, step: params.get('step') });
      document.title = 'Configuration · WATTS Time Study Trainer';
    } else {
      cleanup = renderLibrary(view, SCENARIOS.map((s) => getTimeline(s.id)));
      document.title = 'WATTS Time Study Trainer';
      // Fetch the 3D player in the background so "Start test" opens without a wait.
      const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1200));
      idle(() => import('./ui/player.js').catch(() => {}), { timeout: 4000 });
    }
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="page"><div class="card card-pad"><h2>Something went wrong</h2><p class="sub"></p></div></div>`;
    view.querySelector('.sub').textContent = String(err && err.message ? err.message : err);
  }
  if (keepScroll) {
    window.scrollTo(0, scrollY);
    const el = focusKey && view.querySelector(`[data-fk="${CSS.escape(focusKey)}"]`);
    if (el) el.focus({ preventScroll: true });
  } else if (page !== 'play' && !params.get('step')) window.scrollTo(0, 0);
}

function notFound(id) {
  view.innerHTML = `<div class="page"><div class="card card-pad"><h2>Scenario not found</h2><p class="sub"></p><a class="btn" href="#/">Back to scenarios</a></div></div>`;
  view.querySelector('.sub').textContent = `No scenario with id "${id}".`;
}

configStore.loadConfig().catch((err) => console.error(err)).finally(() => {
  let queued = false;
  configStore.onConfigChange(() => {
    renderBanner();
    // The panel updates itself; other pages (the answer key in Edit mapping mode, or after
    // "Discard changes") re-render in place with the new mapping.
    if (currentPage === 'config' || currentPage === 'play' || queued) return;
    queued = true;
    afterPointer(() => { queued = false; route({ keepScroll: true }); });
  });
  window.addEventListener('hashchange', route);
  renderBanner();
  route();
});

// Test / QA hook (used by the Playwright suite and screenshot scripts).
window.__trainer = { getTimeline, getBaseTimeline, SCENARIOS, useConfig, activeGrading, configStore };
