# Rebuilding the training films

These are authoring tools. A viewer needs an H.264 browser. Posit Connect only
needs the Flask environment in the top-level requirements file and the files
listed in the manifest. Run the commands below **from Training_2028** on a
separate production machine. Keep raw frames and streams outside static/.

## Shipped media

The cinematic track for each scenario is an offline render of the 2027 scene
and pose data at 960 × 540, 15 frames per second. The full-length renders use
a separate OpenGL shader with directional shadows. The second hole in Level 1
has a five-second Blender 4.3 Cycles insert and an updated camera track.
At this rate one frame spans about 67 ms. The assignment of elements, cues
and grading still uses the exact scenario times. No answers are baked into
the movie. Audio is synthesized by the existing player.

The films are a first production pass. The low-poly avatars, simplified shading,
tool details and the 15 fps cadence remain visible. The exporter handles textured
meshes, instancing and skinning. It does not translate the Three.js shader
patches, floor decals, chip particles or every procedural lighting effect. The
hose is present in the Cycles insert and live drill views. For a finished
photorealistic production budget for new character assets, review against real
shop references, and rerender the full scenes on a GPU workstation. Validate
every operation and the soundtrack with an instructor before scored use.

## Offline environment

Use Python 3.11+, NumPy, Pillow, Playwright for Python, ModernGL, an EGL driver
and FFmpeg with libx264 and ffprobe. The insert also uses Blender and the
Intel Open Image Denoise CLI. CHROMIUM can point at a system Chromium instead
of Playwright's installed browser. Large intermediate files need several GB.

```sh
python -m pip install numpy Pillow playwright moderngl
python -m playwright install chromium
mkdir -p ../film-work
for n in 1 2 3; do
  python scripts/film/sample.py "$n" "../film-work/level-$n.bin" --fps 15
  python scripts/film/render.py "../film-work/level-$n.bin" "static/film/level-$n.mp4" --width 960
done
```

The sampler opens a loopback server only while building and uses the existing
unmapped scenario. The binary stream contains little-endian geometry, texture
updates, camera and joint matrices, object transforms and visibility per
frame. `frames.py` reads it. The JSON sidecar stores label positions at each
frame in thousandths of the unletterboxed image, in actor order. The player
handles letterboxing and calculates the minimap independently from the script.

## Level 1 insert

This specific shot follows hole two from 91.3 to 96.3 seconds. The Cycles
importer rebuilds the scene in memory from the exported poses. It uses the
local HDR, area lights, and a curved hose on the drill. The low sample count
below reproduces the CPU build. Raise it for final production. Use empty frame
folders when changing an asset or the camera.

```sh
python scripts/film/sample.py 1 ../film-work/detail.bin --start 91.3 --seconds 5 --view close --fps 15
blender -b --python-exit-code 1 -P scripts/film/cycles.py -- ../film-work/detail.bin ../film-work/raw 4 768
python scripts/film/denoise.py ../film-work/raw ../film-work/clean --cli oidnDenoise
python scripts/film/master.py static/film/level-1.mp4 ../film-work/clean ../film-work/detail.json ../film-work/master.mp4
cp ../film-work/master.mp4 static/film/level-1.mp4
cp ../film-work/master.json static/film/level-1.json
python scripts/write_manifest.py
```

For a full Cycles pass, supply the whole level stream to cycles.py with
a fresh frame directory. Increase samples and width, then encode the numbered
PNGs at the sampler's fps. Copy the matching JSON under the movie's basename.
A different camera also requires fresh label coordinates. Review materials,
transparency, animated textures and lighting in each shot before publishing.
Use `-movflags +faststart`, yuv420p and a one-second keyframe interval. Example
for a new 30 fps stream sampled with `--fps 30` and rendered at 1920 × 1080:

```sh
ffmpeg -framerate 30 -i ../film-work/full/%05d.png -c:v libx264 -crf 18 -pix_fmt yuv420p -g 30 -movflags +faststart ../film-work/full.mp4
```

A higher resolution master may exceed source-host file limits. Stage it with
the deployment bundle if necessary. Keep media same-origin behind the same
Connect access controls. Check byte ranges on the published URL.

Rebuild footage after changes to actions, choreography or timing. Answer mapping,
classification edits, splitting and merging leave the original poses unchanged
and need no rebuild. Check durations, seek every review boundary and run
the startup checks after replacing any movie.
