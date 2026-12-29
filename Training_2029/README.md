# WATTS Time Study Trainer 2029

Run commands from this folder. Start with **Cinematic** for timed tests. Choose
**Close-up**, **Overview** or **Interactive 3D** from View during review.
Cinematic is an H.264 movie with live browser overlays. The other views render
with WebGL 2 on demand. A paused switch preserves the selected study second.
Changing renderers takes time, so switch before START or during review.

All three movies ship locally. No GPU server, video CDN, plugin or browser extension is needed,
on Posit Connect or in the classroom. The films are 1600 × 900 at 24 frames per second.

**Production status.** The movies are composites based on the 2028 ray-traced
footage. They retain the character motion of that edition. The 2029
finishing pass uses the original cameras and new tracked lighting, color and
airframe detail. Switch to **Interactive 3D** to see the revised grip, facial
animation, contact shadows, and automatic close-up framing. Those changes
are absent from the underlying movie plates. A complete fresh 1080p render
from the updated scene is outstanding.

See the [visual comparison and build notes](docs/2029/README.md),
[editable asset pipeline](scripts/build/README.md) and
[validation report](VALIDATION.md).

## Inspect the Boeing 787-9

Open a scenario in **Review**, choose **Interactive 3D** under **View**, and
select **787 nose**. Drag to orbit the cockpit. Select **Auto** to return to
the work. Paused study time stays fixed while you inspect the aircraft.

![Four-pane windshield and radome of the 787-9 in the hangar](docs/screenshots/787-nose.jpg)

The model uses the 787-9 outline and dimensions in
[Boeing’s airport planning guide, section 2.2.2](https://www.boeing.com/content/dam/boeing/v2/airports/acaps/787_ACAP_Rev_Q.pdf#page=22).
The two windshields and two side windows follow the tapered shell. The
fuselage wears its clean white paint, before any airline livery.

This is a visual model for time-study practice. The work area uses a circular
2.9 m radius to preserve the existing hand and fastener contact locations.
The simulated job steps and hardware are illustrative. Refer to approved
work instructions for actual aircraft maintenance.

## Start locally

```sh
python -m pip install -r requirements.txt
python app.py
```

Open http://localhost:5050/ and choose **Start test**. A direct link like
`#/play/level-1?mode=test&autoplay=1` also starts the six-second countdown.
Use `#/play/level-1?mode=review&t=94` to open the drilling close-up or append
`&view=interactive` to start directly in 3D. The movie begins at study time
zero. Preroll and postroll are part of the player.

**Timing protection.** Before START the film checks for two seconds of buffered
media. During a timed run, a 300 ms waiting event or more than 350 ms of drift
can invalidate playback. The player also warns for pauses, changes of speed,
seeks, hidden tabs or interrupted view changes. Discard the affected study on
the separate WATTS device and choose Restart test. This app cannot mark or
delete records in WATTS itself. A missing movie or bad label track triggers a
visible 3D fallback. Check this before using a projector without WebGL.

## Classroom workflow

Animated, real-time work scenarios for practicing **WATTS time studies**. The teacher projects a
scenario; the class watches a mechanic do a job at an aircraft work stand and records a WATTS
study as they would on the shop floor. Then the teacher walks through the **answer key**: every
element, its WATTS element and sub-element (the button to tap), its lean classification, sub-steps
and times. Students' studies stay in WATTS — nothing is linked between WATTS and the trainer.

The teacher can change **how each element maps to WATTS** (element › sub-element and lean
classification), split or merge elements and keep the WATTS catalog in step with the real
time-study elements — in the app, without touching code.

![Level 1 in review mode: drilling the splice strap](docs/screenshots/player-review-drilling.jpg)

## Scenarios

| Level | Story | Flow | Elements |
|---|---|---|---|
| **1 — Solo Mechanic** | Log on at the kiosk, gather tools at the crib, set up at the tool cart, drill 6 holes and install 6 Hi-Loks, call QA (in-process inspection), wait, QA accepts, apply sealant, wait out a 1-minute **accelerated cure** (on-screen timer), call QA again, wait 10 s, QA OKs final buy-off, break down tools, final buy-off and log off at the kiosk. | 6:49 | 25 |
| **2 — Mechanic with Partial Assist** | Same start (log on, tools, work area, set-up), climb to the aircraft. A teammate in an **orange shirt** brings an access panel and holds it while the **red-shirt** mechanic installs 8 fasteners, then leaves. Red calls QA, waits, QA buys off; red does the final buy-off and log-off, packs up the tools and leaves the work area. | 4:01 | 19 |
| **3 — Rework & Repair** *(extra)* | The drill bit is missing from the shadow board (search for it), QA rejects one fastener at the in-process inspection, the mechanic removes it, reams the hole and installs an oversize fastener, QA re-inspects and accepts. This level covers the NVAW "repair" buttons. | 4:43 | 23 |

Each level shows the primary mechanic (red shirt), the QA inspector (blue shirt with a
"QUALITY" hi-vis vest) and, in Level 2, the partial assist (orange shirt). Name tags, speech bubbles
("Calling QA for the in-process inspection"), the kiosk screen, QA tags on the part and sound
(drill, ratchet, footsteps, QA chime) help observers spot element boundaries. Element counts above
are for the built-in mapping; splitting or merging elements in the configuration changes them.

## Hangar signs

The bay signs hang over the aisle and each station carries its own board. In the Interactive
3D view the tool crib shot includes the full header and shadow board. Zoom in with its free
camera to read smaller or more distant signs.

![Tool crib and tool control board during pickup](docs/screenshots/tool-crib.jpg)

## Running a training session

1. Project the trainer and pick a level. Students open **WATTS → Perform Time Study** on their own
   device and add the mechanics (red = Primary Mechanic; in Level 2, orange = Partial Assist).
2. Press **Start test**. A 6-second countdown runs; everyone taps **Begin Study** at **START**.
3. Students record each element as it happens, at **1×** (the player warns if a test runs at
   another speed). The film clock follows decoded playback. Live 3D follows monotonic time.
4. When **End of study** appears, students tap **Complete Study** in WATTS.
5. Open the **Answer key** (it asks for confirmation first, so nobody sees it early) and walk
   through it together. **Watch with answers** replays any element with its WATTS element,
   sub-element and lean classification labeled.

### Player

| | |
|---|---|
| Play / pause · stop · ±10 s · speed 0.5×–8× · scrubber | `Space`, `←` `→`, `1`–`5` |
| **Test** mode (no answers) / **Review** mode (each element, its WATTS button and lean type labeled live; color-coded scrubber; element list you can click) | `R` |
| **Interactive 3D** with **Auto camera** (zooms and pans to keep each element clearly visible) / **Free** camera (drag to orbit, right-drag to pan, scroll or pinch to zoom) / **Follow** a person | `C`, `+` `−` |
| Name tags, floor-plan minimap, sound, full screen, graphics quality (Auto adapts to playback speed) | `M`, `F` |

![Level 2: the orange teammate holds the panel while red fastens it](docs/screenshots/player-level2-panel.jpg)

## Answer key

For each level the answer key shows:

- **Headline numbers** — total flow, element count, VA share, total labor (flow × critical-flow
  mechanics + partial assist, the same formula WATTS uses).
- **Lean breakdown** — VA / NVAN / NVAW / NVAD time and share.
- **Sequence breakdown** — a timeline of every element per person (primary elements, the partial
  assist's time in the work area, QA's walks and inspections), with phase bands. Click an element
  to watch it.
- **Phase breakdown** and **WATTS category distribution**.
- **Element table** — element (what you see), WATTS element › sub-element (the button to tap),
  lean classification, start/end/duration, expandable **sub-steps** (each hole, each fastener,
  badge-in, …), accepted alternates and notes.
- **Task summary** laid out like WATTS *View Analysis*, the mechanics and their roles, coaching
  notes and lean observations.
- **Download CSV** and **Print / PDF**, and which mapping is in use ("Mapping: Saved 19 Oct … by …").

![Answer key: sequence breakdown](docs/screenshots/answer-key-sequence.jpg)

## Configuring the answer-key mapping

The animations never change; the configuration decides what the answer key says about them. Every
change shows at once in the answer key, its charts and the player's review labels.

**Edit mapping on the answer key.** Press **Edit mapping** and every element's WATTS
element › sub-element, lean classification and label become controls — change them while the
class looks at the key.

![Edit mapping on the answer key](docs/screenshots/answer-key-edit.jpg)

**Configuration** (top right) has the full set, per scenario:

- **Element mapping** — for each element of the animation: its label, the WATTS button (grouped by
  WATTS element/category), a lean classification that differs from the button's if your standard
  needs one (flagged, because WATTS will still record the button's own lean), accepted
  alternates, and **Split** (score its sub-steps — each hole, each fastener, badge-in — as separate
  elements, each with its own button and lean) or **Merge with next**. A live preview shows the
  answer key as it will be scored, the lean totals against the scenario script, and checks
  (unknown buttons, two elements with the same button in a row, stale settings).
- **WATTS catalog** — the WATTS button grid itself: rename a button (every element that uses it
  follows), change its lean type, move it to another category, add or delete buttons and
  categories. Use this when the true time-study elements change in WATTS.
- **Self-grading** — optional and **off by default** (see below).
- **Save & share** — the list of changes in words, **Save for everyone**, download / import JSON,
  history of saved versions (load any of them back), and how to keep a configuration with the app.

![Configuration: element mapping with the answer-key preview](docs/screenshots/config-elements.jpg)

**Where changes live.** Edits apply in the browser that makes them (kept there until saved or
discarded; a banner says so). **Save for everyone** stores the configuration on the server, so
every computer — the classroom PC, other teachers — shows the same answer key. Who may save is set
with environment variables (see Deploying); everyone else can still view the keys. Without a
settings service (static hosting) download the JSON and commit it as
`static/config/trainer-config.json`; the app uses that file whenever nothing has been saved on the
server.

![Configuration: the WATTS catalog](docs/screenshots/config-catalog.jpg)

### Optional self-grading

Turn on **Configuration → Self-grading** to add an upload box to each answer key: a student drops
the `.xlsx` from WATTS *Export Excel* (sheet `TimeStudyElements`), the older tablet `Timeline`
sheet, or a CSV with the same headers. The file is read in the browser only — nothing is sent to
the server. The grader aligns the first tap with START, merges repeated taps of the same button,
classifies every key element (**exact**, **accepted** alternate, **right lean** but other button,
**lumped** into a neighbor, **wrong**, **missed**), pairs every change between elements with a tap
within a tolerance, and scores lean agreement, element matches and element-change timing. Weights,
tolerance and partial credits are set on the same tab, which also compares sample studies under
the shared and the edited rules.

![Optional self-grading](docs/screenshots/grading.jpg)

### Built-in mapping decisions

WATTS fixes the lean type of each task button, so the built-in key uses real WATTS buttons and
inherits their lean types. Where WATTS has no exact button, the key picks the closest one and
accepts sensible alternates — change any of these in Configuration:

| Element | Key (WATTS button → lean) | Also accepted |
|---|---|---|
| Wait for sealant cure | Quality › **Sealant Cure Check** → NVAN | any Delays button (NVAD) |
| Gather tools / break down tools | Delays › **Gathering Tools** → NVAD | Tool Retrieval, Kit Retrieval (NVAW); Area Cleanup (NVAN) |
| Tool & job set-up | Delays › **Setting Up Equip** → NVAD | Setup/Positioning (NVAW) |
| Call QA from the kiosk, log on, buy-off | Support › **MES/System Entry** → NVAN | Paperwork/Stamps, Reading Work Instr (NVAN) |
| QA inspection / buy-off | Quality › **QA Buyoff** → NVAN | other Quality buttons |

## Deploying to Posit Connect

The content is a Flask app (`app.py`) that serves `static/` (gzip-compressed, with ETags) and the
small configuration API. All links are relative, so it works under the sub-path Connect assigns.

MP4s use conditional disk streaming with byte ranges and bypass the in-memory
asset cache. Verify that the proxy preserves HTTP 206, video/mp4 and Content-Range.
Allow the complete bundle size at deployment. Keep the Flask process warm when
possible. Login redirects, the proxy and cold process startup are site-specific.

**Test the ten-second target.** Install Playwright for Python on a test machine
and run `python -m playwright install chromium`. Run
`python scripts/check_startup.py` for a cold browser test on a local URL prefix
at 10 Mbps and 60 ms latency. Repeat against Connect with
`--url https://connect.example.com/content/your-id/ --state /private/session.json`
using an authorized Playwright session stored outside the project. The check
measures from navigation to visible playback including the countdown. Test again
on the actual classroom device, network and projector. A local pass cannot
guarantee the ten-second target on another server.

**Option A — `rsconnect` from your PC** (needs `pip install rsconnect-python` and a Connect API key):

```bash
rsconnect add --server https://connect.example.com --name connect --api-key <KEY>   # once
rsconnect deploy manifest manifest.json --name connect --title "WATTS Time Study Trainer 2029"
```

**Option B — Git-backed publishing.** In Connect, open *Publish → Import from Git*, point it at this
repository and branch, and choose `Training_2029/manifest.json`. Connect redeploys on new commits.

**Option C — Static content.** Everything under `static/` is a plain static site; publish that
folder as static HTML (`rsconnect deploy html static --entrypoint index.html --name connect`) if
your server prefers it. Configuration changes then stay in each browser unless you commit a
`static/config/trainer-config.json`.

### Settings (Connect → the content's *Vars* panel)

| Variable | Purpose |
|---|---|
| `WATTS_TRAINER_ADMINS` | Comma-separated Posit Connect usernames who may **Save for everyone** (they are recognized automatically). |
| `WATTS_TRAINER_ADMIN_GROUPS` | Comma-separated Connect groups whose members may save. |
| `WATTS_TRAINER_ADMIN_KEY` | A shared key teachers type into Save & share (alternative to, or as well as, the above). |
| `WATTS_TRAINER_DATA_DIR` | Folder for the saved configuration and its history. **Use a persistent folder** the content can write to: the default (`data/` next to `app.py`) is replaced on every redeploy. |

With none of the admin variables set, saving for everyone is off and the panel says so (edits still
apply in the teacher's own browser, and the JSON can be downloaded). The Posit user header is only
trusted when the app runs on Connect.

After changing any file under `static/`, `app.py` or `requirements.txt`, refresh the manifest's
file list and checksums (standard library only):

```bash
python scripts/write_manifest.py          # or: npm run manifest
```

Use Edge or Chrome with H.264. Enable WebGL 2 for 3D views. Sound starts
on the first click (browser autoplay rules).

## Deploying to Vercel

Import the repository as a Vercel project with **Root Directory** set to `Training_2029`.
`vercel.json` does the rest: it publishes `static/` as plain files, with no build step and no Python
function (the films are far larger than a Vercel function may hold or send). Teachers can edit
configuration in their browser or include a published `static/config/trainer-config.json` in the
project. Use the Posit Connect Flask deployment for server-side saves and version history.

## Running locally

```bash
pip install -r requirements.txt
WATTS_TRAINER_ADMIN_KEY=choose-a-key python app.py     # http://localhost:5050
# or, without Flask (no saving for everyone):
python -m http.server 8000 --directory static
```

## How the graphics are made

The scenario clock and the answer-key data drive every picture. The films and the live view read
the same poses, tool positions and screens, and both use the same models, light and color grade.

- `static/js/core/` — pure, testable logic: WATTS task catalog, factory layout and walk graph,
  the **scenario compiler** (`timeline.js`) that turns a script of elements into timed actor
  tracks, prop hand-offs, workpiece events, camera shots and the script's answer key; the
  **configuration** layer (`config.js`, `mapping.js`) that turns the script's key into the key in
  use; **pose sampling** (`poses.js`, walk cycles with planted feet, reach/drill/fasten/inspect
  poses); grading.
- `static/js/render/` — the live view: the hall with its baked light (`scene3d.js`, `glsl.js`),
  the people (`human.js` solves each skeleton, `crew.js` bends skin and cloth on the graphics
  card), the tools and fasteners (`stage.js`, `workstate.js`) and the camera
  director (`camera.js`).
- `static/assets/live/` — the finished 3D files, made by `scripts/build/`.
- `static/js/ui/` — library, player, answer key, configuration panel, charts, sound, minimap.

The walking planner (`static/js/core/gait.js`) places steps along each timed route and
on individual stair treads. The pose sampler and footstep sounds share those landing times.
Carrying a tote or panel shortens the stride. Changing the gait leaves the study clock and
the actor's arrival time intact. Workers look toward their destination before turning, watch
the steps on stairs and shift weight while waiting. The gait tests check knee motion, boot
contact and seeking.

Every frame is a pure function of the study time **t**, so play, pause, seek, scrub, fast-forward
and rewind always show exactly the same picture for a given time — and the answer-key times come
from the same data that drives the animation, so they can never drift apart.

Each tool has a grip point on its handle. While the mechanic works, the sampler aims the tip
at the current fastener, then solves the arm from the shoulder to the wrist. The fingers close on
the handle of that tool. While the mechanic walks or turns, the tool follows the palm.
The hand approaches a tool at its actual resting angle on the shelf, cart or inside the tote.
The unit tests check every pick-up, contact and hand-off after jumping between elements. The same
study clock drives blinks, eye direction, the inspector's flashlight and the tool motors.

[View the motor check, drilling, Hi-Lok wrench and sealant gun grips up close](docs/screenshots/tool-grips.jpg).

The clothes were simulated through each whole scenario. The live view plays that simulation back
in compressed form, so folds move with the body and any second of the study can be shown at once.
Daylight and lamps are baked into the hall. The people, the tools and their shadows are lit as
they move. All models and textures are original or in the public domain. See the
[asset credits](static/assets/LICENSES.txt).

### Laptop graphics settings for WebGL views

Start with **Auto**. It starts at Low for software rendering and Medium on a GPU. It checks five seconds of active playback at a time.
Below 22 frames per second, it first reduces the render dimensions on larger displays.
It switches to Low if playback stays slow or the drawing buffer is already small. This leaves
the study clock and the resolution of the on-screen text alone.

| Setting | Maximum 3D pixels | Edges | Floor reflections | Soft light rays per point |
|---|---:|---:|---:|---:|
| Low | 655,360 | plain | off | none |
| Medium | 2,073,600 | 4× smoothed | half size | 12 |
| High | 3,686,400 | 4× smoothed | half size | 20 |

A paused picture keeps sharpening for a few frames. Changing quality preserves the study time,
camera position and selected person. Run `node scripts/perf.mjs` with the local
server running to compare frame costs in software WebGL. Use a physical laptop with hardware
acceleration to measure real playback speed.

The library preloads its modules (`<link rel="modulepreload">`), fetches the film
player in the background while you choose a level, and the server revalidates files with ETags.

### Adding a scenario

Copy `static/js/scenarios/level1.js`, change the steps, and register it in
`static/js/scenarios/index.js`. A step looks like:

```js
{
  id: 'wait-ipi', // stable id: configuration settings are stored against it
  phase: 'In-process inspection', task: 'Waiting for QA', element: 'Wait for QA',
  do: [act('wait', 15, { look: 'stairs_top' })],                         // primary mechanic
  with: [{ actor: 'qa', ...walk('qa_spot'), align: 'end', from: 'end' }], // QA arrives as the wait ends
}
```

`task` must be a WATTS catalog button (`static/js/core/catalog.js` mirrors WATTS
`perform_study.html`); walks are timed from the route length; activities (`kiosk`, `gather`,
`setup`, `drill`, `fasten`, `seal`, `cure`, `inspect`, `pack`, `search`, `rework`, panel holding)
generate the poses, tool hand-offs, sounds and sub-steps. Run `npm test` to check the answer key.

## Development

```bash
npm install
npm run lint            # ESLint
npm test                # unit tests: timelines, mapping/configuration, grading, vendor bundle
python -m unittest discover -s tests/python    # Flask: static serving, configuration API
PYTHON=python3 npm run test:e2e                # Playwright against app.py (needs Flask)
npm run vendor          # rebuild static/vendor/three.min.js after using a new THREE.* name
node scripts/preload.mjs                       # refresh index.html's modulepreload list
node scripts/thumbs.mjs && node scripts/docs-shots.mjs --graphics   # library and player images
node scripts/perf.mjs   # load time, draw calls, triangles, frame cost
```

`static/dev.html?scn=level-1&t=95` renders a single frame for screenshots (not part of the
deployed manifest).

## Third-party code

| Package | License | Use |
|---|---|---|
| three.js r186 (`static/vendor/three.min.js`, built by `scripts/build-vendor.mjs`) | MIT | 3D rendering |
| SheetJS Community Edition 0.18.5 (`static/vendor/xlsx.mini.min.js`) | Apache-2.0 | Reading WATTS Excel exports (optional self-grading) |
| Flask | BSD-3-Clause | Serving the app on Posit Connect |

Library license texts are in `static/vendor/`. Model and texture credits are listed in
`static/assets/LICENSES.txt`. Text in the app uses the system UI font.
