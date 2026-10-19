# WATTS Time Study Trainer

Animated, real-time work scenarios for practising **WATTS time studies**. Teammates watch a
mechanic do a job at an aircraft work stand and record a WATTS study as they would on the shop
floor. Afterwards they check their study against an **answer key** (every element, its WATTS
button, lean type, sub-steps and times), or upload their WATTS Excel export to have it **graded**.

![Level 1 in review mode: drilling the splice strap](docs/screenshots/player-review-drilling.jpg)

The app is a static web page (Three.js) wrapped in a tiny Flask app, so it deploys to
**Posit Connect** like any other Python content. It needs no internet access at runtime: every
library is vendored, and every model, texture and sound is generated in the browser.

## Scenarios

| Level | Story | Flow | Elements |
|---|---|---|---|
| **1 — Solo Mechanic** | Log on at the kiosk, gather tools at the crib, set up at the tool cart, drill 6 holes and install 6 Hi-Loks, call QA (in-process inspection), wait, QA accepts, apply sealant, wait out a 1-minute **accelerated cure** (on-screen timer), call QA again, wait 10 s, QA OKs final buy-off, break down tools, final buy-off and log off at the kiosk. | 6:49 | 25 |
| **2 — Mechanic with Partial Assist** | Same start (log on, tools, work area, set-up), climb to the aircraft. A teammate in an **orange shirt** brings an access panel and holds it while the **red-shirt** mechanic installs 8 fasteners, then leaves. Red calls QA, waits, QA buys off; red does the final buy-off and log-off, packs up the tools and leaves the work area. | 4:01 | 19 |
| **3 — Rework & Repair** *(extra)* | The drill bit is missing from the shadow board (search for it), QA rejects one fastener at the in-process inspection, the mechanic removes it, reams the hole and installs an oversize fastener, QA re-inspects and accepts. This level covers the NVAW "repair" buttons. | 4:43 | 23 |

Each level shows the primary mechanic (red shirt), the QA inspector (blue shirt with a "QA"
hi-vis vest) and, in Level 2, the partial assist (orange shirt). Name tags, speech bubbles
("Calling QA for the in-process inspection"), the kiosk screen, QA tags on the part and sound
(drill, ratchet, footsteps, QA chime) help observers spot element boundaries.

## Running a training session

1. Open the trainer and pick a level. Trainees open **WATTS → Perform Time Study** on a tablet or
   second screen and add the mechanics (red = Primary Mechanic; in Level 2, orange = Partial Assist).
2. Press **Start test**. A 6-second countdown runs; everyone taps **Begin Study** at **START**.
3. Record each element as it happens, at **1×** (the player warns if a test runs at another speed).
   The clock follows the wall clock, so it stays exact even if the browser drops frames or the
   trainee switches tabs to WATTS on the same computer.
4. When **End of study** appears, tap **Complete Study** in WATTS.
5. Open the **Answer key** (it asks for confirmation first, so nobody peeks), or upload each
   trainee's **WATTS Excel export** at the bottom of the key to grade it.

### Player

| | |
|---|---|
| Play / pause · stop · ±10 s · speed 0.5×–8× · scrubber | `Space`, `←` `→`, `1`–`5` |
| **Test** mode (no answers) / **Review** mode (each element, its WATTS button and lean type labelled live; colour-coded scrubber; element list you can click) | `R` |
| **Auto camera** (zooms and pans to keep each element clearly visible) / **Free** camera (drag to orbit, right-drag to pan, scroll or pinch to zoom) / **Follow** a person | `C`, `+` `−` |
| Name tags, floor-plan minimap, sound, full screen, graphics quality (auto drops to "low" on slow PCs) | `M`, `F` |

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
- **Element table** — element (what you see), WATTS task › sub-task (the button to tap), lean type,
  start/end/duration, expandable **sub-steps** (each hole, each fastener, badge-in, …), accepted
  alternates and notes.
- **Task summary** laid out like WATTS *View Analysis*, the mechanics and their roles, coaching
  notes and lean observations.
- **Download CSV** and **Print / PDF**.

![Answer key: sequence breakdown](docs/screenshots/answer-key-sequence.jpg)

### Grading a WATTS study

Upload the `.xlsx` from WATTS *Export Excel* (sheet `TimeStudyElements`), the older tablet
`Timeline` sheet, or a CSV with the same headers. The file is read in the browser only. The grader:

- aligns the trainee's first tap with START (adjustable with a slider),
- merges repeated taps of the same task (e.g. one tap per hole),
- compares every element — **exact** button, **accepted** alternate, **same lean** but other task,
  **wrong**, or **missed / lumped** — and the start-time error,
- compares lean totals, and scores **50 % lean agreement over time + 30 % element matches + 20 %
  boundary timing (±4 s)**.

**Try a sample study** shows the grading with a simulated trainee.

![Grading a study](docs/screenshots/grading.jpg)

### Classification decisions (please review)

WATTS fixes the lean type of each task button, so the key uses real WATTS buttons and inherits
their lean types; a trainee who taps the expected buttons gets exactly the key's analysis in WATTS.
Where WATTS has no exact button, the key picks the closest one and accepts sensible alternates:

| Element | Key (WATTS button → lean) | Also accepted |
|---|---|---|
| Wait for sealant cure | Quality › **Sealant Cure Check** → NVAN | any Delays button (NVAD) |
| Gather tools / break down tools | Delays › **Gathering Tools** → NVAD | Tool Retrieval, Kit Retrieval (NVAW); Area Cleanup (NVAN) |
| Tool & job set-up | Delays › **Setting Up Equip** → NVAD | Setup/Positioning (NVAW) |
| Call QA from the kiosk, log on, buy-off | Support › **MES/System Entry** → NVAN | Paperwork/Stamps, Reading Work Instr (NVAN) |
| QA inspection / buy-off | Quality › **QA Buyoff** → NVAN | other Quality buttons |

To change a mapping, edit the step's `task`, `alt` or `altLean` in `static/js/scenarios/levelN.js`;
the animation, answer key and grading all follow.

## Deploying to Posit Connect

The content is a Flask app (`app.py`) that serves `static/`. All links are relative, so it works
under the sub-path Connect assigns.

**Option A — `rsconnect` from your PC** (needs `pip install rsconnect-python` and a Connect API key):

```bash
rsconnect add --server https://connect.example.com --name connect --api-key <KEY>   # once
rsconnect deploy manifest manifest.json --name connect --title "WATTS Time Study Trainer"
```

**Option B — Git-backed publishing.** In Connect: *Publish → Import from Git*, point it at this
repository and branch, and choose `manifest.json` (repository root). Connect redeploys on new commits.

**Option C — Static content.** Everything under `static/` is a plain static site; publish that
folder as static HTML (`rsconnect deploy html static --entrypoint index.html --name connect`) if
your server prefers it.

After changing any file under `static/`, `app.py` or `requirements.txt`, refresh the manifest's
file list and checksums (standard library only):

```bash
python scripts/write_manifest.py          # or: npm run manifest
```

Browser requirements: a current Edge or Chrome with WebGL (hardware acceleration on). Sound starts
on the first click (browser autoplay rules).

## Running locally

```bash
pip install -r requirements.txt
python app.py                      # http://localhost:5050
# or, without Flask:
python -m http.server 8000 --directory static
```

## How the graphics are made

The rendering approach follows the **REEFBOUND** project: Three.js used directly (no game engine),
procedural geometry and canvas textures generated at runtime, and a deterministic simulation that
is separate from the renderer.

- `static/js/core/` — pure, testable logic: WATTS task catalogue, factory layout and walk graph,
  the **scenario compiler** (`timeline.js`) that turns a script of elements into timed actor
  tracks, prop hand-offs, workpiece events, camera shots and the answer key; **pose sampling**
  (`poses.js`, walk cycles with planted feet, reach/drill/fasten/inspect poses); grading.
- `static/js/render/` — the hangar, a procedural widebody aircraft on cradles, work stand and
  stairs, kiosk and QA screens (canvas textures), tool crib with shadow board, tool cart, tools,
  rigged teammates (two-bone IK), workpiece (holes, Hi-Loks, sealant, QA tags) and the camera
  director.
- `static/js/ui/` — library, player, answer key, charts, grading, synthesised sound, minimap.

Every frame is a pure function of the study time **t**, so play, pause, seek, scrub, fast-forward
and rewind always show exactly the same picture for a given time — and the answer-key times come
from the same data that drives the animation, so they can never drift apart.

### Adding a scenario

Copy `static/js/scenarios/level1.js`, change the steps, and register it in
`static/js/scenarios/index.js`. A step looks like:

```js
{
  phase: 'In-process inspection', task: 'Waiting for QA', element: 'Wait for QA',
  do: [act('wait', 15, { look: 'stairs_top' })],                         // primary mechanic
  with: [{ actor: 'qa', ...walk('qa_spot'), align: 'end', from: 'end' }], // QA arrives as the wait ends
}
```

`task` must be a WATTS catalogue button (`static/js/core/catalog.js` mirrors WATTS
`perform_study.html`); walks are timed from the route length; activities (`kiosk`, `gather`,
`setup`, `drill`, `fasten`, `seal`, `cure`, `inspect`, `pack`, `search`, `rework`, panel holding)
generate the poses, tool hand-offs, sounds and sub-steps. Run `npm test` to check the answer key.

## Development

```bash
npm install
npm run lint            # ESLint
npm test                # unit tests: timelines, catalogue mapping, pose sanity, grading
npm run test:e2e        # Playwright: player, review mode, camera, answer key, grading an .xlsx
node scripts/thumbs.mjs # regenerate library thumbnails (server on :5050)
```

`static/dev.html?scn=level-1&t=95` renders a single frame for screenshots (not part of the
deployed manifest).

## Third-party code

| Package | Licence | Use |
|---|---|---|
| three.js r186 (`static/vendor/three.min.js`, with OrbitControls, RoomEnvironment, BufferGeometryUtils, RoundedBoxGeometry) | MIT | 3D rendering |
| SheetJS Community Edition 0.18.5 (`static/vendor/xlsx.mini.min.js`) | Apache-2.0 | Reading WATTS Excel exports |
| Flask | BSD-3-Clause | Serving the app on Posit Connect |

Licence texts are in `static/vendor/`. No other assets are included; fonts are the system UI font.
