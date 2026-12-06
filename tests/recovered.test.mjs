import test from 'node:test';
import assert from 'node:assert/strict';

import * as app from '../protocol.mjs';
import * as ref from '../setlist/src/tonex/protocol.js';

const arr = (x) => [...x];

test('hello do app recuperado == referência', () => {
  assert.deepEqual(arr(app.hello), arr(ref.hello()));
});

test('pedido de estado == referência', () => {
  assert.deepEqual(arr(app.state), arr(ref.requestState()));
});

test('select(n) == setPreset(n) para n < 128', () => {
  for (const n of [0, 1, 42, 127]) {
    assert.deepEqual(arr(app.select(n)), arr(ref.setPreset(n)), `preset ${n}`);
  }
});

test('select(n) == setPreset(n) para n >= 128 (prefixo 0x80)', () => {
  for (const n of [128, 130, 149]) {
    assert.deepEqual(arr(app.select(n)), arr(ref.setPreset(n)), `preset ${n}`);
  }
});

test('details(n) == requestPreset(n)', () => {
  for (const n of [0, 5, 127, 128, 149]) {
    assert.deepEqual(arr(app.details(n)), arr(ref.requestPreset(n)), `preset ${n}`);
  }
});

test('parameter(i,v) == setParameter(i,v)', () => {
  for (const [i, v] of [
    [0, 0],
    [12, 0.5],
    [108, 10],
    [33, -3.75],
  ]) {
    assert.deepEqual(arr(app.parameter(i, v)), arr(ref.setParameter(i, v)), `param ${i}=${v}`);
  }
});

test('CRC do app bate com o da referência', () => {
  const payload = [0xb9, 3, 0, 0x82, 4, 0, 0x80, 0x10, 1];
  assert.equal(app.crc(payload), ref.crc16(payload));
});

test('parsePreset do app lê nome e parâmetros', () => {
  const name = [...new TextEncoder().encode('Plexi Lead')];
  const body = [185, 4, 185, 2, 188, 33, ...name, ...new Array(32 - name.length).fill(0)];
  body.push(186, 3, 186, 109);
  const view = new DataView(new ArrayBuffer(4));
  for (let i = 0; i < 5; i++) {
    view.setFloat32(0, i * 1.5, true);
    body.push(136, ...new Uint8Array(view.buffer));
  }
  const parsed = app.parsePreset(Uint8Array.from(body));
  assert.equal(parsed.name, 'Plexi Lead');
  assert.equal(parsed.values.length, 5);
  assert.ok(Math.abs(parsed.values[4] - 6) < 1e-5);
});
