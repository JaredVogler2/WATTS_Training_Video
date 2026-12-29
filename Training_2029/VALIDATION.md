# Training 2029 verification

The timeline and grading source is the scenario engine from main at aeba40e.
The checked-in timing fixture is unchanged. The answer fixture was generated
from the default 2028 scenario keys at that revision, including alternate tasks
and accepted classifications. Keep these fixtures independent of render builds.

| Level | Seconds | Elements | Substeps | Frames at 24 fps | Shots |
|---|---:|---:|---:|---:|---:|
| Solo Mechanic | 409 | 25 | 53 | 9,816 | 42 |
| Partial Assist | 241 | 19 | 29 | 5,784 | 27 |
| Rework & Repair | 283 | 23 | 44 | 6,792 | 34 |

## Verified locally

Run on Linux with four CPU cores, Chromium 156.0.8078.79 and software WebGL.
The following results combine the first run and focused retries after fixes.
They do not represent a single clean run of the entire suite.

- The three **composites** passed an FFmpeg decode of all 22,392 frames.
  Every presentation timestamp matched its 24 fps track. The videos passed
  the size, aspect ratio, H.264 High 4:2:0 and front-loaded metadata checks.
  The application manifest matched all 170 deployment files.
- Chromium on the finished movies verified all 126 substeps and both sides
  of all 100 cuts, including overlay anchor positions after reverse seeks.
  The original scenario data, grading implementation and film tag tracks
  are unchanged. Initial browser coverage included all 67 element starts.
- All 11 Flask tests and ESLint passed. The default keys scored 100 with
  zero offset. The grader accepted each alternate task. The first Node run
  passed 19 of 20 test files, including gait, weight, grip and handling.
  The remaining motion test exposed an index finger rotating 20.75° at
  117.83 seconds. Returning to a carrying grip before release reduced that
  step to 18.18°. All 11 natural motion tests then passed, including the
  original 20° limit. All five drilling tests and eight camera tests passed.
- The initial Playwright run passed 13 of 22 cases during encoding. Four
  video retries passed on Level 1 with CPU compositing, including buffering,
  restart, transport, overlays, minimap and answer-key navigation. Four
  interactive retries passed for playback, review, quality changes and
  switching views while paused. The phone-size test initially timed out
  waiting for the end card after a seek. Updating the card on the manual
  seek instead of waiting for a GPU frame fixed this. All three levels
  passed the 393 × 852 Low quality test on the next run. Each of the 22
  original browser cases therefore passed at least once across runs.
  The additional three substep and cut checks also passed.

## Startup through a local path prefix

Flask was mounted at `/content/trainer/` with a cold browser cache, 5 Mbps
and 100 ms latency per level. During concurrent encoding the initial mixed
edition run missed the ten-second target and Level 2 reported lost sync.
With all three finished films the check passed. All requests returned
HTTP 206 and all three started without a timing warning.

| Level | First frame | Motion including countdown |
|---|---:|---:|
| 1 | 3.005 s | 9.122 s |
| 2 | 2.855 s | 8.995 s |
| 3 | 2.224 s | 8.609 s |

These are startup measurements. They do not certify sustained playback for
a complete assessment. The [production notes](docs/2029/README.md) distinguish
the two new 1080p scene frames from the three 900p composites.

## Repeatable release checks

Run these from Training_2029 with Python, Node.js, FFmpeg and Chrome installed.
Set CHROMIUM to the executable path of an H.264-capable browser on Linux.
The Python Playwright package is only used by the startup measurement.

```sh
python -m pip install -r requirements.txt playwright
npm ci
npm run lint
npm test
python -m unittest discover -s tests/python -v
python scripts/check_films.py --decode
python scripts/write_manifest.py --check
npm run test:e2e
python scripts/check_startup.py --mbps 5 --rtt 100
```

The film check compares every presentation timestamp with the camera track,
checks H.264 playback format, fast start, aspect ratio and file size, then
decodes the entire video. The browser tests seek to every element and substep,
cross each camera cut backwards and compare label anchors to the corresponding
rows. These tests cannot detect a misplaced hand, a label tracking the wrong
person on screen, or an unsuitable shot. Review those visually.

A local startup check mounts Flask under `/content/trainer/`. Actual Posit
Connect, Safari, Firefox, physical phones and classroom projector playback
remain unverified. To test an authorized deployment through the real proxy,
keep the Playwright session state outside the repository and run

```sh
python scripts/check_startup.py --mbps 5 --rtt 100 --complete --url https://connect.example.com/content/your-id/ --state /private/session.json
```
