import test from 'node:test';
import assert from 'node:assert/strict';

import { toBytes, describeMessage, CC, midiBlockedReason } from '../src/midi.js';

test('toBytes: control change', () => {
  assert.deepEqual(toBytes({ type: 'cc', cc: 10, value: 127 }), [0xb0, 10, 127]);
  assert.deepEqual(toBytes({ type: 'cc', channel: 1, cc: 122, value: 64 }), [0xb1, 122, 64]);
});

test('toBytes: program change', () => {
  assert.deepEqual(toBytes({ type: 'pc', program: 5 }), [0xc0, 5]);
  assert.deepEqual(toBytes({ type: 'pc', channel: 15, program: 127 }), [0xcf, 127]);
});

test('toBytes: passou bytes crus, devolve igual', () => {
  assert.deepEqual(toBytes([0x90, 60, 100]), [0x90, 60, 100]);
});

test('toBytes: valores fora da faixa são mascarados', () => {
  assert.deepEqual(toBytes({ type: 'cc', cc: 200, value: 300 }), [0xb0, 200 & 0x7f, 300 & 0x7f]);
});

test('toBytes: tipo desconhecido explode com erro claro', () => {
  assert.throws(() => toBytes({ type: 'pitchbend' }), /desconhecido/);
});

test('describeMessage formata CC, PC e nota', () => {
  assert.equal(describeMessage([0xb0, 10, 127]), 'CH1 CC10 = 127');
  assert.equal(describeMessage([0xb1, 7, 100]), 'CH2 CC7 = 100');
  assert.equal(describeMessage([0xc3, 42]), 'CH4 PC42');
  assert.equal(describeMessage([0x90, 60, 100]), 'CH1 NOTE 60');
  assert.equal(describeMessage([0x90, 60, 0]), 'CH1 90 3c 00');
  assert.equal(describeMessage([]), '');
});

test('constantes de CC do TONEX batem com o mapa publicado', () => {
  assert.equal(CC.BANK_SELECT, 0);
  assert.equal(CC.TAP_TEMPO, 10);
  assert.equal(CC.PRESET_DOWN, 86);
  assert.equal(CC.PRESET_UP, 87);
  assert.equal(CC.GLOBAL_VOLUME, 122);
});

test('fora do navegador, midiSupported é falso e explica o motivo', () => {
  assert.equal(typeof midiBlockedReason(), 'string');
});
