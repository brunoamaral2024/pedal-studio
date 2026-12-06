/**
 * WebUSB driver do TONEX Pedal (CDC-ACM + framing HDLC).
 * Estrutura derivada do TXOne-Studio (MIT, (c) Sonny Min), adaptada para o
 * pedal grande: PID 0x0068, byte de sessão 0x10, hello sem wake separado.
 */

import {
  VID,
  PID,
  SESSION,
  PRESET_COUNT,
  FrameDecoder,
  frame,
  hex,
  messageType,
  hello,
  requestState,
  requestPreset,
  requestGlobalConfig,
  setPreset,
  setParameter,
  parseState,
  parsePreset,
  parseGlobalConfig,
} from './protocol.js';

export const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export class ResponseTimeoutError extends Error {
  constructor(type, timeout) {
    super(`Sem resposta para 0x${(type ?? 0).toString(16)} em ${timeout} ms.`);
    this.name = 'ResponseTimeoutError';
  }
}

export class ToneXPedalUSB extends EventTarget {
  constructor(usb = globalThis.navigator?.usb) {
    super();
    this.usb = usb;
    this.device = null;
    this.queue = Promise.resolve();
    this.pending = null;
    this.state = null;
    this.connected = false;
    this.entries = [];
    this.generation = 0;
    this.firmware = null;
    usb?.addEventListener?.('disconnect', (e) => {
      if (e.device === this.device) void this.close('Pedal desconectado.');
    });
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  log(direction, message, data) {
    const entry = {
      time: new Date().toISOString(),
      direction,
      message,
      ...(data ? { hex: hex(data) } : {}),
    };
    this.entries.push(entry);
    if (this.entries.length > 400) this.entries.shift();
    this.emit('log', entry);
  }

  enqueue(fn) {
    const next = this.queue.then(fn);
    this.queue = next.catch(() => {});
    return next;
  }

  get supported() {
    return !!this.usb;
  }

  async connect() {
    if (!globalThis.isSecureContext) {
      throw Error('USB exige HTTPS. Abra o app num endereço seguro.');
    }
    if (!this.usb) {
      throw Error('Este navegador não expõe WebUSB. Use Chrome no Android ou no desktop.');
    }
    const selected = await this.usb.requestDevice({
      filters: [{ vendorId: VID, productId: PID }],
    });
    return this.open(selected);
  }

  async open(device) {
    await this.close();
    this.device = device;
    const token = ++this.generation;
    try {
      await device.open();
      if (!device.configuration) {
        await device.selectConfiguration(device.configurations[0].configurationValue);
      }
      const interfaces = device.configuration.interfaces;
      this.descriptors = {
        vendorId: device.vendorId,
        productId: device.productId,
        productName: device.productName,
        serialNumber: device.serialNumber,
        configuration: device.configuration.configurationValue,
        interfaces: interfaces.map((i) => ({
          number: i.interfaceNumber,
          alternates: i.alternates.map((a) => ({
            setting: a.alternateSetting,
            class: a.interfaceClass,
            subclass: a.interfaceSubclass,
            endpoints: a.endpoints.map((e) => ({
              endpointNumber: e.endpointNumber,
              direction: e.direction,
              type: e.type,
            })),
          })),
        })),
      };
      this.log('info', 'Descritores USB registrados.');

      const control = interfaces.find((i) =>
        i.alternates.some((a) => a.interfaceClass === 2 && a.interfaceSubclass === 2),
      );
      const data = interfaces.find((i) =>
        i.alternates.some(
          (a) =>
            a.interfaceClass === 10 &&
            a.endpoints.some((e) => e.direction === 'in' && e.type === 'bulk') &&
            a.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk'),
        ),
      );
      if (!control || !data) throw Error('Interfaces CDC (controle/dados) não encontradas.');

      this.controlNumber = control.interfaceNumber;
      for (const [iface, cls] of [
        [control, 2],
        [data, 10],
      ]) {
        await device.claimInterface(iface.interfaceNumber);
        const alt = iface.alternates.find((a) => a.interfaceClass === cls);
        if (iface.alternate.alternateSetting !== alt.alternateSetting) {
          await device.selectAlternateInterface(iface.interfaceNumber, alt.alternateSetting);
        }
      }

      const alt = data.alternates.find(
        (a) =>
          a.interfaceClass === 10 &&
          a.endpoints.some((e) => e.direction === 'in' && e.type === 'bulk'),
      );
      this.input = alt.endpoints.find((e) => e.direction === 'in' && e.type === 'bulk');
      this.output = alt.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');

      // 115200 8N1
      await this.controlTransfer(0x20, 0, new Uint8Array([0x00, 0xc2, 0x01, 0x00, 0, 0, 8]));
      await this.controlTransfer(0x22, 3); // DTR + RTS

      this.decoder = new FrameDecoder(
        (p) => this.receive(p),
        (e) => this.log('error', e),
      );
      void this.readLoop(device, token);
      await delay(200);
      await this.handshake(token);
    } catch (e) {
      const semResposta = /não respondeu/.test(e.message || '');
      if (!(this.attached && semResposta)) await this.close();
      const dica = /claim|SecurityError|NetworkError/i.test(`${e.message} ${e.name}`)
        ? ' Feche o TONEX Editor (PC) e o app do celular: no Windows o driver do pedal (usbser.sys) costuma segurar a interface. O caminho garantido é o Chrome no Android.'
        : semResposta
          ? ' O USB abriu, então dá para usar a Sonda bruta para ver o que o pedal manda.'
          : '';
      throw Error(`${e.message}${dica}`);
    }
  }

  async handshake(token) {
    let ok = false;
    for (let n = 0; n < 4; n++) {
      try {
        this.log('info', `Handshake ${n + 1}/4`);
        try {
          await this.exchange(hello(), 0x0b2b, 400);
        } catch (e) {
          if (!(e instanceof ResponseTimeoutError)) throw e;
          this.log('info', 'Hello sem ack; seguindo para o estado.');
        }
        const reply = await this.exchange(requestState(), 0x0201, 1500);
        this.state = parseState(reply);
        ok = true;
        break;
      } catch (e) {
        if (token !== this.generation || !(e instanceof ResponseTimeoutError)) throw e;
        this.log('error', e.message);
        await delay(200);
      }
    }
    if (!ok) {
      throw Error(
        'Conectou no USB, mas o pedal não respondeu. Confira fonte, cabo de dados e firmware.',
      );
    }
    this.connected = true;
    this.emit('connection', {
      connected: true,
      device: this.descriptors?.productName || 'TONEX Pedal',
      firmware: this.firmware,
    });
  }

  async controlTransfer(request, value, data) {
    const result = await this.device.controlTransferOut(
      {
        requestType: 'class',
        recipient: 'interface',
        request,
        value,
        index: this.controlNumber,
      },
      data,
    );
    if (result.status !== 'ok') throw Error(`Falha no setup CDC: ${result.status}.`);
  }

  async readLoop(device, token) {
    try {
      while (token === this.generation && device.opened) {
        const result = await device.transferIn(this.input.endpointNumber, 4096);
        if (token !== this.generation) break;
        if (result.status !== 'ok') throw Error(`Falha na recepção USB: ${result.status}`);
        if (result.data?.byteLength) {
          const chunk = new Uint8Array(
            result.data.buffer,
            result.data.byteOffset,
            result.data.byteLength,
          );
          this.log('raw', `RX ${chunk.length} bytes`, chunk);
          this.decoder.push(chunk);
        } else await delay(10);
      }
    } catch (e) {
      if (token === this.generation) {
        this.log('error', e.message);
        await this.close(e.message);
      }
    }
  }

  /** Dispositivo aberto no USB (mesmo que o protocolo ainda não tenha respondido). */
  get attached() {
    return !!this.device?.opened;
  }

  /**
   * Sonda bruta: manda hello e depois request state, sem exigir resposta tipada,
   * e devolve tudo que entrou/saiu em hex. Serve para descobrir o dialeto real.
   */
  async probe() {
    if (!this.attached) throw Error('Conecte o pedal primeiro.');
    const mark = this.entries.length;
    try {
      await this.send(hello());
    } catch (e) {
      this.log('error', `hello: ${e.message}`);
    }
    await delay(900);
    try {
      await this.send(requestState());
    } catch (e) {
      this.log('error', `state: ${e.message}`);
    }
    await delay(1500);
    const slice = this.entries.slice(mark);
    return {
      sent: slice.filter((e) => e.direction === 'out').map((e) => e.hex),
      received: slice
        .filter((e) => e.direction === 'in' || e.direction === 'raw')
        .map((e) => e.hex),
      lines: slice.map((e) => `${e.direction} ${e.message}${e.hex ? ': ' + e.hex : ''}`),
    };
  }

  receive(p) {
    const type = messageType(p);
    this.log('in', `Mensagem 0x${type.toString(16)}`, p);
    const expected = this.pending?.type === type && (!this.pending.matches || this.pending.matches(p));
    try {
      if (type === 0x0201 || type === 0x0301) {
        this.state = parseState(p);
        this.emit('state', this.state);
      } else if (type === 0x0304) {
        this.emit('preset', parsePreset(p));
      } else if (type === 0x0207) {
        this.emit('parameter-echo', p);
      } else if (type === 0x0206) {
        this.emit('globals', parseGlobalConfig(p));
      }
      if (expected) {
        const pending = this.pending;
        this.pending = null;
        clearTimeout(pending.timer);
        pending.resolve(p);
      }
    } catch (e) {
      this.log('error', e.message);
      if (expected) this.cancelPending(e);
    }
  }

  cancelPending(error) {
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      clearTimeout(p.timer);
      p.reject(error);
    }
  }

  async send(payload) {
    if (!this.device?.opened) throw Error('Conecte o pedal primeiro.');
    const data = frame(payload);
    this.log('out', 'Comando', payload);
    const result = await this.device.transferOut(this.output.endpointNumber, data);
    if (result.status !== 'ok' || result.bytesWritten !== data.length) {
      throw Error('A escrita USB não foi concluída.');
    }
  }

  exchange(payload, type, timeout = 2500, matches = null) {
    if (this.pending) return Promise.reject(Error('Ainda existe um pedido USB pendente.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.cancelPending(new ResponseTimeoutError(type, timeout)),
        timeout,
      );
      const pending = { type, resolve, reject, timer, matches };
      this.pending = pending;
      this.send(payload).catch((e) => {
        if (this.pending === pending) this.cancelPending(e);
      });
    });
  }

  getState() {
    return this.enqueue(async () => {
      const reply = await this.exchange(requestState(), 0x0201, 1500).catch(async (e) => {
        if (!(e instanceof ResponseTimeoutError)) throw e;
        return this.exchange(requestState(), 0x0301, 1500);
      });
      this.state = parseState(reply);
      return this.state;
    });
  }

  getPreset(id) {
    return this.enqueue(async () => {
      const reply = await this.exchange(requestPreset(id), 0x0304, 4000);
      return { id, ...parsePreset(reply) };
    });
  }

  getGlobals() {
    return this.enqueue(async () => {
      const reply = await this.exchange(requestGlobalConfig(), 0x0206, 4000);
      return parseGlobalConfig(reply);
    });
  }

  selectPreset(id) {
    return this.enqueue(async () => {
      await this.send(setPreset(id));
      await delay(150);
      return this.state;
    });
  }

  writeParameter(index, value) {
    return this.enqueue(async () => {
      await this.send(setParameter(index, value));
      return true;
    });
  }

  async close(reason = '') {
    const had = !!this.device || this.connected;
    ++this.generation;
    this.connected = false;
    this.state = null;
    this.cancelPending(Error(reason || 'Sessão USB encerrada.'));
    const device = this.device;
    this.device = null;
    if (device?.opened) {
      try {
        await device.close();
      } catch (e) {
        this.log('error', e.message);
      }
    }
    if (had || reason) this.emit('connection', { connected: false, reason });
  }

  diagnostics() {
    return {
      app: 'Pedal Studio / TONEX Pedal',
      transport: 'webusb',
      expected: { vendorId: `0x${VID.toString(16)}`, productId: `0x${PID.toString(16)}`, session: `0x${SESSION.toString(16)}`, presets: PRESET_COUNT },
      userAgent: globalThis.navigator?.userAgent,
      secureContext: globalThis.isSecureContext,
      descriptors: this.descriptors,
      entries: this.entries,
    };
  }
}
