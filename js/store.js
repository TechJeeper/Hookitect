// Current design, undo history and the on-device library.
import { sanitize, pack, unpack } from './codec.js';
import { TEMPLATES, scratch, isBlank } from './templates.js';

const LIB = 'hookitect:lib', CUR = 'hookitect:cur', PREF = 'hookitect:prefs';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const store = {
  d: null, id: null, saved: false, undo: [], redo: [], failed: false,
  prefs: { mode: 'guided', tip: 0, ...read(PREF, {}) },
  setPref(k, v) { this.prefs[k] = v; write(PREF, this.prefs); },
  // A design opened from a code or link isn't saved until it changes, so keep it before something replaces it
  worthKeeping() {
    if (!this.d || this.saved || isBlank(this.d)) return false; const me = JSON.stringify(pack(this.d));
    return ![...TEMPLATES.map(t => pack(t.make())), ...Object.values(read(LIB, {})).map(e => e.p)].some(p => JSON.stringify(p) === me);
  },
  keep() { if (this.worthKeeping()) this.save(); },
  scratch() { const d = scratch(); if (this.prefs.gauge) d.gauge = { ...this.prefs.gauge }; this.open(d); write(CUR, 'scratch'); },
  open(design, id = uid(), saved = false) { this.keep(); this.d = sanitize(design); this.id = id; this.saved = saved; this.undo = []; this.redo = []; if (saved) write(CUR, id); },
  openSaved(id) { const e = read(LIB, {})[id]; if (!e) return false; try { this.open(unpack(e.p), id, true); return true; } catch { return false; } },
  boot() { if (read(CUR, null) === 'scratch') return this.scratch(); return this.openSaved(read(CUR, null)) || (this.open(TEMPLATES[0].make()), false); },
  save() { const lib = read(LIB, {}); lib[this.id] = { t: Date.now(), p: pack(this.d) }; this.failed = !(write(LIB, lib) && write(CUR, this.id)); this.saved = true; },
  list() { return Object.entries(read(LIB, {})).map(([id, e]) => ({ id, time: e.t, title: e.p?.[0] || 'Untitled design', bg: /^[0-9a-f]{6}$/i.test(e.p?.[9]) && e.p[9] !== 'ffc933' ? '#' + e.p[9] : '', pack: e.p })).sort((a, b) => b.time - a.time); },
  // Everything listed under Your designs, plus a design just opened from a code
  backup() {
    const lib = read(LIB, {}), list = Object.entries(lib).map(([id, e]) => ({ id, t: e.t, p: e.p }));
    if (this.worthKeeping()) list.push({ id: this.id, t: Date.now(), p: pack(this.d) });
    return list;
  },
  // Restoring only ever adds. A design you've changed since the backup stays, and the older one is added beside it.
  restore(list) {
    const lib = read(LIB, {}), have = new Set(Object.values(lib).map(e => JSON.stringify(e.p))); let added = 0, same = 0;
    for (const e of list) {
      const key = JSON.stringify(e.p); if (have.has(key)) { same++; continue; }
      have.add(key); lib[e.id && !Object.hasOwn(lib, e.id) && e.id !== this.id ? e.id : uid()] = { t: e.t, p: e.p }; added++;
    }
    if (added && !write(LIB, lib)) throw new Error('There isn’t enough room in this browser to restore these designs. Nothing was changed.');
    return { added, same };
  },
  remove(id) { const lib = read(LIB, {}); delete lib[id]; write(LIB, lib); if (id === this.id) this.saved = false; },
  commit(fn) {
    const before = JSON.stringify(this.d), next = structuredClone(this.d); fn(next); const clean = sanitize(next);
    if (JSON.stringify(clean) === before) return false;
    this.undo.push(before); if (this.undo.length > 150) this.undo.shift(); this.redo = []; this.d = clean; this.save(); return true;
  },
  step(from, to) { if (!this[from].length) return false; this[to].push(JSON.stringify(this.d)); this.d = JSON.parse(this[from].pop()); this.save(); return true; },
};
