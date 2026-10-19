/** Shared actor and prop definitions for the training scenarios. */
import { FIX, NODES } from '../core/layout.js';

export const RED = {
  id: 'red', name: 'Mechanic A', shirtName: 'Red shirt', shirt: '#c62828', pants: '#26324a', skin: '#c99a76',
  hair: '#2b211b', hairStyle: 'short', wattsRole: 'Primary Mechanic', bemsid: '1000001', start: 'start', idle: 'stand', label: 'Mechanic A · Primary',
};

export const ORANGE = {
  id: 'orange', name: 'Mechanic B', shirtName: 'Orange shirt', shirt: '#ef6c00', pants: '#2c2f38', skin: '#8d5a3c',
  hair: '#151010', hairStyle: 'crop', wattsRole: 'Partial Assist', bemsid: '1000002', start: 'orange_start', idle: 'stand', label: 'Mechanic B · Assist',
};

export const QA = {
  id: 'qa', name: 'QA Inspector', shirtName: 'Blue shirt', shirt: '#1f5fbf', pants: '#3a3f4a', skin: '#e0b896',
  hair: '#6b4a2b', hairStyle: 'ponytail', gloves: false, vest: true, wattsRole: null, roleLabel: 'Quality inspector (not recorded as a mechanic)',
  start: 'qa_desk', idle: 'desk', label: 'QA Inspector',
};

const at = (pos, rotY = 0) => ({ mode: 'at', pos, rotY });

export function cribProps(ids) {
  const props = [{ id: 'tote', init: at(FIX.cribTote) }];
  for (const id of ids) {
    const pos = FIX.cribShelf[id] || FIX.shadow[id];
    props.push({ id, init: at(pos, Math.PI / 2) });
  }
  return props;
}

export const QA_PROPS = [
  { id: 'tablet', init: { mode: 'hand', actor: 'qa', hand: 'L' } },
  { id: 'flashlight', init: { mode: 'pouch', actor: 'qa' } },
];

export const seq = (n) => Array.from({ length: n }, (_, i) => i);

export { NODES };
