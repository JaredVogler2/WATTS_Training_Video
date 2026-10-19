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
  steelGrey: () => std('#7d8590', { roughness: 0.5, metalness: 0.4 }),
  darkSteel: () => std('#3b4048', { roughness: 0.55, metalness: 0.35 }),
  aluminium: () => std('#c7ccd2', { roughness: 0.3, metalness: 0.75 }),
  chrome: () => std('#dfe3e8', { roughness: 0.15, metalness: 0.95 }),
  rubber: () => std('#1d1f23', { roughness: 0.85 }),
  plasticBlue: () => std('#1f6fd1', { roughness: 0.5 }),
  plasticGrey: () => std('#5a6068', { roughness: 0.6 }),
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

/** Polished epoxy factory floor: 2 m tiles with saw-cut joints, subtle mottling and scuffs. */
export function floorTexture() {
  const [c, g] = canvas(1024, 1024);
  const r = rng(7);
  g.fillStyle = '#9aa3a8';
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 2600; i++) {
    const x = r() * 1024, y = r() * 1024, rad = 4 + r() * 40;
    const a = 0.015 + r() * 0.035;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    const shade = r() < 0.5 ? '255,255,255' : '40,50,55';
    grd.addColorStop(0, `rgba(${shade},${a})`);
    grd.addColorStop(1, `rgba(${shade},0)`);
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // scuffs
  g.strokeStyle = 'rgba(40,40,40,0.06)';
  for (let i = 0; i < 120; i++) {
    g.lineWidth = 1 + r() * 3;
    g.beginPath();
    const x = r() * 1024, y = r() * 1024;
    g.moveTo(x, y);
    g.quadraticCurveTo(x + (r() - 0.5) * 80, y + (r() - 0.5) * 80, x + (r() - 0.5) * 160, y + (r() - 0.5) * 160);
    g.stroke();
  }
  // tile joints (4 × 4 tiles per texture)
  g.strokeStyle = 'rgba(60,66,70,0.55)';
  g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    g.beginPath(); g.moveTo(i * 256, 0); g.lineTo(i * 256, 1024); g.stroke();
    g.beginPath(); g.moveTo(0, i * 256); g.lineTo(1024, i * 256); g.stroke();
  }
  return tex(c, { repeat: [25, 20] });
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

/** Pegboard shadow board with tool outlines. `missing` outlines are drawn red-highlighted. */
export function shadowBoardTexture() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = '#d9dde2';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = 'rgba(70,80,90,0.35)';
  for (let x = 12; x < 512; x += 24) for (let y = 12; y < 512; y += 24) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#20252b';
  g.font = 'bold 28px Segoe UI, Arial, sans-serif';
  g.fillText('TOOL CRIB — SHADOW BOARD', 24, 44);
  g.strokeStyle = '#2b3138';
  g.lineWidth = 6;
  g.fillStyle = 'rgba(40,46,54,0.18)';
  const outline = (x, y, w, h, r = 10) => { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); g.stroke(); };
  outline(60, 120, 110, 50); // bits
  outline(250, 90, 40, 170); // wrench
  outline(340, 100, 120, 40);
  outline(60, 300, 160, 60);
  outline(300, 300, 60, 150);
  outline(400, 320, 70, 110);
  g.fillStyle = '#20252b';
  g.font = '20px Segoe UI, Arial, sans-serif';
  g.fillText('#30 BITS', 70, 200);
  g.fillText('HI-LOK', 228, 285);
  return tex(c, { repeat: [1, 1] });
}

/** Simple signage texture (text on a coloured plate). */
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
  const [c, g] = canvas(256, 256);
  for (let x = 0; x < 256; x++) {
    const v = 0.5 + 0.5 * Math.sin((x / 256) * Math.PI * 16);
    const l = 196 + v * 26;
    g.fillStyle = `rgb(${l - 8},${l - 2},${l + 6})`;
    g.fillRect(x, 0, 1, 256);
  }
  return tex(c, { repeat: [60, 4] });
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
