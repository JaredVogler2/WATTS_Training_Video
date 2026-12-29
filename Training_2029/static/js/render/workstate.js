/**
 * Everything on the job that is not a person: which tool is where, how far each fastener has run
 * down, what the monitors show. One flat list of instances, each naming a model from the prop pack
 * with a transform and up to three parameters. The live view and the film draw the same list.
 *
 * Row layout (16 floats): visible, 3×4 matrix (row major), then params a, b, c.
 */
import * as THREE from '../../vendor/three.min.js';
import { PLATFORM, PART_FACE, WORKPIECES, holePoint, fastenerOffset, fuselageArcPoint } from '../core/layout.js';

export const ROW = 16;
export const CHIPS = 26;
const LITTER = 60;
const DECK = PLATFORM.h + 0.012; // top of the mat under the job
const HOSE = 'hose', PLUG = 0.35;
const { clamp, smoothstep } = THREE.MathUtils;
const V3 = THREE.Vector3;
const prog = (iv, t) => (iv ? clamp((t - iv[0]) / Math.max(1e-6, iv[1] - iv[0]), 0, 1) : 0);
const frac = (x) => x - Math.floor(x);
const rand = (a, b) => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
const Z = new V3(0, 0, 1);
const TAU = Math.PI * 2;

/** Motor angle from the study clock, so a seek lands on the same angle as playback. */
export function spindleTurns(loops, t) {
  let turns = 0;
  for (const { t0, t1, kind } of loops) {
    if (kind !== 'drill' && kind !== 'drill-test') continue;
    const d = clamp(t - t0, 0, t1 - t0), ramp = 0.22;
    // Spin up, run, and coast down after the trigger is released.
    const up = d < ramp ? (d * d) / (2 * ramp) : d - ramp / 2;
    const over = clamp(t - t1, 0, 0.5);
    turns += (kind === 'drill-test' ? 26.5 : 22.2) * (up + over - over * over);
  }
  return turns;
}

export class WorkState {
  constructor(tl, stage) {
    this.tl = tl; this.stage = stage;
    this.wp = WORKPIECES[tl.workpiece];
    this.slots = [];
    const add = (model, key = model) => this.slots.push({ model, key }) - 1;
    this.tool = {};
    for (const [id, p] of Object.entries(tl.props)) {
      this.tool[id] = { base: add(p.kind, id) };
      if (p.kind === 'drill') this.tool[id].spin = add('drill_spin', `${id}:spin`);
      if (p.kind === 'tablet') this.tool[id].screen = add('tablet_screen', `${id}:screen`);
      if (p.kind === 'flashlight') this.tool[id].beam = add('beam', `${id}:beam`);
    }
    this.panel = !!this.wp && this.wp.kind === 'panel';
    this.out = PART_FACE[this.panel ? 'panel' : 'strap'];
    this.holes = !this.wp ? [] : this.wp.holes.map((h, i) => {
      const p = holePoint(tl.workpiece, i, this.out);
      const n = new V3(p.n.x, p.n.y, p.n.z);
      const q = new THREE.Quaternion().setFromUnitVectors(Z, n);
      const names = this.panel ? ['screw'] : ['pilot', 'hole', 'pin', 'collar', 'collar_hex'];
      const at = Object.fromEntries([...names, 'seal'].map((m) => [m, add(m, `${m}${i}`)]));
      return { at, base: new V3(p.x, p.y, p.z), n, q, s: tl.work.holes[i] || {}, roll: rand(i, 3) * TAU };
    });
    // The fault is logged twice (found, then recorded): one label goes on the part.
    const first = (tag, k) => tag.kind !== 'reject' || !tl.tags.slice(0, k).some((x) => x.kind === 'reject' && x.hole === tag.hole);
    this.tags = tl.tags.filter(first).map((tag, k) => {
      let p;
      if (tag.kind === 'reject' && tag.hole != null) p = fuselageArcPoint(this.wp.cx + this.wp.holes[tag.hole].u, this.wp.cy, this.wp.holes[tag.hole].v - 0.085, this.out + 0.002);
      else p = fuselageArcPoint(this.wp.cx + (this.panel ? this.wp.w : this.wp.len) / 2 + 0.12, this.wp.cy, (k % 2) * 0.075 - 0.03, 0.003);
      const q = new THREE.Quaternion().setFromUnitVectors(Z, new V3(p.n.x, p.n.y, p.n.z)).multiply(new THREE.Quaternion().setFromAxisAngle(Z, (rand(k, 8) - 0.5) * 0.07));
      const until = tag.kind === 'reject' ? (tl.tags.find((x) => x.t > tag.t && x.kind !== 'reject') || { t: Infinity }).t : Infinity;
      return { slot: add(`tag_${tag.kind === 'final' ? 'final' : tag.kind === 'reject' ? 'reject' : 'accept'}`, `tag${k}`), t: tag.t, until, pos: new V3(p.x, p.y, p.z), q };
    });
    this.drill = Object.keys(tl.props).find((id) => tl.props[id].kind === 'drill');
    if (this.drill) {
      this.hose = add(HOSE);
      this.chips = Array.from({ length: CHIPS }, (_, i) => add(`chip${i % 5}`, `chip${i}`));
      this.litter = Array.from({ length: LITTER }, (_, i) => add(`chip${i % 5}`, `litter${i}`));
      const segs = tl.actors[tl.primary].segs;
      this.cuts = this.holes.flatMap((h) => [h.s.drill, h.s.ream].filter(Boolean).map((iv) => ({ iv, h })));
      // The air line belongs to the stand: plugged in just before the first hole, unplugged after the last.
      this.connected = segs.filter((g) => g.pose === 'drill' || (g.pose === 'rework' && g.params.tool === 'drill'))
        // For rework the drill is picked up again with its hose still on.
        .map((g) => [g.pose === 'rework' ? g.t0 : Math.min(...this.cuts.map((c) => c.iv[0]).filter((x) => x >= g.t0 && x < g.t1)) - PLUG, g.t1]);
    }
    this.kiosk = add('kiosk_screen');
    this.desk = add('qa_screen');
    this.requests = [];
    const qa = tl.actors.qa ? tl.actors.qa.segs : [];
    for (const ev of tl.screen) {
      if (ev.state !== 'qa-sent') continue;
      const leave = qa.find((g) => g.kind === 'walk' && g.t0 >= ev.t - 0.01);
      this.requests.push({ t0: ev.t, t1: leave ? leave.t0 : ev.t + 30, label: ev.label });
    }
    this.data = new Float32Array(this.slots.length * ROW);
    this.m = new THREE.Matrix4(); this.one = new V3(1, 1, 1);
  }

  put(slot, pos, q, scale = this.one, a = 0, b = 0, c = 0) {
    const d = this.data, o = slot * ROW, e = this.m.compose(pos, q, scale).elements;
    d[o] = 1;
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) d[o + 1 + r * 4 + k] = e[k * 4 + r];
    d[o + 13] = a; d[o + 14] = b; d[o + 15] = c;
  }

  /** What each monitor shows: a state name, a label and a progress step. */
  screens(t) {
    const ev = this.tl.screen;
    let i = 0;
    while (i + 1 < ev.length && ev[i + 1].t <= t) i++;
    const cur = ev[i], next = ev[i + 1];
    const p = cur.state === 'qa-form' && next ? (t - cur.t) / Math.max(0.1, next.t - cur.t) : 0;
    const req = this.requests.find((r) => t >= r.t0 && t < r.t1);
    return {
      kiosk: { state: cur.state, label: cur.label || '', progress: Math.round(p * 10) / 10 },
      qa: { state: req ? 'request' : 'idle', label: req ? req.label || '' : '', blink: !!req && Math.floor(t * 1.4) % 2 === 0 },
    };
  }

  /** Call after stage.setTime(t). */
  update(t) {
    this.data.fill(0);
    const { stage, tl } = this;
    for (const [id, at] of Object.entries(this.tool)) {
      const node = stage.tools[id];
      if (!node.visible) continue;
      this.put(at.base, node.position, node.quaternion);
      if (at.spin != null) this.put(at.spin, node.position, node.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Z, (spindleTurns(tl.loops, t) % 1) * TAU)));
      if (at.screen != null) this.put(at.screen, node.position, node.quaternion);
      if (at.beam != null && stage.props[id].mode === 'hand') this.put(at.beam, node.position, node.quaternion);
    }
    const cure = tl.work.cure, cured = cure ? clamp((t - cure.t0) / (cure.t1 - cure.t0), 0, 1) : 0;
    for (const h of this.holes) this.fastener(h, t, cured);
    for (const g of this.tags) if (t >= g.t && t < g.until) this.put(g.slot, g.pos, g.q);
    if (this.drill) { this.updateHose(t); this.updateChips(t); }
    return this.data;
  }

  fastener(h, t, cured) {
    const { s, at, base, n, q } = h;
    const drilled = s.drill && t >= s.drill[0];
    if (at.pilot != null && !drilled) this.put(at.pilot, base.clone().addScaledVector(n, 0.0003), q);
    if (at.hole != null && drilled) {
      const r = 0.0066 * (0.22 + 0.78 * smoothstep(prog(s.drill, t), 0, 0.8)) + 0.0014 * prog(s.ream, t);
      this.put(at.hole, base.clone().addScaledVector(n, 0.0003), q, new V3(r, r, r));
    }
    const removed = s.remove && t >= s.remove[1];
    const pull = s.remove && t >= s.remove[0] && !removed ? smoothstep(prog(s.remove, t), 0.55, 1) : 0;
    // On its way from the pouch the fastener is between thumb and finger.
    for (const [pin, turn, slot, end] of this.panel ? [[s.pin, s.collar, at.screw, 0.0035]] : [[s.pin, s.collar, at.pin, 0.0115], [s.pin2, s.collar2, at.pin, 0.0115]]) {
      if (pin == null || !turn || t >= pin || t < pin - 1.7 * (turn[0] - pin)) continue;
      const held = this.stage.humans[this.tl.primary]?.pinched?.L;
      if (held) this.put(slot, held.at.clone().addScaledVector(held.into, end), new THREE.Quaternion().setFromUnitVectors(Z, held.into.clone().negate()));
    }
    const first = s.pin != null && t >= s.pin && !removed, second = s.pin2 != null && t >= s.pin2;
    const on = first || second;
    if (on) {
      const run = prog(second ? s.collar2 : s.collar, t), bad = first && s.bad, big = second ? 1.1 : 1;
      const k = new V3(big, big, 1);
      const spin = (a) => q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Z, h.roll + a));
      if (this.panel) this.put(at.screw, base.clone().addScaledVector(n, fastenerOffset(true, run) - 0.003), spin(-run * 22));
      else {
        const seat = clamp((t - (second ? s.pin2 : s.pin)) / 0.35, 0, 1);
        this.put(at.pin, base.clone().addScaledVector(n, pull * 0.03 + 0.012 * (1 - smoothstep(seat, 0, 1))), spin(0), k);
        const iv = second ? s.collar2 : s.collar;
        if (iv && t >= iv[0]) {
          const cq = spin(-run * 18);
          if (bad && run >= 0.55) cq.multiply(new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), 0.3 * smoothstep(run, 0.55, 0.8)));
          const p = base.clone().addScaledVector(n, fastenerOffset(false, run, bad) + pull * 0.04);
          this.put(at.collar, p, cq, k);
          // The wrenching hex shears off at the design torque. One that sat crooked keeps it.
          if (run < 0.94 || bad) this.put(at.collar_hex, p, cq, k);
        }
      }
    }
    if (s.seal && t >= s.seal[0] && on) {
      const g = smoothstep(prog(s.seal, t), 0, 1), w = 0.3 + 0.7 * g;
      this.put(at.seal, base.clone().addScaledVector(n, -0.0006), q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Z, h.roll)), new V3(w, w, w * (0.55 + 0.35 * g)), cured);
    }
  }

  /** Four control points: the loose end or the drill's fitting, droop, where it meets the deck, and the manifold. */
  updateHose(t) {
    const node = this.stage.tools[this.drill], held = node.visible && this.stage.props[this.drill].mode === 'hand';
    const k = held ? Math.max(0, ...this.connected.map(([a, b]) => smoothstep(t, a - PLUG, a) * (1 - smoothstep(t, b, b + PLUG)))) : 0;
    const local = (x, y, z) => new V3(x, y, z).applyMatrix4(node.matrixWorld), y = 1.512;
    const loose = [new V3(-14.95, y, 2.3), new V3(-14.7, y, 2.62), new V3(-14.15, y, 2.3), new V3(-13.4, y, 2.2)];
    if (k > 0) {
      const a = local(0, -0.199, -0.0625), c = new V3(a.x + 0.55, y, Math.min(3.95, Math.max(2.35, a.z + 0.16)));
      [a, local(0, -0.36, -0.075), c].forEach((p, i) => loose[i].lerp(p, k));
    }
    const o = this.hose * ROW;
    this.data[o] = 1;
    loose.forEach((p, i) => this.data.set([p.x, p.y, p.z], o + 1 + i * 3));
  }

  /** Swarf: short bright curls thrown while the bit is cutting. Ballistic, so any time can be drawn. */
  updateChips(t) {
    const life = 0.95, every = life / CHIPS;
    for (const { iv, h } of this.cuts) {
      if (t < iv[0] || t > iv[1] + life) continue;
      const k0 = Math.floor(t / every);
      for (let j = 0; j < CHIPS; j++) {
        const k = k0 - j, born = k * every, age = t - born;
        if (age < 0 || age > life || born < iv[0] + (iv[1] - iv[0]) * 0.3 || born > iv[0] + (iv[1] - iv[0]) * 0.72) continue;
        const r = (i) => rand(k, i), a = r(1) * TAU, sp = 0.05 + 0.22 * r(2) * r(2);
        const v = new V3(Math.cos(a) * sp, Math.sin(a) * sp + 0.04, 0).applyQuaternion(h.q).addScaledVector(h.n, 0.05 + 0.2 * r(3) * r(3));
        const p = h.base.clone().addScaledVector(h.n, 0.004).addScaledVector(v, age);
        p.y -= 4.6 * age * age;
        if (p.y < DECK) continue;
        const slot = this.chips[((k % CHIPS) + CHIPS) % CHIPS], ax = new V3(r(5) - 0.5, r(6) - 0.5, r(7) - 0.5).normalize();
        const z = 0.5 + 0.6 * r(8);
        this.put(slot, p, new THREE.Quaternion().setFromAxisAngle(ax, r(9) * 6 + age * (8 + 22 * r(4))), new V3(z, z, z));
      }
    }
    // What has fallen stays on the deck under the hole it came from.
    this.litter.forEach((slot, i) => {
      const c = this.cuts[i % this.cuts.length];
      if (!c || t < c.iv[0] + (c.iv[1] - c.iv[0]) * (0.32 + 0.4 * rand(i, 11)) + 0.72) return;
      const d = 0.16 * Math.sqrt(rand(i, 12)) * rand(i, 13) + 0.01, a = rand(i, 14) * TAU, z = 0.55 + 0.6 * rand(i, 15);
      this.put(slot, new V3(c.h.base.x + d * 1.5 * Math.cos(a), DECK + 0.0025 * z, c.h.base.z + 0.09 + d * Math.sin(a)), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + rand(i, 16) - 0.5, rand(i, 17) * TAU, 0)), new V3(z, z, z));
    });
  }
}
