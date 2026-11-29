/**
 * Synthesised sound effects (Web Audio, no sound files): footsteps, keyboard, badge beep, QA
 * chime, drill whine, ratchet, sealant gun and a low factory hum. Sound helps observers hear
 * element boundaries the way they would on the floor. Muted above 2× speed and while scrubbing.
 */
import { distanceAt, phaseAtS } from '../core/path.js';

export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.loops = new Map();
    this.lastT = null;
    this.lastStep = new Map();
    this.noiseBuf = null;
  }

  /** Must be called from a user gesture (browser autoplay rules). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.7;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) this.stopAll();
  }

  stopAll() {
    for (const [, l] of this.loops) l.stop();
    this.loops.clear();
    this.lastT = null;
  }

  /** Called every frame with the current study time. */
  update(tl, t, { playing, speed, primary }) {
    const active = this.ctx && this.enabled && playing && speed <= 2.01;
    if (this.hum) this.hum.g.gain.setTargetAtTime(active ? 0.05 : 0, this.ctx.currentTime, 0.1);
    if (!active) { if (this.loops.size) this.stopAll(); this.lastT = t; return; }
    const prev = this.lastT;
    this.lastT = t;
    if (!this.hum) this.hum = this.startHum();
    if (prev == null || t < prev || t - prev > 0.5) return; // seek or stall: no event burst
    for (const e of tl.sfx) if (e.t > prev && e.t <= t) this.oneShot(e.kind);
    // continuous loops
    const want = new Set();
    for (const l of tl.loops) if (t >= l.t0 && t < l.t1) want.add(l.kind);
    for (const [k, l] of this.loops) if (!want.has(k)) { l.stop(); this.loops.delete(k); }
    for (const k of want) if (!this.loops.has(k)) this.loops.set(k, this.startLoop(k));
    // footsteps from each walking actor's gait phase
    for (const [id, a] of Object.entries(tl.actors)) {
      const seg = a.segs.find((s) => s.kind === 'walk' && t >= s.t0 && t < s.t1);
      if (!seg) { this.lastStep.delete(id); continue; }
      const sd = distanceAt(seg.walk, t - seg.t0, seg.t1 - seg.t0);
      const step = Math.floor(phaseAtS(seg.walk, sd) * 2);
      const last = this.lastStep.get(id);
      if (last != null && step !== last) this.step(id === primary ? 0.22 : 0.09);
      this.lastStep.set(id, step);
    }
  }

  env(node, t0, peak, attack, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    node.connect(g);
    g.connect(this.master);
    return g;
  }

  osc(type, freq, t0, dur, peak, attack = 0.005) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    this.env(o, t0, peak, attack, dur);
    o.start(t0);
    o.stop(t0 + attack + dur + 0.05);
    return o;
  }

  noise(t0, dur, peak, filterType, freq, q = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    src.connect(f);
    this.env(f, t0, peak, 0.003, dur);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.05);
  }

  step(vol) {
    const t0 = this.ctx.currentTime;
    this.noise(t0, 0.07, vol, 'lowpass', 520);
  }

  oneShot(kind) {
    const t0 = this.ctx.currentTime;
    switch (kind) {
      case 'beep': this.osc('sine', 1760, t0, 0.13, 0.25); break;
      case 'chime': this.osc('sine', 880, t0, 0.5, 0.22); this.osc('sine', 1318.5, t0 + 0.14, 0.6, 0.2); break;
      case 'clink': this.osc('triangle', 2600, t0, 0.12, 0.08); this.noise(t0, 0.05, 0.08, 'bandpass', 3200, 3); break;
      case 'thud': this.osc('sine', 85, t0, 0.22, 0.4); this.noise(t0, 0.08, 0.15, 'lowpass', 400); break;
      case 'stamp': this.osc('sine', 120, t0, 0.15, 0.35); this.noise(t0, 0.04, 0.2, 'highpass', 2000); break;
      case 'buzz': this.osc('square', 170, t0, 0.35, 0.12); break;
      case 'click': this.noise(t0, 0.03, 0.12, 'highpass', 3000); break;
      default: break;
    }
  }

  startLoop(kind) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.master);
    const nodes = [];
    const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); nodes.push(s); return s; };
    const lfo = (freq, depth, target) => { const o = ctx.createOscillator(); o.frequency.value = freq; const g = ctx.createGain(); g.gain.value = depth; o.connect(g); g.connect(target); o.start(); nodes.push(o); };
    let level = 0.1;
    if (kind === 'drill' || kind === 'drill-test') {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 520; o.start(); nodes.push(o);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 2;
      o.connect(f); f.connect(out);
      const n = src(this.noiseBuf); const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 4200; nf.Q.value = 1.5; n.connect(nf); nf.connect(out);
      lfo(7, 18, o.frequency);
      level = 0.13;
    } else if (kind === 'driver' || kind === 'driver-test') {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 330; o.start(); nodes.push(o);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400; o.connect(f); f.connect(out);
      lfo(11, 30, o.frequency);
      level = 0.1;
    } else if (kind === 'ratchet' || kind === 'seal' || kind === 'typing') {
      const n = src(this.noiseBuf);
      const f = ctx.createBiquadFilter(); f.type = kind === 'seal' ? 'lowpass' : 'highpass'; f.frequency.value = kind === 'seal' ? 900 : 2400;
      const gate = ctx.createGain(); gate.gain.value = 0;
      n.connect(f); f.connect(gate); gate.connect(out);
      const sq = ctx.createOscillator(); sq.type = 'square'; sq.frequency.value = kind === 'ratchet' ? 13 : kind === 'seal' ? 2.6 : 8.5; sq.start(); nodes.push(sq);
      const sg = ctx.createGain(); sg.gain.value = 0.5; sq.connect(sg); sg.connect(gate.gain);
      level = kind === 'typing' ? 0.07 : 0.12;
    }
    out.gain.setTargetAtTime(level, ctx.currentTime, 0.03);
    return { stop: () => { out.gain.setTargetAtTime(0, ctx.currentTime, 0.03); setTimeout(() => { for (const n of nodes) { try { n.stop(); } catch { /* already stopped */ } } out.disconnect(); }, 200); } };
  }

  startHum() {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = ctx.createGain(); g.gain.value = 0.05;
    n.connect(f); f.connect(g); g.connect(this.master); n.start();
    return { n, g };
  }

  dispose() {
    this.stopAll();
    if (this.ctx) this.ctx.close();
    this.ctx = null;
  }
}
