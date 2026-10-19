/** How-to-use page: running a session, player controls, lean categories, grading. */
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
          li('Project the trainer (or open it on each trainee\'s screen) and pick a level.'),
          li('Trainees open WATTS → Perform Time Study, enter a training SOI/line and add the mechanics: the red shirt is the Primary Mechanic; in Level 2 the orange shirt is a Partial Assist.'),
          li('Press Start test. A 6-second countdown runs; everyone taps Begin Study in WATTS at START.'),
          li('Record every element as it happens, at 1× speed. The study ends when the END OF STUDY card appears.'),
          li('Open the answer key to review, or upload WATTS exports to grade them.'))),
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
      card('Grading a WATTS study',
        h('ul', {},
          li('In WATTS, complete the study and choose Export Excel. Upload the .xlsx on the scenario\'s answer key page (CSV exports work too).'),
          li('The grader aligns your first tap with the video, merges repeated taps of the same task, and compares every element: exact button, accepted alternate, same lean, wrong, or missed.'),
          li('Score = 50% lean agreement over time + 30% element matches + 20% boundary timing (within ±4 s).'),
          li('Files are read in your browser only — nothing is uploaded to a server.'))),
    ),
  );
  root.append(page);
  return null;
}
