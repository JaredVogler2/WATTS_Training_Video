/** Time formatting shared by the player, answer key and grading. */

/** 83.4 → "1:23" (or "1:23.4" with tenths); negative values get a leading minus. */
export function mmss(sec, tenths = false) {
  const neg = sec < 0;
  let s = Math.abs(sec);
  if (!tenths) s = Math.floor(s + 1e-6);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  const rs = tenths ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0');
  return `${neg ? '-' : ''}${m}:${rs}`;
}

export const secs = (v, d = 1) => `${v.toFixed(d)} s`;
export const mins = (v, d = 2) => `${(v / 60).toFixed(d)} min`;
export const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`;
