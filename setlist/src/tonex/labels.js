/**
 * Rótulos dos presets do TONEX Pedal (índice 0-based, como o pedal usa).
 * 150 presets = 50 bancos x 3 slots (A, B, C).
 */
export { PRESET_COUNT } from './protocol.js';
import { PRESET_COUNT } from './protocol.js';

const SLOTS = ['A', 'B', 'C'];

export function presetInfo(id) {
  const index = Math.min(Math.max(Math.trunc(id), 0), PRESET_COUNT - 1);
  const bank = Math.floor(index / 3) + 1;
  const slot = SLOTS[index % 3];
  return { index, bank, slot, label: `${String(bank).padStart(2, '0')}${slot}` };
}

export const presetLabel = (id) => presetInfo(id).label;
