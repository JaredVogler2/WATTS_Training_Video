import { test, expect } from '@playwright/test';

test('the complete sign and graffiti textures have clear margins', async ({ page }) => {
  await page.goto('./');
  const signs = await page.evaluate(async () => {
    const { buildFactory } = await import('./js/render/factory.js');
    const { buildKiosk, buildCrib, buildWorkStand, buildQADesk } = await import('./js/render/fixtures.js');
    const result = [];
    const groups = [buildFactory('low', {}), buildKiosk(null).group, buildCrib(), buildWorkStand(), buildQADesk()];
    for (const group of groups) group.traverse(o => {
      const map = o.material?.map;
      if (!map?.isCanvasTexture || !map.name) return;
      const { width, height } = map.image;
      const data = map.image.getContext('2d').getImageData(0, 0, width, height).data;
      const pixels = new Uint32Array(data.buffer);
      let left = width, right = 0, top = height, bottom = 0;
      for (let i = 0; i < pixels.length; i++) {
        if (pixels[i] === pixels[0]) continue;
        const x = i % width, y = Math.floor(i / width);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      result.push({ name: map.name, margin: Math.min(left, top, width - right - 1, height - bottom - 1),
        coverage: (right - left) / width });
    });
    return result;
  });
  expect(signs.map(s => s.name).sort()).toEqual([
    'TIME STUDY TRAINING CELL / Work Analysis · Tracking · Time Standards',
    'SAFETY GLASSES REQUIRED / Hearing protection near drilling',
    'TOOL CRIB', 'JOB KIOSK', 'WORK AREA', 'STAND 14', 'QUALITY',
    'Jared Vogler wuz here 12/7/2026',
  ].sort());
  for (const sign of signs) {
    expect(sign.margin, sign.name).toBeGreaterThan(4);
    expect(sign.coverage, sign.name).toBeGreaterThan(0.53);
  }
});

test('the signature faces away from the work and is absent from the film export', async ({ page }) => {
  await page.goto('./');
  const result = await page.evaluate(async () => {
    const { buildCrib } = await import('./js/render/fixtures.js');
    const { Vector3 } = await import('./vendor/three.min.js');
    const { mergeStatic } = await import('./js/render/renderer.js');
    const signature = offline => mergeStatic(buildCrib(null, { offline })).children
      .find(o => o.material.map?.name.includes('wuz here'));
    const decal = signature(false);
    return {
      film: !!signature(true),
      normal: new Vector3(0, 0, 1).applyQuaternion(decal.quaternion).x,
      x: decal.position.x,
    };
  });
  expect(result.film).toBe(false);
  expect(result.normal).toBeCloseTo(-1);
  expect(result.x).toBeLessThan(-27.97);
});
