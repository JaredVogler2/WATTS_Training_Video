// Keep the <link rel="modulepreload"> list in static/index.html equal to every module main.js
// imports statically, so the browser fetches them all at once instead of discovering them level
// by level (a round trip per level on a remote server).
//
//   node scripts/preload.mjs           rewrite the list
//   node scripts/preload.mjs --check   exit 1 if it is out of date (also a unit test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = path.join(ROOT, 'static');
const INDEX = path.join(STATIC, 'index.html');
const START = '<!-- modulepreload:start (scripts/preload.mjs) -->';
const END = '<!-- modulepreload:end -->';

/** Static import closure of a module, in breadth-first order, as paths relative to static/. */
export function staticImports(entry = 'js/main.js') {
  const seen = new Set([entry]);
  const order = [entry];
  for (let i = 0; i < order.length; i++) {
    const file = path.join(STATIC, order[i]);
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s*'([^']+)'|^\s*import\s*'([^']+)'/gm)) {
      const spec = m[1] || m[2];
      if (!spec.startsWith('.')) continue;
      const rel = path.relative(STATIC, path.resolve(path.dirname(file), spec)).split(path.sep).join('/');
      if (rel.startsWith('vendor/') || seen.has(rel)) continue;
      seen.add(rel);
      order.push(rel);
    }
  }
  return order;
}

export function preloadBlock() {
  return [START, ...staticImports().map((p) => `  <link rel="modulepreload" href="${p}">`), `  ${END}`].join('\n');
}

export function currentBlock() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const a = html.indexOf(START), b = html.indexOf(END);
  return a < 0 || b < 0 ? null : html.slice(a, b + END.length);
}

function main() {
  const want = preloadBlock();
  if (process.argv.includes('--check')) {
    if (currentBlock() !== want) { console.error('static/index.html modulepreload list is out of date — run: node scripts/preload.mjs'); process.exit(1); }
    console.log('modulepreload list is up to date');
    return;
  }
  const html = fs.readFileSync(INDEX, 'utf8');
  const cur = currentBlock();
  fs.writeFileSync(INDEX, cur ? html.replace(cur, want) : html.replace('</head>', `  ${want}\n</head>`));
  console.log(`static/index.html: ${staticImports().length} modules preloaded`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
