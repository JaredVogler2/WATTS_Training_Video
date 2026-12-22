// Render library thumbnails into static/img/<scenario>.jpg: node scripts/thumbs.mjs [base]
import { chromium } from '@playwright/test';
const base = process.argv[2] || 'http://localhost:5050/';
const THUMBS = [
  { id: 'level-1', t: 94, shot: 'work-close' },
  { id: 'level-2', t: 93, shot: 'auto' },
  { id: 'level-3', t: 198, shot: 'work-close' },
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
for (const th of THUMBS) {
  await page.goto(`${base}dev.html?scn=${th.id}&t=${th.t}&quality=high`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
  await page.evaluate(([t, shot]) => {
    const dev = window.__dev;
    if (shot === 'auto') return dev.show(t);
    dev.show(t, shot);
    // Keep the partial edge of the distant tool crib out of the cover shot.
    dev.r.camera.fov = 35;
    dev.r.camera.updateProjectionMatrix();
    dev.r.invalidateFrame();
    dev.show(t);
  }, [th.t, th.shot]);
  await page.screenshot({ path: `static/img/${th.id}.jpg`, type: 'jpeg', quality: 90 });
  console.log('wrote', th.id);
}
await browser.close();
