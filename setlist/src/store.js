/**
 * pedal-studio · persistência local (localStorage)
 * Mantém o estado do app e avisa quem estiver ouvindo.
 */

import { initialState, normalizeState } from './core.js';

const KEY = 'pedal-studio/v1';

export class Store {
  constructor() {
    this.state = this.load();
    this.listeners = new Set();
  }

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return initialState();
      return normalizeState(JSON.parse(raw));
    } catch (err) {
      console.warn('[store] estado corrompido, começando limpo', err);
      return initialState();
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.state));
    } catch (err) {
      console.warn('[store] não consegui salvar', err);
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get() {
    return this.state;
  }

  set(patch, { silent = false } = {}) {
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) };
    this.save();
    if (!silent) this.emit();
    return this.state;
  }

  emit() {
    for (const fn of this.listeners) {
      try {
        fn(this.state);
      } catch (err) {
        console.error('[store] listener', err);
      }
    }
  }

  reset() {
    this.state = initialState();
    this.save();
    this.emit();
  }
}
