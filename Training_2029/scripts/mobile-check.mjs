// Phone-width layout check: node scripts/mobile-check.mjs <outDir>
import { chromium } from '@playwright/test';
const out = process.argv[2] || '.';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await page.goto('http://localhost:5050/#/play/level-2?mode=review');
await page.waitForFunction(() => window.__player && window.__player.renderer && window.__player.renderer.ready);
await page.evaluate(() => window.__player.seek(80));
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/m-player.png` });
await page.goto('http://localhost:5050/#/key/level-2?reveal=1');
await page.waitForSelector('[data-key]');
await page.screenshot({ path: `${out}/m-key.png` });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
console.log('horizontal overflow px:', overflow);
await browser.close();
