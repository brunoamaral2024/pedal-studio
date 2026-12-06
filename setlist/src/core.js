/**
 * pedal-studio · núcleo puro (sem DOM, sem Web MIDI)
 * Testável em Node. Tudo aqui é função pura.
 *
 * Modelo de presets do TONEX Pedal (modelo grande, 3 footswitches):
 *   150 presets = 50 bancos x 3 slots (A, B, C)
 *   MIDI: Program Change 0-127; bancos acima de 127 via CC#0 (bank select)
 */

export const TONEX_PEDAL = {
  id: 'tonex-pedal',
  name: 'TONEX Pedal',
  presets: 150,
  banks: 50,
  slots: ['A', 'B', 'C'],
};

export const SLOTS = TONEX_PEDAL.slots;

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** 1-based índice do preset -> { bank: 1..50, slot: 'A'|'B'|'C', label: '01A' } */
export function presetInfo(index) {
  const i = clamp(Math.trunc(index), 1, TONEX_PEDAL.presets);
  const bank = Math.floor((i - 1) / 3) + 1;
  const slot = SLOTS[(i - 1) % 3];
  return { index: i, bank, slot, label: formatLabel(bank, slot) };
}

/** '01A' */
export function formatLabel(bank, slot) {
  return String(bank).padStart(2, '0') + slot;
}

/** (bank, slot) -> índice 1..150 */
export function presetIndex(bank, slot) {
  const s = SLOTS.indexOf(String(slot).toUpperCase());
  const b = clamp(Math.trunc(bank), 1, TONEX_PEDAL.banks);
  if (s < 0) throw new Error(`slot inválido: ${slot}`);
  return (b - 1) * 3 + s + 1;
}

/**
 * Converte um índice de preset em mensagens MIDI.
 * mode:
 *   'auto'   -> usa CC#0 quando o preset cai fora do primeiro banco MIDI (default)
 *   'direct' -> sempre PC = index-1 (pedais que aceitam PC até 127)
 *   'none'   -> nunca manda CC#0 (pedal já está no banco MIDI certo)
 */
export function presetToMidi(index, opts = {}) {
  const channel = clamp(opts.channel ?? 1, 1, 16) - 1;
  const mode = opts.mode ?? 'auto';
  const i = clamp(Math.trunc(index), 1, TONEX_PEDAL.presets);

  if (mode === 'direct') {
    return [{ type: 'pc', channel, program: clamp(i - 1, 0, 127) }];
  }

  const PER_BANK = 126; // TONEX Pedal: 42 bancos de 3 no banco MIDI 0
  if (mode === 'none') {
    // sem CC0: o pedal já está no banco MIDI certo, PC vai de 0 a 127
    return [{ type: 'pc', channel, program: clamp(i - 1, 0, 127) }];
  }
  if (i <= PER_BANK) {
    return [{ type: 'pc', channel, program: i - 1 }];
  }
  return [
    { type: 'cc', channel, cc: 0, value: 1 },
    { type: 'pc', channel, program: i - 1 - PER_BANK },
  ];
}

/** Nº do preset a partir de PC + banco MIDI (inverso de presetToMidi). */
export function midiToPreset(program, bank = 0) {
  const p = clamp(Math.trunc(program), 0, 127);
  const b = Math.max(0, Math.trunc(bank));
  return clamp(b * 126 + p + 1, 1, TONEX_PEDAL.presets);
}

/* ------------------------------------------------------------------ */
/* Setlists                                                            */
/* ------------------------------------------------------------------ */

export const uid = (prefix = 'id') =>
  `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;

export function newSong(title = '', preset = 1, notes = '') {
  return { id: uid('song'), title, preset: clamp(preset, 1, TONEX_PEDAL.presets), notes };
}

export function newSetlist(name = 'Nova setlist', songs = []) {
  return { id: uid('set'), name, songs: songs.map((s) => ({ ...s })) };
}

export function addSong(setlist, song) {
  return { ...setlist, songs: [...setlist.songs, { ...song }] };
}

export function removeSong(setlist, songId) {
  return { ...setlist, songs: setlist.songs.filter((s) => s.id !== songId) };
}

/** Move uma música de `from` para `to` (índices 0-based). */
export function moveSong(setlist, from, to) {
  const songs = [...setlist.songs];
  if (from < 0 || from >= songs.length) return setlist;
  const target = clamp(to, 0, songs.length - 1);
  const [item] = songs.splice(from, 1);
  songs.splice(target, 0, item);
  return { ...setlist, songs };
}

export function updateSong(setlist, songId, patch) {
  return {
    ...setlist,
    songs: setlist.songs.map((s) => (s.id === songId ? { ...s, ...patch } : s)),
  };
}

/** Próxima música (ou null no fim). */
export function nextSong(setlist, currentId) {
  if (!setlist || setlist.songs.length === 0) return null;
  const i = setlist.songs.findIndex((s) => s.id === currentId);
  if (i < 0) return setlist.songs[0];
  return setlist.songs[i + 1] ?? null;
}

export function prevSong(setlist, currentId) {
  if (!setlist || setlist.songs.length === 0) return null;
  const i = setlist.songs.findIndex((s) => s.id === currentId);
  if (i < 0) return setlist.songs[setlist.songs.length - 1];
  return setlist.songs[i - 1] ?? null;
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

export function songTitle(song, presets) {
  const t = (song?.title || '').trim();
  if (t) return t;
  const custom = presets?.[song?.preset]?.name;
  if (custom) return custom;
  return presetInfo(song?.preset ?? 1).label;
}

/** Rótulo curto de um preset: nome dado pelo usuário ou '07B'. */
export function presetName(index, presets) {
  const custom = presets?.[index]?.name?.trim();
  return custom || presetInfo(index).label;
}

/** Agrupa presets em bancos para a grade da UI. */
export function presetBanks(presets) {
  const banks = [];
  for (let b = 1; b <= TONEX_PEDAL.banks; b++) {
    banks.push(
      SLOTS.map((slot) => {
        const index = presetIndex(b, slot);
        return {
          ...presetInfo(index),
          name: presetName(index, presets),
          custom: presets?.[index]?.name?.trim() ?? '',
          slot,
        };
      }),
    );
  }
  return banks;
}

/** Valida/normaliza o estado carregado do localStorage. */
export function normalizeState(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const presets = {};
  if (s.presets && typeof s.presets === 'object') {
    for (const [k, v] of Object.entries(s.presets)) {
      const n = Number(k);
      if (Number.isInteger(n) && n >= 1 && n <= TONEX_PEDAL.presets) {
        presets[n] = { name: String(v?.name ?? '').slice(0, 40) };
      }
    }
  }
  const setlists = Array.isArray(s.setlists)
    ? s.setlists
        .filter((x) => x && typeof x === 'object')
        .map((x) => ({
          id: String(x.id || uid('set')),
          name: String(x.name || 'Setlist').slice(0, 60),
          songs: Array.isArray(x.songs)
            ? x.songs
                .filter((y) => y && typeof y === 'object')
                .map((y) => ({
                  id: String(y.id || uid('song')),
                  title: String(y.title || '').slice(0, 80),
                  notes: String(y.notes || '').slice(0, 200),
                  preset: clamp(Number(y.preset) || 1, 1, TONEX_PEDAL.presets),
                }))
            : [],
        }))
    : [];

  const settings = {
    channel: clamp(Number(s.settings?.channel) || 1, 1, 16),
    pcMode: ['auto', 'direct', 'none'].includes(s.settings?.pcMode) ? s.settings.pcMode : 'auto',
    swapColors: !!s.settings?.swapColors,
  };

  return {
    version: 1,
    presets,
    setlists,
    settings,
    activeSetlistId: s.activeSetlistId && setlists.some((x) => x.id === s.activeSetlistId)
      ? s.activeSetlistId
      : setlists[0]?.id ?? null,
    currentSongId: s.currentSongId ?? null,
  };
}

export function initialState() {
  const voice = newSetlist('Domingo manhã', [
    { ...newSong('Abertura', presetIndex(1, 'A')), notes: 'Clean + reverb' },
    { ...newSong('Adoração', presetIndex(1, 'B')) },
    { ...newSong('Mensagem', presetIndex(2, 'A'), 'Crunch leve') },
  ]);
  return normalizeState({
    presets: {},
    setlists: [voice],
    settings: {},
    activeSetlistId: voice.id,
  });
}
