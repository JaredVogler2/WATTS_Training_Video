/** Top-down floor plan of the work cell with live positions of every person. */
import { PLATFORM, STAIRS, WORK_AREA, KIOSK, CRIB, BENCH, PANEL_RACK, QA_DESK } from '../core/layout.js';

const VIEW = { x0: -30, x1: -1, z0: 0.2, z1: 16 };

export class Minimap {
  constructor(canvas, tl) {
    this.canvas = canvas;
    this.tl = tl;
    this.ctx = canvas.getContext('2d');
    this.trails = {};
  }

  draw(samples) {
    const c = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const pad = 8;
    const sx = (W - pad * 2) / (VIEW.x1 - VIEW.x0);
    const sz = (H - pad * 2) / (VIEW.z1 - VIEW.z0);
    const s = Math.min(sx, sz);
    const ox = pad + ((W - pad * 2) - (VIEW.x1 - VIEW.x0) * s) / 2;
    const oz = pad + ((H - pad * 2) - (VIEW.z1 - VIEW.z0) * s) / 2;
    const X = (x) => ox + (x - VIEW.x0) * s;
    const Z = (z) => oz + (z - VIEW.z0) * s;
    const rect = (x0, z0, x1, z1, fill, stroke) => {
      g.beginPath(); g.rect(X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.stroke(); }
    };
    // fuselage edge and aisle
    rect(VIEW.x0, VIEW.z0, VIEW.x1, 1.4, 'rgba(230,236,243,.55)');
    g.fillStyle = '#0e1520'; g.font = '9px Segoe UI, Arial'; g.fillText('AIRCRAFT', X(-10), Z(1.0));
    rect(VIEW.x0, 12.2, VIEW.x1, 15.0, 'rgba(242,194,0,.12)');
    g.fillStyle = 'rgba(242,194,0,.8)'; g.fillText('AISLE', X(-4.5), Z(14.0));
    g.setLineDash([3, 3]);
    g.lineWidth = 1;
    rect(WORK_AREA.x0, WORK_AREA.z0, WORK_AREA.x1, WORK_AREA.z1, null, 'rgba(242,194,0,.9)');
    g.setLineDash([]);
    rect(PLATFORM.x0, PLATFORM.z0, PLATFORM.x1, PLATFORM.z1, 'rgba(242,183,5,.45)', 'rgba(242,183,5,.9)');
    rect(STAIRS.x0, STAIRS.z0, STAIRS.x1, STAIRS.z1, 'rgba(242,183,5,.25)', 'rgba(242,183,5,.7)');
    rect(KIOSK.x - 0.3, KIOSK.z - 0.35, KIOSK.x + 0.3, KIOSK.z + 0.35, '#6694CC');
    rect(CRIB.x - 0.3, CRIB.z - 1.7, CRIB.x + 0.3, CRIB.z + 1.7, '#3f6fa8');
    rect(BENCH.x - BENCH.w / 2, BENCH.z - BENCH.d / 2, BENCH.x + BENCH.w / 2, BENCH.z + BENCH.d / 2, '#8a9bb0');
    if (this.tl.props.panel) rect(PANEL_RACK.x - 0.6, PANEL_RACK.z - 0.3, PANEL_RACK.x + 0.6, PANEL_RACK.z + 0.3, '#2e7d32');
    rect(QA_DESK.x - 0.35, QA_DESK.z - 0.7, QA_DESK.x + 0.35, QA_DESK.z + 0.7, '#1f5fbf');
    g.fillStyle = '#c9d6e8';
    g.font = '9px Segoe UI, Arial';
    g.fillText('Kiosk', X(KIOSK.x) + 6, Z(KIOSK.z) + 3);
    g.fillText('Crib', X(CRIB.x) + 6, Z(CRIB.z - 1.2));
    g.fillText('Stand', X(-15.2), Z(PLATFORM.z0) + 9);
    g.fillText('Cart', X(BENCH.x) - 8, Z(BENCH.z) + 12);
    g.fillText('QA', X(QA_DESK.x) + 6, Z(QA_DESK.z) + 3);
    // people
    for (const [id, smp] of Object.entries(samples)) {
      const a = this.tl.actors[id];
      const px = X(smp.x), pz = Z(smp.z);
      g.beginPath();
      g.moveTo(px, pz);
      g.lineTo(px + Math.sin(smp.yaw) * 9, pz + Math.cos(smp.yaw) * 9);
      g.strokeStyle = '#fff';
      g.lineWidth = 2;
      g.stroke();
      g.beginPath();
      g.arc(px, pz, 5, 0, Math.PI * 2);
      g.fillStyle = a.shirt;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#0e1520';
      g.stroke();
    }
  }
}
