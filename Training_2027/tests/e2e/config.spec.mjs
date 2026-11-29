import { test, expect } from '@playwright/test';

const KEY = 'e2e-admin-key';
const errorsOf = (page) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A refused save (wrong key) logs the HTTP status; everything else must be clean.
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|status of 40[13]/.test(m.text())) errors.push(m.text()); });
  return errors;
};

test.afterAll(async ({ request }) => {
  // Leave the server with the built-in defaults for any later test run.
  const cur = await (await request.get('api/config')).json();
  await request.put('api/config', { headers: { 'X-Admin-Key': KEY }, data: { config: { schema: 1, scenarios: {} }, comment: 'e2e reset', baseVersion: cur.version } });
});

test('the teacher edits the mapping in the panel; it applies at once and can be saved for everyone', async ({ page, browser }) => {
  const errors = errorsOf(page);
  page.on('dialog', (d) => d.accept());
  await page.goto('./#/config/elements/level-1');
  await expect(page.locator('.cfg-el')).toHaveCount(25);
  await expect(page.locator('.cfg-status')).toContainText('Built-in defaults');
  await expect(page.locator('.cfg-status')).toContainText('Uses the shared mapping');
  await expect(page.locator('.cfg-preview')).toContainText('25 elements');

  // Remap the cure wait to a Delays button and split the log-on into its three sub-steps.
  await page.locator('#cfg-cure-wait select').first().selectOption('Waiting for Parts');
  await expect(page.locator('.cfg-status')).toContainText('1 change in use here');
  await expect(page.locator('#cfg-cure-wait')).toHaveClass(/edited/);
  await page.locator('#cfg-log-on .toggle', { hasText: 'Split' }).click();
  await expect(page.locator('.cfg-preview')).toContainText('27 elements');
  await expect(page.locator('.cfg-status')).toContainText('2 changes in use here');
  await expect(page.locator('#cfg-log-on .cfg-subs tbody tr')).toHaveCount(3);

  // The answer key in this browser already uses the changes; a banner says so.
  await page.goto('./#/key/level-1?reveal=1');
  await expect(page.locator('#banner')).toContainText('changed in this browser');
  await expect(page.locator('tr[data-seq]')).toHaveCount(27);
  await expect(page.locator('tr[data-seq="18"]')).toContainText('Waiting for Parts');
  await expect(page.locator('.key-src')).toContainText('Changed in this browser');

  // Another computer still shows the shared (built-in) key.
  const other = await (await browser.newContext()).newPage();
  await other.goto('./#/key/level-1?reveal=1');
  await expect(other.locator('tr[data-seq]')).toHaveCount(25);
  await expect(other.locator('tr[data-seq="16"]')).toContainText('Sealant Cure Check');

  // Save for everyone: a wrong key is refused, the right key saves.
  await page.locator('#banner a', { hasText: 'Save for everyone' }).click();
  await expect(page.locator('.change-list li')).toHaveCount(2);
  await page.fill('[data-fk="pub-comment"]', 'Cure wait counts as a delay');
  await page.fill('[data-fk="pub-key"]', 'wrong');
  await page.click('[data-fk="pub-go"]');
  await expect(page.locator('.problem.error')).toContainText('not correct');
  await page.fill('[data-fk="pub-key"]', KEY);
  await page.click('[data-fk="pub-go"]');
  await expect(page.locator('.cfg-status')).toContainText('Saved');
  await expect(page.locator('.cfg-status')).toContainText('Uses the shared mapping');
  await expect(page.locator('table.data tbody tr')).toHaveCount(1); // history
  await expect(page.locator('table.data')).toContainText('Cure wait counts as a delay');

  // The other computer gets it on reload.
  await other.reload();
  await expect(other.locator('tr[data-seq]')).toHaveCount(27);
  await expect(other.locator('tr[data-seq="18"]')).toContainText('Waiting for Parts');
  await expect(other.locator('.key-src')).toContainText('Saved');
  await expect(other.locator('#banner')).toBeHidden();

  // Renaming a catalogue button updates every element that uses it.
  await page.goto('./#/config/catalog');
  const input = page.locator('.cat-card[data-category="Delays"] tr[data-task="Waiting for Parts"] input[type="text"]');
  await input.fill('Waiting for Material');
  await input.press('Enter');
  await expect(page.locator('.cfg-flash')).toContainText('Renamed');
  await page.goto('./#/config/elements/level-1');
  await expect(page.locator('#cfg-cure-wait select').first()).toHaveValue('Waiting for Material');
  await expect(page.locator('.cfg-preview')).toContainText('No problems');
  await page.goto('./#/config/save');
  await expect(page.locator('.cfg-body')).toContainText('Renamed button "Waiting for Parts" → "Waiting for Material"');
  await page.locator('.cfg-status').getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.locator('.cfg-status')).toContainText('Uses the shared mapping');
  expect(errors).toEqual([]);
});

test('Edit mapping on the answer key changes an element in place', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./#/key/level-2?reveal=1');
  await expect(page.locator('tr[data-seq]')).toHaveCount(19);
  await page.getByRole('button', { name: 'Edit mapping' }).click();
  await expect(page.locator('.edit-note')).toBeVisible();
  const row = page.locator('tr[data-seq="8"]');
  await row.locator('select').first().selectOption('Part Fitting');
  await expect(page.locator('tr[data-seq="8"] select').first()).toHaveValue('Part Fitting');
  await expect(page.locator('#banner')).toBeVisible();
  await page.locator('tr[data-seq="8"] select').nth(1).selectOption('NVAN');
  await expect(page.locator('tr[data-seq="8"] select').nth(1)).toHaveValue('NVAN');
  const label = page.locator('tr[data-seq="8"] input[type="text"]');
  await label.fill('Hold the access panel in place');
  await label.press('Enter');
  await page.getByRole('button', { name: 'Done editing' }).first().click();
  await expect(page.locator('tr[data-seq="8"]')).toContainText('Hold the access panel in place');
  await expect(page.locator('tr[data-seq="8"]')).toContainText('Part Fitting');
  await expect(page.locator('tr[data-seq="8"] .lean')).toHaveText('NVAN');
  await expect(page.locator('tr[data-seq="8"]')).toContainText('WATTS records this button as VA');
  // The player's review labels follow.
  await page.goto('./#/play/level-2?mode=review&t=78');
  await page.waitForFunction(() => window.__player && window.__player.renderer && window.__player.renderer.ready);
  await expect(page.locator('.caption')).toContainText('Hold the access panel in place');
  expect(errors).toEqual([]);
});

test('self-grading is off by default and can be turned on', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./#/config/grading');
  await expect(page.locator('[data-fk="g-boundaryTolerance"]')).toHaveCount(0);
  await page.locator('[data-fk="f-selfGrading"]').check();
  const tol = page.locator('[data-fk="g-boundaryTolerance"]');
  await expect(tol).toHaveValue('4');
  await tol.fill('8');
  await tol.press('Tab');
  await expect(page.locator('.cfg-status')).toContainText('2 changes in use here');
  await expect(page.locator('section', { hasText: 'Try the rules' }).locator('tbody tr')).toHaveCount(5);
  await page.goto('./#/key/level-1?reveal=1');
  await expect(page.locator('#grade')).toBeVisible();
  expect(errors).toEqual([]);
});
