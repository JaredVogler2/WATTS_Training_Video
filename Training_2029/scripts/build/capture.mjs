// Render only from the live scene. No film files are loaded by the browser.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const [work, level, start, end, size = '1920', quality = 'high'] = process.argv.slice(2);
const width = Number(size), height = width * 9 / 16;
const root = path.resolve(import.meta.dirname, '../../static');
const cameras = fs.readFileSync(path.join(work, 'film', level + '.cameras'));
const poses = JSON.parse(cameras), first = Number(start ?? 0), last = Number(end ?? poses.length);
if (!['low', 'medium', 'high'].includes(quality) || !Number.isInteger(height) ||
    !Number.isInteger(first) || !Number.isInteger(last) || first < 0 || last > poses.length || first >= last) throw Error('Invalid capture range or size');
const hash = createHash('sha256').update(cameras).update(quality + size);
for (const dir of ['js', 'vendor', 'assets/live']) {
  for (const name of fs.readdirSync(path.join(root, dir), { recursive: true }).sort()) {
    const src = path.join(root, dir, name);
    if (fs.statSync(src).isFile()) hash.update(name).update(fs.readFileSync(src));
  }
}
const target = path.join(work, 'frames', level, hash.digest('hex').slice(0, 16));
fs.mkdirSync(target, { recursive: true });
console.log(target);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/*', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><canvas></canvas>' });
    const file = path.resolve(root, '.' + pathname);
    if (!file.startsWith(root + path.sep) || pathname.startsWith('/film/')) return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto('http://localhost/');
  await page.evaluate(async ({ level, width, height, quality }) => {
    const { SceneRenderer } = await import('/js/render/scene3d.js');
    const { getBaseTimeline } = await import('/js/scenarios/index.js');
    const r = new SceneRenderer(document.querySelector('canvas'), getBaseTimeline(level), { quality, filmLens: true });
    r.q = { ...r.q, pixels: width * height };
    await r.prepare();
    r.resize(width, height);
    window.capture = (frame, [x, y, z, a, b, c, fov, ev]) => {
      r.setTime(frame / 24);
      const cam = r.camera;
      cam.position.set(x, y, z);
      cam.lookAt(a, b, c);
      r.focusDistance = Math.hypot(x - a, y - b, z - c);
      cam.fov = fov;
      cam.zoom = 1;
      cam.updateProjectionMatrix();
      r.post.out.uniforms.exposure.value = 2 ** ev;
      r.render();
      if (r.renderer.getContext().isContextLost()) throw Error('WebGL context lost');
      return r.canvas.toDataURL('image/jpeg', 0.98).split(',')[1];
    };
  }, { level, width, height, quality });
  for (let frame = first; frame < last; frame++) {
    const out = path.join(target, String(frame).padStart(5, '0') + '.jpg');
    if (fs.existsSync(out)) continue;
    const data = await page.evaluate(([n, pose]) => window.capture(n, pose), [frame, poses[frame]]);
    if (errors.length) throw Error(errors.join('\n'));
    fs.writeFileSync(out + '.part', Buffer.from(data, 'base64'));
    fs.renameSync(out + '.part', out);
    if (frame % 24 === 0) console.log(level, frame, '/', last);
  }
} finally {
  await browser.close();
}
