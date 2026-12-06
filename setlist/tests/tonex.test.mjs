import test from 'node:test';
import assert from 'node:assert/strict';

import {
  VID,
  PID,
  SESSION,
  PRESET_COUNT,
  crc16,
  frame,
  FrameDecoder,
  hello,
  requestState,
  requestPreset,
  setPreset,
  setParameter,
  messageType,
  parseState,
  parsePreset,
  hex,
} from '../src/tonex/protocol.js';
import { presetInfo, presetLabel } from '../src/tonex/labels.js';

const f32 = (v) => {
  const d = new DataView(new ArrayBuffer(4));
  d.setFloat32(0, v, true);
  return [...new Uint8Array(d.buffer)];
};

test('identificação do TONEX Pedal grande', () => {
  assert.equal(VID, 0x1963);
  assert.equal(PID, 0x0068);
  assert.equal(SESSION, 0x10);
  assert.equal(PRESET_COUNT, 150);
});

test('crc16 é determinístico e o frame só passa com CRC correto', () => {
  const payload = [0xb9, 0x03, 0x00, 0x82, 0x04];
  const crc = crc16(payload);
  assert.equal(crc16(payload), crc, 'mesma entrada, mesmo CRC');
  assert.notEqual(crc16([...payload].map((b, i) => (i === 2 ? b ^ 1 : b))), crc);
  assert.ok(crc >= 0 && crc <= 0xffff);

  const frames = [];
  new FrameDecoder((p) => frames.push([...p])).push(frame(payload));
  assert.deepEqual(frames, [payload], 'o decoder só aceita o frame com CRC válido');
});

test('frame delimita, escapa 0x7e/0x7d e fecha', () => {
  const f = frame([0x7e, 0x7d, 0x01]);
  assert.equal(f[0], 0x7e);
  assert.equal(f[f.length - 1], 0x7e);
  assert.ok(f.includes(0x7d));
  assert.equal([...f].filter((b) => b === 0x7e).length, 2, 'só as duas bordas cruas');
});

test('FrameDecoder recupera o payload de um frame válido', () => {
  const payload = [0xb9, 3, 0x81, 1, 2, 0];
  const frames = [];
  const dec = new FrameDecoder((p) => frames.push([...p]));
  dec.push(frame(payload));
  assert.deepEqual(frames, [payload]);
});

test('FrameDecoder descarta CRC inválido', () => {
  const errors = [];
  const frames = [];
  const dec = new FrameDecoder(
    (p) => frames.push(p),
    (e) => errors.push(e),
  );
  dec.push(frame([1, 2, 3, 4, 5]).map((b, i, a) => (i === 4 ? b ^ 0xff : b)));
  assert.equal(frames.length, 0);
  assert.equal(errors.length, 1);
});

test('hello e requestState do pedal grande', () => {
  assert.equal(hex(hello()), 'b9 03 00 82 04 00 80 10 01 b9 02 02 10');
  assert.equal(
    hex(requestState()),
    'b9 03 00 82 06 00 80 10 03 b9 02 81 01 02 10',
  );
});

test('requestPreset usa índice direto abaixo de 128', () => {
  assert.equal(
    hex(requestPreset(5)),
    'b9 03 81 00 02 82 06 00 80 10 03 b9 04 10 01 05 00',
  );
});

test('requestPreset insere 0x80 antes do índice 128+', () => {
  const msg = requestPreset(130);
  assert.equal(hex(msg), 'b9 03 81 00 02 82 06 00 80 10 03 b9 04 10 01 80 82 00');
});

test('requestPreset valida faixa de 150 presets', () => {
  assert.throws(() => requestPreset(150), /entre 0 e 149/);
  assert.throws(() => requestPreset(-1), /entre 0 e 149/);
});

test('setPreset abaixo de 128 e acima de 128', () => {
  assert.equal(hex(setPreset(0)), 'b9 03 81 01 02 82 04 00 80 10 03 b9 02 00 00');
  assert.equal(hex(setPreset(3)), 'b9 03 81 01 02 82 04 00 80 10 03 b9 02 03 00');
  assert.equal(hex(setPreset(149)), 'b9 03 81 01 02 82 04 00 80 10 03 b9 02 80 95 00');
});

test('setParameter monta cabeçalho + índice + float', () => {
  const msg = setParameter(12, 0.5);
  assert.equal(hex(msg), 'b9 03 81 07 02 82 0a 00 80 10 03 b9 04 02 00 0c 88 00 00 00 3f');
});

test('setParameter rejeita índice e valor inválidos', () => {
  assert.throws(() => setParameter(109, 0), /inválido/);
  assert.throws(() => setParameter(0, NaN), /inválido/);
});

test('messageType reconhece respostas do pedal', () => {
  assert.equal(messageType([0xb9, 3, 0x81, 0x01, 0x02]), 0x0201);
  assert.equal(messageType([0xb9, 3, 0x81, 0x04, 0x03]), 0x0304);
  assert.equal(messageType([0xb9, 3, 0x00, 0x82, 0x02]), -1);
});

test('parseState lê o preset atual no byte 9', () => {
  const payload = new Uint8Array(16);
  payload[9] = 137;
  assert.equal(parseState(payload).currentPreset, 137);
});

test('parsePreset extrai nome e os parâmetros do pedal', () => {
  const name = new TextEncoder().encode('Plexi Lead');
  const body = [
    0xb9, 0x04, 0xb9, 0x02, 0xbc, 0x21,
    ...name,
    ...new Array(32 - name.length).fill(0),
    0xba, 0x03, 0xba, 0x6d,
  ];
  for (let i = 0; i < 109; i++) body.push(0x88, ...f32(i / 10));
  const parsed = parsePreset(Uint8Array.from(body));

  assert.equal(parsed.name, 'Plexi Lead');
  assert.equal(parsed.parameters.length, 109);
  assert.ok(Math.abs(parsed.parameters[0] - 0) < 1e-6);
  assert.ok(Math.abs(parsed.parameters[108] - 10.8) < 1e-5);
});

test('parsePreset sobrevive a frame sem marcadores', () => {
  const parsed = parsePreset(Uint8Array.from([0xb9, 3, 0x81, 4, 3, 0, 0]));
  assert.equal(parsed.name, '');
  assert.deepEqual(parsed.parameters, []);
});

test('rótulos: 150 presets em 50 bancos de A/B/C', () => {
  assert.deepEqual(presetInfo(0), { index: 0, bank: 1, slot: 'A', label: '01A' });
  assert.deepEqual(presetInfo(1), { index: 1, bank: 1, slot: 'B', label: '01B' });
  assert.deepEqual(presetInfo(2), { index: 2, bank: 1, slot: 'C', label: '01C' });
  assert.deepEqual(presetInfo(3), { index: 3, bank: 2, slot: 'A', label: '02A' });
  assert.deepEqual(presetInfo(149), { index: 149, bank: 50, slot: 'C', label: '50C' });
  assert.equal(presetLabel(0), '01A');
});
