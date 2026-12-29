// Usage: node shot.mjs <scn> <out-prefix> t1[,shot] t2 ...
import { chromium } from '@playwright/test';
const [scn, prefix, ...times] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto(`http://localhost:5050/dev.html?scn=${scn}&t=0`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }).catch(() => {});
for (const spec of times) {
  const [t, shot] = spec.split(',');
  await page.evaluate(([t, shot]) => window.__dev.show(parseFloat(t), shot || null), [t, shot]);
  await page.screenshot({ path: `${prefix}-${t}${shot ? '-' + shot : ''}.png` });
}
if (errors.length) console.log(errors.slice(0, 10).join('\n'));
await browser.close();
