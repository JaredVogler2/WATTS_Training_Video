// Where the mechanic looks, for the moving pool of light on the work.
import { getBaseTimeline } from '../../static/js/scenarios/index.js';
import { samplePose } from '../../static/js/core/poses.js';
const tl = getBaseTimeline(process.argv[2]);
const targets = Array.from({ length: 24 * tl.duration }, (_, j) => {
  const { look } = samplePose(tl, tl.primary, j / 24);
  return look ? [look.x, look.y, look.z] : [0, 0, 0];
});
process.stdout.write(JSON.stringify(targets));
