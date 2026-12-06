/**
 * Protocolo USB do IK Multimedia TONEX Pedal (modelo grande, 150 presets).
 *
 * Framing e CRC herdados do TXOne-Studio (MIT, (c) Sonny Min), que por sua vez
 * adaptou acf1210/TUSB. Os IDs de dispositivo, o byte de sessão (0x10), os tipos
 * de mensagem e os comandos do pedal grande foram levantados do
 * Builty/TonexOneController (Apache-2.0, (c) Greg Smith) — ver THIRD_PARTY_LICENSES.txt.
 */

export const VID = 0x1963;
export const PID = 0x0068; // TONEX Pedal grande (o ONE é 0x00d1)
export const SESSION = 0x10; // o ONE usa 0x0b
export const PRESET_COUNT = 150; // 50 bancos x 3 (A/B/C)
export const PRESET_NAME_LEN = 32;

export const bytes = (...parts) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'number' ? [p] : [...p])));

export const hex = (data) =>
  [...data].map((v) => v.toString(16).padStart(2, '0')).join(' ');

/* ----------------------------- framing ------------------------------ */

export function crc16(data) {
  let crc = 0xffff;
  for (const b of data) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 1 ? (crc >>> 1) ^ 0x8408 : crc >>> 1;
  }
  return (crc ^ 0xffff) & 0xffff;
}

export function frame(payload) {
  const crc = crc16(payload);
  const out = [0x7e];
  for (const b of [...payload, crc & 255, crc >>> 8]) {
    if (b === 0x7e || b === 0x7d) out.push(0x7d, b ^ 0x20);
    else out.push(b);
  }
  return bytes(out, 0x7e);
}

export class FrameDecoder {
  constructor(onFrame, onError = () => {}) {
    this.onFrame = onFrame;
    this.onError = onError;
    this.buffer = [];
    this.started = false;
    this.escape = false;
  }

  push(chunk) {
    for (const b of chunk) {
      if (b === 0x7e) {
        if (this.started && this.buffer.length) {
          const d = bytes(this.buffer);
          const payload = d.slice(0, -2);
          const ok =
            !this.escape &&
            d.length >= 3 &&
            crc16(payload) === (d[d.length - 2] | (d[d.length - 1] << 8));
          if (ok) this.onFrame(payload);
          else this.onError('Quadro USB descartado (CRC ou escape inválido).');
        }
        this.started = true;
        this.buffer = [];
        this.escape = false;
      } else if (this.started) {
        if (this.escape) {
          this.buffer.push(b ^ 0x20);
          this.escape = false;
        } else if (b === 0x7d) this.escape = true;
        else this.buffer.push(b);
        if (this.buffer.length > 65536) {
          this.started = false;
          this.buffer = [];
          this.onError('Quadro USB maior que o limite.');
        }
      }
    }
  }
}

/* ---------------------------- comandos ------------------------------ */

export const hello = () =>
  bytes([0xb9, 0x03, 0x00, 0x82, 0x04, 0x00, 0x80, SESSION, 0x01, 0xb9, 0x02, 0x02, SESSION]);

export const requestState = () =>
  bytes([
    0xb9, 0x03, 0x00, 0x82, 0x06, 0x00, 0x80, SESSION, 0x03, 0xb9, 0x02, 0x81, 0x01, 0x02,
    SESSION,
  ]);

/** Configurações globais (blob ~3,5 KB, 22 índices). */
export const requestGlobalConfig = () =>
  bytes([
    0xb9, 0x03, 0x00, 0x82, 0x06, 0x00, 0x80, SESSION, 0x03, 0xb9, 0x02, 0x81, 0x06, 0x02,
    SESSION,
  ]);

/**
 * Detalhes de um preset.
 * fullDetails=false → resumo (~2 KB, com nome e os 109 parâmetros)
 * fullDetails=true  → detalhes completos (~30 KB)
 */
export function requestPreset(id, fullDetails = false) {
  if (!Number.isInteger(id) || id < 0 || id >= PRESET_COUNT) {
    throw Error(`Preset deve ser um inteiro entre 0 e ${PRESET_COUNT - 1}.`);
  }
  const full = fullDetails ? 0x01 : 0x00;
  if (id < 128) {
    return bytes([
      0xb9, 0x03, 0x81, 0x00, 0x02, 0x82, 0x06, 0x00, 0x80, SESSION, 0x03, 0xb9, 0x04, SESSION,
      0x01, id, full,
    ]);
  }
  return bytes([
    0xb9, 0x03, 0x81, 0x00, 0x02, 0x82, 0x06, 0x00, 0x80, SESSION, 0x03, 0xb9, 0x04, SESSION,
    0x01, 0x80, id, full,
  ]);
}

/** Seleciona preset no pedal (0-based). Layout: B9 02 <índice> 00 */
export function setPreset(id) {
  if (!Number.isInteger(id) || id < 0 || id >= PRESET_COUNT) {
    throw Error(`Preset deve ser um inteiro entre 0 e ${PRESET_COUNT - 1}.`);
  }
  if (id < 128) {
    return bytes([
      0xb9, 0x03, 0x81, 0x01, 0x02, 0x82, 0x04, 0x00, 0x80, SESSION, 0x03, 0xb9, 0x02, id, 0x00,
    ]);
  }
  return bytes([
    0xb9, 0x03, 0x81, 0x01, 0x02, 0x82, 0x04, 0x00, 0x80, SESSION, 0x03, 0xb9, 0x02, 0x80, id,
    0x00,
  ]);
}

export function floatBytes(value) {
  const d = new DataView(new ArrayBuffer(4));
  d.setFloat32(0, value, true);
  return new Uint8Array(d.buffer);
}

/** Escreve um parâmetro (0..108) do preset ativo. */
export function setParameter(index, value) {
  if (!Number.isInteger(index) || index < 0 || index > 108 || !Number.isFinite(value)) {
    throw Error('Parâmetro inválido.');
  }
  return bytes(
    [0xb9, 0x03, 0x81, 0x07, 0x02, 0x82, 0x0a, 0x00, 0x80, SESSION, 0x03],
    [0xb9, 0x04, 0x02, 0x00, index, 0x88],
    floatBytes(value),
  );
}

/* ---------------------------- respostas ----------------------------- */

export const messageType = (p) => {
  if (p[0] === 0xb9 && p[1] === 0x03 && p[2] === 0x81) return p[3] | (p[4] << 8);
  if (p[2] === 0x02) return 0x0b2b; // ack do hello
  return -1;
};

/** Estado: um byte só, o preset atual (0-based). */
export function parseState(p) {
  if (p.length < 10) throw Error('Estado truncado.');
  return { currentPreset: p[9], raw: p.slice() };
}

function findSequence(p, sequence) {
  return p.findIndex((_, i) => sequence.every((v, j) => p[i + j] === v));
}

function readFloat(p, offset) {
  if (offset + 4 > p.length) throw Error('Float truncado.');
  return new DataView(p.buffer, p.byteOffset + offset, 4).getFloat32(0, true);
}

const TEXT = new TextDecoder();

/**
 * Detalhes do preset: nome (marcador B9 04 B9 02 BC 21 + 32 bytes)
 * e 109 valores float (marcador BA 03 BA 6D, cada um precedido de 0x88).
 */
export function parsePreset(p) {
  let name = '';

  const marker = findSequence(p, [0xb9, 0x04, 0xb9, 0x02, 0xbc, 0x21]);
  if (marker >= 0) {
    const raw = p.slice(marker + 6, marker + 6 + PRESET_NAME_LEN);
    const end = raw.indexOf(0);
    name = TEXT.decode(end < 0 ? raw : raw.slice(0, end)).trim();
  } else {
    // fallback: primeiro bloco 0xbc com texto imprimível
    for (let i = 5; i < p.length - 2; i++) {
      if (p[i] !== 0xbc || p[i + 1] < 1 || p[i + 1] > 64) continue;
      if (i + 2 + p[i + 1] > p.length) continue;
      const raw = p.slice(i + 2, i + 2 + p[i + 1]);
      const end = raw.indexOf(0);
      const text = end < 0 ? raw : raw.slice(0, end);
      if (text.length && [...text].every((b) => b >= 32 && b <= 126)) {
        name = TEXT.decode(text).trim();
        break;
      }
    }
  }

  const parameters = [];
  const start = findSequence(p, [0xba, 0x03, 0xba, 0x6d]);
  if (start >= 0) {
    for (
      let i = start + 4;
      i + 5 <= p.length && p[i] === 0x88 && parameters.length < 109;
      i += 5
    ) {
      parameters.push(readFloat(p, i + 1));
    }
  }

  return { name, parameters, raw: p };
}

/** Blob de configuração global: pares `índice` + `0x88` + float, sem marcador fixo. */
export function parseGlobalConfig(p) {
  const values = {};
  for (let i = 0; i + 6 <= p.length; i++) {
    if (p[i + 1] === 0x88) {
      const value = readFloat(p, i + 2);
      if (Number.isFinite(value)) values[p[i]] = value;
    }
  }
  return { values, raw: p };
}
