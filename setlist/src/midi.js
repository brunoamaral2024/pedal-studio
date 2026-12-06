/**
 * pedal-studio · camada Web MIDI
 * Navegador precisa de contexto seguro (https ou localhost) e Chrome/Edge.
 */

import { presetToMidi } from './core.js';

const CC = {
  BANK_SELECT: 0,
  TAP_TEMPO: 10,
  PRESET_DOWN: 86,
  PRESET_UP: 87,
  BPM: 88,
  GLOBAL_BPM_MSB: 99,
  GLOBAL_VOLUME: 122,
  SELECT_PRESET: 127,
};

export { CC };

export const midiSupported = () =>
  typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

export function midiBlockedReason() {
  if (midiSupported()) return null;
  if (typeof window === 'undefined') return 'Fora do navegador.';
  if (!window.isSecureContext) {
    return 'A página precisa abrir em https:// ou localhost para o navegador liberar o MIDI.';
  }
  return 'Este navegador não tem Web MIDI. Use Chrome ou Edge no Android/desktop.';
}

export class MidiLink {
  constructor() {
    this.access = null;
    this.output = null;
    this.input = null;
    this.log = [];
    this.listeners = new Set();
    this.onMidiMessage = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event) {
    this.log.push({ ...event, at: Date.now() });
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch (err) {
        console.error('[midi] listener', err);
      }
    }
  }

  async connect() {
    if (!midiSupported()) throw new Error(midiBlockedReason() || 'Web MIDI indisponível.');
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    this.access.addEventListener?.('statechange', () => this.emit({ type: 'statechange' }));
    this.emit({ type: 'connected' });
    return this.access;
  }

  /** [{id, name, manufacturer}] */
  outputs() {
    if (!this.access) return [];
    return [...this.access.outputs.values()].map((o) => ({
      id: o.id,
      name: o.name || 'Saída MIDI',
      manufacturer: o.manufacturer || '',
    }));
  }

  inputs() {
    if (!this.access) return [];
    return [...this.access.inputs.values()].map((i) => ({
      id: i.id,
      name: i.name || 'Entrada MIDI',
      manufacturer: i.manufacturer || '',
    }));
  }

  selectOutput(id) {
    if (!this.access) return;
    this.output = id ? this.access.outputs.get(id) ?? null : null;
    this.emit({ type: 'output', output: this.output?.name ?? null });
  }

  /** Escuta um controlador externo (footswitch MIDI, por exemplo). */
  selectInput(id) {
    if (!this.access) return;
    if (this.input) this.input.onmidimessage = null;
    this.input = id ? this.access.inputs.get(id) ?? null : null;
    if (this.input) {
      this.input.onmidimessage = (e) => {
        const data = Array.from(e.data);
        this.emit({ type: 'in', data });
        this.onMidiMessage?.(data);
      };
    }
  }

  send(bytes) {
    if (!this.output) throw new Error('Nenhuma saída MIDI selecionada. Conecte o pedal primeiro.');
    this.output.send(bytes);
    this.emit({ type: 'out', data: bytes });
  }

  sendMessage(msg) {
    this.send(toBytes(msg));
  }

  sendPreset(index, settings) {
    for (const msg of presetToMidi(index, settings)) this.sendMessage(msg);
  }

  sendCC(cc, value) {
    this.send([0xb0 | this.channelByte(), cc & 0x7f, value & 0x7f]);
  }

  sendPC(program) {
    this.send([0xc0 | this.channelByte(), program & 0x7f]);
  }

  tapTempo() {
    this.sendCC(CC.TAP_TEMPO, 127);
  }

  presetUp() {
    this.sendCC(CC.PRESET_UP, 127);
  }

  presetDown() {
    this.sendCC(CC.PRESET_DOWN, 127);
  }

  channelByte() {
    return 0; // canal 1; ajustável via settings no app
  }

  setChannel(channel) {
    this.channelByte = () => (Number(channel) - 1) & 0x0f;
  }
}

/** {type:'cc'|'pc'|'noteon'|...} -> bytes */
export function toBytes(msg) {
  if (Array.isArray(msg)) return msg;
  const ch = (msg.channel ?? 0) & 0x0f;
  switch (msg.type) {
    case 'cc':
      return [0xb0 | ch, msg.cc & 0x7f, msg.value & 0x7f];
    case 'pc':
      return [0xc0 | ch, msg.program & 0x7f];
    case 'noteon':
      return [0x90 | ch, msg.note & 0x7f, (msg.velocity ?? 127) & 0x7f];
    case 'noteoff':
      return [0x80 | ch, msg.note & 0x7f, 0];
    default:
      throw new Error(`tipo de mensagem desconhecido: ${msg.type}`);
  }
}

/** 0xB0 07 64 -> "CC 7 = 100" */
export function describeMessage(data) {
  if (!data || data.length < 2) return '';
  const status = data[0];
  const type = status & 0xf0;
  const ch = (status & 0x0f) + 1;
  if (type === 0xb0) return `CH${ch} CC${data[1]} = ${data[2]}`;
  if (type === 0xc0) return `CH${ch} PC${data[1]}`;
  if (type === 0x90 && data[2] > 0) return `CH${ch} NOTE ${data[1]}`;
  return `CH${ch} ${data.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
}
