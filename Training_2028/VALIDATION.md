# Training 2028 verification

> The three films are being rendered again. What this page says about them holds
> once the new ones are in `static/film`; until then the camera test
> (`tests/unit/shots.test.mjs`) fails on the old ones.

## What runs in the browser

The Cinematic view plays one locally hosted H.264 movie per scenario. Live
overlays, answer keys and the teaching controls share the original scenario
timeline. The three other views (Close-up, Overview and Interactive 3D) draw
the same people, clothes and hall live with WebGL 2, and load only when they
are chosen. Nothing is fetched from another site. A separate WATTS device
still records the student's study. An invalid run must be discarded on that
device.

The movies are ray traced offline at 1600 × 900 and 24 frames per second. All
103 shots were traced at the full size; nothing is scaled up. At 24 frames per
second, frame times are about 42 ms apart. The answer key keeps its original
precision. Timelines, element times and answers are unchanged, and a unit test
holds every element of the three levels to its exact time.

A trainee stops the watch where an element ends, so the film has to show that
moment. A unit test (`tests/unit/shots.test.mjs`) checks in every film that the
mechanic is in the picture half a second before and after each element's end and
that no cut falls there.

## Startup test

Use a fresh Chromium context for each direct test link. Disable browser caching
and simulate 5 Mbps and 100 ms latency. The local Flask process is running
under a URL prefix of `/content/trainer/`. The first measurement is the
player's first-frame mark. The second runs from navigation until video time
exceeds 0.05 s and includes the full six-second classroom countdown.

| Scenario | First frame | Motion | Study duration | Elements | Film size |
|---|---:|---:|---:|---:|---:|
| Solo Mechanic | 1.972 s | 8.056 s | 409 s | 25 | 88.7 MB |
| Partial Assist | 1.959 s | 8.021 s | 241 s | 19 | 88.7 MB |
| Rework & Repair | 1.913 s | 7.982 s | 283 s | 23 | 88.7 MB |

Chromium 159.0.8154.112 returned HTTP 206 for each movie. Each row represents
one observation. All three films then played to the end in real time at the
same simulated bandwidth and latency without a timing warning.
Authentication, reverse proxy behavior, cold Connect process startup and the
actual classroom hardware remain untested.

## Clothes

The clothes of the first 2028 films moved as if a fan were blowing on them.
They were simulated again from the start, and the jolts in the body movement
that shook them were removed. The table shows how far each point of the cloth
jumps against the limb it lies on, from one frame to the next, in the first
films and now. Both columns were measured with the same script on the same
seconds of all three levels.

| Jump from frame to frame | First films | Now |
|---|---:|---:|
| Mechanic's shirt, whole film | 7.1 to 7.6 mm | 0.7 to 0.8 mm |
| Mechanic's trousers, whole film | 12.6 to 14.2 mm | 2.2 to 2.5 mm |
| Inspector's vest, whole film | 7.2 to 7.6 mm | 0.5 to 0.6 mm |
| Mechanic's shirt, half of the time under | 2.7 to 3.1 mm | 0.2 to 0.4 mm |
| Inspector's vest, half of the time under | 6.5 to 6.6 mm | 0.03 mm |

What is left comes from walking and reaching, when cloth has to move.
`scripts/build/flutter.py` also looks for cloth that moves against the body
faster than six times a second, which heavy work cloth never does. It finds
none in any garment.

The live views play the same simulation. A unit test
(`tests/unit/clothes.test.mjs`) limits how restless their clothes may be. The
clothes of the first films fail it.

## Picture checks

- Every shot of the three films was looked at as still frames. A script then
  compared each frame of Levels 1 and 3 with the frames before and after it.
  The strongest jumps were viewed as consecutive frames, along with a sample of
  other shots, to look for flicker, popping, sliding feet, hands that miss
  their tools and cloth that passes through the body.
- The distance between people was measured through all three films, for the
  mechanics and the inspector as well as for the background crew. Nobody
  touches or passes through anybody else.
- The aircraft was compared with 787-9 photographs and published dimensions.
  Geometry tests cover the windscreen panes, span, length, engine clearance
  and the contact points on all three workpieces.
- Name tags move apart when people stand close together.

Known limits of the picture:

- The interactive views have simpler lighting than the movies: baked light for
  the hall, a few live shadows and no ray traced reflections.
- The last fixes to the background (steadier wire mesh, no white specks near the
  aircraft door) are in Levels 1 and 3 and in the five Level 2 shots where the
  faults were seen. The other 21 Level 2 shots come from the earlier pass.
- Fast movements and falling drill chips look slightly grainy, and small chrome
  parts such as the ratchet glint unevenly.
- Fine print on far signs and screens is softened by the movie's depth of field.
- In places a glove or a shirt hem touches the surface it rests on by a few
  millimeters.

## Functional checks

- 102 JavaScript unit tests, 11 Python tests and 22 browser tests passed.
  ESLint and the 169-file Posit manifest check passed.
- Browser seeks checked all 67 element starts against the current answer label
  and highlighted row. Paused view changes retained the study time. A simulated
  stall produced a timing warning and allowed restart. Other checks covered a
  missing camera track, playback without WebGL, grading and teacher configuration.
- The films contain 9,816, 5,784 and 6,792 frames respectively. Each camera
  track contains one row per frame. The Flask tests checked the first and final
  byte ranges and an invalid range.
- FFmpeg decoded all three movies without errors.

Not checked here:

- **Interactive 3D on a real graphics card.** The test machine draws WebGL in
  software, so pictures were checked but not the frame rate. The player lowers
  the resolution by itself when frames come too slowly.
- **A real Posit Connect server.** The app ran under Flask with a Connect-style
  URL prefix.
- **Safari, Firefox and phones.** Only Chromium was used.

## Before classroom use

Repeat the startup check on the deployed route under representative load.
Keep the session file outside the repository. The second command includes
full-duration playback for each level. Use a private session for a test
account authorized to view this content.

```sh
python scripts/check_startup.py --mbps 5 --rtt 100
python scripts/check_startup.py --mbps 5 --rtt 100 --complete --url https://connect.example.com/content/your-id/ --state /private/session.json
```

Also measure a signed-out link click if sign-in is part of the classroom
workflow. Confirm the first movement occurs within ten seconds, the projector
shows the tools clearly and an instructor can recognize each task without
answer labels. Verify that the test and WATTS device clocks agree at the end.
