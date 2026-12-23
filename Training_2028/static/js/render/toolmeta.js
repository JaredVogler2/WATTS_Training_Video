/**
 * What the choreography needs to know about each hand tool: where the palm closes (`handle`,
 * measured from the working axis), how the tool lies on a surface (`rest`) and where it rides in the
 * carry tote. Models in tools.js are built around these numbers, so a bit still lands on its hole.
 */
import { Vector3 } from '../../vendor/three.min.js';

const HALF = Math.PI / 2;
const h = (y, z) => new Vector3(0, y, z);
export const TOOL_META = {
  drill: { handle: h(-0.0862, -0.0512), rest: { y: 0.0425, rz: HALF } },
  driver: { handle: h(-0.0888, -0.05), rest: { y: 0.0425, rz: HALF } },
  sealgun: { handle: h(-0.0812, -0.0512), rest: { y: 0.035, rz: HALF } },
  wrench: { handle: h(-0.0638, 0), rest: { y: 0.0225, rz: HALF } },
  cutter: { handle: h(-0.0625, -0.0125), rest: { y: 0.025, rz: HALF } },
  flashlight: { handle: Object.assign(h(0, 0.0125), { torch: { r: 0.0152, slant: 0.5 } }), rest: { y: 0.025, rx: 0, rz: HALF } },
  tablet: { rest: { y: 0.006, rx: 0, rz: 0 } },
  tote: { rest: { y: 0.23, rx: 0, rz: 0 } },
  panel: { rest: { y: 0, rx: 0, rz: 0 } },
  bitcase: { rest: { y: 0.025, rx: 0, rz: 0 } },
  oversize: { rest: { y: 0.025, rx: 0, rz: 0 } },
  hikit: { rest: { y: 0.056, rx: 0, rz: 0 } },
  boltkit: { rest: { y: 0.056, rx: 0, rz: 0 } },
};

// Tote coordinates relative to the carry bar.
export const TOTE_POSES = {
  drill: [0.106, -0.158, 0.058, 0, -HALF, -HALF],
  driver: [0.101, -0.158, 0.073, 0, -HALF, -HALF],
  sealgun: [0.043, -0.018, 0.098, -0.8, -HALF, -HALF],
  bitcase: [-0.105, -0.181, -0.067],
  hikit: [-0.104, -0.089, -0.07],
  boltkit: [-0.104, -0.151, -0.07],
  wrench: [0.044, -0.062, -0.102, 0, -HALF, 0],
  cutter: [0.186, -0.066, 0.09, 0, -HALF, -HALF],
};
