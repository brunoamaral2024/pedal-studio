/**
 * pedal-studio · UI (vanilla, mobile-first)
 */

import { Store } from './store.js';
import {
  TONEX_PEDAL,
  SLOTS,
  presetInfo,
  presetIndex,
  presetName,
  presetBanks,
  songTitle,
  newSetlist,
  newSong,
  addSong,
  removeSong,
  moveSong,
  updateSong,
  nextSong,
  prevSong,
  clamp,
} from './core.js';
import { MidiLink, midiSupported, midiBlockedReason, describeMessage, CC } from './midi.js';

const store = new Store();
const midi = new MidiLink();

const ui = {
  view: 'palco',
  setlistId: null,
  editing: null, // { mode:'song'|'new', songId }
  bank: 1,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ------------------------------------------------------------------ */
/* Estado derivado                                                     */
/* ------------------------------------------------------------------ */

function activeSetlist(state = store.get()) {
  return state.setlists.find((s) => s.id === (ui.setlistId ?? state.activeSetlistId)) ?? state.setlists[0] ?? null;
}

function currentSong(state = store.get()) {
  const list = activeSetlist(state);
  if (!list) return null;
  return list.songs.find((s) => s.id === state.currentSongId) ?? list.songs[0] ?? null;
}

function sendPreset(index) {
  const { settings } = store.get();
  midi.setChannel(settings.channel);
  if (!midi.output) {
    toast('Conecte o pedal primeiro (aba Conexão)');
    return;
  }
  try {
    midi.sendPreset(index, { channel: settings.channel, mode: settings.pcMode });
    toast(`Preset ${presetInfo(index).label} enviado`);
  } catch (err) {
    toast(err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Componentes                                                         */
/* ------------------------------------------------------------------ */

function statusPill() {
  if (!midiSupported()) return `<span class="pill pill-warn">Web MIDI indisponível</span>`;
  if (midi.output) return `<span class="pill pill-ok">● ${esc(midi.output.name)}</span>`;
  return `<span class="pill">○ sem conexão</span>`;
}

function viewPalco(state) {
  const list = activeSetlist(state);
  const song = currentSong(state);
  const info = presetInfo(song?.preset ?? 1);
  const nxt = song ? nextSong(list, song.id) : list?.songs[0] ?? null;
  const prev = song ? prevSong(list, song.id) : null;

  if (!list) {
    return `
      <section class="screen">
        <h1>Palco</h1>
        <p class="muted">Nenhuma setlist ainda.</p>
        <button class="btn btn-primary" data-action="go" data-view="setlists">Criar setlist</button>
      </section>`;
  }

  return `
    <section class="screen">
      <header class="live-head">
        <div>
          <div class="eyebrow">${esc(list.name)}</div>
          <div class="muted small">${list.songs.length} música${list.songs.length === 1 ? '' : 's'}</div>
        </div>
        ${statusPill()}
      </header>

      <div class="live-card">
        <div class="preset-badge">${info.label}</div>
        <div class="song-title">${esc(song ? songTitle(song, state.presets) : '—')}</div>
        ${song?.notes ? `<div class="song-notes">${esc(song.notes)}</div>` : ''}
        <div class="muted small">preset ${info.index} · banco ${info.bank} slot ${info.slot}${state.presets[info.index]?.name ? ` · ${esc(state.presets[info.index].name)}` : ''}</div>
      </div>

      <div class="live-actions">
        <button class="btn btn-ghost big" data-action="live-prev" ${prev ? '' : 'disabled'}>◀ Anterior</button>
        <button class="btn btn-primary big" data-action="live-send">Enviar</button>
        <button class="btn btn-ghost big" data-action="live-next" ${nxt ? '' : 'disabled'}>Próxima ▶</button>
      </div>

      <div class="row gap">
        <button class="btn" data-action="tap">Tap tempo</button>
        <button class="btn" data-action="volume-down">Vol −</button>
        <button class="btn" data-action="volume-up">Vol +</button>
      </div>

      <div class="queue">
        <div class="eyebrow">Próximas</div>
        ${list.songs
          .slice(list.songs.findIndex((s) => s.id === song?.id) + 1)
          .slice(0, 4)
          .map(
            (s, i) => `<button class="queue-item" data-action="jump" data-song="${s.id}">
              <span class="q-num">${i + 2}</span>
              <span class="q-title">${esc(songTitle(s, state.presets))}</span>
              <span class="q-preset">${presetInfo(s.preset).label}</span>
            </button>`,
          )
          .join('') || '<p class="muted small">Fim da setlist.</p>'}
      </div>
    </section>`;
}

function viewSetlists(state) {
  const list = activeSetlist(state);

  if (!ui.setlistId && !list) {
    return `<section class="screen"><h1>Setlists</h1><p class="muted">Crie a primeira.</p>
      <button class="btn btn-primary" data-action="new-setlist">+ Nova setlist</button></section>`;
  }

  if (!list) return `<section class="screen"><h1>Setlists</h1></section>`;

  const detail = ui.setlistId === list.id;

  if (!detail) {
    return `
      <section class="screen">
        <header class="live-head"><h1>Setlists</h1>
          <button class="btn btn-small" data-action="new-setlist">+ Nova</button></header>
        ${state.setlists
          .map(
            (s) => `<button class="list-row ${s.id === state.activeSetlistId ? 'is-active' : ''}" data-action="open-setlist" data-id="${s.id}">
              <span>
                <strong>${esc(s.name)}</strong>
                <span class="muted small">${s.songs.length} música${s.songs.length === 1 ? '' : 's'}</span>
              </span>
              <span class="chev">›</span>
            </button>`,
          )
          .join('')}
      </section>`;
  }

  return `
    <section class="screen">
      <header class="live-head">
        <button class="btn btn-small btn-ghost" data-action="back-setlists">‹</button>
        <h1 class="grow">${esc(list.name)}</h1>
        <button class="btn btn-small" data-action="rename-setlist" data-id="${list.id}">✎</button>
        <button class="btn btn-small" data-action="use-setlist" data-id="${list.id}">Usar</button>
      </header>

      ${list.songs
        .map(
          (s, i) => `<div class="song-row ${s.id === state.currentSongId ? 'is-current' : ''}" data-id="${s.id}">
            <span class="s-num">${i + 1}</span>
            <button class="s-main" data-action="play-song" data-id="${s.id}">
              <strong>${esc(songTitle(s, state.presets))}</strong>
              <span class="muted small">${presetInfo(s.preset).label}${state.presets[s.preset]?.name ? ' · ' + esc(state.presets[s.preset].name) : ''}${s.notes ? ' · ' + esc(s.notes) : ''}</span>
            </button>
            <span class="s-tools">
              <button class="icon-btn" data-action="song-up" data-id="${s.id}">↑</button>
              <button class="icon-btn" data-action="song-down" data-id="${s.id}">↓</button>
              <button class="icon-btn" data-action="edit-song" data-id="${s.id}">✎</button>
            </span>
          </div>`,
        )
        .join('') || '<p class="muted">Setlist vazia.</p>'}

      <button class="btn btn-primary" data-action="new-song" data-set="${list.id}">+ Adicionar música</button>
    </section>`;
}

function viewPresets(state) {
  const current = clamp(ui.bank, 1, TONEX_PEDAL.banks);
  const banks = presetBanks(state.presets);

  return `
    <section class="screen">
      <header class="live-head"><h1>Presets</h1>${statusPill()}</header>
      <div class="bank-nav">
        <button class="btn btn-small" data-action="bank-prev">‹</button>
        <div class="bank-title">Banco ${String(current).padStart(2, '0')} <span class="muted small">de ${TONEX_PEDAL.banks}</span></div>
        <button class="btn btn-small" data-action="bank-next">›</button>
      </div>

      <div class="bank-list">
        ${banks
          .map(
            (cells, i) => `<div class="bank-block ${i + 1 === current ? 'is-current' : ''}" id="bank-${i + 1}">
              <div class="bank-label">Banco ${String(i + 1).padStart(2, '0')}</div>
              <div class="preset-grid">
                ${cells
                  .map(
                    (c) => `<button class="preset-cell ${c.custom ? 'has-name' : ''}" data-action="pick-preset" data-index="${c.index}" data-long="preset-name">
                      <span class="p-label">${c.label}</span>
                      <span class="p-name">${esc(c.custom || 'sem nome')}</span>
                    </button>`,
                  )
                  .join('')}
              </div>
            </div>`,
          )
          .join('')}
      </div>

      <p class="muted small">Toque para enviar ao pedal · toque longo para dar um nome</p>

      <div class="row gap">
        <button class="btn" data-action="preset-up">Preset +</button>
        <button class="btn" data-action="preset-down">Preset −</button>
      </div>
    </section>`;
}

function viewConexao(state) {
  const blocked = midiBlockedReason();
  const outs = midi.outputs();
  const log = midi.log.slice(-8).reverse();

  return `
    <section class="screen">
      <header class="live-head"><h1>Conexão</h1>${statusPill()}</header>

      ${blocked ? `<div class="notice notice-warn">${esc(blocked)}</div>` : ''}

      <button class="btn btn-primary big" data-action="connect" ${midiSupported() ? '' : 'disabled'}>
        ${midi.access ? 'Reconectar' : 'Conectar pedal'}
      </button>

      <label class="field">
        <span>Saída MIDI</span>
        <select data-action="select-output">
          <option value="">— escolher —</option>
          ${outs.map((o) => `<option value="${o.id}" ${midi.output?.id === o.id ? 'selected' : ''}>${esc(o.name)}${o.manufacturer ? ' · ' + esc(o.manufacturer) : ''}</option>`).join('')}
        </select>
      </label>

      <div class="row gap">
        <label class="field grow">
          <span>Canal MIDI</span>
          <select data-action="set-channel">
            ${Array.from({ length: 16 }, (_, i) => i + 1)
              .map((c) => `<option value="${c}" ${state.settings.channel === c ? 'selected' : ''}>${c}</option>`)
              .join('')}
          </select>
        </label>
        <label class="field grow">
          <span>Envio de preset</span>
          <select data-action="set-pcmode">
            <option value="auto" ${state.settings.pcMode === 'auto' ? 'selected' : ''}>automático (com CC0)</option>
            <option value="none" ${state.settings.pcMode === 'none' ? 'selected' : ''}>só Program Change</option>
            <option value="direct" ${state.settings.pcMode === 'direct' ? 'selected' : ''}>PC direto até 127</option>
          </select>
        </label>
      </div>

      <div class="card">
        <div class="eyebrow">Teste manual (CC)</div>
        <div class="row gap">
          <label class="field"><span>CC</span><input type="number" min="0" max="127" value="10" data-field="cc" /></label>
          <label class="field"><span>Valor</span><input type="number" min="0" max="127" value="127" data-field="ccval" /></label>
          <button class="btn" data-action="send-cc">Enviar</button>
        </div>
        <p class="muted small">PC direto: <input type="number" min="0" max="127" value="0" data-field="pc" class="inline-num" /> <button class="btn btn-small" data-action="send-pc">Enviar PC</button></p>
      </div>

      <div class="card">
        <div class="eyebrow">Últimas mensagens</div>
        <ul class="log">${log.length ? log.map((l) => `<li><span class="tag ${l.type}">${l.type}</span> ${esc(describeMessage(l.data))}</li>`).join('') : '<li class="muted">nada ainda</li>'}</ul>
      </div>
    </section>`;
}

function viewAjuda() {
  return `
    <section class="screen">
      <h1>Ajuda</h1>
      <h2>Conectar no celular</h2>
      <ol class="steps">
        <li>Celular → adaptador USB-C para MIDI (classe-compliant) → cabo MIDI 5 pinos no <strong>MIDI IN</strong> do TONEX Pedal.</li>
        <li>Abra este app no Chrome (Android) e toque em <strong>Conectar pedal</strong>.</li>
        <li>Escolha a saída MIDI e teste com <em>Enviar PC 0</em>.</li>
      </ol>
      <h2>Mapa MIDI usado</h2>
      <ul class="bullets">
        <li><code>PC 0-127</code> carrega preset</li>
        <li><code>CC0</code> seleciona banco MIDI (acima de 127)</li>
        <li><code>CC10</code> tap tempo · <code>CC86/87</code> preset −/+</li>
        <li><code>CC122</code> volume global · <code>CC88</code> BPM</li>
      </ul>
      <h2>Sobre</h2>
      <p class="muted small">Projeto independente, sem vínculo com a IK Multimedia. TONEX® é marca da IK Multimedia.
      Mapa de CC baseado no trabalho aberto de Builty/TonexOneController (Apache-2.0).</p>
      <button class="btn btn-danger btn-small" data-action="reset">Apagar tudo (reiniciar dados)</button>
    </section>`;
}

/* ------------------------------------------------------------------ */
/* Render                                                              */
/* ------------------------------------------------------------------ */

const VIEWS = {
  palco: viewPalco,
  setlists: viewSetlists,
  presets: viewPresets,
  conexao: viewConexao,
  ajuda: viewAjuda,
};

function render() {
  const state = store.get();
  const app = $('#app');
  if (!app) return;
  let body = VIEWS[ui.view](state);

  if (ui.editing) body += modalSong(state, ui.editing);

  app.innerHTML = `${body}
    <nav class="tabs">
      ${[
        ['palco', '🎤', 'Palco'],
        ['setlists', '☰', 'Setlists'],
        ['presets', '▦', 'Presets'],
        ['editor', '🎛', 'Editor'],
        ['conexao', '🔌', 'Conexão'],
        ['ajuda', '?', 'Ajuda'],
      ]
        .map(
          ([id, icon, label]) =>
            `<button class="tab ${ui.view === id ? 'is-on' : ''}" data-action="go" data-view="${id}">
              <span class="tab-icon">${icon}</span><span class="tab-label">${label}</span>
            </button>`,
        )
        .join('')}
    </nav>`;
  $('#conn-dot')?.classList.toggle('on', !!midi.output);
}

function modalSong(state, editing) {
  const list = activeSetlist(state);
  const song = editing.songId ? list?.songs.find((s) => s.id === editing.songId) : null;
  const preset = song?.preset ?? 1;
  return `
    <div class="modal-backdrop" data-action="close-modal">
      <div class="modal" data-stop="1">
        <h2>${song ? 'Editar música' : 'Nova música'}</h2>
        <label class="field"><span>Nome</span>
          <input type="text" data-field="title" value="${esc(song?.title ?? '')}" placeholder="Ex.: Abertura" /></label>
        <label class="field"><span>Preset (${presetInfo(preset).label})</span>
          <input type="number" min="1" max="${TONEX_PEDAL.presets}" data-field="preset" value="${preset}" /></label>
        <label class="field"><span>Observação</span>
          <input type="text" data-field="notes" value="${esc(song?.notes ?? '')}" placeholder="Opcional" /></label>
        <div class="row gap end">
          <button class="btn btn-ghost" data-action="close-modal">Cancelar</button>
          <button class="btn btn-primary" data-action="save-song" data-id="${song?.id ?? ''}">Salvar</button>
        </div>
      </div>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Ações                                                               */
/* ------------------------------------------------------------------ */

const actions = {
  go(el) {
    if (el.dataset.view === 'editor') {
      location.href = './editor.html';
      return;
    }
    ui.view = el.dataset.view;
    if (ui.view !== 'setlists') ui.setlistId = null;
    syncUrl();
    render();
  },

  /* palco */
  'live-send'() {
    const song = currentSong();
    if (song) sendPreset(song.preset);
  },
  'live-next'() {
    const list = activeSetlist();
    const cur = currentSong();
    const nxt = nextSong(list, cur?.id);
    if (!nxt) return;
    store.set({ currentSongId: nxt.id });
    sendPreset(nxt.preset);
  },
  'live-prev'() {
    const list = activeSetlist();
    const cur = currentSong();
    const prv = prevSong(list, cur?.id);
    if (!prv) return;
    store.set({ currentSongId: prv.id });
    sendPreset(prv.preset);
  },
  jump(el) {
    const id = el.dataset.song;
    const list = activeSetlist();
    const song = list?.songs.find((s) => s.id === id);
    if (!song) return;
    store.set({ currentSongId: id });
    sendPreset(song.preset);
  },
  tap() {
    try {
      midi.tapTempo();
      toast('Tap enviado');
    } catch (e) {
      toast(e.message);
    }
  },
  'volume-up'() {
    adjustVolume(8);
  },
  'volume-down'() {
    adjustVolume(-8);
  },

  /* setlists */
  'new-setlist'() {
    const name = prompt('Nome da setlist:', 'Nova setlist');
    if (!name) return;
    const list = newSetlist(name.trim());
    store.set((s) => ({ ...s, setlists: [...s.setlists, list], activeSetlistId: list.id }));
    ui.setlistId = list.id;
    render();
  },
  'open-setlist'(el) {
    ui.setlistId = el.dataset.id;
    store.set({ activeSetlistId: el.dataset.id });
    render();
  },
  'back-setlists'() {
    ui.setlistId = null;
    render();
  },
  'use-setlist'(el) {
    store.set({ activeSetlistId: el.dataset.id, currentSongId: null });
    ui.setlistId = null;
    ui.view = 'palco';
    render();
  },
  'rename-setlist'(el) {
    const id = el.dataset.id;
    const list = store.get().setlists.find((s) => s.id === id);
    const name = prompt('Nome da setlist:', list?.name ?? '');
    if (!name || !list) return;
    store.set((s) => ({ ...s, setlists: s.setlists.map((x) => (x.id === id ? { ...x, name: name.trim() } : x)) }));
    render();
  },
  'play-song'(el) {
    const id = el.dataset.id;
    const list = activeSetlist();
    const song = list?.songs.find((s) => s.id === id);
    if (!song) return;
    store.set({ currentSongId: id, activeSetlistId: list.id });
    sendPreset(song.preset);
    render();
  },
  'song-up'(el) {
    sortSong(el.dataset.id, -1);
  },
  'song-down'(el) {
    sortSong(el.dataset.id, +1);
  },
  'edit-song'(el) {
    ui.editing = { mode: 'song', songId: el.dataset.id };
    render();
  },
  'new-song'(el) {
    ui.setlistId = el.dataset.set ?? ui.setlistId;
    ui.editing = { mode: 'new' };
    render();
  },
  'close-modal'() {
    ui.editing = null;
    render();
  },
  'save-song'(el) {
    const modal = $('.modal');
    const title = $('[data-field="title"]', modal).value.trim();
    const preset = clamp(Number($('[data-field="preset"]', modal).value) || 1, 1, TONEX_PEDAL.presets);
    const notes = $('[data-field="notes"]', modal).value.trim();
    const list = activeSetlist();
    if (!list) return;

    if (el.dataset.id) {
      store.set((s) => ({
        ...s,
        setlists: s.setlists.map((x) => (x.id === list.id ? updateSong(x, el.dataset.id, { title, preset, notes }) : x)),
      }));
    } else {
      const song = newSong(title, preset, notes);
      store.set((s) => ({
        ...s,
        setlists: s.setlists.map((x) => (x.id === list.id ? addSong(x, song) : x)),
      }));
    }
    ui.editing = null;
    render();
  },
  'delete-song'(el) {
    const list = activeSetlist();
    if (!list) return;
    store.set((s) => ({
      ...s,
      setlists: s.setlists.map((x) => (x.id === list.id ? removeSong(x, el.dataset.id) : x)),
    }));
    render();
  },

  /* presets */
  'bank-prev'() {
    ui.bank = clamp(ui.bank - 1, 1, TONEX_PEDAL.banks);
    render();
    scrollToBank(ui.bank);
  },
  'bank-next'() {
    ui.bank = clamp(ui.bank + 1, 1, TONEX_PEDAL.banks);
    render();
    scrollToBank(ui.bank);
  },
  'pick-preset'(el) {
    sendPreset(Number(el.dataset.index));
  },
  'preset-up'() {
    try {
      midi.presetUp();
      toast('Preset +');
    } catch (e) {
      toast(e.message);
    }
  },
  'preset-down'() {
    try {
      midi.presetDown();
      toast('Preset −');
    } catch (e) {
      toast(e.message);
    }
  },

  /* conexao */
  async connect() {
    try {
      await midi.connect();
      const outs = midi.outputs();
      if (outs.length === 1) {
        midi.selectOutput(outs[0].id);
        toast(`Conectado: ${outs[0].name}`);
      } else if (outs.length === 0) {
        toast('Nenhuma saída MIDI encontrada — veja o adaptador');
      } else {
        toast('Escolha a saída MIDI abaixo');
      }
      render();
    } catch (err) {
      toast(err.message || 'Falha ao conectar');
    }
  },
  'send-cc'() {
    const cc = Number($('[data-field="cc"]').value);
    const val = Number($('[data-field="ccval"]').value);
    try {
      midi.setChannel(store.get().settings.channel);
      midi.sendCC(cc, val);
      toast(`CC${cc} = ${val}`);
      render();
    } catch (e) {
      toast(e.message);
    }
  },
  'send-pc'() {
    const pc = Number($('[data-field="pc"]').value);
    try {
      midi.setChannel(store.get().settings.channel);
      midi.sendPC(pc);
      toast(`PC ${pc}`);
      render();
    } catch (e) {
      toast(e.message);
    }
  },
  reset() {
    if (!confirm('Apagar todas as setlists e nomes de preset?')) return;
    store.reset();
    render();
  },
};

function scrollToBank(bank) {
  const el = document.getElementById(`bank-${bank}`);
  if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function sortSong(id, delta) {
  const list = activeSetlist();
  if (!list) return;
  const from = list.songs.findIndex((s) => s.id === id);
  if (from < 0) return;
  store.set((s) => ({
    ...s,
    setlists: s.setlists.map((x) => (x.id === list.id ? moveSong(x, from, from + delta) : x)),
  }));
  render();
}

function adjustVolume(delta) {
  const st = store.get();
  const key = 'volume';
  const cur = ui[key] ?? 100;
  const next = clamp(cur + delta, 0, 127);
  ui[key] = next;
  try {
    midi.setChannel(st.settings.channel);
    midi.sendCC(CC.GLOBAL_VOLUME, next);
    toast(`Volume ${next}`);
  } catch (e) {
    toast(e.message);
  }
}

/* ------------------------------------------------------------------ */
/* Eventos                                                             */
/* ------------------------------------------------------------------ */

let longPressTimer = null;

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  if (el.dataset.stop && ev.target.closest('.modal') && !ev.target.closest('[data-action]')) return;

  if (['select-output', 'set-channel', 'set-pcmode'].includes(action)) {
    handleSelect(el);
    return;
  }

  const fn = actions[action];
  if (fn) {
    ev.preventDefault();
    fn(el, ev);
  }
});

document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  if (['select-output', 'set-channel', 'set-pcmode'].includes(el.dataset.action)) handleSelect(el);
});

function handleSelect(el) {
  const action = el.dataset.action;
  const value = el.value;
  if (action === 'select-output') {
    midi.selectOutput(value);
    render();
  } else if (action === 'set-channel') {
    store.set((s) => ({ ...s, settings: { ...s.settings, channel: Number(value) } }));
    midi.setChannel(Number(value));
    render();
  } else if (action === 'set-pcmode') {
    store.set((s) => ({ ...s, settings: { ...s.settings, pcMode: value } }));
    render();
  }
}

document.addEventListener('pointerdown', (ev) => {
  const el = ev.target.closest('[data-long]');
  if (!el) return;
  longPressTimer = setTimeout(() => {
    longPressTimer = null;
    el.dataset.skipClick = '1';
    const index = Number(el.dataset.index);
    const current = store.get().presets[index]?.name ?? '';
    const name = prompt(`Nome para o preset ${presetInfo(index).label}:`, current);
    if (name !== null) {
      store.set((s) => ({ ...s, presets: { ...s.presets, [index]: { name: name.slice(0, 40) } } }));
      render();
    }
  }, 550);
});

['pointerup', 'pointercancel', 'pointermove'].forEach((evName) =>
  document.addEventListener(evName, () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }),
);

/* toast */
let toastTimer = null;

function syncUrl() {
  try {
    const params = new URLSearchParams(location.search);
    params.set('view', ui.view);
    history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
  } catch {
    /* file:// ou ambiente sem history */
  }
}

function viewFromUrl() {
  try {
    const v = new URLSearchParams(location.search).get('view');
    if (v && VIEWS[v]) ui.view = v;
  } catch {
    /* ignora */
  }
}

function toast(msg) {  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

store.subscribe(() => render());
midi.subscribe(() => {
  if (ui.view === 'conexao') render();
  else $('#conn-dot')?.classList.toggle('on', !!midi.output);
});

midi.setChannel(store.get().settings.channel);
ui.bank = presetInfo(currentSong()?.preset ?? 1).bank;
viewFromUrl();

render();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

window.pedalStudio = { store, midi, ui, render };
