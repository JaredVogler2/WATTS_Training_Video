import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion } from '../../static/vendor/three.min.js';
import { SCENARIOS, getTimeline } from '../../static/js/scenarios/index.js';
import { BODY, TOOL, propState, samplePose, skeleton } from '../../static/js/core/poses.js';
import { WORKPIECES, fastenerOffset, holePoint } from '../../static/js/core/layout.js';
import { solveGrip } from '../../static/js/render/character.js';
import { handleOffset } from '../../static/js/render/tools.js';

const V = (p) => new Vector3(p.x, p.y, p.z);
const near = (a, b) => Math.abs(a - b) < 1e-6;

// Include pickups, swaps and stowing, not just the frames when the motor is running.
for (const { id } of SCENARIOS) {
  test(`${id} keeps the socket on the fastener until the drive finishes`, () => {
    const tl = getTimeline(id);
    const panel = WORKPIECES[tl.workpiece].kind === 'panel';
    const tool = panel ? 'driver' : 'wrench';
    for (const [i, state] of Object.entries(tl.work.holes)) {
      for (const drive of [state.collar, state.collar2]) {
        if (!drive) continue;
        for (let frame = 0; frame <= 30; frame++) {
          const progress = frame / 30;
          const t = drive[0] + progress * (drive[1] - drive[0]);
          const s = samplePose(tl, tl.primary, t);
          const tip = V(s.hands.R).addScaledVector(V(s.tool.R).normalize(), TOOL[tool]);
          const offset = fastenerOffset(panel, progress, state.bad && drive === state.collar);
          const face = holePoint(tl.workpiece, i, (panel ? 0.022 : 0.0065) + offset);
          assert.equal(propState(tl, tool, t).mode, 'hand');
          assert.ok(tip.distanceTo(V(face)) < 0.001, `${tool} left hole ${+i + 1} at ${t}s`);
        }
      }
    }
  });

  test(`${id} keeps each tool on one connected wrist throughout the study`, () => {
    const tl = getTimeline(id);
    const items = Object.entries(tl.props).map(([name, p]) => [name, handleOffset(p.kind)]);
    const previous = new Map();
    let aimed = 0;
    for (let f = 0; f <= tl.duration * 30; f++) {
      const t = f / 30;
      const hands = new Set();
      for (const [name, handle] of items) {
        const st = propState(tl, name, t);
        if (st?.mode !== 'hand') { previous.delete(name); continue; }
        const side = st.hand;
        const key = st.actor + side;
        const where = `${name}, ${key} at ${t}s`;
        assert.ok(!hands.has(key), 'Two props in one hand: ' + where);
        hands.add(key);
        if (!handle) continue;
        const s = samplePose(tl, st.actor, t);
        const k = skeleton(s);
        const shoulder = V(k['shoulder' + side]);
        const forward = V(k.fwdT).projectOnPlane(V(k.spineDir)).normalize();
        const pole = V(k.spineDir).negate().addScaledVector(forward, -0.35).addScaledVector(V(k.rightT), side === 'R' ? 0.75 : -0.75);
        const aim = s.tool[side] ? V(s.tool[side]).normalize() : null;
        const target = V(s.hands[side]);
        const grip = solveGrip(shoulder, target, pole, forward, aim, handle, side, s.aimWeight?.[side]);
        const { elbow, end, frame, rotation, center, origin } = grip;
        const forearm = end.clone().sub(elbow);
        const palm = new Vector3().setFromMatrixColumn(frame, 1);
        assert.ok(near(shoulder.distanceTo(elbow), BODY.upperArm) && near(forearm.length(), BODY.elbowToWrist), where);
        assert.ok(forearm.angleTo(palm) < 0.72, 'Bent wrist: ' + where);
        assert.ok(near(handle.clone().applyQuaternion(rotation).add(origin).distanceTo(center), 0), where);
        assert.ok(near(center.distanceTo(end), Math.hypot(0.065, 0.029)), where);
        if (aim && (s.aimWeight?.[side] ?? 1) === 1) {
          aimed++;
          assert.ok(origin.distanceTo(target) < 0.0001, 'Moved off target: ' + where);
          assert.ok(new Vector3(0, 0, 1).applyQuaternion(rotation).dot(aim) > 0.99999, where);
        }
        const prev = previous.get(name);
        const orientation = new Quaternion().setFromRotationMatrix(frame);
        if (prev?.key === key) {
          assert.ok(orientation.angleTo(prev.orientation) < 0.35, 'Palm flipped: ' + where);
          assert.ok(prev.end.distanceTo(end) < 0.12, 'Wrist jumped: ' + where);
        }
        previous.set(name, { key, end, orientation });
      }
    }
    assert.ok(aimed > 100, 'Expected aimed hand tools');
  });
}
