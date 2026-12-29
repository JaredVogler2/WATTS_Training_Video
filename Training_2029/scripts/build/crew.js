/**
 * The other people in the hall. Not a study: a take of its own, simulated like the three levels, from
 * which the film renderer picks walkers, typists, a storekeeper and people talking (see `crew` in film.cpp).
 */
import { walk, act, compileScenario } from '../../static/js/core/timeline.js';
import { RED, ORANGE, QA, QA_PROPS, cribProps } from '../../static/js/scenarios/common.js';
import { FIX, NODES } from '../../static/js/core/layout.js';

// The walker stops facing the aircraft, so that every turn is a quarter: a half turn has no shorter way round.
const aside = { facing: Math.PI };
const step = (id, ...does) => ({ id, phase: 'Crew', task: 'Walking/Travel', element: id, do: does });

const take = compileScenario({
  id: 'crew', level: 0, title: 'Crew', workpiece: 'strap4', primary: 'red', preroll: 2, postroll: 2,
  actors: [{ ...RED, start: 'aisle_far_w', ...aside }, { ...ORANGE, start: 'kiosk' }, QA],
  props: [...cribProps([]), ...QA_PROPS],
  steps: [
    { ...step('out', walk('aisle_far_e', aside)), with: [{ actor: 'orange', from: 'start', offset: 0,
      chain: [act('kiosk', 40, { program: 'logon' }), walk('crib'), act('stand', 2), act('gather', 34, { items: [], lift: false }), act('stand', 16)] }] },
    step('turn', act('stand', 3, aside)),
    step('back', walk('aisle_far_w', aside)),
    step('idle', act('stand', 46, aside)),
  ],
});

// The storekeeper goes along a pallet of cartons: straightens one, checks the next, walks a few steps and back.
// Each line: from when to when, which hand, how far along the pallet the carton is, where he stands for it, and where he pushes it.
const round = take.actors.orange.segs.find((g) => g.params?.picks);
const carton = (along) => ({ x: FIX.cribTote.x - 0.13, y: 1.15, z: NODES.crib.z + along });
round.params.picks = [
  [1.2, 5.2, 'R', -0.25, -0.12, -0.5], [5.6, 9.4, 'L', 0.18, 0], [10.2, 16, 'R', -1.45, -1.25], [16.4, 20.4, 'R', -1.72, -1.5, -1.5],
  [20.9, 24.6, 'L', -1.1, -1.35], [25.2, 31.6, 'L', 0.22, 0, 0.05],
].map(([t0, t1, hand, along, stands, to]) => ({ t0, t1, hand, from: carton(along), to: to === undefined ? undefined : carton(to), returnFrac: 1, pick: 0.55, put: 0.85, shift: { x: -0.17, y: 0, z: stands } }));

export default take;
