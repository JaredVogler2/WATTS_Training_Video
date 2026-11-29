// Rebuild static/vendor/three.min.js: one minified ES module with only the parts of three.js the
// trainer uses (plus the addons it imports), so the player has less to download.
//
//   npm run vendor          after code starts using a THREE.* name the bundle does not export yet
//   npm run vendor -- --check   exit 1 if the bundle is missing a name (also a unit test)
//
// The names are collected from static/js and static/dev.html (`THREE.Name` and named imports from
// vendor/three.min.js). three.js and esbuild versions are pinned in package.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'static/vendor/three.min.js');
const ADDONS = {
  mergeGeometries: 'three/examples/jsm/utils/BufferGeometryUtils.js',
  RoundedBoxGeometry: 'three/examples/jsm/geometries/RoundedBoxGeometry.js',
  OrbitControls: 'three/examples/jsm/controls/OrbitControls.js',
  RoomEnvironment: 'three/examples/jsm/environments/RoomEnvironment.js',
  GLTFLoader: 'three/examples/jsm/loaders/GLTFLoader.js',
  HDRLoader: 'three/examples/jsm/loaders/HDRLoader.js',
  clone: 'three/examples/jsm/utils/SkeletonUtils.js',
};

function sources(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.(m?js|html)$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Every three.js export the app's code refers to. */
export function usedNames() {
  const names = new Set();
  for (const file of [...sources(path.join(ROOT, 'static/js')), path.join(ROOT, 'static/dev.html')]) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\bTHREE\.([A-Za-z_][A-Za-z0-9_]*)/g)) names.add(m[1]);
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*'[./]*vendor\/three\.min\.js'/g)) {
      for (const n of m[1].split(',')) if (n.trim()) names.add(n.trim().split(/\s+as\s+/)[0]);
    }
  }
  return [...names].sort();
}

async function main() {
  const names = usedNames();
  if (process.argv.includes('--check')) {
    const mod = await import(OUT);
    const missing = names.filter((n) => !(n in mod));
    if (missing.length) { console.error(`static/vendor/three.min.js is missing: ${missing.join(', ')} — run: npm run vendor`); process.exit(1); }
    console.log(`static/vendor/three.min.js exports all ${names.length} names the app uses`);
    return;
  }
  const { build } = await import('esbuild');
  const core = names.filter((n) => !ADDONS[n]);
  const entry = [`export { ${core.join(', ')} } from 'three';`, ...names.filter((n) => ADDONS[n]).map((n) => `export { ${n} } from '${ADDONS[n]}';`)].join('\n');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/three/package.json'), 'utf8')).version;
  await build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'js' },
    bundle: true, format: 'esm', minify: true, target: 'es2020', legalComments: 'none',
    banner: { js: `/**\n * @license\n * three.js ${version} (only the parts the WATTS trainer uses — scripts/build-vendor.mjs)\n * Copyright 2010-2026 Three.js Authors\n * SPDX-License-Identifier: MIT\n */` },
    outfile: OUT,
  });
  console.log(`Wrote ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${names.length} exports)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
