/**
 * WATTS task catalog — 9 categories × 8 tasks, with the lean type fixed per task.
 *
 * Mirrors `CATALOG` in WATTS `templates/perform_study.html` exactly. WATTS does not let the
 * analyst override a task's lean type, so every answer-key element below maps to one of these
 * buttons and inherits its lean type. Keep this file in sync if the WATTS catalog changes.
 */

// Colours follow the WATTS perform-study lean colours (--ps-va, --ps-nvan, --ps-nvaw, --ps-nvad), with VA and
// NVAN nudged one step apart so every adjacent pair clears the colour-vision checks. NVAN stays a neutral
// grey on purpose ("necessary, no value"); lean codes are always printed beside the colour.
export const LEAN = {
  VA: { code: 'VA', name: 'Value Added', short: 'VA', color: '#1E8A50', ink: '#ffffff',
    help: 'Work that directly transforms the product (drilling, fastening, sealing, installing).' },
  NVAN: { code: 'NVAN', name: 'Non-Value Added — Necessary', short: 'NVAN', color: '#5A6474', ink: '#ffffff',
    help: 'Required but adds no direct value: inspections, system entry, documentation.' },
  NVAW: { code: 'NVAW', name: 'Non-Value Added — Work (waste)', short: 'NVAW', color: '#C47C00', ink: '#1a1a2e',
    help: 'Wasteful work: rework/repairs, walking/travel, material handling, searching.' },
  NVAD: { code: 'NVAD', name: 'Non-Value Added — Delay', short: 'NVAD', color: '#C0392B', ink: '#ffffff',
    help: 'Waiting and delays: waiting for QA or parts, gathering tools, equipment set-up.' },
};

export const LEAN_ORDER = ['VA', 'NVAN', 'NVAW', 'NVAD'];

export const CATALOG = [
  { name: 'Fastener Installation', type: 'VA', tasks: [
    ['Drilling Hole', 'VA'], ['Deburring', 'VA'], ['Countersinking', 'VA'], ['Installing Rivet', 'VA'],
    ['Installing Hi-Lok', 'VA'], ['Installing Bolt', 'VA'], ['Torquing Fastener', 'VA'], ['Applying Wet Sealant', 'VA'],
  ] },
  { name: 'Assembly Operations', type: 'VA', tasks: [
    ['Part Fitting', 'VA'], ['Shimming', 'VA'], ['Clamping/Fixturing', 'VA'], ['Applying Adhesive', 'VA'],
    ['Fay Surface Sealing', 'VA'], ['Component Install', 'VA'], ['Panel Installation', 'VA'], ['Tube/Duct Fitting', 'VA'],
  ] },
  { name: 'Electrical', type: 'VA', tasks: [
    ['Wire Routing', 'VA'], ['Cable Tie Install', 'VA'], ['Connector Mating', 'VA'], ['Terminal Crimping', 'VA'],
    ['Wire Marking', 'VA'], ['Harness Install', 'VA'], ['Continuity Test', 'NVAN'], ['Grounding/Bonding', 'VA'],
  ] },
  { name: 'Testing', type: 'VA', tasks: [
    ['Functional Test', 'VA'], ['System Test', 'VA'], ['Leak Test', 'VA'], ['Pressure Test', 'VA'],
    ['Electrical Test', 'VA'], ['Test Troubleshooting', 'NVAW'], ['Test Setup', 'NVAN'], ['Test Documentation', 'NVAN'],
  ] },
  { name: 'Quality', type: 'NVAN', tasks: [
    ['Self-Inspection', 'NVAN'], ['Peer Inspection', 'NVAN'], ['QA Buyoff', 'NVAN'], ['Dimensional Check', 'NVAN'],
    ['Torque Verification', 'NVAN'], ['NDI/NDT', 'NVAN'], ['First Article Insp', 'NVAN'], ['Sealant Cure Check', 'NVAN'],
  ] },
  { name: 'Support', type: 'NVAN', tasks: [
    ['Reading Work Instr', 'NVAN'], ['Paperwork/Stamps', 'NVAN'], ['MES/System Entry', 'NVAN'], ['Tool Calibration', 'NVAN'],
    ['Safety Procedure', 'NVAN'], ['FOD Check', 'NVAN'], ['Area Cleanup', 'NVAN'], ['Shift Handoff', 'NVAN'],
  ] },
  { name: 'Material Handling', type: 'NVAW', tasks: [
    ['Gathering Parts', 'NVAW'], ['Kit Retrieval', 'NVAW'], ['Tool Retrieval', 'NVAW'], ['Walking/Travel', 'NVAW'],
    ['Part Staging', 'NVAW'], ['Searching for Parts', 'NVAW'], ['Searching for Tools', 'NVAW'], ['Material Transport', 'NVAW'],
  ] },
  { name: 'Delays', type: 'NVAD', tasks: [
    ['Waiting for QA', 'NVAD'], ['Waiting for Parts', 'NVAD'], ['Waiting for Tools', 'NVAD'], ['Waiting for Engr', 'NVAD'],
    ['Gathering Tools', 'NVAD'], ['Setting Up Equip', 'NVAD'], ['Equipment Down', 'NVAD'], ['Personal Time', 'NVAD'],
  ] },
  { name: 'Rework/Other', type: 'NVAW', tasks: [
    ['Rework - Drilling', 'NVAW'], ['Rework - Fastener', 'NVAW'], ['Rework - Sealing', 'NVAW'], ['Rework - Electrical', 'NVAW'],
    ['Disassembly', 'NVAW'], ['Setup/Positioning', 'NVAW'], ['Training', 'NVAN'], ['Other', 'NVAW'],
  ] },
];

/** task name → { task, category, lean } */
export const TASKS = new Map();
for (const cat of CATALOG) {
  for (const [task, lean] of cat.tasks) TASKS.set(task, { task, category: cat.name, lean });
}

export function lookupTask(name) {
  const t = TASKS.get(name);
  if (!t) throw new Error(`Unknown WATTS task "${name}" — it must match a button in the WATTS catalog`);
  return t;
}

/** Loose match used when reading a trainee's WATTS export (case/spacing/punctuation-insensitive). */
export function normalizeTaskName(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const NORMALIZED = new Map([...TASKS.keys()].map((k) => [normalizeTaskName(k), k]));

export function findTask(name) {
  const key = NORMALIZED.get(normalizeTaskName(name));
  return key ? TASKS.get(key) : null;
}

export function normalizeLean(code) {
  const c = String(code || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (c === 'VA' || c === 'VALUEADDED') return 'VA';
  if (c.startsWith('NVAN') || c === 'NECESSARY') return 'NVAN';
  if (c.startsWith('NVAW') || c === 'WASTE' || c === 'WASTEFUL') return 'NVAW';
  if (c.startsWith('NVAD') || c === 'DELAY') return 'NVAD';
  return null;
}
