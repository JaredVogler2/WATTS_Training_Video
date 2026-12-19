import test from 'node:test';
import assert from 'node:assert/strict';
import { StudyClock, Film } from '../../static/js/ui/film.js';

function decoder() {
  return { currentTime: 0, paused: true, ended: false,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; } };
}
test('decoder is authoritative through playback, pause, seeks and speed changes', () => {
  const clock = new StudyClock(-6, 409, assert.fail);
  const v = decoder();
  clock.attach(v);
  clock.play();
  assert.equal(v.paused, true);
  clock.wall -= 6100;
  assert.equal(clock.tick(), 0);
  assert.equal(v.paused, false);
  clock.wall -= 8000;
  assert.equal(clock.now(), 0);
  v.currentTime = 13.21;
  assert.equal(clock.now(), v.currentTime);
  clock.setSpeed(4);
  assert.equal(v.playbackRate, 4);
  clock.seek(94);
  assert.equal(v.currentTime, 94);
  clock.pause();
  assert.equal(v.paused, true);
  clock.attach(null);
  assert.equal(clock.now(), 94);
  clock.seek(173);
  clock.attach(v);
  assert.equal(v.currentTime, 173);
  clock.play();
  v.ended = true;
  v.currentTime = 409;
  assert.ok(clock.tick() >= 409);
  assert.equal(clock.onFilm, false);
  assert.equal(clock.playing, true);
  clock.pause();
});
test('name anchors follow letterboxing in wide and narrow views', () => {
  const film = new Film({ videoWidth: 960, videoHeight: 540 }, {});
  film.track = { fps: 1, actors: ['red'], tags: [[250,500],[-500,-500]] };
  film.t = -6;
  const pt = {};
  film.resize(1600,540);
  film.anchor('red',pt);
  assert.deepEqual(pt,{x:560,y:270,visible:true});
  film.resize(960,800);
  film.anchor('red',pt);
  assert.deepEqual(pt,{x:240,y:400,visible:true});
  film.t = 2;
  film.anchor('red',pt);
  assert.equal(pt.visible,false);
});
