import test from 'node:test';
import assert from 'node:assert/strict';
import { getTimeline, SCENARIOS } from '../../static/js/scenarios/index.js';
import { BODY, hanging, samplePose, skeleton } from '../../static/js/core/poses.js';
import { footfall } from '../../static/js/core/gait.js';
import { FLOOR_LINES, groundHeight, PLATFORM, STAIRS } from '../../static/js/core/layout.js';
import { dist, dot, fwdOf, sub } from '../../static/js/core/vec.js';
import { stageFor } from './live-pack.mjs';

// Sample the heel, ball and toe of the rotated sole, including the overhang
// on the descent. The ankle itself is above the ground even at heel strike.
function clearance(foot) {
  const dir = fwdOf(foot.yaw ?? 0);
  const sin = Math.sin(foot.pitch || 0), cos = Math.cos(foot.pitch || 0);
  return Math.min(...[-0.069, 0, 0.16, 0.204].map((z) => {
    const along = z * cos - BODY.ankle * sin;
    const height = groundHeight(foot.x + dir.x * along, foot.z + dir.z * along);
    return foot.y + BODY.ankle * (1 - cos) - z * sin - height;
  }));
}

function kneeFlex(hip, foot) {
  const d = dist(hip, { ...foot, y: foot.y + BODY.ankle });
  const { thigh, shin } = BODY;
  return Math.acos((d * d - thigh * thigh - shin * shin) / (2 * thigh * shin)) * 180 / Math.PI;
}

for (const { id } of SCENARIOS) {
  test(`${id} keeps a boot grounded and both knees in reach on every route`, () => {
    const tl = getTimeline(id);
    for (const [actor, track] of Object.entries(tl.actors)) {
      for (const seg of track.segs.filter((s) => s.kind === 'walk')) {
        const treads = new Set();
        let prev = samplePose(tl, actor, seg.t0);
        let count = 0;
        for (let frame = 1; frame <= (seg.t1 - seg.t0) * 60; frame++) {
          const tau = frame / 60;
          const t = seg.t0 + tau;
          const where = actor + ' at ' + t.toFixed(3);
          const s = samplePose(tl, actor, t);
          const k = skeleton(s);
          let contacts = 0;
          for (const side of ['L', 'R']) {
            const foot = s.feet[side];
            const gap = clearance(foot);
            assert.ok(gap >= -0.001, 'Sole below a tread ' + where);
            assert.ok(dist(foot, prev.feet[side]) < 0.17, 'Boot jumped ' + where);
            const flex = kneeFlex(k['hip' + side], foot);
            assert.ok(flex > 10 && flex < 120, 'Knee out of range ' + where);
            if (gap < 0.002) contacts++;
            if (foot.pitch === 0 && foot.y > 0 && foot.y < PLATFORM.h && foot.y === groundHeight(foot.x, foot.z)) treads.add(foot.y);
          }
          assert.ok(contacts, 'Both boots airborne ' + where);
          const step = footfall(seg, tau);
          if (step !== count) {
            assert.equal(contacts, 2, 'Footstep sound without a landing ' + where);
            count = step;
          }
          prev = s;
        }
        if (seg.walk.points.some((p) => p.stairs)) assert.equal(treads.size, STAIRS.risers - 1);
      }
    }
  });
}

test('all three actors flex each knee in swing, roll through contact and counter-swing a free arm', () => {
  const tl = getTimeline('level-2');
  for (const [id, track] of Object.entries(tl.actors)) {
    const walk = track.segs.find((s) => s.kind === 'walk');
    const start = walk.t0 + 0.75;
    const first = samplePose(tl, id, start);
    for (const side of ['L', 'R']) {
      const bends = [], pitches = [], swings = [];
      for (let f = 0; f < 90; f++) {
        const s = samplePose(tl, id, start + f / 60);
        const k = skeleton(s);
        const foot = s.feet[side];
        bends.push(kneeFlex(k['hip' + side], foot));
        pitches.push(foot.pitch);
        const arm = dot(sub(s.hands[side], k['shoulder' + side]), k.fwd);
        if (dot(sub(foot, k.pelvis), k.fwd) > 0.24) swings.push(arm);
      }
      assert.ok(Math.max(...bends) > 55 && Math.min(...bends) < 24, id + side);
      assert.ok(Math.min(...pitches) < -0.15 && Math.max(...pitches) > 0.5, id + side);
      if (!walk.hold[side]) assert.ok(Math.min(...swings) < -0.075, id + side);
    }
    assert.deepEqual(samplePose(tl, id, start), first, 'Seek changed the gait of ' + id);
  }
});

test('workstation side steps keep one foot down and settle before departure', () => {
  const tl = getTimeline('level-2');
  const seg = tl.actors.red.segs.find((s) => s.pose === 'fasten');
  let previous;
  for (let i = -30; i <= 1; i++) {
    const { feet } = samplePose(tl, 'red', seg.t1 + i / 60);
    assert.ok(Math.min(feet.L.y, feet.R.y) <= PLATFORM.h + 1e-6);
    if (previous) for (const side of ['L', 'R']) assert.ok(dist(feet[side], previous[side]) < 0.11);
    previous = feet;
  }
});

test('boots stay put between heel strike and toe-off on a straight walk', () => {
  const tl = getTimeline('level-1');
  for (const side of ['L', 'R']) {
    let planted;
    let frames = 0;
    for (let i = 60; i < 180; i++) {
      const foot = samplePose(tl, 'red', i / 60).feet[side];
      if (foot.pitch !== 0 || foot.y !== 0) {
        planted = null;
        continue;
      }
      planted ??= foot;
      assert.ok(dist(planted, foot) < 1e-6, 'Foot slid during stance');
      frames++;
    }
    assert.ok(frames > 20, 'No sustained stance on ' + side);
  }
});

test('everyone walks upright: a near-straight knee takes each landing and an empty arm hangs loose', () => {
  const checked = new Set();
  for (const { id } of SCENARIOS) {
    const tl = getTimeline(id), stage = stageFor(tl);
    for (const [actor, track] of Object.entries(tl.actors)) {
      const seg = track.segs.filter((g) => g.kind === 'walk').sort((a, b) => b.walk.length - a.walk.length)[0];
      const h = stage.humans[actor], at = (bone) => h.pos[h.index.get(bone)];
      const bend = (a, b, c) => at(b).clone().sub(at(a)).angleTo(at(c).clone().sub(at(b))) * 180 / Math.PI;
      const knees = [], elbows = [];
      let last = null;
      for (let t = seg.t0 + 1.6; t < seg.t1 - 1.6; t += 1 / 60) {
        stage.setTime(t);
        const s = stage.samples[actor], step = footfall(seg, t - seg.t0);
        if ([-0.8, 0.8].some((d) => Math.abs(samplePose(tl, actor, t + d).y - s.y) > 1e-3)) { last = null; continue; } // on the stairs
        if (last !== null && step > last) {
          const lead = ['L', 'R'].sort((a, b) => ahead(s, at(`foot.${b}`)) - ahead(s, at(`foot.${a}`)))[0];
          knees.push(bend(`upperleg01.${lead}`, `lowerleg01.${lead}`, `foot.${lead}`));
        }
        last = step;
        for (const side of ['L', 'R']) if (hanging(s, side).w > 0.98) elbows.push(bend(`upperarm01.${side}`, `lowerarm01.${side}`, `wrist.${side}`));
      }
      checked.add(actor);
      assert.ok(knees.length > 3 && Math.max(...knees) < 28, `${id} ${actor} lands on a knee bent ${Math.max(...knees).toFixed(0)}°`);
      assert.ok(!elbows.length || Math.max(...elbows) < 45, `${id} ${actor} walks with an elbow bent ${Math.max(...elbows).toFixed(0)}°`);
    }
  }
  assert.deepEqual([...checked].sort(), ['orange', 'qa', 'red']);
});

function ahead(s, p) {
  return (p.x - s.x) * Math.sin(s.yaw) + (p.z - s.z) * Math.cos(s.yaw);
}

test('the inspector steps over the air lines by the quality desk, never on them', () => {
  for (const { id } of SCENARIOS) {
    const tl = getTimeline(id);
    for (const [who, { segs }] of Object.entries(tl.actors)) for (const seg of segs.filter((s) => s.kind === 'walk')) {
      for (let t = seg.t0; t <= seg.t1; t += 1 / 30) {
        const s = samplePose(tl, who, t);
        for (const foot of Object.values(s.feet)) {
          if (Math.abs(foot.pitch || 0) > 0.02 || foot.y > 0.004) continue;
          const f = fwdOf(foot.yaw ?? s.yaw);
          for (let k = -0.07; k <= 0.21; k += 0.02) for (const line of FLOOR_LINES) for (let j = 1; j < line.length; j++) {
            const x = foot.x + f.x * k - line[j - 1][0], z = foot.z + f.z * k - line[j - 1][1], vx = line[j][0] - line[j - 1][0], vz = line[j][1] - line[j - 1][1];
            const u = Math.min(1, Math.max(0, (x * vx + z * vz) / (vx * vx + vz * vz)));
            assert.ok(Math.hypot(x - u * vx, z - u * vz) > 0.058, `${id} ${who} treads on a line at ${t.toFixed(2)} s`);
          }
        }
      }
    }
  }
});
