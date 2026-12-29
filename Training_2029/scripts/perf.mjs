// Load-time and rendering benchmark: node scripts/perf.mjs [base] [frames]
// Measures transfer size, time to first 3D frame, scene build time, draw calls, triangles,
// shader programs and CPU+GPU ms/frame per quality profile (software GL in headless runs:
// compare numbers between versions, not against real hardware).
import { chromium } from '@playwright/test';
const base = process.argv[2] || 'http://localhost:5050/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const out = {};
const frames = Math.max(1, Number(process.argv[3]) || 20);

// 1. Cold load of the library and the player (no cache).
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.setDefaultNavigationTimeout(120000);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
let wire = 0;
cdp.on('Network.loadingFinished', (e) => { wire += e.encodedDataLength; });
await page.goto(base, { waitUntil: 'load' });
await page.waitForSelector('.scn-card');
out.libraryWireKB = Math.round(wire / 1024);
out.libraryLoadMs = Math.round(await page.evaluate(() => performance.getEntriesByType('navigation')[0].loadEventEnd));
wire = 0;
const t0 = Date.now();
await page.goto(`${base}?bench=cold#/play/level-1?mode=test&view=interactive`, { waitUntil: 'load' });
await page.waitForFunction(() => performance.getEntriesByName('trainer:first-frame').length > 0, null, { timeout: 120000 });
out.playerWireKB = Math.round(wire / 1024);
out.playerFirstFrameMs = Math.round(await page.evaluate(() => performance.getEntriesByName('trainer:first-frame')[0].startTime));
out.wallToFirstFrameMs = Date.now() - t0;
out.sceneBuildMs = Math.round(await page.evaluate(() => window.__player.renderer.buildMs));

// 2. Per-quality frame cost on a busy moment (panel installation and a wide shot).
for (const q of ['low', 'medium', 'high']) {
  await page.evaluate((q) => { localStorage.setItem('watts-trainer.prefs', JSON.stringify({ quality: q, sound: false })); }, q);
  await page.goto(`${base}?bench=${q}#/play/level-2?mode=test&view=interactive`);
  await page.waitForFunction(() => window.__player?.renderer?.ready, null, { timeout: 120000 });
  const r = await page.evaluate((n) => {
    const p = window.__player;
    p.pause();
    const rr = p.renderer;
    const gl = rr.renderer.getContext();
    const res = {};
    // readPixels forces the browser to retire submitted GPU work, even with command buffering.
    const pixel = new Uint8Array(4);
    const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    for (const [name, t] of [['wide', 155], ['close', 100]]) {
      rr.setTime(t); rr.render(); sync();
      const s = performance.now();
      for (let i = 1; i <= n; i++) { rr.setTime(t + i * 0.05); rr.render(); }
      sync();
      res[name] = { msPerFrame: +((performance.now() - s) / n).toFixed(1), calls: rr.renderer.info.render.calls, tris: rr.renderer.info.render.triangles };
    }
    res.programs = rr.renderer.info.programs.length;
    res.geometries = rr.renderer.info.memory.geometries;
    res.textures = rr.renderer.info.memory.textures;
    return res;
  }, frames);
  out[q] = r;
}
console.log(JSON.stringify(out, null, 1));
await browser.close();
