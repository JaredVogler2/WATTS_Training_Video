/**
 * Level 1 — one mechanic: log on, tools, drill & fasten, in-process QA, seal, cure, final QA,
 * breakdown, buy-off and log off.
 */
import { walk, act } from '../core/timeline.js';
import { holePoint } from '../core/layout.js';
import { RED, QA, cribProps, QA_PROPS, seq } from './common.js';

const WP = 'strap6';
const HOLES = seq(6);

export default {
  id: 'level-1',
  level: 1,
  title: 'Level 1 — Solo Mechanic',
  subtitle: 'Drill, fasten, seal & buy off a splice strap',
  difficulty: 'Introductory',
  soi: 'TRN-101',
  line: 'Training',
  summary:
    'One mechanic (red shirt) logs on to the job, gathers tools, sets up, drills six holes and installs six Hi-Lok ' +
    'fasteners, calls QA for an in-process inspection, applies sealant, waits out an accelerated 1-minute cure, ' +
    'calls QA for the final inspection, breaks down tools and completes the final buy-off and log-off at the kiosk.',
  objectives: [
    'Start your WATTS study the moment the countdown reaches START and tap a new task every time the work changes.',
    'Separate travel (walking) from the work it leads to — every walk is its own element.',
    'Capture QA waits and the sealant cure as their own elements.',
  ],
  observations: [
    'Five of the walks are trips to or from the kiosk (two QA calls and the buy-off), about 50 s of travel — calling QA by radio or from a point-of-use terminal at the stand removes most of it.',
    'Waiting for QA happens twice; calling QA before walking back (or while finishing the last fasteners) overlaps the wait with work.',
    'The sealant cure is the single longest element even at the accelerated 1:00 — in production, plan other work during cure.',
  ],
  workpiece: WP,
  primary: 'red',
  actors: [RED, QA],
  props: [...cribProps(['drill', 'bitcase', 'hikit', 'sealgun', 'wrench']), ...QA_PROPS],
  steps: [
    {
      id: 'walk-kiosk-start', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the job kiosk',
      detail: 'From the aisle to the job computer kiosk.',
      cue: 'Starts when the mechanic starts walking; ends when they stop at the kiosk.',
      do: [walk('kiosk')],
    },
    {
      id: 'log-on', phase: 'Start-up', task: 'MES/System Entry', element: 'Log on to the job',
      detail: 'Badge in, log on, open the job and review the job instructions.',
      cue: 'Badge tap at the kiosk → job card on screen.',
      alt: ['Reading Work Instr'],
      do: [act('kiosk', 20, { program: 'logon' })],
    },
    {
      id: 'walk-crib', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the tool crib',
      do: [walk('crib')],
    },
    {
      id: 'gather-tools', phase: 'Start-up', task: 'Gathering Tools', element: 'Gather tools & fasteners',
      detail: 'Drill motor, drill bits, Hi-Lok fastener kit, sealant gun and Hi-Lok wrench into the tote.',
      alt: ['Tool Retrieval', 'Kit Retrieval'],
      altLeanNote: 'Tool Retrieval / Kit Retrieval are Material Handling buttons and record as NVAW.',
      do: [act('gather', 18, { items: ['drill', 'bitcase', 'hikit', 'sealgun', 'wrench'] })],
    },
    {
      id: 'walk-cart', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the work area tool cart',
      do: [walk('bench')],
    },
    {
      id: 'setup', phase: 'Start-up', task: 'Setting Up Equip', element: 'Tool & job set-up',
      detail: 'Unpack the tote onto the cart, install the drill bit and test the drill, stow hand tools in the pouch.',
      alt: ['Setup/Positioning'],
      altLeanNote: 'Setup/Positioning (Rework/Other) records as NVAW.',
      do: [act('setup', 22, { items: ['drill', 'bitcase', 'hikit', 'wrench', 'sealgun'], pouch: ['hikit', 'wrench', 'sealgun'] })],
    },
    {
      id: 'climb-stand', phase: 'Start-up', task: 'Walking/Travel', element: 'Climb the work stand to the aircraft',
      do: [walk('work')],
    },
    {
      id: 'drill-holes', phase: 'Fastener installation', task: 'Drilling Hole', element: 'Drill 6 holes through the splice strap',
      detail: 'Six holes, about 5 s each (position, drill, withdraw).',
      cue: 'Drill noise starts on hole 1 and stops after hole 6.',
      do: [act('drill', null, { wp: WP, holes: HOLES, per: 5, itemLabel: 'Drill hole' })],
    },
    {
      id: 'install-hiloks', phase: 'Fastener installation', task: 'Installing Hi-Lok', element: 'Install 6 Hi-Lok fasteners',
      detail: 'Swap the drill for the Hi-Lok wrench, insert each pin and run the collar down.',
      alt: ['Installing Rivet', 'Installing Bolt', 'Torquing Fastener'],
      do: [act('fasten', null, { wp: WP, holes: HOLES, per: 5, swapFrom: 'drill', swapTo: 'wrench', itemLabel: 'Install Hi-Lok' })],
    },
    {
      id: 'walk-kiosk-ipi', phase: 'In-process inspection', task: 'Walking/Travel', element: 'Walk to the job kiosk',
      do: [walk('kiosk')],
    },
    {
      id: 'call-qa-ipi', phase: 'In-process inspection', task: 'MES/System Entry', element: 'Call QA — in-process inspection',
      detail: 'Request the in-process inspection (IPI) in the job system; QA is notified.',
      alt: ['Paperwork/Stamps'],
      say: [[3.4, 'red', 'Calling QA for the in-process inspection.', 3.2]],
      do: [act('kiosk', 8, { program: 'callQA', inspection: 'In-process inspection (IPI)' })],
    },
    {
      id: 'walk-back-ipi', phase: 'In-process inspection', task: 'Walking/Travel', element: 'Walk back to the work stand',
      do: [walk('standby')],
    },
    {
      id: 'wait-ipi', phase: 'In-process inspection', task: 'Waiting for QA', element: 'Wait for QA',
      detail: 'Mechanic waits at the stand until QA arrives.',
      cue: 'Ends when QA reaches the work spot.',
      do: [act('wait', 15, { look: 'stairs_top' })],
      with: [{ actor: 'qa', ...walk('qa_spot'), align: 'end', from: 'end' }],
    },
    {
      id: 'qa-ipi', phase: 'In-process inspection', task: 'QA Buyoff', element: 'QA in-process inspection — accepted',
      detail: 'QA checks each fastener with a light, records the IPI and tags it accepted.',
      alt: ['Dimensional Check', 'Torque Verification', 'Peer Inspection'],
      do: [act('stand', 20, { pose: 'stand', look: holePoint(WP, 2), shot: 'qa-close' })],
      with: [
        { actor: 'qa', ...act('inspect', 20, { wp: WP, holes: HOLES, text: 'IPI ACCEPTED', inspectLabel: 'QA checks 6 fasteners', signLabel: 'QA records IPI & tags it' }) },
        { actor: 'qa', ...walk('qa_desk'), from: 'end' },
      ],
      say: [[0.6, 'qa', 'QA here — checking your fasteners.', 3]],
    },
    {
      id: 'apply-sealant', phase: 'Sealing & cure', task: 'Applying Wet Sealant', element: 'Apply sealant over the 6 fasteners',
      detail: 'Step back to the work spot, swap to the sealant gun and cap each fastener.',
      alt: ['Fay Surface Sealing'],
      do: [walk('work', { shot: 'work' }), act('seal', null, { wp: WP, holes: HOLES, per: 3.5, swapFrom: 'wrench', swapTo: 'sealgun', itemLabel: 'Seal fastener' })],
    },
    {
      id: 'cure-wait', phase: 'Sealing & cure', task: 'Sealant Cure Check', element: 'Wait for sealant cure (accelerated 1:00)',
      detail: 'The mechanic waits for the sealant to cure. Cure time is accelerated to 1 minute for training.',
      note: 'WATTS has no "waiting for cure" delay button; Sealant Cure Check (Quality) is the catalogue\'s cure element and records as NVAN. ' +
        'If your team books cure waits as a delay, any Delays (NVAD) button is accepted.',
      altLean: ['NVAD'],
      do: [act('cure', 60, { wp: WP, shot: 'work' })],
    },
    {
      id: 'walk-kiosk-final', phase: 'Final inspection', task: 'Walking/Travel', element: 'Walk to the job kiosk',
      do: [walk('kiosk')],
    },
    {
      id: 'call-qa-final', phase: 'Final inspection', task: 'MES/System Entry', element: 'Call QA — final inspection',
      alt: ['Paperwork/Stamps'],
      say: [[3.4, 'red', 'Ready for final inspection.', 3]],
      do: [act('kiosk', 8, { program: 'callQA', inspection: 'Final inspection' })],
    },
    {
      id: 'walk-back-final', phase: 'Final inspection', task: 'Walking/Travel', element: 'Walk back to the work stand',
      do: [walk('standby')],
    },
    {
      id: 'wait-final', phase: 'Final inspection', task: 'Waiting for QA', element: 'Wait for QA (10 s)',
      do: [act('wait', 10, { look: 'stairs_top', phase: 6 })],
      with: [{ actor: 'qa', ...walk('qa_spot'), align: 'end', from: 'end' }],
    },
    {
      id: 'qa-final', phase: 'Final inspection', task: 'QA Buyoff', element: 'QA final inspection — OK for final buy-off',
      detail: 'QA checks the cured sealant and fasteners, then tags the job OK for final buy-off.',
      alt: ['Sealant Cure Check', 'Dimensional Check'],
      do: [act('stand', 18, { pose: 'stand', look: holePoint(WP, 3), shot: 'qa-close' })],
      with: [
        { actor: 'qa', ...act('inspect', 18, { wp: WP, holes: HOLES, text: 'OK FOR FINAL BUY-OFF', result: 'final', inspectLabel: 'QA final check of sealant & fasteners', signLabel: 'QA OKs job for final buy-off' }) },
        { actor: 'qa', ...walk('qa_desk'), from: 'end' },
      ],
      say: [[14.5, 'qa', 'Looks good — OK for final buy-off.', 3.2]],
    },
    {
      id: 'walk-cart-end', phase: 'Close-out', task: 'Walking/Travel', element: 'Walk down to the tool cart',
      do: [walk('bench')],
    },
    {
      id: 'breakdown', phase: 'Close-out', task: 'Gathering Tools', element: 'Break down & gather tools',
      detail: 'Pack the drill, wrench, sealant gun, fastener kit and bits back into the tote.',
      alt: ['Area Cleanup', 'Tool Retrieval'],
      altLeanNote: 'Area Cleanup records as NVAN; Tool Retrieval as NVAW.',
      do: [act('pack', 16, { items: ['drill', 'wrench', 'sealgun', 'hikit', 'bitcase'] })],
    },
    {
      id: 'walk-kiosk-end', phase: 'Close-out', task: 'Walking/Travel', element: 'Leave the work area — walk to the kiosk',
      do: [walk('kiosk')],
    },
    {
      id: 'buy-off', phase: 'Close-out', task: 'MES/System Entry', element: 'Final buy-off & log off the job',
      detail: 'Badge, record the final buy-off and log off the job.',
      alt: ['Paperwork/Stamps'],
      do: [act('kiosk', 18, { program: 'buyoff' })],
    },
  ],
  post: [{ actor: 'red', ...walk('aisle_far_w') }],
};
