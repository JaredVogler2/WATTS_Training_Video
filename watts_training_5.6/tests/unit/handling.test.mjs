import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Quaternion, Vector3 } from '../../static/vendor/three.min.js';
import { getTimeline, SCENARIOS } from '../../static/js/scenarios/index.js';
import { propState, samplePose } from '../../static/js/core/poses.js';
import { Character } from '../../static/js/render/character.js';
import { buildHandling } from '../../static/js/render/handling.js';
import { SceneRenderer, TOTE_POSES } from '../../static/js/render/renderer.js';
import { buildTool } from '../../static/js/render/tools.js';

// Use the actual tool models, hand solver and renderer attachments without
// allocating textures or starting a browser for the painted inventory labels.
function sampler(tl) {
  const toolOrder = Object.keys(tl.props).filter(id => id in TOTE_POSES || id === 'tote');
  const tools = {};
  const document = globalThis.document;
  try {
    globalThis.document = { createElement: () => ({ getContext: () => ({ fillText() {}, fillRect() {} }) }) };
    for (const id of toolOrder) tools[id] = buildTool(tl.props[id].kind);
  } finally {
    if (document === undefined) delete globalThis.document;
    else globalThis.document = document;
  }
  const hand = () => ({ pos: new Vector3(), dir: new Vector3(), quat: new Quaternion() });
  const actor = {
    rootPos: new Vector3(), headPos: new Vector3(), hands: { L: hand(), R: hand() },
    b: new Proxy({}, { get: (frames, name) => frames[name] ??= new Bone() }),
    blob: { position: new Vector3(), material: {} },
  };
  const context = { tl, tools, toolOrder, characters: { [tl.primary]: actor } };
  const stage = buildHandling(tl, tools, TOTE_POSES);
  return (id, t) => {
    const sample = samplePose(tl, tl.primary, t);
    const props = {}, handles = {};
    for (const name of toolOrder) {
      const state = props[name] = propState(tl, name, t);
      if (state.mode === 'hand') handles[state.hand] = tools[name].userData.handle;
    }
    stage(sample, tl.primary, t);
    Character.prototype.update.call(actor, sample, handles);
    context.samples = { [tl.primary]: sample };
    SceneRenderer.prototype.updateTools.call(context, t, props);
    const mesh = tools[id];
    return { position: mesh.position.clone(), rotation: mesh.quaternion.clone(), sample, actor };
  };
}

for (const { id } of SCENARIOS) {
  test(id + ' keeps shelf, cart and tote handoffs continuous in either seek direction', () => {
    const tl = getTimeline(id);
    const at = sampler(tl);
    let count = 0;
    for (const [name, { keys }] of Object.entries(tl.props)) {
      for (let i = 1; i < keys.length; i++) {
        const pair = [keys[i - 1], keys[i]];
        if (!pair.some(k => k.mode === 'hand') || !pair.some(k => k.mode === 'at' || k.mode === 'in')) continue;
        const t = keys[i].t;
        const after = at(name, t);
        const before = at(name, t - 1e-5);
        const again = at(name, t);
        const label = name + ' at ' + t;
        assert.ok(after.position.distanceTo(before.position) < 0.0001, 'Position jump on ' + label);
        assert.ok(after.rotation.angleTo(before.rotation) < 0.001, 'Rotation jump on ' + label);
        assert.ok(after.position.equals(again.position) && after.rotation.equals(again.rotation), 'Seek drift on ' + label);
        count++;
      }
    }
    assert.ok(count >= 12);
  });

  test(id + ' keeps the glove on the handle, then clear of the chuck during the motor test', () => {
    const tl = getTimeline(id);
    const at = sampler(tl);
    const check = tl.loops.find(loop => loop.kind.endsWith('-test'));
    const tool = check.kind.split('-')[0];
    const pickup = tl.props[tool].keys.filter(k => k.mode === 'hand' && k.t < check.t0).at(-1);
    let last;
    for (let frame = 0; frame <= (check.t1 - pickup.t) * 60; frame++) {
      const t = pickup.t + frame / 60;
      const { rotation, position, sample, actor } = at(tool, t);
      const grip = actor.hands.R.grip;
      assert.ok(grip && grip.center.distanceTo(sample.hands.R) < 0.0001, 'Handle missed at ' + t);
      assert.ok(grip.end.distanceTo(grip.elbow) < 0.271, 'Forearm overstretched at ' + t);
      if (last) {
        assert.ok(last.rotation.angleTo(rotation) < 0.1, 'Tool snapped at ' + t);
        assert.ok(last.position.distanceTo(position) < 0.04, 'Tool jumped at ' + t);
      }
      if (t >= check.t0) {
        assert.ok(sample.cradleZ <= 0.019);
        assert.equal(Math.abs(sample.cradleRoll), 0);
      }
      last = { position, rotation };
    }
  });
}
