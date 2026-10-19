import { test, expect } from '@playwright/test';

const KEY = 'e2e-admin-key';
const errorsOf = (page) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A refused publish (wrong key) logs the HTTP status; everything else must be clean.
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|status of 40[13]/.test(m.text())) errors.push(m.text()); });
  return errors;
};

test.afterAll(async ({ request }) => {
  // Leave the server with the built-in defaults for any later test run.
  const cur = await (await request.get('api/config')).json();
  await request.put('api/config', { headers: { 'X-Admin-Key': KEY }, data: { config: { schema: 1, scenarios: {} }, comment: 'e2e reset', baseVersion: cur.version } });
});

test('edit, preview, publish and rename through the configuration panel', async ({ page, browser }) => {
  const errors = errorsOf(page);
  page.on('dialog', (d) => d.accept());
  await page.goto('./#/config/elements/level-1');
  await expect(page.locator('.cfg-el')).toHaveCount(25);
  await expect(page.locator('.cfg-status')).toContainText('Built-in defaults');
  await expect(page.locator('.cfg-preview')).toContainText('25 elements');

  // Remap the cure wait to a Delays button and split the log-on into its three sub-steps.
  await page.locator('#cfg-cure-wait select').first().selectOption('Waiting for Parts');
  await expect(page.locator('.cfg-status')).toContainText('1 unpublished change');
  await expect(page.locator('#cfg-cure-wait')).toHaveClass(/edited/);
  await page.locator('#cfg-log-on .toggle', { hasText: 'Split' }).click();
  await expect(page.locator('.cfg-preview')).toContainText('27 elements');
  await expect(page.locator('.cfg-status')).toContainText('2 unpublished changes');
  await expect(page.locator('#cfg-log-on .cfg-subs tbody tr')).toHaveCount(3);

  // Preview the draft in the answer key, then stop the preview from the banner.
  await page.locator('.cfg-status .toggle').click();
  await page.goto('./#/key/level-1?reveal=1');
  await expect(page.locator('#banner')).toBeVisible();
  await expect(page.locator('tr[data-seq]')).toHaveCount(27);
  await expect(page.locator('tr[data-seq="18"]')).toContainText('Waiting for Parts');
  await expect(page.locator('.key-src')).toContainText('Unpublished draft');
  await page.locator('#banner').getByRole('button', { name: 'Stop preview' }).click();
  await expect(page.locator('#banner')).toBeHidden();
  await expect(page.locator('tr[data-seq]')).toHaveCount(25);
  await expect(page.locator('tr[data-seq="16"]')).toContainText('Sealant Cure Check');

  // Publish: a wrong key is refused, the right key publishes for everyone.
  await page.goto('./#/config/publish');
  await expect(page.locator('.change-list li')).toHaveCount(2);
  await page.fill('[data-fk="pub-comment"]', 'Cure wait counts as a delay');
  await page.fill('[data-fk="pub-key"]', 'wrong');
  await page.click('[data-fk="pub-go"]');
  await expect(page.locator('.problem.error')).toContainText('not correct');
  await page.fill('[data-fk="pub-key"]', KEY);
  await page.click('[data-fk="pub-go"]');
  await expect(page.locator('.cfg-status')).toContainText('Published');
  await expect(page.locator('.cfg-status')).toContainText('No changes');
  await expect(page.locator('table.data tbody tr')).toHaveCount(1); // history
  await expect(page.locator('table.data')).toContainText('Cure wait counts as a delay');

  // A trainee in another browser gets the published key and grading.
  const trainee = await (await browser.newContext()).newPage();
  await trainee.goto('./#/key/level-1?reveal=1');
  await expect(trainee.locator('tr[data-seq]')).toHaveCount(27);
  await expect(trainee.locator('tr[data-seq="18"]')).toContainText('Waiting for Parts');
  await expect(trainee.locator('.key-src')).toContainText('Published');
  await trainee.getByRole('button', { name: 'Try a sample study' }).click();
  await expect(trainee.locator('#grade .ring')).toBeVisible();
  await expect(trainee.locator('#grade')).toContainText('Graded with: Published');

  // Renaming a catalogue button updates every element that uses it.
  await page.goto('./#/config/catalog');
  const input = page.locator('.cat-card[data-category="Delays"] tr[data-task="Waiting for Parts"] input[type="text"]');
  await input.fill('Waiting for Material');
  await input.press('Enter');
  await expect(page.locator('.cfg-flash')).toContainText('Renamed');
  await page.goto('./#/config/elements/level-1');
  await expect(page.locator('#cfg-cure-wait select').first()).toHaveValue('Waiting for Material');
  await expect(page.locator('.cfg-preview')).toContainText('No problems');
  await page.goto('./#/config/publish');
  await expect(page.locator('.cfg-body')).toContainText('Renamed button "Waiting for Parts" → "Waiting for Material"');
  await page.locator('.cfg-status').getByRole('button', { name: 'Discard draft' }).click();
  await expect(page.locator('.cfg-status')).toContainText('No changes');
  expect(errors).toEqual([]);
});

test('the grading rules tab compares the published and draft rules', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./#/config/grading');
  const tol = page.locator('[data-fk="g-boundaryTolerance"]');
  await expect(tol).toHaveValue('4');
  await tol.fill('8');
  await tol.press('Tab');
  await expect(page.locator('.cfg-status')).toContainText('1 unpublished change');
  await expect(page.locator('.tabs a', { hasText: 'Grading rules' })).toContainText('1');
  await expect(page.locator('section', { hasText: 'Try the rules' }).locator('tbody tr')).toHaveCount(5);
  expect(errors).toEqual([]);
});
