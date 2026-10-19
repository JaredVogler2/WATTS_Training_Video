/**
 * Where the trainer configuration comes from, and the draft an administrator is editing.
 *
 * Published configuration, first that answers:
 *   1. GET api/config               the Flask app (Posit Connect) — editable from the panel
 *   2. config/trainer-config.json   a file committed with the app (static hosting)
 *   3. built-in defaults            the scenario scripts as written
 *
 * The draft lives in this browser (localStorage) until it is published, downloaded or discarded.
 * "Preview" applies the draft in this browser only, so a change can be checked in the player,
 * answer key and grader before everyone gets it.
 */
import { normalizeConfig, emptyConfig, sameConfig, configJson } from '../core/config.js';
import { useConfig } from '../scenarios/index.js';

const DRAFT_KEY = 'watts-trainer.config-draft';
const PREVIEW_KEY = 'watts-trainer.config-preview';
const API = 'api/config';
const REPO_FILE = 'config/trainer-config.json';

const state = {
  published: emptyConfig(),
  source: 'defaults', // 'server' | 'repository' | 'defaults'
  server: null, // what api/config says about publishing (null when there is no API)
  draft: null,
  draftBase: null,
  preview: false,
};
const listeners = new Set();

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

/** Short fingerprint of a configuration (to notice that the published one changed under a draft). */
export function fingerprint(cfg) {
  const s = configJson(cfg, { withMeta: false });
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function getJson(url, ms = 4000) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), ms) : 0;
  try {
    const r = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' }, signal: ctl && ctl.signal });
    if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function adoptServer(res) {
  state.source = res.source === 'server' || res.source === 'repository' ? res.source : 'defaults';
  state.published = normalizeConfig(res.config || {});
  state.server = {
    canPublish: !!res.canPublish, authModes: Array.isArray(res.authModes) ? res.authModes : [], user: res.user || null,
    persistent: !!res.persistent, version: res.version || null, dataDir: res.dataDir || null, history: !!res.history,
  };
}

/** Load the published configuration (and this browser's draft) and make it active. */
export async function loadConfig() {
  const early = window.__trainerConfig; // fetch started in index.html, in parallel with the scripts
  const res = (early && await early.catch(() => null)) || await getJson(API);
  if (res && res.api === 'watts-trainer/config') adoptServer(res);
  else {
    const file = await getJson(REPO_FILE);
    state.server = null;
    if (file && typeof file === 'object') { state.published = normalizeConfig(file); state.source = 'repository'; }
    else { state.published = emptyConfig(); state.source = 'defaults'; }
  }
  try {
    const saved = JSON.parse(store.get(DRAFT_KEY) || 'null');
    if (saved && saved.config) { state.draft = normalizeConfig(saved.config); state.draftBase = saved.base || null; }
  } catch { state.draft = null; }
  if (state.draft && sameConfig(state.draft, state.published)) clearDraft();
  state.preview = store.get(PREVIEW_KEY) === '1' && !!state.draft;
  apply();
}

/** Re-read the published configuration (after a publish elsewhere, or to resolve a conflict). */
export async function reloadPublished() {
  const res = await getJson(API);
  if (res && res.api === 'watts-trainer/config') adoptServer(res);
  apply();
  return state.published;
}

function apply() {
  useConfig(effectiveConfig());
  for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } }
}

function clearDraft() {
  state.draft = null;
  state.draftBase = null;
  store.set(DRAFT_KEY, null);
}

/** Call `fn` whenever the active configuration changes; returns an unsubscribe function. */
export function onConfigChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function publishedConfig() { return state.published; }
export function effectiveConfig() { return state.preview && state.draft ? state.draft : state.published; }
/** The configuration being edited: the draft, or the published one when there is no draft. */
export function workingConfig() { return state.draft || state.published; }
export function hasDraft() { return !!state.draft; }
export function isPreviewing() { return state.preview && !!state.draft; }
/** True when the published configuration changed since this draft was started. */
export function draftIsStale() { return !!(state.draft && state.draftBase && state.draftBase !== fingerprint(state.published)); }

/** Save an edited configuration as the draft (identical to the published one = no draft). */
export function saveDraft(cfg) {
  const c = normalizeConfig(cfg);
  if (sameConfig(c, state.published)) { clearDraft(); state.preview = false; store.set(PREVIEW_KEY, null); apply(); return; }
  if (!state.draft) state.draftBase = fingerprint(state.published);
  state.draft = c;
  store.set(DRAFT_KEY, JSON.stringify({ config: c, base: state.draftBase, savedAt: new Date().toISOString() }));
  if (state.preview) apply(); else for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } }
}

export function discardDraft() {
  clearDraft();
  state.preview = false;
  store.set(PREVIEW_KEY, null);
  apply();
}

export function setPreview(on) {
  state.preview = !!on && !!state.draft;
  store.set(PREVIEW_KEY, state.preview ? '1' : null);
  apply();
}

/** What the published configuration is and who may change it. */
export function configStatus() {
  const meta = state.published.meta || {};
  return { source: state.source, meta, server: state.server, hasDraft: !!state.draft, previewing: isPreviewing(), stale: draftIsStale() };
}

/** One line for page footers and the answer key: where the scoring rules come from. */
export function describeSource({ short = false } = {}) {
  const meta = state.published.meta || {};
  const when = meta.updatedAt ? formatWhen(meta.updatedAt) : '';
  if (isPreviewing()) return short ? 'Unpublished draft (preview)' : 'Unpublished draft — previewing in this browser only';
  if (state.source === 'server') return `Published ${when}${meta.updatedBy ? ` by ${meta.updatedBy}` : ''}`.trim();
  if (state.source === 'repository') return short ? 'Configuration file' : `Configuration file (${REPO_FILE})${when ? ` · ${when}` : ''}`;
  return short ? 'Built-in defaults' : 'Built-in defaults (as written in the scenario scripts)';
}

export function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Publish a configuration to the server. Resolves to { ok, status, message, current? }.
 * 409 means someone else published first (their configuration is returned as `current`).
 */
export async function publishConfig(cfg, { comment = '', adminKey = '', force = false } = {}) {
  if (!state.server) return { ok: false, status: 0, message: 'This copy of the trainer has no settings service (static hosting). Download the JSON and commit it instead.' };
  const body = JSON.stringify({ config: normalizeConfig(cfg), comment, baseVersion: force ? null : state.server.version });
  let r;
  try {
    r = await fetch(API, { method: 'PUT', cache: 'no-store', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(adminKey ? { 'X-Admin-Key': adminKey } : {}) }, body });
  } catch (err) {
    return { ok: false, status: 0, message: `Could not reach the server (${err.message}).` };
  }
  let res = null;
  try { res = await r.json(); } catch { /* not JSON */ }
  if (r.ok && res && res.api === 'watts-trainer/config') {
    adoptServer(res);
    clearDraft();
    state.preview = false;
    store.set(PREVIEW_KEY, null);
    apply();
    return { ok: true, status: r.status, message: 'Published. Everyone now gets these answer keys and grading rules (reload open pages).' };
  }
  const message = (res && (res.message || (res.errors && res.errors.join(' ')))) || `The server refused the change (HTTP ${r.status}).`;
  return { ok: false, status: r.status, message, current: res && res.config ? normalizeConfig(res.config) : null };
}

export async function fetchHistory() {
  if (!state.server || !state.server.history) return null;
  const res = await getJson(`${API}/history`);
  return res && Array.isArray(res.items) ? res.items : null;
}

export async function fetchHistoryItem(id) {
  const res = await getJson(`${API}/history/${encodeURIComponent(id)}`);
  return res && res.config ? normalizeConfig(res.config) : null;
}
