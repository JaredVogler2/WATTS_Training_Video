/**
 * Name tags of people standing close together: the first keeps its place and each later one rises
 * until it can be read. The lift grows with the sideways overlap, so no tag jumps as people pass.
 * @param {{x:number, y:number, w:number, h:number}[]} tags bottom center and size of each visible tag, in pixels; y is changed
 */
export function spreadTags(tags, gap = 3) {
  for (let i = 1; i < tags.length; i++) {
    const tag = tags[i];
    for (let j = 0; j < i; j++) {
      const other = tags[j], need = (tag.h + other.h) / 2 + gap;
      const across = (tag.w + other.w) / 2 + gap - Math.abs(tag.x - other.x), above = other.y - tag.y;
      if (across > 0 && above < need && above > -need) tag.y -= (need - above) * Math.min(1, across / 24);
    }
  }
  return tags;
}
