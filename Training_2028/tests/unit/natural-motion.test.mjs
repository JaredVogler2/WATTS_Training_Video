import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../static/vendor/three.min.js';
import { SCENARIOS, getTimeline } from '../../static/js/scenarios/index.js';
import { stageFor } from './live-pack.mjs';
import { BODY, samplePose, skeleton } from '../../static/js/core/poses.js';
import { BENCH, PANEL_RACK, PART_FACE, FIX, holePoint, NODES, WALK_SPEED, WORKPIECES } from '../../static/js/core/layout.js';
import { angleLerp, clamp, dist, norm, sub, yawToward } from '../../static/js/core/vec.js';

// Match the head's range of motion in Character.update. A distant walking
// target should not whip the head around when leaving a nearby workstation.
function gaze(s, head) {
  const direction = norm(sub(s.look, head));
  const torso = s.yaw + s.twist;
  const turn = angleLerp(torso, yawToward(head, s.look), 1) - torso;
  return { yaw: torso + clamp(turn, -1.2, 1.2), pitch: clamp(Math.asin(direction.y), -0.75, 0.6) };
}

test('the move to the crib clears the kiosk within the original travel interval', () => {
  const direct = Math.hypot(NODES.crib.x - NODES.kiosk.x, NODES.crib.z - NODES.kiosk.z);
  for (const { id } of SCENARIOS) {
    const tl = getTimeline(id);
    const seg = tl.actors[tl.primary].segs.find(s => s.walk?.from === 'kiosk' && s.walk.to === 'crib');
    assert.ok(Math.abs(seg.walk.natural - direct / WALK_SPEED) < 1e-6);
    assert.equal(seg.t1 - seg.t0, Math.round(direct / WALK_SPEED));
    for (let frame = 0; frame < (seg.t1 - seg.t0) * 60; frame++) {
      const pose = samplePose(tl, tl.primary, seg.t0 + frame / 60);
      const { head, pelvis } = skeleton(pose);
      assert.ok(Math.hypot(head.x - FIX.monitor.x, head.z - FIX.monitor.z) > 0.45);
      if (Math.abs(pelvis.z - FIX.keyboard.z) < 0.3) {
        assert.ok(pelvis.x > FIX.keyboard.x + 0.4, 'Belt hit the keyboard tray');
      }
    }
  }
});

test('at the crib the head stays off the tool board, the hips off the pull-out shelf, and every item is within reach', () => {
  const arm = BODY.upperArm + BODY.foreArm, board = -27.43, shelf = { x: FIX.cribTote.x + 0.275, z: 0.27 };
  for (const { id } of SCENARIOS) {
    const tl = getTimeline(id);
    for (const seg of tl.actors[tl.primary].segs.filter(s => s.pose === 'gather' || s.pose === 'search')) {
      for (let t = seg.t0; t < seg.t1; t += 1 / 30) {
        const pose = samplePose(tl, tl.primary, t);
        const { head, pelvis, shoulderL, shoulderR } = skeleton(pose);
        assert.ok(head.x > board + 0.2, `${id}: head ${(head.x - board).toFixed(2)} m from the board at ${t.toFixed(2)}`);
        if (Math.abs(pelvis.z - FIX.cribTote.z) < shelf.z) assert.ok(pelvis.x > shelf.x + 0.12, `${id}: hips in the shelf at ${t.toFixed(2)}`);
        for (const [hand, shoulder] of [[pose.hands.L, shoulderL], [pose.hands.R, shoulderR]]) assert.ok(dist(shoulder, hand) > 0.22, `${id}: hand folded through the shoulder at ${t.toFixed(2)}`);
      }
      for (const m of seg.params.picks || seg.params.moves) {
        const pose = samplePose(tl, tl.primary, seg.t0 + m.t0 + (m.t1 - m.t0) * (m.pick ?? 0.5)), k = skeleton(pose); // as the hand closes on it
        const short = dist(k['shoulder' + m.hand], pose.hands[m.hand]) - arm;
        assert.ok(short < 0.02, `${id}: ${m.prop || 'search'} is ${(short * 1000).toFixed(0)} mm out of reach`);
      }
    }
  }
});

for (const { id } of SCENARIOS) {
  test(`${id} looks ahead through turns and checks the treads on every stair flight`, () => {
    const tl = getTimeline(id);
    for (const [actor, track] of Object.entries(tl.actors)) {
      for (const seg of track.segs.filter(s => s.kind === 'walk')) {
        let previous, checkedTreads = false;
        for (let f = -26; f <= (seg.t1 - seg.t0) * 60 + 24; f++) {
          const t = seg.t0 + f / 60;
          const s = samplePose(tl, actor, t);
          const k = skeleton(s);
          const current = gaze(s, k.head);
          if (previous) {
            const dy = angleLerp(previous.yaw, current.yaw, 1) - previous.yaw;
            assert.ok(Math.hypot(dy, current.pitch - previous.pitch) < 0.125, `${actor} head snapped at ${t}`);
          }
          previous = current;
          if (t < seg.t0 + 0.6 || t >= seg.t1 || track.segs.some(s => t >= s.t0 && s.t0 > seg.t0)) continue; // on his way, and not yet at the next job
          if (current.pitch < -0.3) checkedTreads = true;
          if (seg.hold?.R === 'tote') {
            assert.ok(dist(s.hands.R, k.shoulderR) < BODY.upperArm + BODY.foreArm, 'Locked carrying arm');
          }
          for (const side of ['L', 'R']) {
            if (!seg.hold?.[side] && !seg.hold?.carry) {
              assert.ok(s.grip[side] > 0.1 && (s.grip[side] < 0.4 || s.anchor?.[side]), `${actor} free hand at ${t}`);
            }
          }
        }
        if (seg.walk.points.some(p => p.stairs)) assert.ok(checkedTreads, `${actor} ignored the stairs`);
      }
    }
  });

  test(`${id} follows each contact with planted feet and holds its gaze through release`, () => {
    const tl = getTimeline(id);
    const depth = PART_FACE[WORKPIECES[tl.workpiece].kind];
    for (const [i, hole] of Object.entries(tl.work.holes)) {
      const point = holePoint(tl.workpiece, +i, depth);
      for (const operation of ['drill', 'ream', 'collar', 'collar2', 'remove', 'seal']) {
        if (!hole[operation]) continue;
        const [start, end] = hole[operation];
        const first = samplePose(tl, tl.primary, start);
        let movement = 0;
        for (let frame = 0; frame <= 20; frame++) {
          const t = start + frame * (end - start) / 20;
          const s = samplePose(tl, tl.primary, t);
          assert.ok(dist(s.look, point) < 0.001, `${operation} lost sight of hole ${+i + 1} at ${t}`);
          for (const side of ['L', 'R']) assert.ok(dist(s.feet[side], first.feet[side]) < 1e-6);
          if (operation === 'drill' || operation === 'ream') assert.equal(s.cradle, 1);
          movement = Math.max(movement, dist(skeleton(s).pelvis, skeleton(first).pelvis));
        }
        assert.ok(movement > 0.001, `Frozen posture during ${operation} at ${start}`);
      }
    }
  });
}

test('nobody jerks: the trunk gathers speed like a body with weight, and no finger snaps shut in one frame', () => {
  const dt = 1 / 24, V = () => new THREE.Vector3();
  for (const { id } of SCENARIOS) {
    const tl = getTimeline(id), stage = stageFor(tl), past = {};
    for (let f = 0; f <= tl.duration * 24; f++) {
      const t = f * dt;
      stage.setTime(t);
      for (const [who, h] of Object.entries(stage.humans)) {
        if (!stage.actors.includes(who)) continue;
        const at = (n) => h.index.get(n), head = h.pos[at('head')].clone().sub(h.pos[at('spine05')]);
        const fingers = ['L', 'R'].flatMap((s) => [2, 3, 4, 5].map((k) => h.rot[at(`metacarpal${k - 1}.${s}`) ?? at(`wrist.${s}`)].clone().invert().multiply(h.rot[at(`finger${k}-1.${s}`)])));
        const p = (past[who] ??= []);
        if (p.length === 2) {
          const pull = V().copy(head).addScaledVector(p[1].head, -2).add(p[0].head).length() / dt / dt;
          assert.ok(pull < 14, `${id} ${who} head jerks at ${t.toFixed(2)} s: ${pull.toFixed(1)} m/s²`);
          fingers.forEach((q, i) => {
            const turn = q.angleTo(p[1].fingers[i]) * 180 / Math.PI;
            assert.ok(turn < 20, `${id} ${who} finger snaps at ${t.toFixed(2)} s: ${turn.toFixed(0)}° in a frame`);
          });
          p.shift();
        }
        p.push({ head, fingers });
      }
    }
  }
});

test('no hand is thrown from one pose into another: wrists and elbows never jump between two close moments', () => {
  const dt = 1 / 120, JOINTS = ['L', 'R'].flatMap((s) => [`wrist.${s}`, `lowerarm01.${s}`]);
  for (const { id } of SCENARIOS) {
    const tl = getTimeline(id), stage = stageFor(tl);
    for (const who of stage.actors) {
      const h = stage.humans[who], joints = JOINTS.map((n) => h.index.get(n));
      // Poses take over from each other at their borders; tools change hands and palms settle inside them.
      const { segs } = tl.actors[who], moments = new Set();
      for (const seg of segs) {
        for (const from of [seg.t0, ...(seg.params?.items || []).map((it) => seg.t0 + it.t0), ...(seg.params?.swap ? [seg.t0 + seg.params.swap[0]] : [])]) moments.add(from.toFixed(3));
      }
      for (const m of moments) {
        let past = null;
        for (let t = +m - 0.1; t < +m + 1.4; t += dt) {
          stage.setTime(t);
          const now = joints.map((j) => ({ p: h.pos[j].clone(), q: h.rot[j].clone() }));
          past?.forEach((o, i) => {
            const turn = o.q.angleTo(now[i].q) * 180 / Math.PI, step = o.p.distanceTo(now[i].p) * 1000;
            assert.ok(turn < 13 && step < 50, `${id} ${who} ${JOINTS[i]} jumps at ${t.toFixed(2)} s: ${turn.toFixed(0)}°, ${step.toFixed(0)} mm`);
          });
          past = now;
        }
      }
    }
  }
});

test('nobody walks through the tool cart, the panel rack or a cone, and there is room for a tote on the way round', () => {
  const things = [
    { name: 'cart', at: 'bench', x: BENCH.x, z: BENCH.z, w: BENCH.w / 2, d: BENCH.d / 2 },
    { name: 'panel rack', at: 'rack', x: PANEL_RACK.x, z: PANEL_RACK.z, w: 0.63, d: 0.35 },
    { name: 'cone', x: -10.4, z: 9.2, w: 0.18, d: 0.18 },
  ];
  for (const { id } of SCENARIOS) {
    const tl = getTimeline(id);
    for (const [who, { segs }] of Object.entries(tl.actors)) {
      for (const s of segs.filter((g) => g.kind === 'walk')) {
        for (let t = Math.max(0, s.t0); t < Math.min(s.t1, tl.duration); t += 1 / 12) {
          const p = samplePose(tl, who, t), out = (v, c, half) => Math.max(0, Math.abs(v - c) - half);
          for (const o of things) {
            const gap = Math.hypot(out(p.x, o.x, o.w), out(p.z, o.z, o.d));
            const atWork = [s.walk.from, s.walk.to].some((n) => n === o.at && Math.hypot(p.x - NODES[n].x, p.z - NODES[n].z) < 0.8);
            assert.ok(gap > (atWork ? 0.2 : 0.4), `${id} ${who} is ${gap.toFixed(2)} m from the ${o.name} at ${t.toFixed(2)} s`);
          }
        }
      }
    }
  }
});
