/**
 * Editor do TONEX Pedal — UI sobre o driver WebUSB.
 * Só os recursos que o protocolo do pedal grande permite hoje:
 * estado (preset atual), leitura de preset (nome + 109 parâmetros),
 * troca de preset e escrita de parâmetro.
 */

import { PRESET_COUNT, presetLabel, presetInfo } from './tonex/labels.js';
import { ToneXPedalUSB } from './tonex/usb.js';
import { parameters } from './tonex/parameters.js';

const usb = new ToneXPedalUSB();
const NAMES_KEY = 'pedal-studio/tonex-names';

const ui = {
  connected: false,
  current: 0,
  preset: null, // {id, name, parameters}
  names: loadNames(),
  group: 'ALL',
  busy: false,
  error: null,
  probe: null, // {lines: string[]}
};

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function loadNames() {
  try {
    return JSON.parse(localStorage.getItem(NAMES_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveNames() {
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(ui.names));
  } catch {
    /* ignora */
  }
}

function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ------------------------------- grupos ------------------------------ */

const GROUP_NAMES = {
  NOISE: 'Noise Gate',
  GATE: 'Noise Gate',
  COMP: 'Compressor',
  EQ: 'EQ',
  AMP: 'Amp',
  CAB: 'Cabinet',
  VIR: 'Cabinet',
  MOD: 'Modulation',
  DELAY: 'Delay',
  DLY: 'Delay',
  REVERB: 'Reverb',
  RVB: 'Reverb',
  PRESET: 'Preset',
  GLOBAL: 'Global',
  TEMPO: 'Tempo',
  INPUT: 'Input',
  TUNING: 'Tuning',
  BYPASS: 'Bypass',
};

function groupOf(param) {
  const prefix = String(param.id || '').split('_')[0].toUpperCase();
  return GROUP_NAMES[prefix] || prefix;
}

function groups() {
  const seen = [];
  for (const p of parameters) {
    const g = groupOf(p);
    if (!seen.includes(g)) seen.push(g);
  }
  return seen;
}

function formatValue(param, value) {
  if (param.type === 'switch') return value >= 0.5 ? 'On' : 'Off';
  const v = Number(value);
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 100) return v.toFixed(0);
  if (Math.abs(v) >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

/* ------------------------------- render ------------------------------ */

function render() {
  const root = $('#editor');
  if (!root) return;
  const info = presetInfo(ui.current);
  const name = ui.preset?.name || ui.names[ui.current] || '';
  const groupsList = groups();

  root.innerHTML = `
    <section class="screen">
      <div class="toolbar">
        <button class="btn btn-primary" data-action="connect">
          ${ui.connected ? 'Reconectar' : 'Conectar pedal'}
        </button>
        <button class="btn" data-action="refresh" ${ui.connected ? '' : 'disabled'}>Ler estado</button>
        <button class="btn" data-action="read" ${ui.connected ? '' : 'disabled'}>Ler preset</button>
        <button class="btn" data-action="probe" ${usb.attached ? '' : 'disabled'}>Sonda bruta</button>
        <button class="btn" data-action="copy">Copiar diagnóstico</button>
      </div>

      ${ui.error ? `<div class="notice notice-warn">${esc(ui.error)}</div>` : ''}
      ${ui.probe ? `<div class="card"><div class="eyebrow">Sonda bruta</div><pre class="hexdump">${esc(ui.probe.lines.join('\n') || 'nada recebido')}</pre></div>` : ''}

      <div class="preset-head">
        <div>
          <div class="num">PRESET ${info.label} · ${info.index + 1}/${PRESET_COUNT}</div>
          <div class="nm">${esc(name || 'sem leitura')}</div>
          <div class="muted small">${ui.connected ? 'conectado' : usb.attached ? 'USB aberto · pedal não respondeu' : 'sem conexão'}${ui.preset ? ` · ${ui.preset.parameters.length} parâmetros` : ''}</div>
        </div>
        <div class="row gap">
          <button class="btn btn-small" data-action="prev" ${ui.connected ? '' : 'disabled'}>‹</button>
          <button class="btn btn-small" data-action="next" ${ui.connected ? '' : 'disabled'}>›</button>
        </div>
      </div>

      <div class="card">
        <div class="eyebrow">Ir para preset</div>
        <div class="preset-grid-sm">
          ${Array.from({ length: PRESET_COUNT }, (_, id) => {
            const i = presetInfo(id);
            return `<button class="preset-chip ${id === ui.current ? 'on' : ''}" data-action="goto" data-id="${id}" title="${esc(ui.names[id] || '')}">${i.label}</button>`;
          }).join('')}
        </div>
      </div>

      ${ui.preset ? renderParams(groupsList) : `<p class="muted small">Conecte e toque em “Ler preset” para carregar os controles.</p>`}

      <div class="card">
        <div class="eyebrow">Diagnóstico</div>
        <div class="diag" id="diag">${usb.entries
          .slice(-14)
          .map((e) => `<div class="${e.direction}">${e.direction === 'out' ? '→' : e.direction === 'in' ? '←' : '·'} ${esc(e.message)}${e.hex ? ': ' + esc(e.hex) : ''}</div>`)
          .join('') || '<div>sem tráfego ainda</div>'}</div>
      </div>
    </section>`;
}

function renderParams(groupsList) {
  const params = ui.preset?.parameters ?? [];
  const list = groupsList.filter((g) => ui.group === 'ALL' || ui.group === g);

  return `
    <div class="card">
      <div class="eyebrow">Efeito</div>
      <div class="row gap" style="flex-wrap:wrap">
        ${['ALL', ...groupsList]
          .map(
            (g) => `<button class="btn btn-small ${ui.group === g ? 'btn-primary' : ''}" data-action="group" data-group="${esc(g)}">${g === 'ALL' ? 'Tudo' : esc(g)}</button>`,
          )
          .join('')}
      </div>
    </div>
    <div class="param-group">
      ${list
        .map((g) => {
          const items = parameters.filter((p) => groupOf(p) === g);
          return `<div class="eyebrow">${esc(g)}</div>
            ${items.map((p) => renderParam(p, params[p.index])).join('')}`;
        })
        .join('')}
    </div>`;
}

function renderParam(p, value) {
  const v = Number.isFinite(value) ? value : p.default;
  if (p.type === 'switch') {
    return `<button class="param is-switch" data-action="toggle" data-param="${p.index}">
        <span class="param-label">${esc(p.short || p.id)}</span>
        <span class="param-value">${formatValue(p, v)}</span>
        <span class="toggle ${v >= 0.5 ? 'on' : ''}"></span>
      </button>`;
  }
  return `<label class="param">
      <span class="param-top">
        <span class="param-label">${esc(p.short || p.id)}</span>
        <span class="param-value" data-value-for="${p.index}">${formatValue(p, v)}</span>
      </span>
      <input type="range" min="${p.min}" max="${p.max}" step="${(p.max - p.min) / 200}" value="${v}" data-action="param" data-param="${p.index}" />
    </label>`;
}

/* ------------------------------- ações ------------------------------- */

async function guard(fn, label) {
  if (ui.busy) return;
  ui.busy = true;
  ui.error = null;
  try {
    await fn();
  } catch (e) {
    ui.error = e.message || String(e);
    toast(ui.error);
  } finally {
    ui.busy = false;
    render();
  }
  if (label) toast(label);
}

const actions = {
  connect: () =>
    guard(async () => {
      await usb.connect();
      ui.connected = true;
      ui.current = usb.state?.currentPreset ?? 0;
    }),

  refresh: () =>
    guard(async () => {
      requireUsb();
      const st = await usb.getState();
      ui.current = st.currentPreset;
    }),

  read: () =>
    guard(async () => {
      requireUsb();
      const loaded = await usb.getPreset(ui.current);
      ui.preset = loaded;
      if (loaded.name) {
        ui.names[ui.current] = loaded.name;
        saveNames();
      }
    }),

  prev: () => goTo(ui.current - 1),
  next: () => goTo(ui.current + 1),

  goto: (el, ev) => {
    if (ev.target.dataset.action === 'goto') goTo(Number(el.dataset.id));
  },

  group: (el) => {
    ui.group = el.dataset.group;
    render();
  },

  toggle: (el) => {
    const index = Number(el.dataset.param);
    const p = parameters[index];
    const current = Number.isFinite(ui.preset?.parameters?.[index])
      ? ui.preset.parameters[index]
      : p.default;
    writeParam(index, current >= 0.5 ? 0 : 1);
  },

  probe: () =>
    guard(async () => {
      const result = await usb.probe();
      ui.probe = { lines: result.lines };
    }),

  copy: () =>
    guard(async () => {
      const text = JSON.stringify(usb.diagnostics(), null, 2);
      try {
        await navigator.clipboard.writeText(text);
        toast('Diagnóstico copiado');
      } catch {
        ui.probe = { lines: text.split('\n') };
      }
    }),

  export: () => {
    const blob = new Blob([JSON.stringify(usb.diagnostics(), null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pedal-studio-diag-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  },
};

function requireUsb() {
  if (!usb.connected) throw Error('Conecte o pedal primeiro.');
}

async function goTo(id) {
  if (!Number.isInteger(id) || id < 0 || id >= PRESET_COUNT) return;
  if (!usb.connected) {
    ui.current = id;
    ui.preset = null;
    render();
    return;
  }
  await guard(async () => {
    requireUsb();
    await usb.selectPreset(id);
    ui.current = id;
    const loaded = await usb.getPreset(id);
    ui.preset = loaded;
    if (loaded.name) {
      ui.names[id] = loaded.name;
      saveNames();
    }
  }, `Preset ${presetInfo(id).label}`);
}

async function writeParam(index, value) {
  if (!usb.connected) return toast('Conecte o pedal primeiro.');
  try {
    await usb.writeParameter(index, value);
    if (ui.preset?.parameters) ui.preset.parameters[index] = value;
    const label = $(`[data-value-for="${index}"]`);
    if (label) label.textContent = formatValue(parameters[index], value);
    const row = label?.closest('.param');
    if (row && row.classList.contains('is-switch')) {
      row.querySelector('.toggle')?.classList.toggle('on', value >= 0.5);
      if (label) label.textContent = formatValue(parameters[index], value);
    }
  } catch (e) {
    ui.error = e.message;
    toast(e.message);
    render();
  }
}

/* ----------------------------- eventos ------------------------------- */

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const name = el.dataset.action;
  if (name === 'param') return;
  const fn = actions[name];
  if (!fn) return;
  ev.preventDefault();
  fn(el, ev);
});

document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.matches?.('input[type="range"][data-param]')) {
    const index = Number(el.dataset.param);
    const label = $(`[data-value-for="${index}"]`);
    if (label) label.textContent = formatValue(parameters[index], Number(el.value));
  }
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.matches?.('input[type="range"][data-param]')) {
    void writeParam(Number(el.dataset.param), Number(el.value));
  }
});

usb.subscribe?.(() => {}); // reservado
usb.addEventListener?.('log', () => {
  const diag = $('#diag');
  if (!diag) return;
  const e = usb.entries[usb.entries.length - 1];
  if (!e) return;
  const div = document.createElement('div');
  div.className = e.direction;
  div.textContent = `${e.direction === 'out' ? '→' : e.direction === 'in' ? '←' : '·'} ${e.message}${e.hex ? ': ' + e.hex : ''}`;
  diag.prepend(div);
});

usb.addEventListener('connection', (ev) => {
  ui.connected = !!ev.detail.connected;
  if (!ui.connected) ui.preset = null;
  render();
});

usb.addEventListener('state', (ev) => {
  ui.current = ev.detail.currentPreset;
  render();
});

render();
