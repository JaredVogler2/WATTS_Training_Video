/**
 * What the choreography needs to know about each thing a hand takes: where the palm closes (`handle`,
 * measured from the working axis) and what it closes round, how the thing lies on a surface (`rest`: how high its
 * own zero is over it; a tool with a trigger lies on its left side, as a right hand takes it) and where it rides in the carry tote. Models in tools.js are built around these numbers, so a bit still lands on its hole.
 */
import { Vector3 } from '../../vendor/three.min.js';

const HALF = Math.PI / 2;
/** What a hand closes round: half its width, how far it reaches behind and before its middle, the radius of its corners, and how far the trigger stands off under which fingers. */
const bar = (r) => ({ side: r, back: r, front: r, round: r });
const h = (y, z, grip) => Object.assign(new Vector3(0, y, z), { grip });
export const TOOL_META = {
  drill: { handle: h(-0.0862, -0.0512, { side: 0.018, back: 0.025, front: 0.0215, round: 0.0165, trigger: { 2: 0.043 } }), rest: { y: 0.0313, rz: -HALF } },
  driver: { handle: h(-0.0888, -0.05, { side: 0.0188, back: 0.0252, front: 0.023, round: 0.017, trigger: { 2: 0.0455 } }), rest: { y: 0.0327, rz: -HALF } },
  sealgun: { handle: h(-0.0812, -0.0512, { side: 0.0176, back: 0.0254, front: 0.0212, round: 0.0162, trigger: { 2: 0.0425, 3: 0.0425 } }), rest: { y: 0.0392, rz: -HALF } },
  wrench: { handle: h(-0.0638, 0, { side: 0.0148, back: 0.0134, front: 0.0134, round: 0.0132 }), rest: { y: 0.0192, rz: HALF } },
  cutter: { handle: h(-0.0625, -0.0125, { side: 0.0174, back: 0.0228, front: 0.0212, round: 0.016, trigger: { 2: 0.0325, 3: 0.0325 } }), rest: { y: 0.0242, rz: -HALF } },
  flashlight: { handle: h(0, 0.0125, { r: 0.0152, slant: 0.5 }), rest: { y: 0.023, rx: 0, rz: HALF } },
  tablet: { rest: { y: 0.0093, rx: 0, rz: 0 } },
  tote: { bar: bar(0.0162), rest: { y: 0.23, rx: 0, rz: 0 } },
  panel: { rest: { y: 0, rx: 0, rz: 0 } },
  bitcase: { hold: 'lid', rest: { y: 0.0242, rx: 0, rz: 0 } },
  oversize: { hold: 'lid', rest: { y: 0.0242, rx: 0, rz: 0 } },
  hikit: { hold: 'wall', rest: { y: 0.0542, rx: 0, rz: 0 } },
  boltkit: { hold: 'wall', rest: { y: 0.0542, rx: 0, rz: 0 } },
};

/** Each thing as a few balls (x, y, z, radius) that fill it: whoever carries it keeps those off the body. */
const corners = (x, y, z, r) => [-1, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => y.flatMap((q) => [[a * x, q, b * z, r], [b * x, q, a * z, r]])));
export const ROOM = {
  drill: [[0, 0, -0.068, 0.026], [0, 0, -0.02, 0.03], [0, 0, 0.04, 0.03], [0, 0, 0.1, 0.023], [0, 0, 0.16, 0.012], [0, 0, 0.27, 0.005], [0, -0.13, -0.058, 0.019], [0, -0.18, -0.06, 0.014]],
  driver: [[0, 0, -0.066, 0.026], [0, 0, -0.01, 0.03], [0, 0, 0.05, 0.025], [0, 0, 0.1, 0.016], [0, 0, 0.2, 0.011], [0, 0, 0.26, 0.008], [0, -0.125, -0.052, 0.019], [0, -0.17, -0.055, 0.014]],
  sealgun: [[0, 0.01, -0.062, 0.031], [0, 0.01, 0, 0.032], [0, 0.01, 0.07, 0.032], [0, 0.01, 0.15, 0.032], [0, 0.007, 0.22, 0.014], [0, 0.004, 0.3, 0.009], [0, 0, 0.37, 0.005], [0, -0.16, -0.075, 0.02], [0, -0.16, -0.034, 0.02]],
  wrench: [[0, 0, 0, 0.019], [0, 0, 0.055, 0.011], [0, 0, 0.12, 0.012], [0, 0, 0.145, 0.01], [0, -0.125, 0, 0.012]],
  cutter: [[0, 0, -0.03, 0.024], [0, 0, 0.03, 0.025], [0, 0, 0.072, 0.021], [0, 0, 0.12, 0.011], [0, 0, 0.19, 0.006], [0, -0.115, -0.016, 0.019]],
  flashlight: [[0, 0, -0.065, 0.015], [0, 0, 0, 0.014], [0, 0, 0.07, 0.014], [0, 0, 0.15, 0.022]],
  tablet: corners(0.088, [0], 0.125, 0.008),
  hikit: corners(0.076, [-0.042, 0.022], 0.055, 0.012),
  boltkit: corners(0.076, [-0.042, 0.022], 0.055, 0.012),
  bitcase: corners(0.086, [0], 0.05, 0.022),
  oversize: corners(0.086, [0], 0.05, 0.022),
  tote: corners(0.236, [-0.066, -0.2], 0.156, 0.016),
};
/** The rim of the tote round its bar: half its length and width, how far it lies below the bar, how thick it is. */
export const RIM = { x: 0.24, z: 0.163, y: -0.06, r: 0.012 };

/** The handrail of the stand's stairs. */
export const RAIL = bar(0.0215);
/** A bare fist closes round nothing thicker than this. */
export const FIST = bar(0.011);

/**
 * How a hand has a thing without a handle, in that thing's own directions, for the right hand and seen with its front toward
 * the person. `at`: a point of the thing, `palm`: where that point lies seen from the wrist (along the palm, toward the
 * thumb, out of the palm), `along` and `normal`: which way the palm points and faces.
 */
const TILT = 0.62;
export const HOLDS = {
  // An open bin by its side wall: the palm outside, the thumb inside, the rim in the web between them.
  wall: { at: [0.0876, 0.032, 0.03], palm: [0.064, 0, 0.0192], along: [0, -Math.sin(TILT), -Math.cos(TILT)], normal: [-1, 0, 0], grip: { web: 0.064, angle: TILT, glass: 0.0224 } },
  // A flat case from above, across its narrow side.
  lid: { at: [-0.012, 0.0235, 0], palm: [0.098, 0, 0.036], along: [0, 0, -1], normal: [0, -1, 0], grip: { wide: 0.125, over: 0.036, along: 0.098, deep: 0.03, thumb: 0.03 } },
};

/**
 * Where things ride in the tote, seen from the middle of its bar: position, then rotation. Whatever has a trigger leans in
 * it nose down, its handle over the rim at one end, where a right hand gets round it; the wrench stands on its nose and
 * the end of its handle.
 */
const LEAN = 0.6;
export const TOTE_POSES = {
  drill: [0.2068, -0.039, 0.035, LEAN, -HALF, -HALF],
  driver: [0.197, -0.0445, 0.035, 0.66, -HALF, -HALF],
  sealgun: [0.172, 0.0188, 0.035, LEAN, -HALF, -HALF], // on the drill
  cutter: [0.197, 0.0204, 0.035, LEAN, -HALF, -HALF], // on the drill
  wrench: [0.03, -0.1008, 0.102, 0.74, -HALF, 0],
  bitcase: [-0.104, -0.1865, -0.067],
  hikit: [-0.115, -0.1565, -0.068],
  boltkit: [-0.115, -0.1565, -0.068],
};
/** The case and an open bin share one corner of it: how much higher the second of them lies on the first. */
export const STACKED = { bitcase: 0.0855, hikit: 0.0475, boltkit: 0.0475 };
/** How something rides in the tote. */
export function ridesAt(kind, st) {
  const at = (TOTE_POSES[kind] || [0, -0.12, 0]).slice();
  if (st.on) at[1] += STACKED[kind] || 0;
  return at;
}
/**
 * The straight way out of there on which it touches neither bar nor rim nor what it lies on, from then on it may go up:
 * a tool backwards until its nose is past the bar, the wrench more steeply because of the end wall, a box close beside the bar.
 */
const WAY_OUT = { sealgun: [0.19, 0.2], wrench: [0.12, 0.19], bitcase: [-0.03, 0.2], hikit: [-0.026, 0.2], boltkit: [-0.026, 0.2] };
export const wayOut = (kind, st) => (st.on ? [-0.05 + (kind === 'bitcase' ? 0 : 0.02), 0.2] : WAY_OUT[kind] || [0.13, 0.18]);
