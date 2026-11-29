// List elements wider than a phone viewport: node scripts/overflow-check.mjs <hash>
import { chromium } from '@playwright/test';
const hash = process.argv[2] || '#/key/level-2?reveal=1';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.goto(`http://localhost:5050/${hash}`);
await page.waitForTimeout(2500);
const res = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth + 1 && r.width > 0) {
      let p = el.parentElement, clipped = false;
      while (p) { const cs = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(cs.overflowX)) { clipped = true; break; } p = p.parentElement; }
      if (!clipped) out.push(`${el.tagName}.${el.className && el.className.baseVal === undefined ? el.className : ''} right=${Math.round(r.right)} w=${Math.round(r.width)}`);
    }
  }
  return out.slice(0, 15);
});
console.log(res.join('\n'));
await browser.close();
