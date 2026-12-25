/**
 * The other people in the hall. Not a study: a take of its own, simulated like the three levels, from
 * which the film renderer picks walkers, typists and people talking (see `crew` in film.cpp).
 */
import { walk, act, compileScenario } from '../../static/js/core/timeline.js';
import { RED, ORANGE, QA, QA_PROPS } from '../../static/js/scenarios/common.js';

// The walker stops facing the aircraft, so that every turn is a quarter: a half turn has no shorter way round.
const aside = { facing: Math.PI };
const step = (id, ...does) => ({ id, phase: 'Crew', task: 'Walking/Travel', element: id, do: does });

export default compileScenario({
  id: 'crew', level: 0, title: 'Crew', workpiece: 'strap4', primary: 'red', preroll: 2, postroll: 2,
  actors: [{ ...RED, start: 'aisle_far_w', ...aside }, { ...ORANGE, start: 'kiosk' }, QA],
  props: [...QA_PROPS],
  steps: [
    { ...step('out', walk('aisle_far_e', aside)), with: [{ actor: 'orange', ...act('kiosk', 100, { program: 'logon' }), from: 'start', offset: 0 }] },
    step('turn', act('stand', 3, aside)),
    step('back', walk('aisle_far_w', aside)),
    step('idle', act('stand', 46, aside)),
  ],
});
