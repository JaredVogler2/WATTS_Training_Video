# Training 2029 production notes

The source edition is Training_2028 at `aeba40e4395f4cc41d59f25aadedd547a15d122b`.
Use that sibling directory for the composite build. All paths below start in
Training_2029. Only the Flask application and its local assets are deployed.

## Level 1 at the drill

The original shot spans frames 2352 through 2579 inclusive. The images below
show the film at 101 seconds, with the 2028 base above the 2029 composite.
The original H.264 image already includes the worker, drill, cloth, shadows,
lens blur, floor and hall. The new pass changes light distribution, the
response of the shadows and highlights, and fasteners outside the working
strip. The original holes and instructional markers stay in place.

![Original film](film-before.jpg)
![2029 composite](film-after.jpg)

The [aircraft riveting photograph](https://commons.wikimedia.org/wiki/File:Riveting_team2.jpg)
shows concentrated light across the hands, a bright tool edge and a dark
surround. The training scene needs readable surroundings, so the key light
falls off gently and the hall keeps its existing illumination. The film's
key follows the head track. A second pool follows the smoothed work target
from the scenario. Fastener rings use projected tangent vectors on the
2.9 m radius barrel and a paint matte, which can lose detail in shadow.
The matte is an approximation and lacks a true depth buffer.

### Interactive scene

![Original interactive framing](live-before.png)
![Revised interactive framing](live-after.png)

The [four-frame camera check](contact.jpg) samples 99 seconds, the
following frame, 102 seconds and the last tenth of a second before the cut.
These live captures document the framing before the final sleeve fill.

### Fresh 1080p comparison

The separate scene renderer used the original tripod coordinates for
[the first pass](scene-99.jpg). The revised pass samples background depth
over a disk and rejects foreground samples, preserving the outline of the
worker and the drill. Reflected light from below softens the sleeve shadow.
Compare [frame 2376](focus-99.jpg) and [frame 2377](focus-next.jpg).
These are selected scene renders. The movie above is the composite.

![High-quality 3D capture at 99 seconds](focus-99.jpg)

The grip conforms to the drill taper. Fingers close on the trigger during
the programmed tool loops. Blink timing, eye motion and jaw tension depend
on study time. The light responds to the distance between the gloves, tool
and panel. Live aircraft rings use arc length and screen derivatives.
The original skin, hair meshes, outfits, drape data and walking engine remain
in use. Hair aliasing and simplified skin are most visible on low quality.

## All three film comparisons

Run `python scripts/build/compare29.py` to regenerate these pairs and sample
every adjacent frame in the drilling shot. Every pair has 2028 on the left
and the 2029 composite on the right.

![Level 1 at 101 seconds](pair-1.jpg)
![Level 2 at 91 seconds](pair-2.jpg)
![Level 3 at 107 seconds](pair-3.jpg)

Across the 227 adjacent frame pairs the mean absolute luma change at
320 × 180 was 1.055 levels in the source and 1.118 in the composite.
Both peaked at frame 2564, at 3.087 and 3.240 respectively. This check
can detect large discontinuities but cannot rule out local shimmer.

## Rebuild the distributed composites

Use Python 3.11 or 3.12 with NumPy and SciPy, Node 22+, a C++17 compiler
(g++ on Linux), FFmpeg with libx264 and ffprobe. The finishing pass uses
little-endian raw arrays. Use a separate writable cache per concurrent build.

```sh
W="$HOME/watts-2029"
python scripts/build/composite.py "$W" --pilot
python scripts/build/composite.py "$W"
python scripts/check_films.py --decode
python scripts/write_manifest.py
python scripts/write_manifest.py --check
```

The pilot writes a 228-frame candidate only. The full command replaces each
2029 movie after concatenation and checks for frame count and file size.
It accepts a subset such as `level-2 level-3`. A restart reuses completed
48-second chunks under a digest of the input movie, source code and track.
A partial chunk is overwritten on restart. Keep the original JSON tracks.
The output uses 24 fps, square pixels, BT.709, H.264 High 4:2:0, a maximum
two-second GOP and front-loaded MP4 metadata. Keeping the 1600 × 900 source
resolution avoids scaling and leaves more bits for motion.

## Fresh scene capture

This separate path loads geometry, draped cloth and texture packs from
`static/assets/live`. It blocks requests for movies. It needs npm dependencies
and Chromium with WebGL 2. Use a GPU for production. Software rendering on a
shared CPU takes seconds to minutes per frame. The browser uses only local
files. It produces JPEG frames at quality 0.98. This path has its own
lighting and differs from the offline Embree renderer in depth of field,
background crew, hair and motion blur.

```sh
npm ci
npx playwright install chromium
python scripts/build/take29.py "$W" level-1
node scripts/build/capture.mjs "$W" level-1 2352 2580 1920 high
node scripts/build/capture.mjs "$W" level-1
```

Set CHROMIUM_PATH to select an installed Chromium. The capture script prints
its output folder and accepts a half-open frame range. Only finished frames
are renamed into place. On the same hardware repeat the command to resume.
A different source, resolution, quality or camera plan selects a new cache.
Use a fresh cache after upgrading Chromium, changing drivers or changing
the capture script. Keep enough space for all frames and intermediate takes.

Pass the printed frame directory to
`python scripts/build/encode29.py FRAME_DIRECTORY "$W/candidates"`.
It requires a complete set and writes a two-pass H.264 candidate and its
associated overlay track. Repeat for levels 2 and 3. Inspect each candidate
and install the matching MP4 and JSON together before running the delivery
checks and regenerating the manifest. Do not mix tracks from different takes.

For editable body, fabric and set generation see the [offline pipeline](../../scripts/build/README.md).
Blender 5.2 with MPFB data, garment simulation outputs, Embree build headers
and the original Cycles plates were unavailable in the rendering environment.
The packaged scene and original films are sufficient for the two paths above.
