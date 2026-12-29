# How the pictures are built

The app needs none of this. It ships finished films and finished 3D files. Read this only to
change the hall, the people, the motion or the cameras.

For the distributed 2029 composites, cache management and the independent
WebGL capture path see [the edition notes](../../docs/2029/README.md).
The following describes the upstream offline pipeline for rebuilding assets.
It requires working files outside the Git tree.

The timeline is shared with the answer key. `static/js/scenarios` gives the
steps, `static/js/core` the timing and the poses, `static/js/render/human.js` the bodies. Re-render after changing motion or cameras and verify the associated tag tracks.

| Stage | Scripts | Result |
|---|---|---|
| People | `people.py` (Blender + MPFB), `extract.py`, `hair.py`, `scalp.py`, `wear.py` | bodies, hair, boots, gloves, caps |
| Clothing | `garments.py`, `fabric.py` | patterns cut from each body, weave, seams and wear. Shirts and trousers are painted without folds: every fold on them comes from the simulation, where a trim cut and firm cloth keep them few and soft |
| Fine wrinkles | `wrinkle.py`, `wrinkle.cpp` | creases too small for the simulation, baked into the thin mesh of the vest and of nothing else. They depend on no film, so a new simulation does not need them again |
| Hall and aircraft | `set.py`, `stock.py` (racks, carts, crates, engine), `job.py`, `props.py`, `kit.py`, `tex.py`, `mats.py` | the hall, the 787-9, the three workpieces, every tool |
| Background crew | `crew.js` (their take), `crew.txt` (who stands where, `crew-level-2.txt` and `crew-level-3.txt` dress and place them anew), `lite.mjs` | light copies of the three people in other clothes |
| Body shapes | `volumes.py` | how wide each dressed body is, so that arms keep clear of it (`static/assets/live/rigs.json`) |
| Motion | `poses.mjs`, `propdump.mjs`, `screendump.mjs` | every joint, tool and screen at 24 frames a second |
| Cloth | `sim_prep.py`, `drape.cpp`, `tuck.py`, `simall.sh` | the clothes, simulated through each whole film: trousers, the shirt over them, the vest over both. `tuck.py` keeps a tucked shirt inside its waistband and off the face of its belt, also in a deep bend |
| Film renderer | `pack.py`, `film.cpp` + `film.h`, `shade.h`, `bake.h` | ray traced people and tools (Embree) |
| Backgrounds | `plates.py`, `scene.py` (Blender Cycles) | one path traced picture of the empty hall per tripod |
| Cameras | `shots.py` | which tripod looks at what, when. Also the name tag tracks |
| Films | `master.py`, `look.py` | the shots, the color grade, the H.264 files |
| Live view | `cloth_basis.py`, `web.py`, `raster.py` | `static/assets/live`: meshes, baked light, compressed cloth motion |
| Checks | `flutter.py`, `pops.py`, `floating.py`, `sim_view.py` | clothes that tremble, sudden cloth movement, parts that touch nothing |

Fingers can change without a new cloth simulation: run `poses.mjs` alone. Anything that moves the
trunk or an arm needs the full order below. Cloth shows every jolt of the body as a flutter, so the
motion comes first: two unit tests (`natural-motion.test.mjs`, `weight.test.mjs`) hold it to what a
body of flesh can do. Only then look at the cloth itself.

After a change to the patterns in `garments.py`, run `wear.py` before `sim_prep.py`: the
simulation reads the finished body from it. After a change to the hall or the tools alone,
`python pack.py $W set` repacks only those and takes seconds. `set.py` notes the outlines of the
tools on the shadow board, so run `tex.py $W/set signs` after it. The background crew has its own
take: `simall.sh crew`. `lite.mjs` needs
the npm package `meshoptimizer` (`MESHOPT` names the folder's `package.json`).

Heads are built in this order, because each step looks at the ones before it: `fabric.py <who> …
skin` (color and pores), `wear.py` (cap and glasses), `hair.py` (grows round both), `scalp.py` (tints
the skin under the hair). Then the whole of `pack.py`, as the background crew has the same heads, and
`web.py … people` and `tex` for the live view.

Order after a change of motion:

```sh
W=/path/to/work; B=scripts/build; export WATTS_WORK="$W"
bash $B/simall.sh                                # joints, then cloth. Can be stopped and started again
python $B/flutter.py $W                          # says which clothes tremble, if any do
python $B/pack.py $W                             # leaves out cloth that the vest covers at every moment of the new takes
for l in 1 2 3; do node $B/propdump.mjs $W/people $W/take level-$l 24; done
python $B/shots.py $W plan                       # cameras, tag tracks, list of backgrounds
python $B/plates.py …                            # only backgrounds whose size or place changed (see its top)
sh $B/build_film.sh $W/film/film                 # after a change to the renderer
python $B/master.py $W render                    # can be stopped and started again, shot by shot
python $B/master.py $W encode static/film
python $B/web.py …                               # see the top of the file for its parts
```

A change to the hall, its paint or its lights also needs the backgrounds (`plates.py`) and the
baked light (delete `$W/film/light-*.bin`; the renderer makes them again). After a small change,
`plates.py … touch=rects.json` traces only the rectangles it names in the finished backgrounds.

Once the access panel of level 2 is in its place, the backgrounds show it (those that end in
`-panel8f`), and from cut to cut the screws that are in as well (`-panel8f2` has two). `shots.py`
takes them out of the take there, so that they are not drawn twice. Run it again after every
`propdump.mjs`.

The scripts expect Blender 5.2 with the MPFB extension and its CC0 asset packs, Embree 4, FFmpeg,
Node 22 and Python with NumPy, SciPy, OpenCV and Pillow. Set `export WATTS_WORK="$W"` before invoking
`simall.sh` or `dress.sh`. These scripts use the active `python3` or the interpreter in `PYTHON`.
Set `JOBS` to adjust simulation concurrency (default 4). Set `MPFB_DATA` to the directory containing
`skins`, `eyes` and `eyebrows` if using a custom Blender extension location. Use `python "$B/look.py" "$W"`
to grade the AgX table. Screen capture uses Playwright Chromium or `CHROMIUM_PATH`.
