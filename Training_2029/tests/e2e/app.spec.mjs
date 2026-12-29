import { test, expect } from '@playwright/test';

const errorsOf = (page) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  return errors;
};

test('library lists every scenario with actions', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Practice WATTS time studies on animated jobs' })).toBeVisible();
  await expect(page.locator('.scn-card')).toHaveCount(3);
  await expect(page.locator('[data-scenario="level-1"]')).toContainText('Solo Mechanic');
  await expect(page.locator('[data-scenario="level-2"]')).toContainText('Mechanic B · Assist');
  await expect(page.locator('[data-scenario="level-1"] a', { hasText: 'Start test' })).toHaveAttribute('href', '#/play/level-1?mode=test&autoplay=1');
  expect(errors).toEqual([]);
});

test('player renders the scene, counts down and plays in real time', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./#/play/level-1?mode=test&view=interactive');
  await page.waitForFunction(() => window.__player && window.__player.renderer && window.__player.renderer.ready);
  await expect(page.locator('.countdown')).toBeVisible();
  await expect(page.locator('.side')).toBeHidden(); // no answers in test mode
  // The canvas shows a real image (not a blank clear color).
  const shot = await page.locator('.stage > canvas').screenshot();
  expect(shot.length).toBeGreaterThan(20_000);
  const elapsed = await page.evaluate(async () => {
    const player = window.__player;
    player.seek(10);
    player.play();
    const start = player.clock.now();
    const wall = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { playback: player.clock.now() - start, wall: (performance.now() - wall) / 1000 };
  });
  expect(elapsed.playback).toBeGreaterThan(1.2);
  expect(elapsed.playback).toBeCloseTo(elapsed.wall, 1);
  await page.keyboard.press('Space');
  const paused = await page.evaluate(() => window.__player.clock.playing);
  expect(paused).toBe(false);
  expect(errors).toEqual([]);
});

test('review mode labels the current element and jumps from the list', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./#/play/level-1?mode=review&view=interactive');
  await page.waitForFunction(() => window.__player && window.__player.renderer && window.__player.renderer.ready);
  await page.evaluate(() => window.__player.seek(95));
  await page.waitForFunction(() => window.__player.renderer.lastFrame.t === 95);
  // A paused picture sharpens over a few frames and then stops submitting the same expensive frame.
  await page.waitForFunction(async () => {
    const { info } = window.__player.renderer.renderer, { frame } = info.render;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    return info.render.frame === frame;
  });
  await expect(page.locator('.caption')).toContainText('Drill 6 holes');
  await expect(page.locator('.caption')).toContainText('Fastener Installation › Drilling Hole');
  await page.locator('.side li').nth(15).locator('button').click();
  await page.waitForFunction(() => {
    const { renderer, tl } = window.__player;
    const { t0, t1 } = tl.elements[15];
    return renderer.lastFrame.t >= t0 && renderer.lastFrame.t < t1;
  });
  await expect(page.locator('.caption')).toContainText('sealant cure');
  await expect(page.locator('.cure-card')).toBeVisible();
  // Free camera takes over on drag; Auto hands control back.
  const box = await page.locator('.stage').boundingBox();
  const eye = () => page.evaluate(() => window.__player.renderer.camera.position.toArray());
  const before = await eye();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30);
  await page.mouse.up();
  await expect.poll(async () => Math.hypot(...(await eye()).map((x, i) => x - before[i]))).toBeGreaterThan(0.1); // the first drag already turns the view
  await expect(page.locator('.cam-note')).toBeVisible();
  await page.locator('.cam-note button').click();
  await expect(page.locator('.cam-note')).toBeHidden();
  expect(errors).toEqual([]);
});

test('people and tools follow review seeks and a graphics change keeps the camera', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./#/play/level-1?mode=review&view=interactive');
  await page.waitForFunction(() => window.__player?.renderer?.ready);
  const checks = await page.evaluate(() => {
    const { renderer: r } = window.__player;
    // The bones and the tool transforms that go to the graphics card, and the skin it works out from them.
    const sample = (t) => {
      r.setTime(t);
      r.render();
      return [[...r.stage.humans.red.matrices], [...r.work.data]].map((a) => JSON.stringify(a));
    };
    const before = sample(94), away = sample(1.9), after = sample(94);
    return { same: before.map((x, i) => x === after[i]), moved: before.map((x, i) => x !== away[i]), size: before.map((x) => x.length) };
  });
  expect(checks.size.every((n) => n > 1000)).toBe(true);
  expect(checks.same).toEqual([true, true]);
  expect(checks.moved).toEqual([true, true]);

  await page.evaluate(() => window.__player.seek(94));
  await page.waitForFunction(() => window.__player.renderer.lastFrame.t === 94);
  await page.getByLabel('Follow a person').selectOption('red');
  await page.getByLabel('Graphics quality').selectOption('low');
  await page.waitForFunction(() => {
    const r = window.__player.renderer;
    return r.qualityName === 'low' && r.ready && r.lastFrame.t === 94;
  });
  expect(await page.evaluate(() => window.__player.renderer.director.followId)).toBe('red');
  await expect(page.locator('.caption')).toContainText('Drill 6 holes');
  expect(errors).toEqual([]);
});

test('answer key is gated, then shows every element and the charts', async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto('./#/key/level-1');
  await expect(page.locator('.gate')).toBeVisible();
  await page.getByRole('button', { name: 'Show the answer key' }).click();
  await expect(page.locator('tr[data-seq]')).toHaveCount(25);
  await expect(page.locator('tr[data-seq="16"]')).toContainText('Sealant Cure Check');
  await expect(page.locator('.tile').first()).toContainText('6:49');
  expect(await page.locator('svg.chart').count()).toBeGreaterThanOrEqual(4);
  expect(errors).toEqual([]);
});

test('answer key has no upload box unless self-grading is turned on', async ({ page }) => {
  await page.goto('./#/key/level-2?reveal=1');
  await expect(page.locator('tr[data-seq]')).toHaveCount(19);
  await expect(page.locator('#grade')).toHaveCount(0);
});

test('grades an uploaded WATTS Excel export (optional self-grading)', async ({ page }) => {
  const errors = errorsOf(page);
  // Turn self-grading on for this browser, as the Configuration → Self-grading switch does.
  await page.addInitScript(() => localStorage.setItem('watts-trainer.config-draft', JSON.stringify({ config: { schema: 1, features: { selfGrading: true } } })));
  await page.goto('./#/key/level-2?reveal=1');
  await expect(page.locator('tr[data-seq]')).toHaveCount(19);
  // Build a WATTS-format workbook (TimeStudyElements sheet) from a simulated study in the page.
  const b64 = await page.evaluate(async () => {
    await new Promise((res) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.mini.min.js'; s.onload = res; document.head.append(s); });
    const { sampleStudy } = await import('./js/core/grade.js');
    const tl = window.__trainer.getTimeline('level-2');
    const study = sampleStudy(tl, 11);
    const t0 = Date.UTC(2026, 9, 19, 14, 0, 0);
    const iso = (s) => new Date(t0 + s * 1000).toISOString().replace('Z', '');
    const rows = [['ElementID', 'TimeStudyID', 'SOI', 'LineNumber', 'StudyDate', 'MBU', 'Position', 'Team', 'SequenceNum', 'TaskName', 'CategoryName', 'CategoryType',
      'Element1', 'Element2', 'Element3', 'RatingPct', 'NormalTimeMins', 'NumPeopleObserved', 'StartTimestamp', 'EndTimestamp', 'DurationSecs', 'CreatedAt'],
      ...study.map((e, i) => ['', 'TS-TRN-201-0001', 'TRN-201', 'Training', '2026-10-19', '', '', '', i + 1, e.task, e.category, e.lean, e.category, e.task, '', '', '', '', iso(e.t0), iso(e.t1), +e.dur.toFixed(3), ''])];
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet([['TimeStudyID'], ['TS-TRN-201-0001']]), 'TimeStudyRecords');
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(rows), 'TimeStudyElements');
    const arr = window.XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    let s = '';
    new Uint8Array(arr).forEach((c) => { s += String.fromCharCode(c); });
    return btoa(s);
  });
  await page.setInputFiles('#file-level-2', { name: 'TS-TRN-201-0001.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(b64, 'base64') });
  await expect(page.locator('#grade .ring')).toBeVisible();
  await expect(page.locator('#grade')).toContainText('sheet "TimeStudyElements"');
  const score = Number(await page.locator('#grade .ring text').textContent());
  expect(score).toBeGreaterThan(60);
  expect(score).toBeLessThanOrEqual(100);
  expect(await page.locator('#grade .st').count()).toBe(19);
  expect(errors).toEqual([]);
});

test('every scenario plays end to end on Low graphics at phone size', async ({ page }) => {
  test.setTimeout(600000);
  const errors = errorsOf(page);
  await page.setViewportSize({ width: 393, height: 852 });
  await page.addInitScript(() => localStorage.setItem('watts-trainer.prefs', JSON.stringify({ quality: 'low' })));
  for (const id of ['level-1', 'level-2', 'level-3']) {
    await page.goto(`./#/play/${id}?mode=review&view=interactive`);
    // A hash navigation can finish while the previous scenario is still mounted.
    await page.waitForFunction((id) => window.__player?.tl.id === id && window.__player.renderer?.ready, id);
    const [quality, loaded, expected] = await page.evaluate(() => {
      const { renderer, tl } = window.__player;
      const loaded = Object.values(renderer.crew).filter((person) => person.geo.attributes.position || person.geo.index).length;
      return [renderer.qualityName, loaded, Object.keys(tl.actors).length];
    });
    expect(quality).toBe('low');
    expect(loaded).toBe(expected);
    // Nonsequential seeks: the tool stays in the fist and every fastener shows its own state.
    const samples = {
      'level-1': [[229, 'sealgun'], [94, 'drill'], [130, 'wrench'], [76, 'drill']],
      'level-2': [[114, 'driver'], [93, 'driver']],
      'level-3': [[212, 'drill'], [198, 'cutter'], [224, 'wrench']],
    };
    const checks = await page.evaluate((poses) => {
      const { renderer: r, tl } = window.__player, red = r.stage.humans.red, failures = [];
      const shown = (key) => r.work.data[r.work.slots.findIndex((s) => s.key === key) * 16] === 1;
      const joint = (name) => red.pos[red.index.get(name)];
      for (const [t, tool] of poses) {
        r.setTime(t);
        const { grip } = red.hands.R, prop = r.stage.tools[tool];
        const handle = prop.localToWorld(prop.userData.handle.clone());
        if (!shown(tool) || !grip || grip.center.distanceTo(handle) > 1e-5 || joint('wrist.R').distanceTo(grip.end) > 1e-5) failures.push([t, tool]);
      }
      for (const t of [tl.duration, 0, ...poses.map(([time]) => time)]) {
        r.setTime(t);
        tl.work.holes.forEach(({ drill, seal }, i) => {
          if (shown('seal' + i) !== (!!seal && t >= seal[0])) failures.push([t, 'seal']);
          if (drill && shown('pilot' + i) !== (t < drill[0])) failures.push([t, 'pilot']);
        });
        r.work.tags.forEach((tag, k) => { if (shown('tag' + k) !== (t >= tag.t && t < tag.until)) failures.push([t, 'tag']); });
      }
      return failures;
    }, samples[id]);
    expect(checks).toEqual([]);
    const dur = await page.evaluate(() => window.__player.tl.duration);
    for (let t = -3; t < dur; t += 23) {
      await page.evaluate((x) => window.__player.seek(x), t);
      await page.waitForFunction((x) => window.__player.renderer.t === x, t);
    }
    await page.evaluate((x) => window.__player.seek(x), dur + 1);
    await expect(page.locator('.endcard')).toBeVisible();
  }
  expect(errors).toEqual([]);
});
