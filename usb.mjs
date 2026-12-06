import { Decoder, frame } from './protocol.mjs';

/**
 * Transporte USB da TONEX Pedal.
 * - WebUSB: descobre as interfaces CDC pelos descritores (não depende de endpoint fixo).
 * - Web Serial: plano B no desktop, onde o driver do Windows costuma segurar a interface USB.
 */

const id = { vendorId: 0x1963, productId: 0x0068 };
export class ReplyTimeout extends Error {}

const stages = new Map([
  [2, 'identificação'],
  [0x301, 'estado da pedaleira'],
  [0x304, 'leitura do preset'],
]);

const describeError = (error) => {
  const text = `${error?.name ?? ''} ${error?.message ?? error}`;
  if (/SecurityError|Access denied|claim/i.test(text)) {
    return 'O sistema não liberou a interface USB do pedal. Feche o TONEX Editor e o app do celular; no Windows use o Web Serial (ele aparece como opção) ou teste no Android.';
  }
  if (/NotFoundError|No device selected/i.test(text)) return 'Nenhum pedal escolhido.';
  return text;
};

/* ------------------------------- WebUSB ------------------------------- */

async function openWebUSB() {
  const device = await navigator.usb.requestDevice({ filters: [id] });
  try {
    await device.open();
    if (!device.configuration) {
      await device.selectConfiguration(device.configurations[0].configurationValue);
    }

    const interfaces = device.configuration.interfaces;
    const control =
      interfaces.find((i) =>
        i.alternates.some((a) => a.interfaceClass === 2 && a.interfaceSubclass === 2),
      ) ?? interfaces[0];

    // interface de dados: classe 10 (CDC data) com bulk in e out
    const data =
      interfaces.find((i) =>
        i.alternates.some(
          (a) =>
            a.interfaceClass === 10 &&
            a.endpoints.some((e) => e.direction === 'in' && e.type === 'bulk') &&
            a.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk'),
        ),
      ) ??
      interfaces.find((i) =>
        i.alternates.some(
          (a) =>
            a.endpoints.some((e) => e.direction === 'in' && e.type === 'bulk') &&
            a.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk'),
        ),
      );

    if (!data) throw Error('Interface CDC de dados não encontrada no pedal.');

    await device.claimInterface(control.interfaceNumber);
    if (data.interfaceNumber !== control.interfaceNumber) {
      await device.claimInterface(data.interfaceNumber);
    }

    const alt =
      data.alternates.find((a) => a.interfaceClass === 10) ??
      data.alternates.find((a) => a.endpoints.some((e) => e.type === 'bulk')) ??
      data.alternate;
    if (data.alternate.alternateSetting !== alt.alternateSetting) {
      await device.selectAlternateInterface(data.interfaceNumber, alt.alternateSetting);
    }

    const input = alt.endpoints.find((e) => e.direction === 'in' && e.type === 'bulk');
    const output = alt.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk');
    if (!input || !output) throw Error('Endpoints bulk não encontrados no pedal.');

    const setup = {
      requestType: 'class',
      recipient: 'interface',
      value: 0,
      index: control.interfaceNumber,
    };
    const coding = await device.controlTransferOut(
      { ...setup, request: 32 },
      Uint8Array.of(0, 194, 1, 0, 0, 0, 8),
    );
    const lines = await device.controlTransferOut({ ...setup, request: 34, value: 3 });
    if (coding.status !== 'ok' || lines.status !== 'ok') {
      throw Error('A pedal recusou a configuração da linha serial (CDC).');
    }

    return {
      label: 'WebUSB',
      info: {
        vendorId: device.vendorId,
        productId: device.productId,
        productName: device.productName,
        endpointIn: input.endpointNumber,
        endpointOut: output.endpointNumber,
        dataInterface: data.interfaceNumber,
        controlInterface: control.interfaceNumber,
      },
      async read() {
        // buffer grande: o preset completo tem ~30 KB e o pacote do CDC e 64 bytes
        const result = await device.transferIn(input.endpointNumber, 16384);
        if (result.status !== 'ok') throw Error(`Falha na leitura USB (${result.status}).`);
        return result.data?.byteLength
          ? new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength)
          : new Uint8Array(0);
      },
      async write(bytes) {
        const result = await device.transferOut(output.endpointNumber, bytes);
        if (result.status !== 'ok' || result.bytesWritten !== bytes.length) {
          throw Error(`Falha no envio USB (${result.status}).`);
        }
      },
      close: () => device.close(),
    };
  } catch (error) {
    await device.close().catch(() => {});
    throw error;
  }
}

/* ----------------------------- Web Serial ----------------------------- */

async function openSerial() {
  const port = await navigator.serial.requestPort({
    filters: [{ usbVendorId: id.vendorId, usbProductId: id.productId }],
  });
  try {
    await port.open({ baudRate: 115200 });
    await port.setSignals({ dataTerminalReady: true, requestToSend: true });
    const reader = port.readable.getReader();
    const writer = port.writable.getWriter();
    return {
      label: 'Web Serial',
      info: { transport: 'serial' },
      async read() {
        const { value } = await reader.read();
        return value ?? null;
      },
      write: (bytes) => writer.write(bytes),
      async close() {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
        writer.releaseLock();
        await port.close().catch(() => {});
      },
    };
  } catch (error) {
    await port.close().catch(() => {});
    throw error;
  }
}

/* ------------------------------- entrada ------------------------------ */

/**
 * Pede acesso ao pedal. Estratégia:
 * 1. tenta WebUSB (Android e onde o driver não bloqueia);
 * 2. se o navegador tem Web Serial e o USB falhou/sumiu, tenta o serial.
 */
export async function openTransport(mode = "auto") {
  if (mode === "usb") {
    if (!navigator.usb) throw Error("Este navegador não tem WebUSB. Use o Chrome.");
    return openWebUSB();
  }
  if (mode === "serial") {
    if (!navigator.serial) throw Error("Este navegador não tem Web Serial. Use o Chrome no PC.");
    return openSerial();
  }

  const errors = [];

  if (navigator.usb) {
    try {
      return await openWebUSB();
    } catch (error) {
      errors.push(`USB: ${describeError(error)}`);
    }
  }

  if (navigator.serial) {
    try {
      return await openSerial();
    } catch (error) {
      errors.push(`Serial: ${describeError(error)}`);
    }
  }

  if (!navigator.usb && !navigator.serial) {
    throw Error(
      'Este navegador não oferece acesso USB/Serial. Use Chrome no Android ou no computador.',
    );
  }
  throw Error(errors.join(' · '));
}

/* ------------------------------ conexão ------------------------------- */

export class Connection {
  constructor(transport, onChange, onClose) {
    this.transport = transport;
    this.onChange = onChange;
    this.onClose = onClose;
    this.received = 0;
    this.frames = 0;
    this.lastType = null;
    this.closed = false;
    this.readLoop();
  }

  async readLoop() {
    const decoder = new Decoder();
    try {
      while (!this.closed) {
        const chunk = await this.transport.read();
        if (!chunk) break;
        this.received += chunk.length;
        decoder.feed(chunk, (bytes) => {
          this.frames++;
          if (bytes[0] !== 185 || bytes[1] !== 3) return;
          const tag = bytes[2];
          const wireType =
            tag === 129 || tag === 130 ? bytes[3] | (bytes[4] << 8) : tag === 128 ? bytes[3] : tag;
          // variantes de firmware usam 0x201/0x204 para o mesmo payload
          // 0x201/0x204/0x203 sao variantes de firmware para estado/resumo/detalhes completos
          const type =
            wireType === 0x201 || wireType === 0x204
              ? wireType + 0x100
              : wireType === 0x203
                ? 0x303
                : wireType;
          this.lastType = wireType;
          if (this.pending?.type === type) {
            const { resolve } = this.pending;
            this.pending = null;
            resolve(bytes);
          } else if (type === 0x301 || type === 0x304) this.onChange();
        });
      }
    } catch (error) {
      this.readError = error;
    } finally {
      await this.close();
    }
  }

  send(bytes) {
    return this.transport.write(frame(bytes));
  }

  async request(bytes, type, timeout = 3000) {
    if (this.closed) throw this.readError ?? Error('Conexão USB encerrada.');
    const received = this.received;
    const frames = this.frames;
    let timer;
    const reply = new Promise((resolve, reject) => {
      this.pending = { type, resolve, reject };
      timer = setTimeout(() => {
        const count = this.received - received;
        const valid = this.frames - frames;
        const last = valid && this.lastType !== null ? ' · tipo 0x' + this.lastType.toString(16) : '';
        const extra = this.transport.info ? ' ' + JSON.stringify(this.transport.info) : '';
        reject(
          new ReplyTimeout(
            'Sem resposta na etapa de ' +
              (stages.get(type) ?? 'comunicação') +
              ` (${this.transport.label} · ${count} bytes · ${valid} quadros válidos${last}).${extra}`,
          ),
        );
      }, timeout);
    });
    reply.catch(() => {});
    try {
      await this.send(bytes);
      return await reply;
    } finally {
      clearTimeout(timer);
      this.pending = null;
    }
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    this.pending?.reject(this.readError ?? Error('Conexão USB encerrada.'));
    await this.transport.close().catch(() => {});
    this.onClose(this);
  }
}
