// Library covers, cut from the finished films: node scripts/thumbs.mjs   (needs ffmpeg)
import { execFileSync } from 'node:child_process';

// Study seconds. The picture under each card shows what that level is about.
const COVERS = { 'level-1': 105, 'level-2': 98, 'level-3': 198 };
for (const [id, t] of Object.entries(COVERS)) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', `static/film/${id}.mp4`, '-frames:v', '1', '-vf', 'scale=960:540:flags=lanczos', '-q:v', '3', `static/img/${id}.jpg`]);
  console.log('wrote', `static/img/${id}.jpg`);
}
