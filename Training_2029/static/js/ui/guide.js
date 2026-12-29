/** How-to-use page: running a session, player controls, lean categories, answer-key mapping. */
import { h } from './dom.js';
import { LEAN, LEAN_ORDER } from '../core/catalog.js';

export function renderGuide(root) {
  const page = h('div', { class: 'page' });
  const card = (title, ...body) => h('section', { class: 'card card-pad' }, h('h2', { text: title }), ...body);
  const li = (...c) => h('li', {}, ...c);
  page.append(
    h('h1', { text: 'How to use the trainer' }),
    h('p', { class: 'lede', text: 'The animations run in real time and are the same every time, so a whole class can record the same job and compare results against one answer key.' }),
    h('div', { class: 'guide-grid' },
      card('Running a session',
        h('ol', {},
          li('Project the trainer and pick a level.'),
          li('Students open WATTS → Perform Time Study on their own device, enter a training SOI/line and add the mechanics: the red shirt is the Primary Mechanic; in Level 2 the orange shirt is a Partial Assist. Their studies stay in WATTS — nothing is linked to the trainer.'),
          li('Press Start test. A 6-second countdown runs; everyone taps Begin Study in WATTS at START.'),
          li('Students record every element as it happens, at 1× speed. The study ends when the END OF STUDY card appears.'),
          li('Show the answer key and walk through it together; Watch with answers replays any element with its WATTS element, sub-element and lean labeled.'))),
      card('Film and 3D views',
        h('ul', {},
          li('Cinematic plays a prerecorded film. The clock, tags, sound and answer key follow its playback time. No Blender installation is needed.'),
          li('Use View during review to switch to Close-up, Overview or Interactive 3D. These views require WebGL 2. Drag in any 3D view to take control.'),
          li('For timed tests, stay in Cinematic at 1×. Buffering, pausing, skipping or switching views can invalidate timing. Discard the external study and restart if the red warning appears.'))),
      card('Player controls',
        h('ul', {},
          li(h('kbd', { text: 'Space' }), ' play / pause · ', h('kbd', { text: '←' }), ' ', h('kbd', { text: '→' }), ' back / forward 10 s'),
          li(h('kbd', { text: '1' }), '–', h('kbd', { text: '5' }), ' speed 0.5× · 1× · 2× · 4× · 8×'),
          li(h('kbd', { text: 'C' }), ' auto camera on/off · ', h('kbd', { text: '+' }), ' ', h('kbd', { text: '−' }), ' zoom'),
          li('Drag to orbit, right-drag (or two fingers) to pan, scroll or pinch to zoom. The auto camera turns off while you look around — press Auto camera to hand back.'),
          li(h('kbd', { text: 'R' }), ' switch Test / Review · ', h('kbd', { text: 'F' }), ' full screen · ', h('kbd', { text: 'M' }), ' sound'),
          li('Review mode shows each element, its WATTS button and lean type as it happens; click any element to jump to it.'))),
      card('Lean categories (as WATTS records them)',
        h('ul', {}, LEAN_ORDER.map((k) => li(h('span', { class: `lean ${k}`, text: k }), ' ', h('b', { text: LEAN[k].name }), ' — ', LEAN[k].help))),
        h('p', { class: 'sub', style: { marginTop: '10px' }, text: 'WATTS fixes the lean type of every task button. The answer key lists the expected button for each element and any accepted alternates, so your WATTS analysis can match the key exactly.' })),
      card('Changing the answer-key mapping',
        h('ul', {},
          li('On an answer key, press Edit mapping to change any element\'s WATTS element › sub-element (the button) or its lean classification. The key, its charts and the player\'s review labels update at once.'),
          li('Configuration (top right) has the full set: element labels, accepted alternates, splitting an element into its sub-steps or merging it with the next one, and the WATTS catalog itself — rename a button, change its lean, add or move buttons when the real time-study elements change.'),
          li('Changes apply in the browser you make them in. Save for everyone (Configuration → Save & share) to show the same key on every computer; it asks for the admin key unless your Posit Connect account is a trainer administrator.'),
          li('Optional: Configuration → Self-grading adds an upload box to the answer key so students can score their own WATTS Excel export (read in the browser only).'))),
    ),
  );
  root.append(page);
  return null;
}
