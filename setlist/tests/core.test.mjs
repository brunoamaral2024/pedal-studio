import test from 'node:test';
import assert from 'node:assert/strict';

import {
  presetInfo,
  presetIndex,
  formatLabel,
  presetToMidi,
  midiToPreset,
  newSetlist,
  newSong,
  addSong,
  removeSong,
  moveSong,
  updateSong,
  nextSong,
  prevSong,
  normalizeState,
  presetBanks,
  songTitle,
  TONEX_PEDAL,
} from '../src/core.js';

test('modelo: 150 presets em 50 bancos de 3', () => {
  assert.equal(TONEX_PEDAL.presets, 150);
  assert.equal(TONEX_PEDAL.banks, 50);
  assert.deepEqual(TONEX_PEDAL.slots, ['A', 'B', 'C']);
});

test('presetInfo mapeia índice -> banco/slot/rótulo', () => {
  assert.deepEqual(presetInfo(1), { index: 1, bank: 1, slot: 'A', label: '01A' });
  assert.deepEqual(presetInfo(2), { index: 2, bank: 1, slot: 'B', label: '01B' });
  assert.deepEqual(presetInfo(3), { index: 3, bank: 1, slot: 'C', label: '01C' });
  assert.deepEqual(presetInfo(4), { index: 4, bank: 2, slot: 'A', label: '02A' });
  assert.deepEqual(presetInfo(150), { index: 150, bank: 50, slot: 'C', label: '50C' });
});

test('presetInfo trava valores fora da faixa', () => {
  assert.equal(presetInfo(0).index, 1);
  assert.equal(presetInfo(999).index, 150);
});

test('presetIndex é o inverso de presetInfo', () => {
  for (const i of [1, 2, 3, 4, 77, 126, 127, 150]) {
    const info = presetInfo(i);
    assert.equal(presetIndex(info.bank, info.slot), i);
  }
});

test('formatLabel preenche com zero', () => {
  assert.equal(formatLabel(1, 'A'), '01A');
  assert.equal(formatLabel(42, 'C'), '42C');
});

test('MIDI: PC simples no primeiro banco', () => {
  assert.deepEqual(presetToMidi(1, { channel: 1 }), [{ type: 'pc', channel: 0, program: 0 }]);
  assert.deepEqual(presetToMidi(126, { channel: 1 }), [{ type: 'pc', channel: 0, program: 125 }]);
});

test('MIDI: presets acima de 126 usam CC0 = 1', () => {
  assert.deepEqual(presetToMidi(127, { channel: 1 }), [
    { type: 'cc', channel: 0, cc: 0, value: 1 },
    { type: 'pc', channel: 0, program: 0 },
  ]);
  assert.deepEqual(presetToMidi(150, { channel: 1 }), [
    { type: 'cc', channel: 0, cc: 0, value: 1 },
    { type: 'pc', channel: 0, program: 23 },
  ]);
});

test('MIDI: modo none e direct', () => {
  assert.deepEqual(presetToMidi(150, { mode: 'none' }), [
    { type: 'pc', channel: 0, program: 127 },
  ]);
  assert.deepEqual(presetToMidi(150, { mode: 'direct' }), [
    { type: 'pc', channel: 0, program: 127 },
  ]);
});

test('MIDI: canal é 0-based e limitado', () => {
  assert.equal(presetToMidi(1, { channel: 16 })[0].channel, 15);
});

test('MIDI: ida e volta preset <-> (PC, banco)', () => {
  assert.equal(midiToPreset(0, 0), 1);
  assert.equal(midiToPreset(0, 1), 127);
  assert.equal(midiToPreset(23, 1), 150);
  assert.equal(midiToPreset(999, 0), 128);
});

test('setlist: adicionar, remover, mover', () => {
  let list = newSetlist('Show', [newSong('Um', 1), newSong('Dois', 4), newSong('Três', 7)]);
  assert.equal(list.songs.length, 3);

  list = addSong(list, newSong('Quatro', 9));
  assert.equal(list.songs.length, 4);
  assert.equal(list.songs[3].title, 'Quatro');

  const removed = removeSong(list, list.songs[1].id);
  assert.equal(removed.songs.length, 3);
  assert.equal(removed.songs[1].title, 'Três');

  const moved = moveSong(removed, 0, 2);
  assert.deepEqual(
    moved.songs.map((s) => s.title),
    ['Três', 'Quatro', 'Um'],
  );
});

test('setlist: mover para fora dos limites não quebra', () => {
  const list = newSetlist('x', [newSong('a', 1), newSong('b', 2)]);
  assert.deepEqual(moveSong(list, 9, 0).songs.map((s) => s.title), ['a', 'b']);
  assert.deepEqual(moveSong(list, 0, 99).songs.map((s) => s.title), ['b', 'a']);
});

test('setlist: updateSong altera só a música escolhida', () => {
  const list = newSetlist('x', [newSong('a', 1), newSong('b', 2)]);
  const upd = updateSong(list, list.songs[0].id, { preset: 42, notes: 'solo' });
  assert.equal(upd.songs[0].preset, 42);
  assert.equal(upd.songs[0].notes, 'solo');
  assert.equal(upd.songs[1].preset, 2);
});

test('setlist: navegação next/prev com volta', () => {
  const a = newSong('a', 1);
  const b = newSong('b', 2);
  const list = newSetlist('x', [a, b]);

  assert.equal(nextSong(list, a.id).id, b.id);
  assert.equal(nextSong(list, b.id), null);
  assert.equal(nextSong(list, 'inexistente').id, a.id);
  assert.equal(prevSong(list, b.id).id, a.id);
  assert.equal(prevSong(list, a.id), null);
  assert.equal(nextSong(newSetlist('vazia'), null), null);
});

test('normalizeState limpa lixo e preserva o válido', () => {
  const s = normalizeState({
    presets: { 1: { name: 'Clean' }, 0: { name: 'x' }, 999: { name: 'y' }, abc: {} },
    setlists: [
      { id: 'a', name: 'Domingo', songs: [{ id: 's1', title: 'T', preset: 4 }, { id: 's2', preset: 999 }, null] },
      'lixo',
    ],
    settings: { channel: 99, pcMode: 'banana' },
    activeSetlistId: 'naoexiste',
  });

  assert.deepEqual(Object.keys(s.presets), ['1']);
  assert.equal(s.setlists.length, 1);
  assert.equal(s.setlists[0].songs.length, 2);
  assert.equal(s.setlists[0].songs[1].preset, 150);
  assert.equal(s.settings.channel, 16);
  assert.equal(s.settings.pcMode, 'auto');
  assert.equal(s.activeSetlistId, 'a');
});

test('normalizeState sobrevive a entrada inválida', () => {
  for (const bad of [null, undefined, 42, 'x', []]) {
    const s = normalizeState(bad);
    assert.equal(s.version, 1);
    assert.deepEqual(s.setlists, []);
  }
});

test('presetBanks tem 50 bancos de 3 e usa nome customizado', () => {
  const banks = presetBanks({ 4: { name: 'Crunch' } });
  assert.equal(banks.length, 50);
  assert.equal(banks[0].length, 3);
  assert.equal(banks[1][0].name, 'Crunch');
  assert.equal(banks[0][0].name, '01A');
});

test('songTitle prefere título, depois nome do preset, depois rótulo', () => {
  assert.equal(songTitle({ title: 'Abertura', preset: 4 }, {}), 'Abertura');
  assert.equal(songTitle({ title: '  ', preset: 4 }, { 4: { name: 'Crunch' } }), 'Crunch');
  assert.equal(songTitle({ title: '', preset: 4 }, {}), '02A');
  assert.equal(songTitle(null, {}), '01A');
});
