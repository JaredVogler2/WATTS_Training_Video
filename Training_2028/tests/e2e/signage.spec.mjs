import { test, expect } from '@playwright/test';

test('every hanging sign has clear margins in the sheet the live view loads', async ({ page }) => {
  await page.goto('./');
  const signs = await page.evaluate(async () => {
    // Where each sign sits on the sheet, in 2048 pixel units: x, y, width, height.
    const sheet = {
      'JOB KIOSK': [0, 0, 800, 210], 'TOOL CRIB': [806, 0, 1000, 224], QUALITY: [0, 230, 880, 212],
      'STAND 14': [172, 450, 468, 196], 'FORWARD JOIN': [1056, 230, 470, 198],
    };
    const img = new Image();
    img.src = 'assets/live/tex/signs.webp';
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2048;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 2048, 2048);
    return Object.entries(sheet).map(([name, [x, y, w, h]]) => {
      const { data } = ctx.getImageData(x, y, w, h);
      let left = w, right = 0, top = h, bottom = 0;
      for (let j = 12; j < h - 6; j++) for (let i = 6; i < w - 6; i++) {
        const k = (j * w + i) * 4;
        // White lettering on a dark board.
        if (Math.min(data[k], data[k + 1], data[k + 2]) < 215) continue;
        left = Math.min(left, i); right = Math.max(right, i); top = Math.min(top, j); bottom = Math.max(bottom, j);
      }
      return { name, margin: Math.min(left, top, w - right, h - bottom), coverage: (right - left) / w };
    });
  });
  for (const sign of signs) {
    expect(sign.margin, sign.name).toBeGreaterThan(12);
    expect(sign.coverage, sign.name).toBeGreaterThan(0.53);
  }
});

test('the signature is whole, faces away from the work and is only in the live view', async ({ page }) => {
  await page.goto('./#/play/level-1?mode=review&view=interactive');
  await page.waitForFunction(() => window.__player?.renderer?.ready);
  const result = await page.evaluate(async () => {
    const { signature } = window.__player.renderer, { image } = signature.material.uniforms.tBase.value;
    const { width, height } = image, { data } = image.getContext('2d').getImageData(0, 0, width, height);
    let left = width, right = 0, top = height, bottom = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] < 40) continue;
      const x = ((i - 3) / 4) % width, y = Math.floor((i - 3) / 4 / width);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const { position, aOct } = signature.geometry.attributes;
    return { name: signature.name, x: position.getX(0), normal: aOct.getX(0),
      margin: Math.min(left, top, width - right - 1, height - bottom - 1), coverage: (right - left) / width };
  });
  expect(result.name).toBe('Jared Vogler wuz here 12/7/2026');
  expect(result.margin).toBeGreaterThan(4);
  expect(result.coverage).toBeGreaterThan(0.53);
  expect(result.normal).toBeCloseTo(-1, 3);
  expect(result.x).toBeLessThan(-27.97);
});
