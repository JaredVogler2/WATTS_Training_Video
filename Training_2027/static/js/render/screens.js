/** Kiosk and QA-desk monitor screens drawn into canvas textures, redrawn only on state change. */
import * as THREE from '../../vendor/three.min.js';

const W = 640, H = 400;
const FONT = 'Segoe UI, Arial, sans-serif';

/** Subtle anti-glare coating and edge falloff on the rendered monitor surface. */
function finishDisplay(g, width, height) {
  const sheen = g.createLinearGradient(0, 0, width, height);
  sheen.addColorStop(0, 'rgba(215,232,250,0.13)');
  sheen.addColorStop(0.28, 'rgba(215,232,250,0.045)');
  sheen.addColorStop(0.62, 'rgba(215,232,250,0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, width, height);

  const edge = g.createRadialGradient(width / 2, height / 2, height * 0.36, width / 2, height / 2, width * 0.61);
  edge.addColorStop(0, 'rgba(6,19,29,0)');
  edge.addColorStop(1, 'rgba(6,19,29,0.12)');
  g.fillStyle = edge;
  g.fillRect(0, 0, width, height);
}

export class KioskScreen {
  constructor(info) {
    this.info = info;
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.key = '';
    this.draw('login', '');
  }

  set(state, label, progress = 0) {
    const key = `${state}|${label}|${Math.round(progress * 10)}`;
    if (key === this.key) return;
    this.key = key;
    this.draw(state, label, progress);
    this.texture.needsUpdate = true;
  }

  draw(state, label, progress = 0) {
    const g = this.g;
    const { soi, title, mechanic, bemsid } = this.info;
    g.fillStyle = '#f3f6fb';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#0033A0';
    g.fillRect(0, 0, W, 54);
    g.fillStyle = '#fff';
    g.font = `bold 26px ${FONT}`;
    g.fillText('SHOP FLOOR MES', 20, 36);
    g.font = `18px ${FONT}`;
    g.textAlign = 'right';
    g.fillText('TRAINING', W - 20, 34);
    g.textAlign = 'left';
    const card = (y, h, fill = '#ffffff') => { g.fillStyle = fill; g.beginPath(); g.roundRect(20, y, W - 40, h, 10); g.fill(); g.strokeStyle = '#c9d3e3'; g.lineWidth = 2; g.stroke(); };
    const big = (text, y, color = '#1a1a2e', size = 34) => { g.fillStyle = color; g.font = `bold ${size}px ${FONT}`; g.fillText(text, 40, y); };
    const small = (text, y, color = '#4a5568', size = 22) => { g.fillStyle = color; g.font = `${size}px ${FONT}`; g.fillText(text, 40, y); };
    const check = (y, color = '#1A7A4A') => { g.fillStyle = color; g.beginPath(); g.arc(W - 80, y, 26, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); g.moveTo(W - 93, y); g.lineTo(W - 83, y + 11); g.lineTo(W - 66, y - 12); g.stroke(); };
    const jobHeader = () => { card(70, 92); big(`${soi} · ${title}`, 110, '#0033A0', 26); small(`Mechanic: ${mechanic} (${bemsid})   Status: IN WORK`, 145); };
    switch (state) {
      case 'login':
        card(80, 290);
        big('Scan badge to log on', 160);
        small('Hold your badge to the reader', 200);
        g.strokeStyle = '#0033A0'; g.lineWidth = 6; g.strokeRect(250, 230, 140, 100);
        g.fillStyle = '#0033A0'; g.fillRect(270, 250, 40, 50);
        break;
      case 'badge-ok':
        card(80, 290);
        big('Badge accepted', 160, '#1A7A4A');
        small(`Welcome, ${mechanic} (${bemsid})`, 205);
        small('Loading your jobs…', 245);
        check(150);
        break;
      case 'job-list':
        card(70, 310);
        big('My jobs', 112, '#1a1a2e', 28);
        [[`${soi}  ${title}`, true], ['TRN-090  Bracket install — Stand 12', false], ['TRN-077  Wire bundle clamp — Stand 9', false]].forEach(([t, hi], i) => {
          g.fillStyle = hi ? '#dbe7ff' : '#ffffff';
          g.fillRect(36, 135 + i * 70, W - 72, 58);
          g.fillStyle = hi ? '#0033A0' : '#4a5568';
          g.font = `${hi ? 'bold ' : ''}22px ${FONT}`;
          g.fillText(t, 50, 172 + i * 70);
        });
        break;
      case 'job-open':
        jobHeader();
        card(176, 204);
        small('Job instructions', 210, '#1a1a2e', 24);
        ['1. Verify tools & fasteners per kit list', '2. Drill / install fasteners per drawing', '3. Request QA at each inspection point', '4. Final buy-off & log off'].forEach((t, i) => small(t, 246 + i * 32, '#4a5568', 20));
        break;
      case 'qa-form':
        jobHeader();
        card(176, 204);
        big('Request QA inspection', 222, '#1a1a2e', 28);
        small(label || 'Inspection', 262, '#0033A0', 24);
        g.fillStyle = '#e2e8f0'; g.fillRect(40, 300, W - 80, 22);
        g.fillStyle = '#0033A0'; g.fillRect(40, 300, (W - 80) * Math.max(0.1, progress), 22);
        small('Submitting request…', 356);
        break;
      case 'qa-sent':
        jobHeader();
        card(176, 204, '#e8f6ee');
        big('QA notified', 230, '#1A7A4A', 32);
        small(label || 'Inspection requested', 270, '#1a1a2e', 24);
        small('Return to the job and wait for QA', 316);
        check(232);
        break;
      case 'buyoff-form':
        jobHeader();
        card(176, 204);
        big('Final buy-off', 222, '#1a1a2e', 28);
        small('Confirm work complete and QA accepted', 262);
        small('☑ QA final inspection OK', 302, '#1A7A4A');
        break;
      case 'buyoff-done':
        jobHeader();
        card(176, 204, '#e8f6ee');
        big('Job bought off', 236, '#1A7A4A', 32);
        small('Logging off…', 282);
        check(236);
        break;
      case 'logged-off':
        card(80, 290);
        big('Logged off', 160, '#1a1a2e');
        small(`${soi} closed · see you next job`, 205);
        small('Scan badge to log on', 300, '#0033A0');
        break;
      default:
        card(80, 290);
        big(state, 160);
    }
    finishDisplay(g, W, H);
  }
}

export class QAScreen {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 320;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.key = '';
    this.set('idle', '', false);
  }

  set(state, label, blink) {
    const key = `${state}|${label}|${blink}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.g;
    g.fillStyle = '#eef3fa';
    g.fillRect(0, 0, 512, 320);
    g.fillStyle = '#1f5fbf';
    g.fillRect(0, 0, 512, 46);
    g.fillStyle = '#fff';
    g.font = `bold 24px ${FONT}`;
    g.fillText('QA INSPECTION QUEUE', 16, 31);
    g.font = `22px ${FONT}`;
    if (state === 'request') {
      g.fillStyle = blink ? '#c0392b' : '#e67e22';
      g.fillRect(16, 70, 480, 90);
      g.fillStyle = '#fff';
      g.font = `bold 28px ${FONT}`;
      g.fillText('NEW REQUEST · Stand 14', 32, 110);
      g.font = `22px ${FONT}`;
      g.fillText(label || 'Inspection', 32, 145);
    } else {
      g.fillStyle = '#4a5568';
      g.fillText('No open requests', 32, 110);
    }
    g.fillStyle = '#4a5568';
    g.fillText('Stand 9 · closed 10:42', 32, 220);
    g.fillText('Stand 12 · closed 10:15', 32, 260);
    finishDisplay(g, 512, 320);
    this.texture.needsUpdate = true;
  }
}
