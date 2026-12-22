// Capture app screenshots for review and docs: node scripts/screens.mjs <outDir> [base]
import { chromium } from '@playwright/test';
const [outDir = 'docs/screenshots', base = 'http://localhost:5050/'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
const JPEG = !!process.env.JPEG;
const shot = (name, opts = {}) => page.screenshot({ path: `${outDir}/${name}.${JPEG ? 'jpg' : 'png'}`, ...(JPEG ? { type: 'jpeg', quality: 80 } : {}), ...opts });

await page.goto(base);
await page.waitForSelector('.scn-card');
await shot('library', { fullPage: true });

const plays = (process.env.PLAYS || 'level-1:test:-3,level-1:review:95').split(',');
for (const spec of plays) {
  const [id, mode, t, cam] = spec.split(':');
  await page.goto(`${base}#/play/${id}?mode=${mode}`);
  await page.waitForFunction(() => window.__player && window.__player.renderer, null, { timeout: 60000 });
  await page.evaluate(([t, cam]) => { window.__player.seek(Number(t)); if (cam) window.__player.setCam(cam); }, [t, cam]);
  await page.waitForTimeout(400);
  await shot(`play-${id}-${mode}-${t}${cam ? '-' + cam : ''}`);
}

if (!process.env.SKIP_KEY) {
  await page.goto(`${base}#/key/level-2?reveal=1`);
  await page.waitForSelector('[data-key]');
  await page.waitForTimeout(300);
  await shot('key-level-2', { fullPage: true });
  await page.click('text=Try a sample study');
  await page.waitForTimeout(500);
  await shot('grade-level-2', { fullPage: true });
}
if (errors.length) console.log('ERRORS:\n' + errors.slice(0, 20).join('\n'));
await browser.close();
