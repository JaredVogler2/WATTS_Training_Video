import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// These are video-only tests. CPU compositing avoids SwiftShader compiling
// a 3D graphics pipeline for each of hundreds of paused video frames.
test.use({ launchOptions: { executablePath: process.env.CHROMIUM, args: ['--disable-gpu'] } });

const original = JSON.parse(readFileSync(new URL('../fixtures/study-timing.json', import.meta.url)));

for (const [id, fixture] of Object.entries(original)) {
  test(`${id} shows every substep and follows camera cuts in both directions`, async ({ page }) => {
    test.setTimeout(360000);
    await page.goto('./#/play/' + id + '?mode=review');
    await page.waitForFunction(() => window.__player?.renderer?.ready ||
      window.__player?.renderer?.director, null, { timeout: 15000 });
    await expect(page.getByLabel('View', { exact: true })).toHaveValue('cinematic');
    const subs = fixture.elements.flatMap(e => e[5]);
    const errors = await page.evaluate(async steps => {
      const player = window.__player;
      const film = player.renderer, video = film.video;
      const { cuts, fps, tags, actors } = film.track;
      const failures = [];
      async function seek(t) {
        player.seek(t);
        if (video.seeking) await new Promise(resolve => video.addEventListener('seeked', resolve, { once: true }));
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!video.paused || video.readyState < 2 || Math.abs(video.currentTime - t) > 0.5 / fps ||
            Math.abs(film.t - t) > 0.5 / fps) failures.push({ t, time: video.currentTime, overlay: film.t });
      }
      for (const [label, start, end] of steps) {
        await seek(start + Math.min(0.01, (end - start) / 2));
        const caption = document.querySelector('.caption .w')?.textContent;
        if (!caption?.endsWith(' · ' + label)) failures.push({ start, label, caption });
      }
      // Scrub backwards across each cut. Sampling inside the frame avoids rounding
      // at the frame boundary, which is not exactly representable at 24 fps.
      for (const [cut] of cuts.slice(1).reverse()) {
        for (const frame of [cut, cut - 1]) {
          await seek((frame + 0.25) / fps);
          const scale = Math.min(film.w / video.videoWidth, film.h / video.videoHeight);
          const w = video.videoWidth * scale, h = video.videoHeight * scale;
          for (const [i, actor] of actors.entries()) {
            const point = {};
            film.anchor(actor, point);
            const x = (film.w - w) / 2 + tags[frame][2 * i] * w / 1000;
            const y = (film.h - h) / 2 + tags[frame][2 * i + 1] * h / 1000;
            if (!(Math.hypot(point.x - x, point.y - y) < 0.01)) failures.push({ actor, frame, x, y, point });
          }
        }
      }
      return failures;
    }, subs);
    expect(errors).toEqual([]);
  });
}
