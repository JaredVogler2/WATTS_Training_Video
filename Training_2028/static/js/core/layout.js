/**
 * Factory floor layout shared by the timeline compiler (walk routes, timings) and the renderer
 * (where props are built). Units are meters, Y is up, the aircraft fuselage axis runs along X at
 * z = 0 and the camera normally looks from +Z. Plain objects only — no three.js here, so the
 * timeline can be built and tested in Node.
 *
 * Top view (x → right, z ↓ toward the camera):
 *
 *   z≈-0    ══════════════ fuselage (y center 3.9, radius 2.9) ═══════════════
 *   z 2–4.1   [stairs]=====WORK STAND PLATFORM (y 1.5)=====
 *   z 5–8.4   stairs_appr   bench   panel rack            (work area, yellow tape)
 *   z 7–10  crib  kiosk                                    QA desk
 *   z 13.6  ═════════════════════ walkway aisle ═════════════════════════════
 */

// The cockpit and wing root are positioned around the existing study station.
export const FUSELAGE = { yc: 3.9, r: 2.9, xNose: -25.1, xTail: 36.9 };

export const CRADLES = [-19.1, -7.5, 19];

export const PLATFORM = { x0: -17.6, x1: -11.8, z0: 2.0, z1: 4.1, h: 1.5 };

/** The other access docks, floor to top rail (docks in scripts/build/set.py). */
export const DOCKS = [
  { x0: -9.5, x1: -5.3, z0: 2.55, z1: 4.7, top: 3.5 },
  { x0: -21.5, x1: -4.5, z0: -5.3, z1: -2.95, top: 5.8 },
  { x0: 19.5, x1: 33.5, z0: 2.9, z1: 6.2, top: 9.8 },
];

/** Stairs climb from the floor at x = x0 up to the platform at x = x1 (toward +x). */
export const STAIRS = { x0: -19.8, x1: -17.6, z0: 3.15, z1: 4.05, risers: 8 };

/** The sloping part of the stairs' two handrails, along its middle (built in scripts/build/set.py). */
export const HANDRAIL = { z0: 3.118, z1: 4.082, x0: -19.64, x1: -17.74, y0: 1.029, slope: 0.7183, r: 0.0215 };

export const WORK_AREA = { x0: -22.0, x1: -10.6, z0: 1.2, z1: 8.4 };

export const KIOSK = { x: -22.45, z: 9.4, facing: Math.PI / 2 }; // screen faces +x
export const CRIB = { x: -27.7, z: 7.6, w: 3.6 }; // shelving face at x ≈ -27.4, facing +x
export const BENCH = { x: -17.6, z: 6.8, w: 1.6, d: 0.7, h: 0.92 };
export const PANEL_RACK = { x: -14.6, z: 7.55 };
export const QA_DESK = { x: -6.3, z: 10.4 };

const yawTo = (dx, dz) => Math.atan2(dx, dz);
export const FACE = { px: Math.PI / 2, nx: -Math.PI / 2, pz: 0, nz: Math.PI };

/** Named stand points. `facing` is the yaw an actor turns to when they stop there. */
export const NODES = {
  start: { x: -16.0, z: 13.6, facing: FACE.nx },
  aisle_w: { x: -25.0, z: 13.6 },
  aisle_far_w: { x: -36.0, z: 13.6, facing: FACE.nx },
  aisle_e: { x: -9.0, z: 13.6 },
  aisle_far_e: { x: 3.0, z: 13.6, facing: FACE.px },
  kiosk: { x: -21.75, z: 9.4, facing: FACE.nx },
  crib: { x: -26.75, z: 7.6, facing: FACE.nx },
  wa_n: { x: -19.4, z: 9.0 },
  wa_ne: { x: -11.0, z: 9.1 },
  wa_s: { x: -17.3, z: 5.2 },
  stairs_appr: { x: -21.0, z: 5.2 },
  stairs_bot: { x: -20.35, z: 3.6, facing: FACE.px },
  stairs_top: { x: -17.35, z: 3.6, facing: FACE.px },
  bench: { x: -17.6, z: 6.24, facing: FACE.pz },
  rack: { x: -14.6, z: 6.95, facing: FACE.pz },
  qa_desk: { x: -7.05, z: 10.4, facing: FACE.px },
  p_mid: { x: -16.2, z: 3.72 },
  work: { x: -14.6, z: 3.36, facing: FACE.nz },
  qa_spot: { x: -14.6, z: 3.52, facing: FACE.nz },
  standby: { x: -12.75, z: 3.42, facing: FACE.nx },
  red_panel: { x: -14.0, z: 3.36, facing: FACE.nz },
  orange_hold: { x: -15.65, z: 3.36, facing: FACE.nz },
  orange_start: { x: -2.0, z: 13.6, facing: FACE.nx },
  qa_wait: { x: -16.65, z: 3.71, facing: FACE.px, look: { x: -14.47, y: 2.9, z: 2.75 } }, // a step aside, with the work in view
};

/** Undirected walk graph. `stairs: true` edges are climbed slowly. */
export const EDGES = [
  ['aisle_far_w', 'aisle_w'], ['aisle_w', 'start'], ['start', 'aisle_e'], ['aisle_e', 'aisle_far_e'],
  ['aisle_e', 'orange_start'], ['orange_start', 'aisle_far_e'],
  ['start', 'kiosk'], ['aisle_w', 'kiosk'], ['aisle_w', 'crib'], ['kiosk', 'crib'],
  ['kiosk', 'wa_n'], ['crib', 'wa_n'], ['crib', 'stairs_appr'], ['kiosk', 'stairs_appr'],
  ['wa_n', 'stairs_appr'], ['wa_n', 'bench'], ['wa_n', 'wa_ne'], ['wa_n', 'aisle_w'], ['wa_n', 'start'],
  ['wa_ne', 'aisle_e'], ['wa_ne', 'qa_desk'], ['wa_ne', 'rack'], ['qa_desk', 'aisle_e'],
  ['bench', 'stairs_appr'], ['bench', 'wa_s'], ['rack', 'wa_s'], ['wa_s', 'stairs_appr'],
  ['stairs_appr', 'stairs_bot'],
  ['stairs_bot', 'stairs_top', { stairs: true }],
  ['stairs_top', 'p_mid'], ['p_mid', 'work'], ['p_mid', 'qa_spot'], ['p_mid', 'orange_hold'],
  ['p_mid', 'red_panel'], ['work', 'standby'], ['qa_spot', 'standby'], ['red_panel', 'standby'],
  ['work', 'red_panel'], ['work', 'orange_hold'], ['p_mid', 'qa_wait'], ['stairs_top', 'qa_wait'],
];

export const WALK_SPEED = 1.3; // m/s on the floor and platform
export const STAIR_SPEED = 0.75; // m/s horizontal while climbing

/** The power and air lines on the floor, from the stand to the floor box at the quality desk: corners as [x, z] (laid in scripts/build/set.py). */
export const FLOOR_LINES = [
  [[-11.5, 4.6], [-10.5, 6.4], [-9.6, 9.2], [-9.47, 10.45], [-9.47, 10.79]],
  [[-11.35, 4.7], [-10.2, 6.6], [-9.2, 9.1], [-9.33, 10.45], [-9.33, 10.79]],
];

/** Height of the walking surface at (x, z): floor, stairs tread or platform deck. */
export function groundHeight(x, z) {
  const inZ = (zz, a, b) => zz >= a - 0.05 && zz <= b + 0.05;
  if (x >= PLATFORM.x0 - 0.02 && x <= PLATFORM.x1 && inZ(z, PLATFORM.z0, PLATFORM.z1)) return PLATFORM.h;
  if (x > STAIRS.x0 && x < STAIRS.x1 && inZ(z, STAIRS.z0, STAIRS.z1)) {
    const run = (STAIRS.x1 - STAIRS.x0) / STAIRS.risers;
    const step = Math.min(STAIRS.risers, Math.floor((x - STAIRS.x0) / run) + 1);
    return (step / STAIRS.risers) * PLATFORM.h;
  }
  return 0;
}

export function insideWorkArea(x, z) {
  return x >= WORK_AREA.x0 && x <= WORK_AREA.x1 && z >= WORK_AREA.z0 && z <= WORK_AREA.z1;
}

// ── Fuselage surface helpers ─────────────────────────────────────────────────

/** Point on the near (+z) side of the fuselage at axial x and height y, with outward normal. */
export function fuselagePoint(x, y, out = 0) {
  const dy = y - FUSELAGE.yc;
  const z = Math.sqrt(Math.max(0, FUSELAGE.r * FUSELAGE.r - dy * dy));
  const n = { x: 0, y: dy / FUSELAGE.r, z: z / FUSELAGE.r };
  return { x, y: y + n.y * out, z: z + n.z * out, n };
}

/** Point on the fuselage from an arc offset v (meters along the surface) about a center height. */
export function fuselageArcPoint(x, yCenter, v, out = 0) {
  const phi = Math.asin((yCenter - FUSELAGE.yc) / FUSELAGE.r) + v / FUSELAGE.r;
  const n = { x: 0, y: Math.sin(phi), z: Math.cos(phi) };
  const r = FUSELAGE.r + out;
  return { x, y: FUSELAGE.yc + r * n.y, z: r * n.z, n };
}

/** Workpieces: hole/fastener positions on the fuselage, keyed by workpiece id. */
export const WORKPIECES = {
  // Splice strap on the forward fuselage — Level 1 (6 holes) and Level 3 (4 holes).
  strap6: { kind: 'strap', cx: -14.6, cy: 2.86, len: 1.5, width: 0.14, holes: spaced(6, 0.22) },
  strap4: { kind: 'strap', cx: -14.6, cy: 2.86, len: 1.2, width: 0.14, holes: spaced(4, 0.26) },
  // Access panel — Level 2. u along x, v along the arc (both meters from the panel center).
  panel8: {
    kind: 'panel', cx: -14.6, cy: 2.98, w: 0.9, h: 0.62,
    holes: [
      { u: 0.36, v: 0.24 }, { u: 0.43, v: 0 }, { u: 0.36, v: -0.24 }, { u: 0, v: -0.24 },
      { u: 0, v: 0.24 }, { u: -0.36, v: 0.24 }, { u: -0.36, v: -0.24 }, { u: -0.43, v: 0 },
    ],
  },
};

/** How far the outer face of each finished part stands off the skin, in meters: a flush panel, a thin splice strap. */
export const PART_FACE = { panel: 0.0015, strap: 0.0032 };

function spaced(n, pitch) {
  return Array.from({ length: n }, (_, i) => ({ u: (i - (n - 1) / 2) * pitch, v: 0 }));
}

/** World position (and normal) of hole i on a workpiece, `out` meters off the skin. */
export function holePoint(wpId, i, out = 0) {
  const wp = WORKPIECES[wpId];
  const h = wp.holes[i];
  return fuselageArcPoint(wp.cx + h.u, wp.cy, h.v, out);
}

export function workpieceCenter(wpId, out = 0) {
  const wp = WORKPIECES[wpId];
  return fuselageArcPoint(wp.cx, wp.cy, 0, out);
}

export { yawTo };

// ── Fixture points the actors interact with ───────────────────────────────────

export const FIX = {
  // Where the palm hovers: the fingertips reach down to the keys from there.
  keyboard: { x: -22.07, y: 1.088, z: 9.4 },
  // The mouse on its tilted pad: its middle, which way it points, and the pad's own up.
  mouse: { x: -22.08, y: 1.016, z: 9.08, ahead: { x: -0.9857, y: -0.1188, z: 0.1197 }, up: { x: -0.1197, y: 0.9928, z: 0 } },
  kioskFloor: { x: -21.44, y: 0.016, z: 8.72 },
  badge: { x: -22.22, y: 1.2, z: 8.96 },
  monitor: { x: -22.4, y: 1.45, z: 9.4 },
  qaKeyboard: { x: -6.71, y: 1.096, z: 10.4 },
  qaTablet: { x: -6.65, y: 1.0235, z: 10.02 },
  qaMonitor: { x: -6.36, y: 1.42, z: 10.4 },
  // Tool crib shelving (front face at x = -27.45): shelf tops at 0.45 / 0.95 / 1.45 / 1.95. `yaw`: where a tool points, away from the arm that takes it.
  cribTote: { x: -27.28, y: 0.95, z: 7.6 },
  cribShelf: { drill: { x: -27.6, y: 1.45, z: 6.93, yaw: -Math.PI / 2 }, sealgun: { x: -27.6, y: 1.45, z: 7.94, yaw: -Math.PI / 2 },
    hikit: { x: -27.55, y: 0.95, z: 6.95 }, boltkit: { x: -27.55, y: 0.95, z: 6.95 },
    driver: { x: -27.6, y: 1.45, z: 6.93, yaw: -Math.PI / 2 }, oversize: { x: -27.6, y: 0.45, z: 7.3 } },
  shadow: { bitcase: { x: -27.4, y: 1.278, z: 8.55 }, wrench: { x: -27.4, y: 1.62, z: 8.8 },
    bitmissing: { x: -27.4, y: 1.278, z: 8.55 }, drawer: { x: -27.4, y: 0.75, z: 8.75 } },
  // Bench layout seen from the mechanic (facing +z): their right hand is toward −x. The tote stands lengthwise, the way it is carried.
  bench: { tote: { x: -17.72, y: BENCH.h, z: 6.84 }, drill: { x: -18.18, y: BENCH.h, z: 6.62 },
    bitcase: { x: -18.02, y: BENCH.h, z: 6.88 }, hikit: { x: -17.05, y: BENCH.h, z: 6.66 }, boltkit: { x: -17.05, y: BENCH.h, z: 6.66 },
    wrench: { x: -17.0, y: BENCH.h, z: 6.83 }, sealgun: { x: -17.30, y: BENCH.h, z: 6.72 },
    driver: { x: -18.18, y: BENCH.h, z: 6.62 }, cutter: { x: -17.0, y: BENCH.h, z: 6.83 } },
  rackPanel: { x: -14.6, y: 0.62, z: 7.42 },
};

/** Where a hand goes for a thing in the tote, from the middle of its bar: toward the end people stand at, up, and to their left. */
const IN_TOTE = { flat: [-0.1, -0.1, -0.067], wrench: [0.073, -0.148, 0.102], tool: [0.24, 0.02, -0.05] };
export function inTote(id, tote, rotY = 0) {
  const [near, up, left] = IN_TOTE[/case|kit/.test(id) ? 'flat' : id] || IN_TOTE.tool, c = Math.cos(rotY), s = Math.sin(rotY);
  return { x: tote.x + near * c + left * s, y: tote.y + 0.23 + up, z: tote.z - near * s + left * c };
}

/** How a hand lies on a mouse: from the wrist to the middle of the mouse, how high the bones of the wrist are over the pad, how the hand rises to the knuckles. */
export const MOUSE = { ahead: 0.122, wrist: 0.03, slope: 0.28 };

/** Boards and tops a hand has to go round: the height of each, the edge people stand at, which way it faces, and how far it runs.
 * Over some of them things are carried: how far their edging stands up. */
export const LEDGES = [
  { y: BENCH.h, lip: 0.02, edge: BENCH.z - BENCH.d / 2, axis: 'z', out: -1, from: BENCH.x - BENCH.w / 2, to: BENCH.x + BENCH.w / 2 },
  ...[0.95, 1.45].map((y) => ({ y, edge: -27.44, axis: 'x', out: 1, from: 5.9, to: 8.3 })),
  { y: 0.95, lip: 0, edge: -27.005, axis: 'x', out: 1, from: 7.33, to: 7.87 },
  { y: 0.75, edge: -27.45, axis: 'x', out: 1, from: 8.3, to: 9.3 },
];

/** Distance from the work surface to a panel screw head or a Hi-Lok collar, in meters.
 * A misaligned collar stops partway down. The tool and the part must follow the same travel. */
export function fastenerOffset(panel, progress, bad = false) {
  return panel ? 0.016 - progress * 0.013 : 0.02 - Math.min(progress, bad ? 0.55 : 1) * 0.0155;
}
