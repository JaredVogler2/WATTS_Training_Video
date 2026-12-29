/**
 * Scenario player: 3D view + transport (play/pause/stop, ±10 s, speed, scrubber), Test and Review
 * modes, the start countdown, element captions, speech bubbles, the cure timer, camera controls,
 * minimap and sound.
 *
 * StudyClock follows the active video or the monotonic clock in 3D.
 */
import { h, icon } from './dom.js';
import { StudyClock, Film } from './film.js';
import { LEAN } from '../core/catalog.js';
import { mmss } from '../core/format.js';
import { Sfx } from './audio.js';
import { Minimap } from './minimap.js';
import { spreadTags } from './tags.js';

const SPEEDS = [0.5, 1, 2, 4, 8];
const PREF_KEY = 'watts-trainer.prefs';

function loadPrefs() {
  try { return { sound: true, labels: true, map: true, quality: 'auto', ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch { return { sound: true, labels: true, map: true, quality: 'auto' }; }
}
function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* storage blocked */ } }

export function renderPlayer(root, tl, opts = {}) {
  document.body.classList.add('playing');
  const prefs = loadPrefs();
  let mode = opts.mode || 'test';
  const tMin = -tl.preroll;
  const tEnd = tl.duration;
  const tMax = tl.duration + tl.postroll;
  const clock = new StudyClock(Number.isFinite(opts.t) ? Math.min(tMax, Math.max(tMin, opts.t)) : tMin,
    tEnd, () => interrupt('Playback stopped'));
  let invalid = '';
  let startedAt = null;
  let generation = 0;
  let view = 'cinematic';
  let timer;
  let bufferTimer;
  let waiting = false;
  let waitingSince = null;
  let disposed = false;
  const sfx = new Sfx();
  sfx.setEnabled(prefs.sound);

  // ── DOM ──────────────────────────────────────────────
  const btn = (name, label, onclick, extra = {}) => {
    const b = h('button', { class: 'pbtn', type: 'button', title: label, 'aria-label': label, onclick, ...extra });
    if (name) b.append(icon(name));
    if (extra.text) b.append(h('span', { text: extra.text }));
    return b;
  };
  const playBtn = btn('play', 'Play (Space)', () => togglePlay());
  playBtn.dataset.role = 'play';
  const modeTest = h('button', { class: 'pbtn', type: 'button', text: 'Test', 'aria-pressed': 'false', onclick: () => setMode('test') });
  const modeReview = h('button', { class: 'pbtn', type: 'button', text: 'Review', 'aria-pressed': 'false', onclick: () => setMode('review') });
  const soundBtn = btn(prefs.sound ? 'sound' : 'mute', 'Sound (M)', () => toggleSound());
  const labelsBtn = btn('tag', 'Name tags', () => { prefs.labels = !prefs.labels; savePrefs(prefs); syncToggles(); }, { class: 'pbtn hide-sm' });
  const mapBtn = btn('map', 'Floor plan', () => { prefs.map = !prefs.map; savePrefs(prefs); syncToggles(); }, { class: 'pbtn hide-sm' });
  const helpBtn = btn('help', 'Help', () => { helpBox.hidden = !helpBox.hidden; }, { class: 'pbtn hide-sm' });
  const fullBtn = btn('full', 'Full screen (F)', () => toggleFull());
  const qualitySel = h('select', { class: 'pbtn p-quality', 'aria-label': 'Graphics quality', title: 'Graphics quality', onchange: (e) => { prefs.quality = e.target.value; savePrefs(prefs); rebuild(); } },
    ...['auto', 'low', 'medium', 'high'].map((q) => h('option', { value: q, text: `Quality: ${q[0].toUpperCase()}${q.slice(1)}` })));
  qualitySel.value = prefs.quality;
  qualitySel.style.background = 'transparent';
  qualitySel.style.color = '#dfe7f3';

  const top = h('div', { class: 'p-top' },
    h('a', { class: 'pbtn', href: '#/', title: 'Back to scenarios', 'aria-label': 'Back to scenarios' }, icon('back'), h('span', { class: 'hide-sm', text: 'Scenarios' })),
    h('div', { class: 'p-title' }, h('b', { text: tl.title }), h('span', { text: `${tl.subtitle} · SOI ${tl.soi}` })),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Mode' }, modeTest, modeReview),
    h('a', { class: 'pbtn hide-sm', href: `#/key/${tl.id}` }, icon('key'), h('span', { text: 'Answer key' })),
    qualitySel, labelsBtn, mapBtn, soundBtn, helpBtn, fullBtn,
  );

  const canvas = h('canvas', { 'aria-label': `3D animation: ${tl.title}` });
  const overlay = h('div', { class: 'overlay' });
  const video = h('video', { playsinline: true, preload: 'auto', 'aria-label': tl.title, disablepictureinpicture: true });
  const stage = h('div', { class: 'stage' }, canvas, video, overlay);
  const notice = h('div', { class: 'film-notice', role: 'status', hidden: true });
  const timing = h('div', { class: 'timing-alert', role: 'alert', hidden: true });
  stage.append(notice, timing);
  const viewSel = h('select', { class: 'pbtn view-select', 'aria-label': 'View', onchange: e => switchView(e.target.value) },
    ...[['cinematic', 'Cinematic'], ['close', 'Close-up'], ['overview', 'Overview'], ['interactive', 'Interactive 3D']]
      .map(([value, text]) => h('option', { value, text })));
  const sideList = h('ol');
  const side = h('aside', { class: 'side', 'aria-label': 'Elements (answer key)' }, h('h3', { text: 'Elements — answer key' }), sideList);
  const main = h('div', { class: 'p-main' }, stage, side);

  // overlay pieces
  const modePill = h('div', { class: 'mode-pill' });
  const speedWarn = h('div', { class: 'speed-warn', hidden: true, text: 'Timing at 1× only — results are invalid at other speeds' });
  const camNote = h('div', { class: 'cam-note', hidden: true }, h('span', { text: 'Free camera' }), h('button', { class: 'btn small', type: 'button', text: 'Auto camera', onclick: () => setCam('director') }));
  const caption = h('div', { class: 'caption', hidden: true });
  const cureCard = h('div', { class: 'cure-card', hidden: true });
  const countdown = h('div', { class: 'countdown', hidden: true });
  const endcard = h('div', { class: 'endcard', hidden: true });
  const mapCanvas = h('canvas', { class: 'minimap', 'aria-hidden': 'true' });
  const helpBox = h('div', { class: 'p-help', hidden: true });
  helpBox.append(h('h3', { text: 'Controls' }), helpTable());
  const chips = {}, chipSize = {};
  for (const [id, a] of Object.entries(tl.actors)) {
    chips[id] = h('div', { class: 'tag-chip' }, h('i', { class: 'dot', style: { background: a.shirt } }), a.label || a.name);
    overlay.append(chips[id]);
  }
  const bubbles = tl.bubbles.map((b) => { const el = h('div', { class: 'bubble', hidden: true, text: b.text }); overlay.append(el); return { b, el }; });
  overlay.append(modePill, speedWarn, camNote, caption, cureCard, mapCanvas, countdown, endcard, helpBox);

  // bottom transport
  const track = h('div', { class: 'track' });
  const fill = h('div', { class: 'fill' });
  track.append(fill);
  const range = h('input', { type: 'range', min: tMin, max: tMax, step: 0.1, value: clock.t0, 'aria-label': 'Study time' });
  const scrub = h('div', { class: 'scrub' }, track, range);
  const clockEl = h('div', { class: 'clock', 'aria-live': 'off' });
  const speedBtns = SPEEDS.map((s) => h('button', { class: 'pbtn', type: 'button', text: `${s}×`, 'aria-pressed': 'false', onclick: () => setSpeed(s) }));
  const camAuto = h('button', { class: 'pbtn', type: 'button', text: 'Auto', title: 'Director camera (C)', onclick: () => setCam('director') });
  const camFree = h('button', { class: 'pbtn', type: 'button', text: 'Free', title: 'Orbit / pan / zoom with mouse or touch', onclick: () => setCam('free') });
  const followSel = h('select', { class: 'pbtn', 'aria-label': 'Follow a person', title: 'Follow a person', onchange: (e) => { if (e.target.value) setCam('follow', e.target.value); } },
    h('option', { value: '', text: 'Follow…' }), ...Object.values(tl.actors).map((a) => h('option', { value: a.id, text: a.label || a.name })));
  followSel.style.background = 'transparent';
  followSel.style.color = '#dfe7f3';
  const prevBtn = btn('prev', 'Previous element', () => jumpElement(-1));
  const nextBtn = btn('next', 'Next element', () => jumpElement(1));
  const noseBtn = h('button', {
    class: 'pbtn', type: 'button', text: '787 nose', title: 'Inspect the 787-9 windshield in free camera',
    onclick: () => {
      if (!r?.director || !r.ready) return;
      setCam('free');
      r.director.preset('nose', clock.now());
    },
  });
  const cameraTools = h('div', { class: 'camera-tools' },
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Camera' }, h('span', { class: 'pbtn hide-sm', 'aria-hidden': 'true' }, icon('cam')), camAuto, camFree, followSel, noseBtn),
    btn('zoomIn', 'Zoom in (+)', () => r?.director?.dolly(0.8)),
    btn('zoomOut', 'Zoom out (−)', () => r?.director?.dolly(1.25)),
  );
  const controls = h('div', { class: 'controls' },
    playBtn,
    btn('stop', 'Stop (back to start)', () => stop()),
    btn('rw', 'Back 10 s (←)', () => seek(clock.now() - 10)),
    btn('ff', 'Forward 10 s (→)', () => seek(clock.now() + 10)),
    prevBtn, nextBtn,
    clockEl,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Playback speed' }, speedBtns),
    h('div', { class: 'spacer' }),
    h('span', { class: 'view-label', text: 'View' }), viewSel, cameraTools,
  );
  const bottom = h('div', { class: 'p-bottom' }, scrub, controls);
  const player = h('div', { class: 'player' }, top, main, bottom);
  root.append(player);

  // ── Renderer ─────────────────────────────────────────
  let r = null;
  const minimap = new Minimap(mapCanvas, tl);
  let raf = 0;
  let canvasEl = canvas;
  let autoQuality = 'medium';
  let playWhenReady = false;
  let fpsWindowStart = 0;
  let autoScale = 1;
  let frames = 0;
  const loading = h('div', { class: 'loading', text: 'Building the work cell…' });
  stage.append(loading);

  function showTiming() {
    timing.hidden = mode !== 'test' || !invalid;
    if (!timing.hidden) {
      timing.replaceChildren(h('span', { text: invalid + ' · Timing invalid. Discard this run.' }),
        h('button', { type: 'button', class: 'btn small', text: 'Restart test', onclick: () => { stop(); play(); } }));
    }
  }
  function invalidate(reason) {
    if (mode !== 'test' || invalid) return;
    invalid = reason;
    showTiming();
  }
  function inStudy() { return clock.now() >= 0 && clock.now() < tEnd; }
  function interrupt(reason) {
    if (inStudy()) invalidate(reason);
    pause();
    notice.hidden = false;
    notice.textContent = reason + '. Resume when ready.';
  }
  function resetBuffer() {
    clearTimeout(bufferTimer);
    waiting = false;
    waitingSince = null;
    notice.hidden = true;
  }
  video.addEventListener('waiting', () => {
    if (!clock.playing || !clock.onFilm || video.seeking || waiting) return;
    waiting = true;
    notice.hidden = false;
    notice.textContent = 'Buffering…';
    bufferTimer = setTimeout(() => {
      if (waiting && clock.playing && mode === 'test') interrupt('Video stalled');
    }, 300);
  });
  video.addEventListener('playing', resetBuffer);
  video.addEventListener('error', () => {
    if (disposed || !r?.ready || !r.video) return;
    if (clock.playing) interrupt('Film unavailable');
    switchView('interactive', 'Video unavailable. Using 3D.');
  });

  async function switchView(next, message = '', rebuild = false) {
    const mine = ++generation;
    const stale = () => disposed || mine !== generation;
    clearTimeout(timer);
    resetBuffer();
    const resume = clock.playing || playWhenReady;

    // A camera change within WebGL reuses all materials, textures and shaders.
    if (!rebuild && next !== 'cinematic' && r?.director && r.ready) {
      view = viewSel.value = next;
      cameraTools.hidden = next !== 'interactive';
      r.director.setMode('director');
      r.director.zoom = 1;
      r.invalidateFrame();
      followSel.value = '';
      syncCam();
      return;
    }
    if (clock.playing && inStudy() && mode === 'test') invalidate('View changed during timing');
    const previous = rebuild ? r?.director : null;
    const Renderer = previous && r.constructor;
    clock.attach(null);
    sfx.stopAll();
    playWhenReady = resume && (mode === 'review' || !invalid);
    syncPlay();
    r?.dispose();
    r = null;
    firstFrameMarked = false;
    view = viewSel.value = next;
    const film = next === 'cinematic';
    video.hidden = !film;
    canvasEl.hidden = film;
    qualitySel.hidden = film;
    cameraTools.hidden = next !== 'interactive';
    camNote.hidden = true;
    fpsWindowStart = 0;
    autoScale = 1;
    loading.textContent = film ? 'Loading film…' : 'Preparing 3D…';
    loading.hidden = false;
    overlay.hidden = true;
    try {
      if (film) {
        r = new Film(video, tl);
        timer = setTimeout(() => {
          if (!stale()) switchView('interactive', 'Film timed out. Using 3D.');
        }, 6000);
        await r.prepare(clock.now());
        if (stale()) return;
        clearTimeout(timer);
        clock.attach(video);
      } else {
        const SceneRenderer = Renderer || (await import('../render/scene3d.js')).SceneRenderer;
        if (stale()) return;
        const fresh = h('canvas', { 'aria-label': '3D animation: ' + tl.title });
        canvasEl.replaceWith(fresh);
        canvasEl = fresh;
        const quality = prefs.quality === 'auto' ? autoQuality : prefs.quality;
        r = new SceneRenderer(canvasEl, tl, { quality, automatic: prefs.quality === 'auto' });
        if (prefs.quality === 'auto' && r.software) autoQuality = 'low';
        r.director.onUserTakeover = () => {
          view = viewSel.value = 'interactive';
          cameraTools.hidden = false;
          syncCam();
        };
        if (previous) r.director.restoreView(previous);
        resize();
        await r.prepare();
        if (stale()) return;
        syncCam();
      }
      resize();
      overlay.hidden = false;
      loading.hidden = true;
      notice.hidden = !message;
      notice.textContent = message;
    } catch (err) {
      if (stale()) return;
      if (film) return switchView('interactive', 'Film unavailable. Using 3D.');
      r?.dispose();
      r = null;
      pause();
      loading.textContent = '3D unavailable. Choose Cinematic or check hardware acceleration.';
    }
  }
  function rebuild() { switchView(view, '', true); }
  const ro = new ResizeObserver(() => resize());
  ro.observe(stage);
  function resize() {
    if (!r) return;
    const w = stage.clientWidth, hgt = stage.clientHeight;
    if (w && hgt) r.resize(w, hgt, autoScale);
  }

  // ── State changes ────────────────────────────────────
  function setMode(m) {
    mode = m;
    modeTest.setAttribute('aria-pressed', String(m === 'test'));
    modeReview.setAttribute('aria-pressed', String(m === 'review'));
    noseBtn.hidden = side.hidden = m !== 'review';
    prevBtn.hidden = nextBtn.hidden = m !== 'review';
    modePill.textContent = m === 'review' ? 'REVIEW — answers shown' : 'TEST — record your WATTS study';
    modePill.className = `mode-pill ${m}`;
    buildTrack();
    if (m === 'review' && startedAt !== null && inStudy() && !invalid) invalid = 'Answers opened';
    showTiming();
    const url = `#/play/${tl.id}?mode=${m}`;
    if (location.hash !== url) history.replaceState(null, '', url);
    lastCur = -2;
    resize();
  }
  function buildTrack() {
    track.querySelectorAll('i').forEach((i) => i.remove());
    const total = tMax - tMin;
    const add = (w, color) => track.insertBefore(h('i', { style: { width: `${(w / total) * 100}%`, background: color } }), fill);
    if (mode === 'review') {
      add(-tMin, '#3b4a62');
      for (const e of tl.elements) add(e.dur, LEAN[e.lean].color);
      add(tl.postroll, '#3b4a62');
    } else {
      add(total, '#3b4a62');
    }
  }
  function togglePlay() { if (clock.playing || playWhenReady) pause(); else play(); }
  function play() {
    sfx.unlock();
    if (clock.now() >= tMax - 0.05) stop();
    // Start the clock after drawing the first frame, including on a slow connection.
    resetBuffer();
    if (!firstFrameMarked) playWhenReady = true;
    else clock.play();
    syncPlay();
  }
  function pause() {
    if (clock.playing && inStudy()) invalidate('Playback paused');
    playWhenReady = false;
    clock.pause();
    resetBuffer();
    syncPlay();
  }
  function stop() {
    pause();
    clock.seek(tMin);
    invalid = '';
    startedAt = null;
    timing.hidden = true;
    setSpeed(1);
  }
  function seek(t) {
    if (clock.playing && (inStudy() || t >= 0)) invalidate('Timeline moved');
    resetBuffer();
    const target = Math.max(tMin, Math.min(tMax, t));
    clock.seek(target);
    // A slow WebGL draw can delay the next frame for several seconds.
    // A manual seek changes the study state immediately.
    updateEndcard(target);
  }
  function setSpeed(s) {
    if (s !== 1 && clock.playing && inStudy()) invalidate('Speed changed');
    clock.setSpeed(s);
    speedBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(SPEEDS[i] === s)));
  }
  function toggleSound() {
    prefs.sound = !prefs.sound;
    savePrefs(prefs);
    sfx.setEnabled(prefs.sound);
    if (prefs.sound) sfx.unlock();
    soundBtn.replaceChildren(icon(prefs.sound ? 'sound' : 'mute'));
    soundBtn.setAttribute('aria-pressed', String(prefs.sound));
  }
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (player.requestFullscreen) player.requestFullscreen().catch(() => {});
  }
  function setCam(m, follow = null) {
    if (!r?.director) return;
    view = viewSel.value = 'interactive';
    cameraTools.hidden = false;
    if (m === 'director') { r.director.setMode('director'); followSel.value = ''; }
    else if (m === 'follow') r.director.setMode('follow', follow);
    else { r.director.setMode('free'); followSel.value = ''; }
    syncCam();
  }
  function syncCam() {
    const m = r ? r.director.mode : 'director';
    camAuto.setAttribute('aria-pressed', String(m === 'director'));
    camFree.setAttribute('aria-pressed', String(m === 'free'));
    camNote.hidden = m === 'director';
    camNote.firstChild.textContent = m === 'follow' ? 'Following' : 'Free camera — drag to orbit, right-drag to pan, scroll to zoom';
  }
  function syncPlay() {
    const active = clock.playing || playWhenReady;
    playBtn.replaceChildren(icon(active ? 'pause' : 'play'));
    playBtn.title = active ? 'Pause (Space)' : 'Play (Space)';
    playBtn.setAttribute('aria-label', playBtn.title);
  }
  function syncToggles() {
    labelsBtn.setAttribute('aria-pressed', String(prefs.labels));
    mapBtn.setAttribute('aria-pressed', String(prefs.map));
    soundBtn.setAttribute('aria-pressed', String(prefs.sound));
    mapCanvas.hidden = !prefs.map;
  }
  function jumpElement(dir) {
    const t = clock.now();
    const i = currentIndex(t);
    let target;
    if (dir < 0) target = i <= 0 ? tMin : (t - tl.elements[i].t0 > 1.5 ? tl.elements[i].t0 : tl.elements[i - 1].t0);
    else target = i < 0 ? 0 : (tl.elements[i + 1] ? tl.elements[i + 1].t0 : tEnd);
    seek(target);
  }
  function currentIndex(t) {
    if (t < 0) return -1;
    for (let i = 0; i < tl.elements.length; i++) if (t < tl.elements[i].t1) return i;
    return tl.elements.length;
  }

  // Element list (review)
  const items = tl.elements.map((e) => {
    const li = h('li', {}, h('button', { type: 'button', onclick: () => seek(e.t0 + 0.01) },
      h('span', { class: 'seq', text: String(e.seq) }),
      h('span', { class: 'nm' }, e.element, h('small', { text: `${e.category} › ${e.task}` })),
      h('span', { style: { display: 'grid', justifyItems: 'end', gap: '3px' } }, h('span', { class: `lean ${e.lean}`, text: e.lean }), h('span', { class: 'tm', text: `${mmss(e.t0)} · ${e.dur.toFixed(1)}s` }))));
    sideList.append(li);
    return li;
  });

  // ── Frame loop ───────────────────────────────────────
  let lastCur = -2;
  let ended = false;
  function updateEndcard(t) {
    const isEnd = t >= tEnd;
    if (isEnd !== ended) {
      ended = isEnd;
      endcard.hidden = !isEnd;
      if (isEnd) {
        endcard.replaceChildren(h('div', { class: 'box' },
          h('h2', { text: 'End of study' }),
          h('p', { text: mode === 'test' ? (invalid ? 'Discard this study and restart at 1×.' : 'Tap Complete Study in WATTS now. Then review the answer key together.') : `Total flow ${mmss(tEnd)} · ${tl.elements.length} elements.` }),
          h('div', { class: 'row', style: { justifyContent: 'center' } },
            h('a', { class: 'btn primary', href: `#/key/${tl.id}${mode === 'test' ? '' : '?reveal=1'}` }, 'Answer key'),
            h('button', { class: 'btn', type: 'button', text: 'Replay', onclick: () => { stop(); play(); } }),
            mode === 'test' ? h('button', { class: 'btn', type: 'button', text: 'Watch with answers', onclick: () => { setMode('review'); stop(); play(); } }) : null)));
      }
    }
  }
  let firstFrameMarked = false;
  let scrubbing = false;
  range.addEventListener('input', () => { scrubbing = true; seek(Number(range.value)); });
  range.addEventListener('change', () => { scrubbing = false; });

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!r || !r.ready) return;
    // Keep buffering outside the timed interval. A browser can fire
    // canplay after just one decoded frame on a slow connection.
    if (clock.playing && r.video && clock.t0 < 0 && clock.now() > -0.5 && !r.hasLead(2)) {
      waitingSince ??= performance.now();
      if (performance.now() - waitingSince > 3000) {
        interrupt('Insufficient video buffered before START');
        return;
      }
      clock.seek(-0.5);
      notice.hidden = false;
      notice.textContent = 'Buffering before START…';
    }
    let t = clock.tick();
    if (clock.playing && mode === 'test' && t >= 0 && t < tEnd) {
      if (startedAt === null) {
        startedAt = performance.now();
        if (t > 0.25 || clock.speed !== 1) invalidate('Start from the countdown at 1×');
      }
      if (clock.onFilm && !invalid && Math.abs((performance.now() - startedAt) / 1000 - t) > 0.35) {
        interrupt('Playback lost sync');
      }
    }
    if (t >= tMax) { clock.pause(); clock.seek(tMax); t = tMax; syncPlay(); }
    r.setTime(t);
    if (!r.video) {
      if (view === 'overview') {
        r.camera.position.set(-29.5, 12.2, 23.6);
        r.director.controls.target.set(-16.0, 1.0, 6.6);
        r.camera.lookAt(r.director.controls.target);
      }
      if (view === 'close') {
        const seg = tl.actors[tl.primary].segs.find(s => t >= s.t0 && t < s.t1);
        if (['drill', 'fasten', 'seal', 'rework'].includes(seg?.pose) && tl.workpiece !== 'panel8') {
          const target = r.director.controls.target;
          target.set(r.samples[tl.primary].x + 0.04, 2.77, 2.96);
          r.camera.position.copy(target);
          r.camera.position.x += 1.24;
          r.camera.position.y += 0.28;
          r.camera.position.z += 0.67;
          r.camera.lookAt(target);
        } else r.camera.position.lerp(r.director.controls.target, 0.19);
      }
      r.render();
    }
    if (!firstFrameMarked) {
      firstFrameMarked = true;
      performance.mark('trainer:first-frame');
      if (playWhenReady) {
        playWhenReady = false;
        clock.play();
        syncPlay();
      }
    }
    const samples = r.samples;
    // transport
    if (!scrubbing) range.value = String(t);
    fill.style.width = `${((t - tMin) / (tMax - tMin)) * 100}%`;
    const shown = Math.min(Math.max(t, 0), tEnd);
    clockEl.replaceChildren(document.createTextNode(t < 0 ? `-${mmss(-t)}` : mmss(shown)), h('small', { text: ` / ${mmss(tEnd)}` }));
    speedWarn.hidden = !(mode === 'test' && clock.speed !== 1);
    sfx.update(tl, t, { playing: clock.playing, speed: clock.speed, primary: tl.primary });

    // countdown & end card
    if (t < 0.9) {
      countdown.hidden = false;
      const n = Math.ceil(-t);
      const go = t >= 0;
      const big = go ? 'START' : n <= 3 ? String(n) : 'Get ready';
      countdown.replaceChildren(h('div', { class: 'box' }, h('div', { class: `n${go ? ' go' : ''}`, text: big, style: { fontSize: big.length > 5 && !go ? '54px' : null } }),
        h('p', { text: mode === 'test' ? 'Tap Begin Study in WATTS at START. Keep playback at 1×.' : 'Review mode — each element is labeled as it happens.' })));
      countdown.style.background = clock.playing ? 'rgba(8,14,24,.25)' : 'rgba(8,14,24,.45)';
    } else countdown.hidden = true;
    updateEndcard(t);

    // review caption + list
    const cur = currentIndex(t);
    caption.hidden = !(mode === 'review' && cur >= 0 && cur < tl.elements.length);
    if (!caption.hidden) {
      const e = tl.elements[cur];
      const sub = e.subs.find((s) => t >= s.t0 && t < s.t1);
      caption.style.borderLeftColor = LEAN[e.lean].color;
      caption.replaceChildren(
        h('div', { class: 'k' }, h('span', { text: `Element ${e.seq} of ${tl.elements.length}` }), h('span', { class: `lean ${e.lean}`, text: e.lean }), h('span', { text: e.phase })),
        h('div', { class: 'e', text: e.element }),
        h('div', { class: 'w', text: `WATTS: ${e.category} › ${e.task}${sub ? ` · ${sub.label}` : ''}` }),
        h('div', { class: 'k', style: { marginTop: '4px' } }, h('span', { class: 'num', text: `${mmss(t - e.t0, true)} of ${e.dur.toFixed(1)} s` })),
        h('div', { class: 'bar' }, h('i', { style: { width: `${Math.min(100, ((t - e.t0) / e.dur) * 100)}%` } })),
      );
    }
    if (cur !== lastCur) {
      items.forEach((li, i) => { li.classList.toggle('cur', i === cur); li.classList.toggle('done', i < cur); });
      if (mode === 'review' && items[cur]) items[cur].scrollIntoView({ block: 'nearest' });
      lastCur = cur;
    }

    // cure timer
    const cure = tl.overlays.find((o) => o.kind === 'cure' && t >= o.t0 && t < o.t1);
    cureCard.hidden = !cure;
    if (cure) {
      const left = cure.t1 - t;
      cureCard.replaceChildren(h('div', { class: 't', text: cure.label }), h('div', { class: 'big num', text: mmss(Math.ceil(left)) }),
        h('div', { class: 's', text: cure.sub }), h('div', { class: 'cure-bar' }, h('i', { style: { width: `${((t - cure.t0) / (cure.t1 - cure.t0)) * 100}%` } })));
    }

    // name chips & speech bubbles
    const pt = { x: 0, y: 0, visible: false }, near = [], lift = {};
    // At the side of the picture a tag or a speech bubble stays whole beside its owner.
    const whole = (x, w) => Math.max(w / 2 + 4, Math.min(stage.clientWidth - w / 2 - 4, x));
    // A hair above the crown, whether the person fills the picture or stands across the hall.
    const above = (id) => {
      if (r.video) { r.anchor(id, pt); return true; }
      const head = r.headOf(id);
      if (!head) return false;
      r.project({ x: head.x, y: head.y + 0.17, z: head.z }, pt);
      pt.y -= stage.clientHeight * 0.016;
      return pt.x > -50 && pt.x < stage.clientWidth + 50 && pt.y > -20 && pt.y < stage.clientHeight + 40;
    };
    for (const [id, el] of Object.entries(chips)) {
      el.hidden = !prefs.labels || !above(id) || !pt.visible;
      if (el.hidden) continue;
      if (!chipSize[id]?.w) chipSize[id] = { w: el.offsetWidth, h: el.offsetHeight };
      // Close to the top edge the tag, and what its owner says, stay whole and rest on the hair instead.
      const says = bubbles.find(({ b, el: said }) => b.actor === id && !said.hidden);
      near.push({ id, el, x: whole(pt.x, chipSize[id].w), y: Math.max(pt.y, 4 + (says ? 34 + says.el.offsetHeight : chipSize[id].h)), from: pt.y, ...chipSize[id] });
    }
    for (const { id, el, x, y, from } of spreadTags(near)) {
      lift[id] = y - from;
      el.style.left = '0'; el.style.top = '0';
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
    for (const { b, el } of bubbles) {
      const on = t >= b.t0 && t < b.t1;
      if (!on) { el.hidden = true; continue; }
      el.hidden = !above(b.actor) || !pt.visible;
      el.style.left = '0'; el.style.top = '0';
      el.style.transform = `translate(${whole(pt.x, el.offsetWidth)}px, ${pt.y + (lift[b.actor] || 0)}px) translate(-50%, calc(-100% - 34px))`;
    }
    if (prefs.map && minimap) minimap.draw(samples);

    if (r.video) return;
    // Sample sustained playback only. On high-DPI screens try a smaller drawing
    // buffer first, preserving the lighting, camera, WebGL context and study clock.
    const now = performance.now();
    if (!clock.playing || scrubbing || document.hidden || prefs.quality !== 'auto' || autoQuality === 'low') {
      fpsWindowStart = 0;
    } else if (!fpsWindowStart) {
      fpsWindowStart = now;
      frames = 0;
    } else {
      frames++;
      const elapsed = now - fpsWindowStart;
      if (elapsed >= 5000) {
        if (frames * 1000 / elapsed < 22) {
          if (autoScale === 1 && canvasEl.width * canvasEl.height > 800000) {
            autoScale = 0.75;
            resize();
          } else {
            autoQuality = 'low';
            rebuild();
          }
        }
        fpsWindowStart = 0;
      }
    }
  }

  // ── Keyboard ─────────────────────────────────────────
  function onKey(e) {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    const k = e.key;
    if (k === ' ' || k === 'k') { e.preventDefault(); togglePlay(); }
    else if (k === 'ArrowLeft') { e.preventDefault(); seek(clock.now() - 10); }
    else if (k === 'ArrowRight') { e.preventDefault(); seek(clock.now() + 10); }
    else if (k >= '1' && k <= '5') setSpeed(SPEEDS[Number(k) - 1]);
    else if (k === 'c' || k === 'C') setCam(r?.director?.mode === 'director' ? 'free' : 'director');
    else if (k === '+' || k === '=') r?.director?.dolly(0.8);
    else if (k === '-' || k === '_') r?.director?.dolly(1.25);
    else if (k === 'f' || k === 'F') toggleFull();
    else if (k === 'm' || k === 'M') toggleSound();
    else if (k === 'r' || k === 'R') setMode(mode === 'test' ? 'review' : 'test');
    else if (k === 'Home') stop();
    else if (k === 'Escape') helpBox.hidden = true;
  }
  window.addEventListener('keydown', onKey);
  const onVis = () => {
    if (!document.hidden) return;
    if (clock.playing && mode === 'test' && inStudy()) interrupt('Study hidden');
    sfx.stopAll();
  };
  document.addEventListener('visibilitychange', onVis);

  // ── Start ────────────────────────────────────────────
  const initialView = new URLSearchParams(location.hash.split('?')[1]).get('view');
  setMode(mode);
  setSpeed(1);
  syncPlay();
  syncToggles();

  if (opts.autoplay) play();
  switchView(['interactive', 'close', 'overview'].includes(initialView) ? initialView : 'cinematic');
  raf = requestAnimationFrame(frame);

  // Test / QA hook
  window.__player = { clock, seek, play, pause, setMode, setSpeed, setCam, switchView, get invalid() { return invalid; }, get renderer() { return r; }, tl };

  return () => {
    disposed = true;
    clearTimeout(timer);
    resetBuffer();
    clock.attach(null);
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVis);
    sfx.dispose();
    if (r) r.dispose();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    delete window.__player;
  };
}

function helpTable() {
  const rows = [
    ['Space', 'Play / pause'], ['← / →', 'Back / forward 10 s'], ['1 – 5', 'Speed 0.5× · 1× · 2× · 4× · 8×'],
    ['View', 'Switch between film and 3D'], ['Drag', 'Orbit in 3D'], ['Right-drag', 'Pan'], ['Scroll / pinch', 'Zoom'], ['C', 'Auto camera on / off'],
    ['+ / −', 'Zoom in / out'], ['R', 'Switch Test / Review'], ['M', 'Sound on / off'], ['F', 'Full screen'],
  ];
  return h('table', {}, h('tbody', {}, rows.map(([k, v]) => h('tr', {}, h('td', {}, h('kbd', { text: k })), h('td', { text: v })))));
}
