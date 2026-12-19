/**
 * Shared materials and procedural canvas textures. Every surface in the scene is generated here at
 * runtime — no image files are downloaded (works on locked-down networks and offline).
 */
import * as THREE from '../../vendor/three.min.js';

const cache = new Map();

export function std(color, opts = {}) {
  const key = `std:${color}:${JSON.stringify(opts)}`;
  if (!cache.has(key)) cache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.0, ...opts }));
  return cache.get(key);
}

export const MAT = {
  white: () => std('#f2f3f5', { roughness: 0.35 }),
  steelYellow: () => std('#f2b705', { roughness: 0.45, metalness: 0.15 }),
  steelGray: () => std('#7d8590', { roughness: 0.5, metalness: 0.4 }),
  darkSteel: () => std('#3b4048', { roughness: 0.55, metalness: 0.35 }),
  aluminum: () => std('#c7ccd2', { roughness: 0.3, metalness: 0.75 }),
  chrome: () => std('#dfe3e8', { roughness: 0.15, metalness: 0.95 }),
  rubber: () => std('#1d1f23', { roughness: 0.85 }),
  plasticBlue: () => std('#1f6fd1', { roughness: 0.5 }),
  plasticGray: () => std('#5a6068', { roughness: 0.6 }),
  primer: () => std('#a9bf7d', { roughness: 0.55 }),
  wood: () => std('#a77c4f', { roughness: 0.8 }),
  screenOff: () => std('#0c1118', { roughness: 0.25, metalness: 0.2 }),
  glassDark: () => std('#1b2633', { roughness: 0.1, metalness: 0.6 }),
};

// ── Canvas textures ───────────────────────────────────────────────────────────

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tex(c, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Troweled concrete with aggregate, directional scuffs and broad saw-cut slab joints. */
export function floorTexture() {
  if (cache.has('concrete')) return cache.get('concrete');
  const size = 1024;
  const [c, g] = canvas(size, size);
  const r = rng(7);
  const image = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const u = x * Math.PI * 2 / size;
    const v = y * Math.PI * 2 / size;
    const mottle = 4 * Math.sin(u * 3 + Math.cos(v * 5)) + 2 * Math.cos(u * 11 - v * 9);
    const grain = (r() + r() - 1) * 14;
    const shade = 142 + mottle + grain;
    image.data[i] = shade + 2;
    image.data[i + 1] = shade + 1;
    image.data[i + 2] = shade - 2;
    image.data[i + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  for (let i = 0; i < 420; i++) {
    const x = r() * size, y = r() * size, radius = 3 + 45 * r();
    const gradient = g.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, r() > 0.4 ? 'rgba(60,55,46,0.13)' : 'rgba(208,205,193,0.11)');
    gradient.addColorStop(1, 'transparent');
    g.fillStyle = gradient;
    g.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  for (let i = 0; i < 160; i++) {
    const x = r() * size, y = r() * size;
    g.lineWidth = 0.5 + 2.5 * r();
    g.strokeStyle = r() > 0.3 ? 'rgba(58,57,53,0.10)' : 'rgba(205,200,187,0.16)';
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 22 * r(), y + 35 * r(), x + 38 * r(), y + 58 * r());
    g.stroke();
  }
  for (const edge of [0, size / 2, size]) {
    g.fillStyle = 'rgba(56,53,48,0.38)';
    g.fillRect(edge - 1, 0, 3, size);
    g.fillRect(0, edge - 1, size, 3);
    g.fillStyle = 'rgba(207,204,195,0.30)';
    g.fillRect(edge + 2, 0, 1, size);
    g.fillRect(0, edge + 2, size, 1);
  }
  const texture = tex(c, { repeat: [10, 7] });
  cache.set('concrete', texture);
  return texture;
}

/** Yellow/black hazard tape. */
export function hazardTexture() {
  const [c, g] = canvas(256, 32);
  g.fillStyle = '#f5c400';
  g.fillRect(0, 0, 256, 32);
  g.fillStyle = '#1a1a1a';
  for (let x = -32; x < 256 + 32; x += 32) {
    g.beginPath();
    g.moveTo(x, 32); g.lineTo(x + 16, 32); g.lineTo(x + 32, 0); g.lineTo(x + 16, 0);
    g.closePath(); g.fill();
  }
  return tex(c, { repeat: [1, 1] });
}

/** Fuselage skin: soft white paint with panel seams and a row of windows (u along x, v around). */
export function fuselageTexture() {
  const [c, g] = canvas(2048, 1024);
  g.fillStyle = '#eef0f2';
  g.fillRect(0, 0, 2048, 1024);
  // belly fade
  const grd = g.createLinearGradient(0, 0, 0, 1024);
  grd.addColorStop(0, 'rgba(160,170,180,0.28)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0)');
  grd.addColorStop(0.7, 'rgba(255,255,255,0)');
  grd.addColorStop(1, 'rgba(160,170,180,0.28)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 2048, 1024);
  g.strokeStyle = 'rgba(110,120,130,0.35)';
  g.lineWidth = 2;
  for (let x = 0; x <= 2048; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1024); g.stroke(); }
  for (const y of [180, 330, 512, 694, 844]) { g.beginPath(); g.moveTo(0, y); g.lineTo(2048, y); g.stroke(); }
  // rivet rows
  g.fillStyle = 'rgba(120,125,135,0.35)';
  for (let x = 0; x < 2048; x += 128) for (let y = 0; y < 1024; y += 9) g.fillRect(x + 3, y, 2, 2);
  return tex(c, { repeat: [1, 1] });
}

// Worn powder coat. UVs follow each round tube so chips wrap with the rail.
export function railPaint() {
  const [c, g] = canvas(256, 512);
  const random = rng(729);
  g.fillStyle = '#dc9c19';
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 4300; i++) {
    const u = random(), v = random(), edge = Math.min(v, 1 - v);
    const chip = i % 23 === 0 || (edge < 0.042 && random() > 0.55);
    g.fillStyle = chip ? '#655e4c' : i % 2 ? '#f9d67142' : '#42251326';
    g.fillRect(u * 256, v * 512, 1 + random() * 4, 0.3 + random() * 1.6);
  }
  const map = tex(c);
  return new THREE.MeshStandardMaterial({ map, roughness: 0.41, metalness: 0.26 });
}

export function shelfBacking() {
  const [c, g] = canvas(128, 256);
  const fade = g.createLinearGradient(0, 0, 0, 256);
  for (const [stop, value] of [[0, '#212731'], [0.36, '#687680'], [0.8, '#8d999f'], [1, '#475261']]) fade.addColorStop(stop, value);
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 256);
  for (let x = 12; x < 128; x += 26) {
    g.fillStyle = '#191c241c';
    g.fillRect(x, 0, 3, 256);
    g.fillStyle = '#fafffe20';
    g.fillRect(x + 3, 0, 2, 256);
  }
  return tex(c, { repeat: [5, 1] });
}

export function shadowBoardTexture() {
  const [c, g] = canvas(768, 832);
  g.scale(1.5, 832 / 512);
  const bg = g.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#c1c6c1');
  bg.addColorStop(0.44, '#e6e6df');
  bg.addColorStop(1, '#a5a99f');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#53575599';
  for (let x = 12; x < 512; x += 16) for (let y = 12; y < 512; y += 16) {
    g.beginPath(); g.arc(x, y, 1.7, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#20344a';
  g.fillRect(0, 0, 512, 64);
  g.fillStyle = '#e3aa33';
  g.fillRect(0, 64, 512, 6);
  g.fillStyle = '#ffffff';
  g.font = 'bold 28px Arial';
  g.fillText('TOOL CONTROL', 22, 43);
  g.font = 'bold 22px monospace';
  g.fillText('BAY 14', 396, 41);
  g.fillStyle = '#32414a';
  const outline = (x, y, w, h, r = 6) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  // Match the hooks at z=8.80 and z=8.55 on a board facing +X.
  outline(174, 163, 97, 27);
  outline(241, 173, 30, 82);
  outline(346, 260, 76, 113);
  g.fillStyle = '#19232a';
  g.font = 'bold 19px Arial';
  g.fillText('HI-LOK', 187, 143);
  g.fillText('#30 BITS', 342, 405);
  g.fillStyle = '#faf9ed';
  outline(34, 298, 212, 154, 2);
  g.fillStyle = '#344151';
  g.font = 'bold 17px Arial';
  g.fillText('TOOL CHECKOUT', 48, 322);
  for (let i = 0; i < 6; i++) g.fillRect(48, 337 + i * 19, 181, 1);
  for (const x of [115, 176]) g.fillRect(x, 337, 1, 95);
  g.fillRect(109, 288, 62, 18);
  return tex(c);
}

/** Simple signage texture (text on a colored plate). */
export function signTexture(lines, { bg = '#0033A0', fg = '#ffffff', w = 512, h = 160, font = 'bold 54px' } = {}) {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const list = Array.isArray(lines) ? lines : [lines];
  list.forEach((ln, i) => {
    g.font = `${i === 0 ? font : '30px'} Segoe UI, Arial, sans-serif`;
    g.fillText(ln, w / 2, h / 2 + (i - (list.length - 1) / 2) * (i === 0 ? 58 : 40));
  });
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Corrugated wall cladding. */
export function wallTexture() {
  if (cache.has('painted-cladding')) return cache.get('painted-cladding');
  const [c, g] = canvas(256, 512);
  const r = rng(29);
  for (let x = 0; x < c.width; x++) {
    const rib = (x % 32) / 32;
    const shade = 183 + (rib < 0.12 ? -23 : rib < 0.28 ? 18 : 0) + r() * 3;
    g.fillStyle = `rgb(${shade + 4},${shade + 5},${shade + 6})`;
    g.fillRect(x, 0, 1, c.height);
  }
  const weathering = g.createLinearGradient(0, 0, 0, c.height);
  weathering.addColorStop(0, 'rgba(238,236,227,0.06)');
  weathering.addColorStop(0.65, 'transparent');
  weathering.addColorStop(1, 'rgba(47,40,29,0.20)');
  g.fillStyle = weathering;
  g.fillRect(0, 0, c.width, c.height);
  const texture = tex(c, { repeat: [22, 1] });
  cache.set('painted-cladding', texture);
  return texture;
}

/** Text label texture for tags/badges (returns texture + aspect). */
export function labelTexture(text, { bg = '#1A7A4A', fg = '#fff', w = 512, h = 128, font = 'bold 64px' } = {}) {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg;
  g.beginPath(); g.roundRect(0, 0, w, h, 18); g.fill();
  g.fillStyle = fg;
  g.font = `${font} Segoe UI, Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** QA hi-vis vest: lime with reflective bands and "QA" front and back (lathe u wraps around). */
export function vestTexture() {
  const [c, g] = canvas(512, 256);
  g.fillStyle = '#cfe83a';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#d9dde0';
  g.fillRect(0, 70, 512, 18);
  g.fillRect(0, 196, 512, 18);
  g.fillStyle = '#1d2a10';
  g.font = 'bold 70px Segoe UI, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // u = 0 is the front of the lathe, u = 0.5 the back.
  for (const x of [0, 256, 512]) g.fillText('QA', x, 140);
  const t = tex(c, { repeat: [1, 1] });
  return t;
}

/** Soft round blob for contact shadows. */
export function blobTexture() {
  const [c, g] = canvas(128, 128);
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(0.6, 'rgba(0,0,0,0.22)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export { THREE };
