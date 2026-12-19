import { test, expect } from '@playwright/test';

for (const [id, seconds, count] of [['level-1',409,25], ['level-2',241,19], ['level-3',283,23]]) {
  test(id + ' loads only the requested movie and retains every review boundary', async ({ page }) => {
    const requested = new Set(), errors = [];
    page.on('request', req => requested.add(new URL(req.url()).pathname));
    page.on('pageerror', err => errors.push(err.message));
    await page.goto('./#/play/' + id + '?mode=review');
    await page.waitForFunction(() => window.__player?.renderer?.video?.readyState >= 3 && window.__player.renderer.ready);
    const result = await page.evaluate(async () => {
      const p = window.__player, v = p.renderer.video;
      const first = performance.getEntriesByName('trainer:first-frame')[0]?.startTime;
      const mismatch = [];
      for (const [i, e] of p.tl.elements.entries()) {
        p.seek(e.t0 + 0.01);
        if (v.seeking) await new Promise(resolve => v.addEventListener('seeked',resolve,{once:true}));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (Math.abs(v.currentTime - e.t0 - 0.01) > 0.05 ||
            !document.querySelectorAll('.side li')[i].classList.contains('cur') ||
            !document.querySelector('.caption .e')?.textContent.includes(e.element)) mismatch.push(i);
      }
      return { first, mismatch, duration: v.duration, count: p.tl.elements.length };
    });
    expect(result.duration).toBeCloseTo(seconds, 2);
    expect(result.count).toBe(count);
    expect(result.mismatch).toEqual([]);
    expect(result.first).toBeLessThan(10000);
    expect([...requested].filter(path => path.endsWith('.mp4'))).toEqual(['/film/' + id + '.mp4']);
    expect([...requested].some(path => /three.min.js|\.glb$/.test(path))).toBe(false);
    await page.evaluate(() => window.__player.seek(window.__player.tl.duration));
    await expect(page.locator('.endcard')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('timed study starts from countdown, detects a buffer stall and can restart', async ({ page }) => {
  await page.goto('./');
  await page.locator('[data-scenario="level-1"] .primary').click();
  await page.waitForFunction(() => window.__player?.clock.playing);
  await expect(page.locator('.countdown')).toBeVisible();
  await expect(page.locator('.side')).toBeHidden();
  await expect(page.locator('.caption')).toBeHidden();
  await page.waitForFunction(() => window.__player.clock.now() > 0.4, null, { timeout: 10000 });
  await expect(page.locator('.timing-alert')).toBeHidden();
  await page.locator('video').evaluate(v => { v.pause(); v.dispatchEvent(new Event('waiting')); });
  await expect(page.locator('.timing-alert')).toContainText('Timing invalid');
  expect(await page.evaluate(() => window.__player.clock.playing)).toBe(false);
  await page.getByText('Restart test').click();
  await expect(page.locator('.timing-alert')).toBeHidden();
  await expect(page.locator('.countdown')).toBeVisible();
  expect(await page.evaluate(() => window.__player.clock.now())).toBeLessThan(0);
});

test('video transport and cure overlays stay synchronized on review seeks', async ({ page }) => {
  await page.goto('./#/play/level-1?mode=review&t=94');
  await expect(page.locator('.caption')).toContainText('Drill hole 2', {timeout:10000});
  await page.getByText('2×',{exact:true}).click();
  await page.locator('[data-role="play"]').click();
  await page.waitForFunction(() => window.__player.clock.now() > 94.5);
  await page.locator('[data-role="play"]').click();
  const [speed,drift] = await page.evaluate(() => {
    const p = window.__player;
    return [p.renderer.video.playbackRate,Math.abs(p.renderer.video.currentTime - p.clock.now())];
  });
  expect(speed).toBe(2);
  expect(drift).toBeLessThan(0.05);
  await page.locator('.side li button').nth(15).click();
  await expect(page.locator('.cure-card')).toBeVisible();
  await page.getByRole('button',{name:'Test',exact:true}).click();
  await expect(page.locator('.caption')).toBeHidden();
  await expect(page.locator('.side')).toBeHidden();
});

test('paused views retain time and camera control', async ({ page }) => {
  test.setTimeout(180000);
  await page.addInitScript(() => localStorage.setItem('watts-trainer.prefs', JSON.stringify({quality:'low'})));
  await page.goto('./#/play/level-1?mode=review&t=94');
  await page.waitForFunction(() => window.__player?.renderer?.ready);
  for (const view of ['close','overview','interactive','cinematic']) {
    await page.getByLabel('View',{exact:true}).selectOption(view);
    await page.waitForFunction(() => window.__player.renderer?.ready && window.__player.renderer.t === 94);
    expect(await page.evaluate(() => window.__player.clock.now())).toBe(94);
    await expect(page.locator('.caption')).toContainText('Drill hole 2');
    if (view === 'interactive') {
      await expect(page.getByLabel('Follow a person')).toBeVisible();
      await page.getByRole('button',{name:'787 nose'}).click();
      await page.waitForFunction(() => window.__player.renderer.camera.position.x < -28);
      expect(await page.evaluate(() => window.__player.renderer.director.mode)).toBe('free');
      expect(await page.evaluate(() => window.__player.clock.now())).toBe(94);
      await page.getByRole('button',{name:'Auto',exact:true}).click();
      await page.waitForFunction(() => window.__player.renderer.camera.position.x > -20);
    }
    if (view === 'cinematic') await expect(page.locator('video')).toBeVisible();
  }
});

test('no WebGL is needed for film, clock, actor tags and minimap', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      if (type.startsWith('webgl')) throw Error('WebGL unavailable');
      return getContext.call(this, type, ...args);
    };
  });
  await page.goto('./#/play/level-1?mode=review&t=55');
  await expect(page.locator('video')).toBeVisible();
  await expect(page.locator('.caption')).toContainText('Tool', { timeout: 10000 });
  await expect(page.locator('.minimap')).toBeVisible();
  await expect(page.locator('.tag-chip').first()).toBeVisible();
  await page.getByLabel('Name tags').click();
  await expect(page.locator('.tag-chip').first()).toBeHidden();
  await page.getByLabel('Floor plan').click();
  await expect(page.locator('.minimap')).toBeHidden();
  await page.evaluate(() => { window.__player.seek(408.6); window.__player.play(); });
  await expect(page.locator('.endcard')).toBeVisible({timeout:10000});
  expect(await page.evaluate(() => window.__player.clock.now())).toBeGreaterThanOrEqual(409);
});

test('bad camera track falls back to interactive playback at the selected time', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('watts-trainer.prefs', JSON.stringify({quality:'low'})));
  await page.route('**/film/level-1.json', r => r.fulfill({ json: { tags: [], fps: 15, actors: [] } }));
  await page.goto('./#/play/level-1?mode=review&t=94');
  await page.waitForFunction(() => window.__player?.renderer?.director && window.__player.renderer.ready);
  await expect(page.getByLabel('View',{exact:true})).toHaveValue('interactive');
  await expect(page.locator('.caption')).toContainText('Drill hole 2');
  await expect(page.locator('.film-notice')).toContainText('Film unavailable');
});

test('answer-key watch opens exactly the selected element', async ({ page }) => {
  await page.goto('./#/key/level-1?reveal=1');
  await page.locator('tr[data-seq="8"] button').filter({hasText:'Watch'}).click();
  await expect(page.locator('.caption')).toContainText('Drill 6 holes', {timeout:10000});
  expect(await page.locator('video').evaluate(v => v.currentTime)).toBeCloseTo(86, 2);
});
