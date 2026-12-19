# Training 2028 verification

## What runs in the browser

The default study opens one locally hosted H.264 movie. Live overlays, answer
keys and the teaching controls share the original scenario timeline. WebGL 2
loads on demand for the three alternate views. A separate WATTS device still
records the student's study. An invalid run must be discarded on that device.

The movies have 15 frames per second at 960 × 540. The Level 1 drill close-up
at 1:31.3–1:36.3 is the Blender Cycles shot. The rest uses the offline OpenGL
renderer. Low-poly people and simplified materials remain visible. Frame times
are about 67 ms apart even though the answer key retains its original precision.

## Startup test

Use a fresh Chromium context for each direct test link. Disable browser caching
and simulate 5 Mbps and 100 ms latency. The local Flask process is running
under a URL prefix of `/content/trainer/`. The first measurement is the
player's first-frame mark. The second runs from navigation until video time
exceeds 0.05 s and includes the full six-second classroom countdown.

| Scenario | First frame | Motion | Study duration | Elements |
|---|---:|---:|---:|---:|
| Solo Mechanic | 1.941 s | 8.014 s | 409 s | 25 |
| Partial Assist | 1.640 s | 7.715 s | 241 s | 19 |
| Rework & Repair | 1.597 s | 7.672 s | 283 s | 23 |

Chromium 156.0.8078.79 returned HTTP 206 for each movie. Each row represents
one observation in the final run. Authentication, reverse proxy behavior,
cold Connect process startup and the actual classroom hardware remain untested.

## Aircraft, signs and camera

- Compared the 787-9 nose from the front, side and three-quarter views.
  Geometry tests cover all four panes, span, length, engine clearance and
  the surface contact points for all three workpieces.
- Checked both mechanics' belts and the tools used on the job. The pouches
  are empty. The drill, Hi-Lok wrench and sealant gun remain in the study.
- Checked the lettering and margins on seven signs, including both lines of
  each wall sign. Checked the kiosk and tool crib framing at three aspect
  ratios. Distant signs may require zooming in with the free camera.
- Paused Level 2 in Review and switched from film to Interactive 3D. A mouse
  drag in Free moved the camera around the scene. Selecting Auto restored
  the original shot at the same study time.

## Functional checks

- 91 JavaScript unit tests, 11 Python tests and 22 browser tests passed. ESLint and
  the 79-file Posit manifest check passed.
- Browser seeks checked all 67 element starts against the current answer label
  and highlighted row. Paused view changes retained the study time. A simulated
  stall produced a timing warning and allowed restart. Other checks covered a
  missing camera track, playback without WebGL, grading and teacher configuration.
- The films contain 6,135, 3,615 and 4,245 frames respectively. Each camera
  track contains one row per frame. The Flask tests checked the first and final
  byte ranges and an invalid range.
- FFmpeg decoded all three movies without errors. A separate, uninterrupted
  Level 2 run at 1× reached 241 seconds without a timing warning at the
  same simulated bandwidth and latency. Levels 1 and 3 were checked at
  their boundaries and for startup, without full real-time endurance runs.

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
