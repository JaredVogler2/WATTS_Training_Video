// Dev only. Run against the local server after moving a fixed station or changing the aircraft.
// Project the actual triangles onto the slab from a cosine-weighted hemisphere and a broad
// bank of windows. The moving cast and Level 2's extra furniture are deliberately excluded.
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
try {
  const page = await browser.newPage();
  await page.goto(process.argv[2] || 'http://localhost:5050/');
  const url = await page.evaluate(async () => {
    const { buildAircraft } = await import('./js/render/aircraft.js');
    const { buildWorkStand, buildKiosk, buildCrib, buildBench, buildQADesk } = await import('./js/render/fixtures.js');
    const { loadSceneAssets } = await import('./js/render/sceneAssets.js');
    const { Vector3 } = await import('./vendor/three.min.js');
    const { cabinet, cart } = await loadSceneAssets([], 'low');
    if (!cabinet || !cart) throw Error('Missing fixture model');
    const xyz = [], triangles = [], vertex = new Vector3();
    for (const group of [buildAircraft(), buildWorkStand(), buildKiosk(null).group, buildCrib(cabinet), buildBench(cart), buildQADesk()]) {
      group.updateMatrixWorld(true);
      group.traverse((mesh) => {
        if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material.transparent || mesh.material.alphaTest) return;
        const { index, attributes: { position } } = mesh.geometry;
        const base = xyz.length / 3;
        for (let i = 0; i < position.count; ++i) {
          vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
          xyz.push(vertex.x, vertex.y, vertex.z);
        }
        for (let i = 0; i < (index || position).count; ++i) triangles.push(base + (index ? index.getX(i) : i));
      });
    }

    // The UV bounds match the slab projection in lighting.js. Rasterize silhouettes as
    // horizontal spans. No depth buffer is needed since every caster is above the slab.
    const w = 1536, h = 1024, samples = 256;
    const mask = new Uint8Array(w * h), sum = new Float32Array(w * h);
    const x = new Float32Array(xyz.length / 3), y = new Float32Array(x.length);
    function project(dx, dz, weight) {
      mask.fill(0);
      for (let i = 0; i < x.length; i++) {
        x[i] = (xyz[3*i] + 38 - xyz[3*i + 1] * dx) * 32;
        y[i] = (xyz[3*i + 2] + 10 - xyz[3*i + 1] * dz) * 32;
      }
      for (let i = 0; i < triangles.length; i += 3) {
        let a = triangles[i], b = triangles[i+1], c = triangles[i+2];
        if (y[a] > y[b]) { const t = a; a = b; b = t; }
        if (y[b] > y[c]) { const t = b; b = c; c = t; }
        if (y[a] > y[b]) { const t = a; a = b; b = t; }
        const end = Math.min(h, Math.round(y[c]));
        for (let row = Math.max(0, Math.round(y[a])); row < end; row++) {
          const v = row + 0.5;
          const p = v < y[b] ? a : b, q = v < y[b] ? b : c;
          const u = x[a] + (x[c] - x[a]) * (v - y[a]) / (y[c] - y[a]);
          const s = x[p] + (x[q] - x[p]) * (v - y[p]) / (y[q] - y[p]);
          const lo = Math.max(0, Math.round(Math.min(u, s)));
          const hi = Math.min(w, Math.round(Math.max(u, s)));
          if (hi > lo) mask.fill(1, row*w + lo, row*w + hi);
        }
      }
      for (let i = 0; i < sum.length; i++) sum[i] += mask[i] * weight;
    }
    for (let i = 0; i < samples; i++) {
      const r = Math.sqrt((i + 0.5) / samples), angle = i * 2.39996323;
      const u = r * Math.cos(angle), v = r * Math.sin(angle);
      const slope = 1 / Math.sqrt(1 - r*r);
      project(u * slope, v * slope, 0.66);
      project(-0.62 + u * 0.24, 1.05 + v * 0.3, 0.34);
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < sum.length; i++) {
      const edge = Math.min(i % w, w - i % w, i / w, h - i / w);
      const value = 255 * (1 - Math.min(1, edge / 96) * sum[i] / samples);
      img.data.set([value, value, value, 255], i * 4);
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL('image/webp', 0.94);
  });
  await writeFile('static/assets/hangar/slab-visibility.webp', Buffer.from(url.split(',')[1], 'base64'));
} finally {
  await browser.close();
}
