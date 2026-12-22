/** What the job kiosk, the QA desk and the inspector's tablet show, drawn into canvases and redrawn only on change. */
import * as THREE from '../../vendor/three.min.js';

const FONT = 'Inter, "Segoe UI", Roboto, Arial, sans-serif';
const INK = '#17212e', MUTE = '#5d6b7c', LINE = '#d5dce5', BLUE = '#1c4e8c', GREEN = '#1f7a4d', AMBER = '#c77712', RED = '#b3352b', PAPER = '#f4f6f9';

/** Drawing helpers in a fixed 640-unit wide space, whatever the pixel size. */
function pen(g) {
  const text = (s, x, y, size = 13, color = INK, weight = 400, align = 'left') => {
    g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); g.textAlign = 'left';
  };
  const fit = (s, x, y, size, color, weight, max) => {
    g.font = `${weight} ${size}px ${FONT}`;
    while (size > 7 && g.measureText(s).width > max) { size -= 0.5; g.font = `${weight} ${size}px ${FONT}`; }
    g.fillStyle = color; g.fillText(s, x, y);
  };
  const box = (x, y, w, h, fill, r = 5, stroke = null) => {
    g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill();
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
  };
  const chip = (s, x, y, color, solid = false) => {
    g.font = `600 9.5px ${FONT}`; const w = g.measureText(s).width + 14;
    box(x, y - 10.5, w, 15, solid ? color : `${color}1f`, 7.5); text(s, x + 7, y, 9.5, solid ? '#fff' : color, 600); return w;
  };
  const tick = (x, y, r, color) => {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = r * 0.24; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(x - r * 0.42, y + r * 0.04); g.lineTo(x - r * 0.1, y + r * 0.36); g.lineTo(x + r * 0.46, y - r * 0.32); g.stroke();
  };
  return { text, fit, box, chip, tick };
}

function frame(g, p, app, right, w = 640, h = 400) {
  p.box(0, 0, w, h, PAPER, 0);
  p.box(0, 0, w, 34, '#12283f', 0);
  p.box(12, 9, 16, 16, '#4f8fd6', 3); p.box(16, 13, 8, 8, '#12283f', 1.5);
  p.text(app, 36, 22.5, 13, '#fff', 600); p.text(right, w - 14, 22, 10.5, '#a9bdd3', 500, 'right');
}

const NAV = ['Jobs', 'Steps', 'Tools', 'Quality', 'History'];
const STEPS = [
  ['10', 'Collect kitted tools and hardware', 'Tool crib C3'], ['20', 'Set up at Stand 14', 'Verify calibration dates'],
  ['30', 'Complete work to drawing', 'See detail sheet'], ['40', 'Quality inspection', 'Request from this kiosk'],
  ['50', 'Final buy-off', 'Return all tools first'],
];

export function drawKiosk(g, info, { state, label, progress = 0 }) {
  const p = pen(g); const { soi, title, mechanic, bemsid } = info;
  const away = state === 'login' || state === 'logged-off' || state === 'badge-ok';
  frame(g, p, 'Shop Floor Execution', away ? 'Stand 14' : `${mechanic} · ${bemsid}`);
  if (away) {
    p.box(170, 78, 300, 256, '#fff', 9, LINE);
    if (state === 'badge-ok') {
      p.tick(320, 148, 30, GREEN); p.text('Badge accepted', 320, 214, 21, INK, 600, 'center'); p.text(`Welcome, ${mechanic}`, 320, 240, 13, MUTE, 500, 'center'); p.text('Loading your jobs…', 320, 292, 11.5, MUTE, 400, 'center');
    } else {
      g.strokeStyle = BLUE; g.lineWidth = 3; g.beginPath(); g.roundRect(278, 112, 84, 54, 7); g.stroke(); p.box(288, 123, 20, 25, BLUE, 3); [0, 1, 2].forEach((i) => p.box(316, 126 + i * 9, 36 - i * 7, 3.4, '#9db4cf', 1.7));
      p.text(state === 'login' ? 'Scan badge to sign on' : 'Signed off', 320, 210, 21, INK, 600, 'center');
      p.text(state === 'login' ? 'Hold your badge against the reader' : `${soi} is closed. See you on the next job.`, 320, 236, 12, MUTE, 400, 'center');
      p.text(state === 'login' ? 'Work order kiosk 14' : 'Scan badge to sign on', 320, 306, 11, BLUE, 600, 'center');
    }
    return;
  }
  p.box(0, 34, 92, 366, '#fff', 0); p.box(91.5, 34, 1, 366, LINE, 0);
  const on = state === 'job-list' ? 0 : state.startsWith('qa') ? 3 : 1;
  NAV.forEach((n, i) => { if (i === on) { p.box(0, 48 + i * 32, 92, 28, '#e8f0f9', 0); p.box(0, 48 + i * 32, 3, 28, BLUE, 0); } p.text(n, 18, 66.5 + i * 32, 11.5, i === on ? BLUE : MUTE, i === on ? 600 : 500); });
  if (state === 'job-list') {
    p.text('My jobs', 110, 64, 18, INK, 600); p.text('3 assigned · Stand 9, 12, 14', 626, 63, 10.5, MUTE, 400, 'right');
    [[soi, title, 'Stand 14', 'READY', GREEN], ['TRN-090', 'Bracket installation', 'Stand 12', 'PLANNED', MUTE], ['TRN-077', 'Wire bundle clamp', 'Stand 9', 'PLANNED', MUTE]].forEach(([id, t, at, st, c], i) => {
      const y = 80 + i * 66; p.box(108, y, 518, 56, i ? '#fff' : '#edf4fc', 6, i ? LINE : '#7ea9d8'); p.text(id, 124, y + 23, 13, i ? INK : BLUE, 700); p.fit(t, 124, y + 42, 12, MUTE, 500, 330); p.text(at, 500, y + 33, 11.5, INK, 500, 'right'); p.chip(st, 536, y + 33, c);
    });
    p.text('Tap a job to open it', 110, 300, 10.5, MUTE); return;
  }
  p.text(soi, 110, 60, 11, BLUE, 700); p.fit(title, 110, 80, 17, INK, 600, 400); p.chip(state === 'buyoff-done' ? 'COMPLETE' : 'IN WORK', 548, 62, state === 'buyoff-done' ? GREEN : AMBER);
  const card = (fill = '#fff', edge = LINE) => p.box(108, 94, 518, 290, fill, 7, edge);
  if (state === 'job-open') {
    card(); STEPS.forEach(([n, t, s], i) => { const y = 118 + i * 54; if (i) p.box(122, y - 19, 490, 1, '#e8ecf1', 0); p.box(122, y - 6, 28, 28, i === 0 ? BLUE : '#eef2f6', 14); p.text(n, 136, y + 12, 11, i === 0 ? '#fff' : MUTE, 700, 'center'); p.text(t, 164, y + 6, 12.5, INK, 600); p.text(s, 164, y + 21, 10.5, MUTE); p.chip(i === 0 ? 'START' : 'OPEN', 562, y + 12, i === 0 ? BLUE : MUTE, i === 0); });
  } else if (state === 'qa-form') {
    card(); p.text('Request inspection', 126, 124, 15, INK, 600); [['Inspection', label || 'Inspection'], ['Location', 'Stand 14, left side'], ['Requested by', mechanic]].forEach(([k, v], i) => { const y = 142 + i * 50; p.text(k, 126, y + 8, 10, MUTE, 500); p.box(126, y + 13, 482, 25, '#fafbfc', 4, LINE); p.text(v, 136, y + 30, 12, INK, 500); });
    p.box(126, 318, 482, 6, '#e4e9ef', 3); p.box(126, 318, 482 * Math.max(0.06, progress), 6, BLUE, 3); p.text('Sending to Quality…', 126, 344, 11, MUTE);
  } else if (state === 'qa-sent') {
    card('#f1f9f4', '#a9d3bb'); p.tick(367, 164, 28, GREEN); p.text('Quality notified', 367, 226, 20, INK, 600, 'center'); p.text(label || 'Inspection requested', 367, 250, 12.5, GREEN, 600, 'center'); p.text('Return to the job. The inspector will meet you there.', 367, 292, 11.5, MUTE, 400, 'center');
  } else if (state === 'buyoff-form') {
    card(); p.text('Final buy-off', 126, 124, 15, INK, 600); ['All steps complete to drawing', 'Quality final inspection accepted', 'Tools and hardware returned'].forEach((t, i) => { const y = 158 + i * 38; p.tick(138, y - 4, 9, GREEN); p.text(t, 158, y, 12.5, INK, 500); }); p.box(126, 306, 150, 32, BLUE, 5); p.text('Buy off job', 201, 326.5, 12.5, '#fff', 600, 'center');
  } else if (state === 'buyoff-done') {
    card('#f1f9f4', '#a9d3bb'); p.tick(367, 172, 28, GREEN); p.text('Job bought off', 367, 234, 20, INK, 600, 'center'); p.text('Signing you off…', 367, 262, 12, MUTE, 400, 'center');
  } else p.text(state, 126, 130, 16, INK, 600);
}

export function drawDesk(g, { state, label, blink }) {
  const p = pen(g), req = state === 'request'; frame(g, p, 'Quality Inspection Queue', 'Final assembly', 640, 380);
  p.text(req ? '1 open request' : 'No open requests', 20, 64, 17, INK, 600); p.text('Today', 620, 63, 10.5, MUTE, 500, 'right');
  const row = (y, at, t, st, c) => { p.box(18, y, 604, 46, '#fff', 6, LINE); p.text(at, 34, y + 28, 12.5, INK, 600); p.text(t, 150, y + 28, 12, MUTE, 500); p.chip(st, 540, y + 27.5, c); };
  if (req) { p.box(18, 80, 604, 74, blink ? '#fdeeea' : '#fff7ec', 7, blink ? '#e0897e' : '#e6b777'); p.box(18, 80, 5, 74, blink ? RED : AMBER, 2); p.text('Stand 14', 36, 109, 16, INK, 700); p.fit(label || 'Inspection', 36, 133, 13, MUTE, 500, 420); p.chip('NEW', 548, 121, blink ? RED : AMBER, true); }
  const y = req ? 170 : 84; row(y, 'Stand 9', 'Clamp installation, in-process', 'ACCEPTED', GREEN); row(y + 54, 'Stand 12', 'Bracket installation, final', 'ACCEPTED', GREEN); row(y + 108, 'Stand 7', 'Seal inspection', 'ACCEPTED', GREEN);
}

export function drawTablet(g) {
  const p = pen(g); frame(g, p, 'Inspection record', 'Stand 14', 420, 600); p.text('Checklist', 18, 66, 17, INK, 600);
  ['Fastener type and grip', 'Head flushness', 'Edge distance', 'Hole condition', 'Seal coverage', 'Surface finish'].forEach((t, i) => { p.box(16, 82 + i * 62, 388, 52, '#fff', 6, LINE); p.text(t, 32, 113 + i * 62, 14, INK, 500); if (i < 4) p.tick(378, 108 + i * 62, 12, GREEN); else { g.strokeStyle = '#b6c1ce'; g.lineWidth = 2; g.beginPath(); g.arc(378, 108 + i * 62, 11, 0, 7); g.stroke(); } });
  p.box(16, 470, 388, 1, LINE, 0); p.text('Inspector note', 18, 494, 11, MUTE, 500); p.box(16, 504, 388, 74, '#fafbfc', 5, LINE);
}

/** A canvas that redraws only when what it shows has changed. */
class Screen {
  constructor(w, h, scale, draw) {
    this.canvas = document.createElement('canvas'); this.canvas.width = w * scale; this.canvas.height = h * scale;
    this.g = this.canvas.getContext('2d'); this.scale = scale; this.draw = draw; this.key = null;
    this.texture = new THREE.CanvasTexture(this.canvas); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
  }

  set(state) {
    const key = JSON.stringify(state);
    if (key === this.key) return false;
    this.key = key; this.g.setTransform(this.scale, 0, 0, this.scale, 0, 0); this.draw(this.g, state); this.texture.needsUpdate = true;
    return true;
  }
}
export class KioskScreen extends Screen { constructor(info, scale = 2) { super(640, 400, scale, (g, s) => drawKiosk(g, info, s)); this.set({ state: 'login', label: '', progress: 0 }); } }
export class QAScreen extends Screen { constructor(scale = 2) { super(640, 380, scale, drawDesk); this.set({ state: 'idle', label: '', blink: false }); } }
export class TabletScreen extends Screen { constructor(scale = 1.5) { super(420, 600, scale, drawTablet); this.set({}); } }
