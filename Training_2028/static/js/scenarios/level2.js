/**
 * Level 2 — primary mechanic (red) with a partial assist (orange) who holds an access panel in
 * place while red fastens it, then leaves. QA buys off the job; red logs off, packs up and leaves.
 */
import { walk, act } from '../core/timeline.js';
import { holePoint } from '../core/layout.js';
import { RED, ORANGE, QA, cribProps, QA_PROPS, seq } from './common.js';
import { rackPanelFrame } from '../core/poses.js';

const WP = 'panel8';
const HOLES = seq(8);

export default {
  id: 'level-2',
  level: 2,
  title: 'Level 2 — Mechanic with Partial Assist',
  subtitle: 'Install an access panel with a teammate holding it in place',
  difficulty: 'Intermediate',
  soi: 'TRN-201',
  line: 'Training',
  summary:
    'The primary mechanic (red shirt) logs on, gathers tools and sets up as in Level 1, then climbs to the aircraft. ' +
    'A teammate in an orange shirt brings the access panel and holds it in place while red installs eight fasteners, ' +
    'then leaves. Red calls QA, waits, QA buys off the job, red completes the final buy-off and log-off at the kiosk, ' +
    'then packs up the tools and leaves the work area.',
  objectives: [
    'Record the primary mechanic\'s flow only — the elements follow the red shirt.',
    'Add the orange teammate in WATTS as a Partial Assist and start/stop the assist timer when they enter and leave the work area.',
    'Panel positioning and fastening are value-added work even though two people are involved.',
  ],
  observations: [
    'Orange is in the work area for well over a minute but only physically needed while the panel is held — staging the panel at the stand before the assist arrives would shorten the assist.',
    'Red walks to the kiosk and back twice; buying off and logging off after breaking down tools would save one round trip.',
    'Value-added work is under a quarter of the flow; travel and waiting dominate.',
  ],
  workpiece: WP,
  primary: 'red',
  actors: [RED, ORANGE, QA],
  props: [
    ...cribProps(['driver', 'boltkit']),
    { id: 'panel', kind: 'panel', init: { mode: 'frame', frame: rackPanelFrame() } },
    ...QA_PROPS,
  ],
  steps: [
    { id: 'walk-kiosk-start', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the job kiosk', do: [walk('kiosk')] },
    {
      id: 'log-on', phase: 'Start-up', task: 'MES/System Entry', element: 'Log on to the job',
      detail: 'Badge in, log on, open the job and review the job instructions.', alt: ['Reading Work Instr'],
      do: [act('kiosk', 20, { program: 'logon' })],
    },
    { id: 'walk-crib', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the tool crib', do: [walk('crib')] },
    {
      id: 'gather-tools', phase: 'Start-up', task: 'Gathering Tools', element: 'Gather tools & fasteners',
      detail: 'Fastener driver and bolt kit into the tote.', alt: ['Tool Retrieval', 'Kit Retrieval'],
      altLeanNote: 'Tool Retrieval / Kit Retrieval record as NVAW.',
      do: [act('gather', 12, { items: ['driver', 'boltkit'] })],
    },
    { id: 'walk-cart', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the work area tool cart', do: [walk('bench')] },
    {
      id: 'setup', phase: 'Start-up', task: 'Setting Up Equip', element: 'Tool set-up',
      detail: 'Unpack the driver and bolt kit, fit the socket and test the driver.', alt: ['Setup/Positioning'],
      do: [act('setup', 16, { items: ['driver', 'boltkit'], pouch: ['boltkit'], mainTool: 'driver', assemble: 4.5, assembleLabel: 'Fit socket & test driver' })],
    },
    {
      id: 'climb', phase: 'Start-up', task: 'Walking/Travel', element: 'Go to the aircraft (climb the work stand)',
      cue: 'Orange teammate is on the way with the panel.',
      do: [walk('red_panel')],
      // Orange walks over, picks the panel up and arrives 1 s after red reaches the panel location.
      with: [{ actor: 'orange', chain: [walk('rack'), act('pickPanel', 3), walk('orange_hold')], align: 'end', from: 'end', offset: 1 }],
    },
    {
      id: 'position', phase: 'Panel installation', task: 'Panel Installation', element: 'Position the panel on the aircraft (with assist)',
      detail: 'Orange lifts the panel into the opening; red aligns the edges and holes.',
      alt: ['Part Fitting', 'Component Install'],
      do: [act('alignPanel', 12, { reach: 4.2, mark: 7.0, shot: 'panel' })],
      with: [{ actor: 'orange', ...act('holdPanel', null, { lift: 0.3, liftDur: 3.4 }), from: 'start', offset: 1, until: { step: 'fasten', edge: 'end', offset: -1.0 } }],
      say: [[1.2, 'orange', 'Got the panel — lifting it into place.', 3]],
    },
    {
      id: 'fasten', phase: 'Panel installation', task: 'Installing Bolt', element: 'Install 8 panel fasteners (orange holds)',
      detail: 'Eight fasteners around the panel with the power driver while orange holds the panel.',
      alt: ['Installing Hi-Lok', 'Installing Rivet', 'Torquing Fastener', 'Panel Installation'],
      do: [act('fasten', null, { wp: WP, holes: HOLES, per: 4.5, tool: 'driver', itemLabel: 'Install fastener', minShift: -0.88, maxShift: 0.12, shot: 'panel' })],
      with: [{ actor: 'orange', ...walk('orange_start'), from: 'end', offset: -1.0 }],
      say: [[33.5, 'orange', 'All yours — heading back to my job.', 3]],
    },
    { id: 'walk-kiosk-qa', phase: 'Inspection & buy-off', task: 'Walking/Travel', element: 'Walk to the job kiosk', do: [walk('kiosk')] },
    {
      id: 'call-qa', phase: 'Inspection & buy-off', task: 'MES/System Entry', element: 'Call QA for inspection',
      alt: ['Paperwork/Stamps'], say: [[3.4, 'red', 'Calling QA to buy off the panel.', 3]],
      do: [act('kiosk', 8, { program: 'callQA', inspection: 'Panel installation inspection' })],
    },
    { id: 'walk-back-qa', phase: 'Inspection & buy-off', task: 'Walking/Travel', element: 'Walk back to the work stand', do: [walk('standby')] },
    {
      id: 'wait-qa', phase: 'Inspection & buy-off', task: 'Waiting for QA', element: 'Wait for QA',
      do: [act('wait', 15, { look: 'stairs_top' })],
      with: [{ actor: 'qa', ...walk('qa_spot'), align: 'end', from: 'end' }],
    },
    {
      id: 'qa-buyoff', phase: 'Inspection & buy-off', task: 'QA Buyoff', element: 'QA inspects & buys off the job',
      alt: ['Dimensional Check', 'Torque Verification'],
      do: [act('stand', 18, { pose: 'stand', look: holePoint(WP, 4), shot: 'qa-close' })],
      with: [
        { actor: 'qa', ...act('inspect', 18, { wp: WP, holes: HOLES, text: 'QA BUY-OFF ✓', result: 'final', inspectLabel: 'QA checks 8 fasteners', signLabel: 'QA buys off the job' }) },
        { actor: 'qa', ...walk('qa_desk'), from: 'end' },
      ],
      say: [[14, 'qa', 'Panel is good — bought off.', 3]],
    },
    { id: 'walk-kiosk-end', phase: 'Close-out', task: 'Walking/Travel', element: 'Walk to the job kiosk', do: [walk('kiosk')] },
    {
      id: 'buy-off', phase: 'Close-out', task: 'MES/System Entry', element: 'Final buy-off & log off the job',
      alt: ['Paperwork/Stamps'], do: [act('kiosk', 18, { program: 'buyoff' })],
    },
    { id: 'walk-cart-end', phase: 'Close-out', task: 'Walking/Travel', element: 'Walk back to the tool cart', do: [walk('bench')] },
    {
      id: 'breakdown', phase: 'Close-out', task: 'Gathering Tools', element: 'Gather tools (breakdown)',
      detail: 'Pack the driver and bolt kit back into the tote.', alt: ['Area Cleanup', 'Tool Retrieval'],
      do: [act('pack', 12, { items: ['driver', 'boltkit'] })],
    },
    {
      id: 'leave-area', phase: 'Close-out', task: 'Walking/Travel', element: 'Leave the work area',
      cue: 'Ends when the mechanic reaches the aisle.',
      do: [walk('aisle_w')],
    },
  ],
  post: [{ actor: 'red', ...walk('aisle_far_w') }],
};
