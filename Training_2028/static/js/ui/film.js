import { samplePose } from '../core/poses.js';

// The decoder owns time while on film. Countdown, postroll and live 3D use
// monotonic time. Attaching a new video or renderer never advances study time.
export class StudyClock {
  constructor(t, end, fail) {
    this.end = end;
    this.speed = 1;
    this.playing = false;
    this.fail = fail;
    this.seek(t);
  }
  now() {
    if (!this.playing) return this.t0;
    if (this.onFilm) return Math.min(this.end, this.video.currentTime);
    return this.t0 + (performance.now() - this.wall) * this.speed / 1000;
  }
  attach(video) {
    const t = this.now();
    this.pause();
    this.video = video;
    this.seek(t);
  }
  seek(t) {
    this.t0 = t;
    this.wall = performance.now();
    this.onFilm = !!this.video && t >= 0 && t < this.end;
    if (!this.video) return;
    this.video.playbackRate = this.speed;
    const target = Math.max(0, Math.min(this.end, t));
    if (Math.abs(this.video.currentTime - target) > 0.001) this.video.currentTime = target;
    if (this.playing && this.onFilm) this.startVideo();
    else this.video.pause();
  }
  startVideo() {
    const video = this.video;
    video.play().catch(err => {
      if (this.video === video && this.playing && this.onFilm && err.name !== 'AbortError') this.fail();
    });
  }
  tick() {
    if (this.video && this.playing) {
      if (this.onFilm && this.video.ended) this.seek(this.end);
      else if (this.t0 < 0 && this.now() >= 0) this.seek(0);
    }
    return this.now();
  }
  play() {
    if (this.playing) return;
    this.wall = performance.now();
    this.playing = true;
    if (this.onFilm) this.startVideo();
  }
  pause() {
    this.t0 = this.now();
    this.playing = false;
    this.video?.pause();
  }
  setSpeed(speed) {
    this.t0 = this.now();
    this.wall = performance.now();
    this.speed = speed;
    if (this.video) this.video.playbackRate = speed;
  }
}

export class Film {
  constructor(video, tl) {
    this.video = video;
    this.tl = tl;
    this.abort = new AbortController();
    this.samples = {};
  }
  async prepare(t) {
    const v = this.video;
    const { signal } = this.abort;
    const path = new URL('../../film/' + this.tl.id, import.meta.url);
    const labels = fetch(path + '.json', { signal }).then(response => {
      if (!response.ok) throw Error('Missing camera track');
      return response.json();
    });
    const ready = new Promise((resolve, reject) => {
      v.addEventListener('error', reject, { once: true, signal });
      signal.addEventListener('abort', reject, { once: true });
      v.addEventListener('loadedmetadata', () => {
        if (Math.abs(v.duration - this.tl.duration) > 0.05) return reject(Error('Film duration mismatch'));
        if (t > 0) v.currentTime = Math.min(t, this.tl.duration);
      }, { once: true, signal });
      v.addEventListener('canplay', resolve, { once: true, signal });
    });
    v.muted = true;
    v.src = path + '.mp4';
    const [track] = await Promise.all([labels, ready]);
    if (!(track.fps > 0) || !Array.isArray(track.tags) ||
        track.tags.length !== Math.round(this.tl.duration * track.fps) ||
        !Object.keys(this.tl.actors).every(id => track.actors.includes(id)) ||
        !track.tags.every(row => row.length === track.actors.length * 2 && row.every(Number.isFinite))) {
      throw Error('Camera track mismatch');
    }
    this.track = track;
    this.ready = true;
  }
  hasLead(seconds) {
    const b = this.video.buffered;
    return b.length > 0 && b.start(0) <= 0.05 && b.end(0) >= seconds;
  }
  resize(w, h) {
    this.w = w;
    this.h = h;
  }
  setTime(t) {
    if (this.t === t) return;
    this.t = t;
    for (const id of this.track.actors) this.samples[id] = samplePose(this.tl, id, t);
  }
  // Coordinates are thousandths of the uncropped frame. Account for the
  // letterboxing that changes when the answer sidebar opens or closes.
  anchor(id, out) {
    const { fps, tags, actors } = this.track;
    const row = tags[Math.min(tags.length - 1, Math.max(0, Math.floor(this.t * fps)))];
    const i = actors.indexOf(id) * 2;
    const aspect = this.video.videoWidth / this.video.videoHeight;
    const w = Math.min(this.w, this.h * aspect), h = w / aspect;
    out.x = (this.w - w) / 2 + row[i] * w / 1000;
    out.y = (this.h - h) / 2 + row[i + 1] * h / 1000;
    out.visible = i >= 0 && row[i] >= 0 && row[i] <= 1000 && row[i + 1] >= 0 && row[i + 1] <= 1000;
  }
  dispose() {
    this.abort.abort();
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }
}
