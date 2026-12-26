import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from '../../static/vendor/three.min.js';
import { SCENARIOS, getTimeline } from '../../static/js/scenarios/index.js';
import { TOOL, propState, samplePose } from '../../static/js/core/poses.js';
import { PART_FACE, WORKPIECES, fastenerOffset, holePoint } from '../../static/js/core/layout.js';
import { TOOL_META } from '../../static/js/render/toolmeta.js';
import { seat, torchIn } from '../../static/js/render/hand.js';
import { stageFor } from './live-pack.mjs';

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
          const face = holePoint(tl.workpiece, i, (panel ? PART_FACE.panel + 0.002 : PART_FACE.strap) + offset);
          assert.equal(propState(tl, tool, t).mode, 'hand');
          assert.ok(tip.distanceTo(V(face)) < 0.001, `${tool} left hole ${+i + 1} at ${t}s`);
        }
      }
    }
  });

  test(`${id} keeps each tool on one connected wrist throughout the study`, () => {
    const tl = getTimeline(id), stage = stageFor(tl);
    const items = Object.entries(tl.props).map(([name, p]) => [name, TOOL_META[p.kind].handle]);
    const previous = new Map();
    let aimed = 0;
    for (let f = 0; f <= tl.duration * 30; f++) {
      const t = f / 30;
      stage.setTime(t);
      const hands = new Set();
      for (const [name, handle] of items) {
        const st = stage.props[name];
        if (st?.mode !== 'hand') { previous.delete(name); continue; }
        const side = st.hand, key = st.actor + side, where = `${name}, ${key} at ${t}s`;
        assert.ok(!hands.has(key), 'Two props in one hand: ' + where);
        hands.add(key);
        if (!handle) continue;
        const human = stage.humans[st.actor], arm = human.arms.find((a) => a.side === side), s = stage.samples[st.actor];
        const { grip } = human.hands[side], node = stage.tools[name];
        assert.ok(grip, 'Nobody holds ' + where);
        const { mid: elbow, end, along, center } = grip, forearm = end.clone().sub(elbow);
        assert.ok(near(forearm.length(), arm.l2), 'Forearm stretched: ' + where);
        // The person's arm really ends where the grip says it does.
        assert.ok(human.pos[human.index.get(`wrist.${side}`)].distanceTo(end) < 1e-6, where);
        assert.ok(forearm.angleTo(along) < 1.2, 'A wrist bends back about 70 degrees at most: ' + where);
        assert.ok(handle.clone().applyQuaternion(node.quaternion).add(node.position).distanceTo(center) < 1e-6, 'Handle left the fist: ' + where);
        // A tool handle sits in the closed fist, a torch slantwise across the palm: each at the one place its grip was solved for.
        const at = seat(arm, handle.grip), inFist = handle.grip.slant ? torchIn(arm, handle.grip).c.length() : Math.hypot(at.along, at.normal);
        assert.ok(near(center.distanceTo(end), inFist), where);
        const aim = s.tool[side] ? V(s.tool[side]).normalize() : null;
        if (aim && (s.aimWeight?.[side] ?? 1) === 1) {
          aimed++;
          // A flashlight only points at the work, so it may give way a little to keep the arm natural.
          const slack = tl.props[name].kind === 'flashlight' ? 0.02 : 0.0001;
          assert.ok(node.position.distanceTo(V(s.hands[side])) < slack, 'Moved off target: ' + where);
          assert.ok(new Vector3(0, 0, 1).applyQuaternion(node.quaternion).dot(aim) > 0.99999, where);
        }
        const prev = previous.get(name), orientation = new Quaternion().copy(human.rot[human.index.get(`wrist.${side}`)]);
        if (prev?.key === key) {
          assert.ok(orientation.angleTo(prev.orientation) < 0.35, `Palm turned ${orientation.angleTo(prev.orientation).toFixed(2)} rad: ` + where);
          assert.ok(prev.end.distanceTo(end) < 0.12, 'Wrist jumped: ' + where);
        }
        previous.set(name, { key, end: end.clone(), orientation });
      }
    }
    assert.ok(aimed > 100, 'Expected aimed hand tools');
  });
}
