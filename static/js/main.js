/**
 * App shell: hash router for the scenario library, the player, the answer key and the guide.
 * Hash routes keep every link working under the sub-path Posit Connect serves the app from.
 *
 *   #/                       library
 *   #/play/<id>?mode=test    player (mode=test|review, optional t=<seconds>)
 *   #/key/<id>               answer key
 *   #/guide                  how to use
 */
import { SCENARIOS, getTimeline } from './scenarios/index.js';
import { renderLibrary } from './ui/library.js';
import { renderGuide } from './ui/guide.js';
import { renderAnswerKey } from './ui/answerKey.js';

const view = document.getElementById('view');
let cleanup = null;

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  return { parts, params: new URLSearchParams(query) };
}

async function route() {
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  document.body.classList.remove('playing');
  view.innerHTML = '';
  const { parts, params } = parseHash();
  const [page, id] = parts;
  for (const a of document.querySelectorAll('[data-nav]')) {
    const on = (a.dataset.nav === 'library' && (!page || page === 'key')) || a.dataset.nav === page;
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  try {
    if (page === 'play' && id) {
      const tl = getTimeline(id);
      if (!tl) return notFound(id);
      const { renderPlayer } = await import('./ui/player.js');
      cleanup = renderPlayer(view, tl, { mode: params.get('mode') === 'review' ? 'review' : 'test', t: params.has('t') ? Number(params.get('t')) : null, autoplay: params.get('autoplay') === '1' });
      document.title = `${tl.title} · WATTS Time Study Trainer`;
    } else if (page === 'key' && id) {
      const tl = getTimeline(id);
      if (!tl) return notFound(id);
      cleanup = renderAnswerKey(view, tl, { reveal: params.get('reveal') === '1' });
      document.title = `Answer key · ${tl.title}`;
    } else if (page === 'guide') {
      cleanup = renderGuide(view);
      document.title = 'How to use · WATTS Time Study Trainer';
    } else {
      cleanup = renderLibrary(view, SCENARIOS.map((s) => getTimeline(s.id)));
      document.title = 'WATTS Time Study Trainer';
    }
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="page"><div class="card card-pad"><h2>Something went wrong</h2><p class="sub"></p></div></div>`;
    view.querySelector('.sub').textContent = String(err && err.message ? err.message : err);
  }
  if (page !== 'play') window.scrollTo(0, 0);
}

function notFound(id) {
  view.innerHTML = `<div class="page"><div class="card card-pad"><h2>Scenario not found</h2><p class="sub"></p><a class="btn" href="#/">Back to scenarios</a></div></div>`;
  view.querySelector('.sub').textContent = `No scenario with id "${id}".`;
}

window.addEventListener('hashchange', route);
route();

// Test / QA hook (used by the Playwright suite and screenshot scripts).
window.__trainer = { getTimeline, SCENARIOS };
