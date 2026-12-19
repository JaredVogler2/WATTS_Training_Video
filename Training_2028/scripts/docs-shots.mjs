// Screenshots for README: node scripts/docs-shots.mjs  (server on :5050)
import { chromium } from '@playwright/test';
const base = process.env.TRAINER_URL || 'http://localhost:5050/';
const out = 'docs/screenshots';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
const jpg = (name) => page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
await page.goto(base);
await page.waitForSelector('.scn-card img, .scn-card');
await page.waitForTimeout(500);
await jpg('library');
const play = async (id, mode, t, name) => {
  await page.goto(`${base}?shot=${name}#/play/${id}?mode=${mode}`);
  await page.waitForFunction((id) => window.__player?.tl.id === id && window.__player.renderer?.ready, id, { timeout: 90000 });
  await page.evaluate((x) => { window.__player.pause(); window.__player.seek(x); }, t);
  await page.waitForFunction((x) => window.__player.renderer.t === x, t);
  await page.waitForFunction(() => {
    const video = window.__player.renderer.video;
    return !video || (!video.seeking && video.readyState >= 2);
  });
  await page.waitForTimeout(500);
  await jpg(name);
};
await play('level-1', 'test', -3.2, 'player-countdown');
await play('level-1', 'review', 94, 'player-review-drilling');
await play('level-1', 'test', 262, 'player-cure');
await play('level-2', 'review', 93, 'player-level2-panel');
await play('level-3', 'review', 198, 'player-level3-rework');
if (process.argv.includes('--graphics')) {
  await browser.close();
  process.exit(0);
}
await page.goto(`${base}#/key/level-2?reveal=1`);
await page.waitForSelector('[data-key]');
await page.waitForTimeout(400);
await jpg('answer-key');
await page.evaluate(() => document.querySelector('h2:nth-of-type(1)'));
await page.locator('text=Sequence breakdown').scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, -80));
await jpg('answer-key-sequence');
// Teacher edits the mapping in place on the answer key.
await page.goto(`${base}#/key/level-1?reveal=1`);
await page.waitForSelector('[data-key]');
await page.getByRole('button', { name: 'Edit mapping' }).click();
await page.locator('tr[data-seq="16"] select').first().selectOption('Waiting for Parts');
await page.waitForTimeout(300);
await page.evaluate(() => { const el = document.querySelector('tr[data-seq="16"]'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 380); });
await jpg('answer-key-edit');
await page.getByRole('button', { name: 'Done editing' }).first().click();
// Configuration panel: element mapping with the live answer-key preview, and the catalog.
await page.goto(`${base}#/config/elements/level-1`);
await page.waitForSelector('.cfg-el');
await page.locator('#cfg-log-on .toggle', { hasText: 'Split' }).click();
await page.waitForTimeout(300);
await page.evaluate(() => window.scrollTo(0, 0));
await jpg('config-elements');
await page.goto(`${base}#/config/catalog`);
await page.waitForSelector('.cat-card');
await jpg('config-catalog');
// Optional self-grading (turned on for this browser only).
await page.evaluate(() => { localStorage.setItem('watts-trainer.config-draft', JSON.stringify({ config: { schema: 1, features: { selfGrading: true } } })); });
await page.goto(`${base}#/key/level-2?reveal=1`);
await page.reload();
await page.waitForSelector('#grade');
await page.addStyleTag({ content: '#banner { display: none !important; }' });
await page.click('text=Try a sample study');
await page.waitForTimeout(800);
await page.evaluate(() => { const el = document.querySelector('#grade .score'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70); });
await jpg('grading');
await page.evaluate(() => localStorage.removeItem('watts-trainer.config-draft'));
await browser.close();
console.log('done');
