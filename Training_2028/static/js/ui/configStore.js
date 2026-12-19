/**
 * Where the trainer configuration (answer-key mapping, WATTS catalog, options) comes from.
 *
 * Shared configuration, first that answers:
 *   1. GET api/config               the Flask app (Posit Connect) — "Save for everyone" writes here
 *   2. config/trainer-config.json   a file committed with the app (static hosting)
 *   3. built-in defaults            the scenario scripts as written
 *
 * The teacher's edits apply at once in this browser (the answer key, the player's review labels)
 * and are kept here (localStorage) until they are saved for everyone, downloaded or discarded.
 */
import { normalizeConfig, emptyConfig, sameConfig, configJson } from '../core/config.js';
import { useConfig } from '../scenarios/index.js';

const LOCAL_KEY = 'watts-trainer.config-draft';
const API = 'api/config';
const REPO_FILE = 'config/trainer-config.json';

const state = {
  published: emptyConfig(),
  source: 'defaults', // 'server' | 'repository' | 'defaults'
  server: null, // what api/config says about saving (null when there is no API)
  local: null, // this browser's changes (null = uses the shared configuration)
  localBase: null,
};
const listeners = new Set();

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

/** Short fingerprint of a configuration (to notice that the shared one changed under local edits). */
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
    persistent: !!res.persistent, version: res.version || null, history: !!res.history,
  };
}

/** Load the shared configuration (and this browser's changes) and make it active. */
export async function loadConfig() {
  const early = window.__trainerConfig; // fetch started in index.html, in parallel with the scripts
  const res = early ? await early.catch(() => null) : await getJson(API, 2000);
  if (res && res.api === 'watts-trainer/config') adoptServer(res);
  else {
    const file = await getJson(REPO_FILE, 1200);
    state.server = null;
    if (file && typeof file === 'object') { state.published = normalizeConfig(file); state.source = 'repository'; }
    else { state.published = emptyConfig(); state.source = 'defaults'; }
  }
  try {
    const saved = JSON.parse(store.get(LOCAL_KEY) || 'null');
    if (saved && saved.config) { state.local = normalizeConfig(saved.config); state.localBase = saved.base || null; }
  } catch { state.local = null; }
  if (state.local && sameConfig(state.local, state.published)) clearLocal();
  apply();
}

/** Re-read the shared configuration (after someone else saved, or to resolve a conflict). */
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

function clearLocal() {
  state.local = null;
  state.localBase = null;
  store.set(LOCAL_KEY, null);
}

/** Call `fn` whenever the configuration in use changes; returns an unsubscribe function. */
export function onConfigChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The configuration everyone gets (saved on the server, the repository file, or the defaults). */
export function publishedConfig() { return state.published; }
/** The configuration this browser uses: its own changes, or the shared one. */
export function effectiveConfig() { return state.local || state.published; }
export function hasLocalChanges() { return !!state.local; }
/** True when the shared configuration changed after this browser's changes were started. */
export function localIsStale() { return !!(state.local && state.localBase && state.localBase !== fingerprint(state.published)); }

/** Apply an edited configuration in this browser now (identical to the shared one = no changes). */
export function saveLocal(cfg) {
  const c = normalizeConfig(cfg);
  if (sameConfig(c, state.published)) clearLocal();
  else {
    if (!state.local) state.localBase = fingerprint(state.published);
    state.local = c;
    store.set(LOCAL_KEY, JSON.stringify({ config: c, base: state.localBase, savedAt: new Date().toISOString() }));
  }
  apply();
}

/** Forget this browser's changes and use the shared configuration again. */
export function discardLocal() {
  clearLocal();
  apply();
}

/** Whether "Save for everyone" can work here, and what it needs. */
export function saveAccess() {
  const s = state.server;
  if (!s) return { available: false, reason: 'static' };
  if (s.canPublish) return { available: true, needsKey: false, user: s.user };
  if (s.authModes.includes('key')) return { available: true, needsKey: true, user: s.user };
  if (s.authModes.includes('posit')) return { available: false, reason: 'not-admin', user: s.user };
  return { available: false, reason: 'off' };
}

export function configStatus() {
  return { source: state.source, meta: state.published.meta || {}, server: state.server, local: !!state.local, stale: localIsStale() };
}

/** One line for the answer key and the panel: where the mapping in use comes from. */
export function describeSource({ short = false } = {}) {
  if (state.local) return short ? 'Changed in this browser' : 'Changed in this browser (not saved for everyone)';
  return describeShared({ short });
}

/** Where the shared configuration comes from. */
export function describeShared({ short = false } = {}) {
  const meta = state.published.meta || {};
  const when = meta.updatedAt ? formatWhen(meta.updatedAt) : '';
  if (state.source === 'server') return `Saved ${when}${meta.updatedBy ? ` by ${meta.updatedBy}` : ''}`.trim();
  if (state.source === 'repository') return short ? 'Configuration file' : `Configuration file (${REPO_FILE})${when ? ` · ${when}` : ''}`;
  return short ? 'Built-in defaults' : 'Built-in defaults (as written in the scenario scripts)';
}

export function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * Save a configuration on the server for everyone. Resolves to { ok, status, message }.
 * 409 means someone else saved first (their version is then loaded as the shared one).
 */
export async function saveForEveryone(cfg, { comment = '', adminKey = '' } = {}) {
  if (!state.server) return { ok: false, status: 0, message: 'This copy of the trainer has no settings service (static hosting). Download the JSON and commit it instead.' };
  const body = JSON.stringify({ config: normalizeConfig(cfg), comment, baseVersion: state.server.version });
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
    clearLocal();
    apply();
    return { ok: true, status: r.status, message: 'Saved for everyone. Other computers get this mapping when they next open or reload the trainer.' };
  }
  const message = (res && (res.message || (res.errors && res.errors.join(' ')))) || `The server refused the change (HTTP ${r.status}).`;
  return { ok: false, status: r.status, message };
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
