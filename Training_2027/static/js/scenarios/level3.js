/**
 * Level 3 — rework & repair. A missing drill bit has to be searched for, and QA rejects one
 * fastener at the in-process inspection, which is removed, reamed and replaced before QA accepts.
 * Exercises the NVAW (wasteful work) buttons: Searching for Tools, Rework - Fastener/Drilling.
 */
import { walk, act } from '../core/timeline.js';
import { holePoint } from '../core/layout.js';
import { RED, QA, cribProps, QA_PROPS, seq } from './common.js';

const WP = 'strap4';
const HOLES = seq(4);
const BAD = 2; // third fastener

export default {
  id: 'level-3',
  level: 3,
  title: 'Level 3 — Rework & Repair',
  subtitle: 'Search for a missing tool, QA rejection and fastener rework',
  difficulty: 'Advanced',
  soi: 'TRN-301',
  line: 'Training',
  summary:
    'A solo mechanic finds the drill bit missing from the shadow board and has to search for it. After drilling four ' +
    'holes and installing four Hi-Loks, QA rejects fastener 3 at the in-process inspection. The mechanic removes it, ' +
    'reams the hole to the next oversize and installs a new fastener; QA re-inspects and accepts. The mechanic then ' +
    'breaks down tools and completes the buy-off and log-off.',
  objectives: [
    'Recognise wasteful work (NVAW): searching for tools and every rework step.',
    'Split the rework into its own elements: remove, ream, re-install.',
    'Keep timing the QA inspection that ends in a rejection — it is still a QA element.',
  ],
  observations: [
    'Searching for the drill bit is pure waste — a shadow board is only useful if tools are returned to it.',
    'The rejected fastener costs three rework elements plus a re-inspection: first-time quality is cheaper than inspection.',
    'Rework (NVAW) time is close to the original value-added time for that fastener many times over.',
  ],
  workpiece: WP,
  primary: 'red',
  actors: [RED, QA],
  props: [...cribProps(['drill', 'hikit', 'wrench']), { id: 'bitcase', init: { mode: 'at', pos: { x: -27.62, y: 0.78, z: 8.75 }, rotY: Math.PI / 2 } },
    { id: 'cutter', init: { mode: 'pouch', actor: 'red' } }, ...QA_PROPS],
  steps: [
    { id: 'walk-kiosk-start', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the job kiosk', do: [walk('kiosk')] },
    {
      id: 'log-on', phase: 'Start-up', task: 'MES/System Entry', element: 'Log on to the job', alt: ['Reading Work Instr'],
      do: [act('kiosk', 20, { program: 'logon' })],
    },
    { id: 'walk-crib', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the tool crib', do: [walk('crib')] },
    {
      id: 'gather-tools', phase: 'Start-up', task: 'Gathering Tools', element: 'Gather tools & fasteners',
      detail: 'Drill motor, Hi-Lok kit and wrench into the tote — the drill bit is not on the shadow board.',
      alt: ['Tool Retrieval', 'Kit Retrieval'], altLeanNote: 'Tool Retrieval / Kit Retrieval record as NVAW.',
      do: [act('gather', 10, { items: ['drill', 'hikit', 'wrench'], lift: false })],
    },
    {
      id: 'search-bit', phase: 'Start-up', task: 'Searching for Tools', element: 'Search for the missing drill bit',
      detail: 'The bit\'s spot on the shadow board is empty; the mechanic searches shelves and drawers and finds it in the wrong drawer.',
      cue: 'Starts when the mechanic stops at the empty shadow-board outline.',
      say: [[0.4, 'red', 'Where\'s the #30 drill bit?', 2.8], [12.6, 'red', 'Found it — wrong drawer.', 2.8]],
      do: [act('search', 16, { found: 'bitcase', slot: 4 })],
    },
    { id: 'walk-cart', phase: 'Start-up', task: 'Walking/Travel', element: 'Walk to the work area tool cart', do: [walk('bench')] },
    {
      id: 'setup', phase: 'Start-up', task: 'Setting Up Equip', element: 'Tool & job set-up', alt: ['Setup/Positioning'],
      do: [act('setup', 20, { items: ['drill', 'bitcase', 'hikit', 'wrench'], pouch: ['hikit', 'wrench'] })],
    },
    { id: 'climb-stand', phase: 'Start-up', task: 'Walking/Travel', element: 'Climb the work stand to the aircraft', do: [walk('work')] },
    {
      id: 'drill-holes', phase: 'Fastener installation', task: 'Drilling Hole', element: 'Drill 4 holes',
      do: [act('drill', null, { wp: WP, holes: HOLES, per: 5, itemLabel: 'Drill hole' })],
    },
    {
      id: 'install-hiloks', phase: 'Fastener installation', task: 'Installing Hi-Lok', element: 'Install 4 Hi-Lok fasteners',
      detail: 'Fastener 3 goes in cocked (not seated) — watch the third collar.',
      alt: ['Installing Rivet', 'Installing Bolt'],
      do: [act('fasten', null, { wp: WP, holes: HOLES, per: 5, swapFrom: 'drill', swapTo: 'wrench', bad: BAD, itemLabel: 'Install Hi-Lok' })],
    },
    { id: 'walk-kiosk-ipi', phase: 'In-process inspection', task: 'Walking/Travel', element: 'Walk to the job kiosk', do: [walk('kiosk')] },
    {
      id: 'call-qa-ipi', phase: 'In-process inspection', task: 'MES/System Entry', element: 'Call QA — in-process inspection',
      alt: ['Paperwork/Stamps'], do: [act('kiosk', 8, { program: 'callQA', inspection: 'In-process inspection (IPI)' })],
    },
    { id: 'walk-back-ipi', phase: 'In-process inspection', task: 'Walking/Travel', element: 'Walk back to the work stand', do: [walk('standby')] },
    {
      id: 'wait-qa', phase: 'In-process inspection', task: 'Waiting for QA', element: 'Wait for QA',
      do: [act('wait', 12, { look: 'stairs_top' })],
      with: [{ actor: 'qa', ...walk('qa_spot'), align: 'end', from: 'end' }],
    },
    {
      id: 'qa-reject', phase: 'In-process inspection', task: 'QA Buyoff', element: 'QA in-process inspection — fastener 3 rejected',
      detail: 'QA finds fastener 3 not seated and rejects it; QA steps aside to wait for the rework.',
      alt: ['Dimensional Check', 'Torque Verification'],
      do: [act('stand', 15, { pose: 'stand', look: holePoint(WP, BAD), shot: 'qa-close' })],
      with: [
        { actor: 'qa', ...act('inspect', 15, { wp: WP, holes: HOLES, reject: BAD, result: 'reject', text: 'REJECT — FASTENER 3 NOT SEATED', tagHole: BAD, inspectLabel: 'QA checks 4 fasteners', signLabel: 'QA writes up the rejection' }) },
        { actor: 'qa', ...walk('qa_wait'), from: 'end' },
      ],
      say: [[9.2, 'qa', 'Number 3 isn\'t seated — that one has to come out.', 3.4]],
    },
    {
      id: 'remove-fastener', phase: 'Rework', task: 'Rework - Fastener', element: 'Remove the rejected fastener',
      detail: 'Cut off the collar and drive out the pin.',
      alt: ['Disassembly'],
      do: [walk('work', { shot: 'work' }), act('rework', null, { wp: WP, holes: [BAD], per: 9, tool: 'cutter', swapFrom: 'wrench', swapTo: 'cutter', swapDur: 1.2, itemLabel: 'Remove fastener', forceSubs: true })],
    },
    {
      id: 'ream-hole', phase: 'Rework', task: 'Rework - Drilling', element: 'Ream the hole to the next oversize',
      do: [act('rework', null, { wp: WP, holes: [BAD], per: 7, tool: 'drill', swapFrom: 'cutter', swapTo: 'drill', swapDur: 1.2, itemLabel: 'Ream hole', forceSubs: true })],
    },
    {
      id: 'install-oversize', phase: 'Rework', task: 'Rework - Fastener', element: 'Install the oversize Hi-Lok',
      do: [act('rework', null, { wp: WP, holes: [BAD], per: 6, tool: 'wrench', swapFrom: 'drill', swapTo: 'wrench', swapDur: 1.2, itemLabel: 'Install oversize Hi-Lok', forceSubs: true })],
    },
    {
      id: 'qa-reinspect', phase: 'Rework', task: 'QA Buyoff', element: 'QA re-inspection — accepted',
      do: [walk('standby'), act('stand', 9, { pose: 'stand', look: holePoint(WP, BAD), shot: 'qa-close' })],
      with: [
        { actor: 'qa', chain: [walk('qa_spot'), act('inspect', 8, { wp: WP, holes: [BAD], sign: 3, text: 'IPI ACCEPTED', inspectLabel: 'QA re-checks fastener 3', signLabel: 'QA accepts the rework' })], align: 'end', from: 'end' },
        { actor: 'qa', ...walk('qa_desk'), from: 'end' },
      ],
    },
    { id: 'walk-cart-end', phase: 'Close-out', task: 'Walking/Travel', element: 'Walk down to the tool cart', do: [walk('bench')] },
    {
      id: 'breakdown', phase: 'Close-out', task: 'Gathering Tools', element: 'Break down & gather tools', alt: ['Area Cleanup', 'Tool Retrieval'],
      do: [act('pack', 14, { items: ['drill', 'wrench', 'cutter', 'hikit', 'bitcase'] })],
    },
    { id: 'walk-kiosk-end', phase: 'Close-out', task: 'Walking/Travel', element: 'Leave the work area — walk to the kiosk', do: [walk('kiosk')] },
    {
      id: 'buy-off', phase: 'Close-out', task: 'MES/System Entry', element: 'Final buy-off & log off the job', alt: ['Paperwork/Stamps'],
      do: [act('kiosk', 18, { program: 'buyoff' })],
    },
  ],
  post: [{ actor: 'red', ...walk('aisle_far_w') }],
};
