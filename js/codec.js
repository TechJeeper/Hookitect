// Design model, validation, and share codes. Codes come from strangers, so everything is checked.
import { BUILTIN, METHODS, LOOKS, stitchMap, cleanPlace } from './stitches.js';
import { parseSeq, formatSeq, MAX_DEPTH } from './notation.js';

// how much one design can hold
export const MOST = { parts: 60, rows: 600, note: 3000 };
export const PREFIX = 'HOOK1.';
const MAX_JSON = 400_000;
const str = (v, max, d = '') => (typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max) : d);
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const obj = v => (v && typeof v === 'object' ? v : {});

export const DEFAULT_COLORS = [{ name: 'Tomato', hex: '#e23d36' }, { name: 'Cream', hex: '#fff1da' }, { name: 'Moss', hex: '#5f8f4e' }];

export function sanitize(raw) {
  const o = obj(raw);
  const custom = [], ids = new Set(), names = new Set([...BUILTIN.values()].flatMap(s => [s.abbr.toLowerCase(), s.ukAbbr.toLowerCase()]));
  for (const c0 of arr(o.custom, 40)) {
    const c = obj(c0), id = str(c.id, 8); let abbr = str(c.abbr, 12).trim();
    if (!/^~[a-z0-9]{1,6}$/.test(id) || ids.has(id) || !/^[a-z][a-z0-9-]*$/i.test(abbr)) continue;
    // a short name that is already taken gets a new one, so the stitch is never lost
    if (names.has(abbr.toLowerCase())) { let k = 2; const base = abbr.slice(0, 9); while (names.has(`${base}-${k}`.toLowerCase())) k++; abbr = `${base}-${k}`; }
    const parts = arr(c.parts, 12).map(obj).filter(p => BUILTIN.has(p.s)).map(p => ({ s: p.s, n: int(p.n, 1, 12, 1) }));
    if (!parts.length) continue;
    ids.add(id); names.add(abbr.toLowerCase());
    const x = { id, name: str(c.name, 40).trim() || abbr, abbr, parts, how: pick(c.how, Object.keys(METHODS), 'same'), look: pick(c.look, Object.keys(LOOKS), 'auto'), text: str(c.text, 400) };
    if (typeof c.h === 'number') x.h = num(c.h, 0.4, 5, 1);
    custom.push(x);
  }
  let colors = arr(o.colors, 12).map(obj).filter(c => /^#[0-9a-f]{6}$/i.test(c.hex)).map(c => ({ name: str(c.name, 24).trim() || 'Yarn', hex: c.hex.toLowerCase() }));
  if (!colors.length) colors = structuredClone(DEFAULT_COLORS);
  const known = s => typeof s === 'string' && (BUILTIN.has(s) || ids.has(s));
  const defs = stitchMap({ custom });
  const tok = (t0, inG) => {
    const t = obj(t0);
    if (Array.isArray(t.g)) { if (inG >= MAX_DEPTH) return null; const g = arr(t.g, 40).map(x => tok(x, inG + 1)).filter(Boolean); return g.length ? { g, n: int(t.n, inG ? 1 : 0, 999, 1) } : null; }
    if (!known(t.s)) return null;
    const x = { s: t.s, n: int(t.n, inG ? 1 : 0, 999, 1) };
    if (Number.isInteger(t.c) && t.c >= 0 && t.c < colors.length) x.c = t.c;
    const p = cleanPlace(t.p, defs.get(t.s)); if (p) x.p = p;
    return x;
  };
  const parts0 = arr(o.parts, MOST.parts), parts = parts0.map(p0 => {
    const p = obj(p0), self = parts0.indexOf(p0), mode = pick(p.mode, ['round', 'flat'], 'round'), st = obj(p.start);
    const type = mode === 'flat' ? 'chain' : pick(st.type, ['ring', 'tube'], 'ring');
    const v3 = (v, lim) => [0, 1, 2].map(i => Math.round(num(arr(v, 3)[i], -lim, lim, 0) * 100) / 100);
    return {
      name: str(p.name, 40).trim() || 'Part', mode,
      form: mode === 'round' ? pick(p.form, ['round', 'square', 'disc'], 'round') : 'round',
      start: { type, n: int(st.n, type === 'ring' ? 2 : type === 'chain' ? 1 : 3, 400, type === 'ring' ? 6 : 20), ...(type === 'ring' && st.ch >= 3 ? { ch: int(st.ch, 3, 40, 4) } : {}) },
      join: pick(p.join, ['spiral', 'join'], 'spiral'), stuff: num(p.stuff, 0, 1, 0), ...(mode === 'flat' && obj(p.border).n >= 1 ? { border: { n: int(p.border.n, 1, 10, 1), c: int(p.border.c, 0, colors.length - 1, 0) } } : {}), ...(p.attach === 'crochet' ? { attach: 'crochet' } : {}), ...(Number.isInteger(p.to) && p.to >= 0 && p.to < parts0.length && p.to !== self ? { to: p.to } : {}), flip: !!p.flip, pair: !!p.pair,
      pos: v3(p.pos, 200), rot: v3(p.rot, 360),
      rows: arr(p.rows, MOST.rows).map(r0 => {
        const r = obj(r0);
        if (r.loop) return { loop: int(r.loop, 1, 20, 1), x: int(r.x, 1, 200, 1) };
        const seq = arr(r.seq, 60).map(t => tok(t, 0)).filter(Boolean);
        return { seq, c: int(r.c, 0, colors.length - 1, 0), x: int(r.x, 1, 200, 1), note: str(r.note, MOST.note) };
      }),
    };
  });
  if (!parts.length) parts.push(newPart());
  const g = obj(o.gauge);
  return {
    title: str(o.title, 80).trim() || 'Untitled design', by: str(o.by, 60), about: str(o.about, 600),
    tags: arr(o.tags, 8).map(t => str(t, 20).trim()).filter(Boolean),
    terms: pick(o.terms, ['US', 'UK'], 'US'),
    gauge: { yarn: int(g.yarn, 0, 7, 4), st: num(g.st, 2, 60, 16), rows: num(g.rows, 2, 70, 18), hook: num(g.hook, 0.5, 30, 5), ...(['hdc', 'dc'].includes(g.in) ? { in: g.in } : {}) },
    colors, custom, parts, bg: /^#[0-9a-f]{6}$/i.test(o.bg) && o.bg.toLowerCase() !== '#ffc933' ? o.bg.toLowerCase() : '', // none: it follows the theme. #ffc933 was what every design got before there were themes
   
  };
}

export const newPart = (over = {}) => ({ name: 'Part', mode: 'round', form: 'round', start: { type: 'ring', n: 6 }, join: 'spiral', stuff: 0, flip: false, pair: false, pos: [0, 0, 0], rot: [0, 0, 0], rows: [], ...over });

// ---------- compact form: rows become shorthand strings ----------
const idLookup = custom => { const s = new Set(custom.map(c => c.id.slice(1))); return k => (k.startsWith('z-') && s.has(k.slice(2)) ? '~' + k.slice(2) : BUILTIN.has(k) ? k : undefined); };
const idName = id => (id[0] === '~' ? 'z-' + id.slice(1) : id);
export const packRow = r => (r.loop ? [r.loop, r.x] : [formatSeq(r.seq, idName, true), r.c, r.x, r.note].reduceRight((a, v, i) => (a.length || v !== ['', 0, 1, ''][i] || i === 0 ? [v, ...a] : a), []));
export function unpackRow(v, lookup = idLookup([])) {
  const a = typeof v === 'string' ? [v] : arr(v, 4);
  if (typeof a[0] === 'number') return { loop: a[0], x: a[1] };
  return { seq: parseSeq(str(a[0], 4000), lookup, true), c: a[1] ?? 0, x: a[2] ?? 1, note: a[3] ?? '' };
}
export function pack(d) {
  return [d.title, d.by, d.about, d.tags, d.terms === 'UK' ? 1 : 0, [d.gauge.yarn, d.gauge.st, d.gauge.rows, d.gauge.hook, ...(d.gauge.in ? [d.gauge.in] : [])],
    d.colors.map(c => [c.name, c.hex.slice(1)]), d.custom.map(c => [c.id.slice(1), c.name, c.abbr, c.parts.map(p => [p.s, p.n]), c.how, c.look, c.text, c.h ?? 0]),
    d.parts.map(p => [p.name, p.mode === 'flat' ? 1 : p.form === 'square' ? 2 : p.form === 'disc' ? 3 : 0, p.start.type === 'tube' ? 1 : p.start.ch || 0, p.start.n, p.join === 'join' ? 1 : 0, p.stuff, p.flip ? 1 : 0, p.pair ? 1 : 0, p.pos, p.rot, p.rows.map(packRow), ...(p.border || p.attach || p.to != null ? [p.border ? [p.border.n, p.border.c] : 0, p.attach ? 1 : 0, ...(p.to != null ? [p.to] : [])] : [])]), d.bg.slice(1)];
}
export function unpack(a) {
  if (!Array.isArray(a) || !Array.isArray(a[8])) throw new Error('bad shape');
  const custom = arr(a[7], 40).map(c => ({ id: '~' + c[0], name: c[1], abbr: c[2], parts: arr(c[3], 12).map(p => ({ s: p[0], n: p[1] })), how: c[4], look: c[5], text: c[6], ...(c[7] ? { h: c[7] } : {}) }));
  const look = idLookup(custom.filter(c => typeof c.id === 'string')), g = arr(a[5], 5);
  return sanitize({
    title: a[0], by: a[1], about: a[2], tags: a[3], terms: a[4] ? 'UK' : 'US', gauge: { yarn: g[0], st: g[1], rows: g[2], hook: g[3], in: g[4] },
    colors: arr(a[6], 12).map(c => ({ name: c[0], hex: '#' + c[1] })), custom,
    parts: arr(a[8], MOST.parts).map(p => ({ name: p[0], mode: p[1] === 1 ? 'flat' : 'round', form: p[1] === 2 ? 'square' : p[1] === 3 ? 'disc' : 'round', start: { type: p[2] === 1 ? 'tube' : 'ring', n: p[3], ch: p[2] }, join: p[4] ? 'join' : 'spiral', stuff: p[5], flip: !!p[6], pair: !!p[7], pos: p[8], rot: p[9], rows: arr(p[10], 200).map(r => unpackRow(r, look)), border: Array.isArray(p[11]) ? { n: p[11][0], c: p[11][1] } : null, attach: p[12] ? 'crochet' : null, to: p[13] })),
    bg: '#' + a[9],
  });
}

async function pipe(bytes, stream, limit = Infinity) {
  const rd = new Blob([bytes]).stream().pipeThrough(stream).getReader(), out = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > limit) { rd.cancel(); throw new Error('too big'); } out.push(value); }
  const all = new Uint8Array(n); let o = 0; for (const c of out) { all.set(c, o); o += c.length; } return all;
}
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export async function encode(design) {
  const json = new TextEncoder().encode(JSON.stringify(pack(design)));
  return PREFIX + b64(await pipe(json, new CompressionStream('deflate')));
}
// Accepts a bare code, a share link, or a message containing either.
export async function decode(text) {
  const m = /HOOK1\.([A-Za-z0-9_-]+)/.exec(String(text).replace(/\s+(?=[A-Za-z0-9_-]{20,})/g, m => (m.includes('\n') ? '' : m)));
  if (!m) throw new Error('That doesn’t look like a Hookitect code. Codes start with HOOK1.');
  const read = async s => unpack(JSON.parse(new TextDecoder().decode(await pipe(unb64(s), new DecompressionStream('deflate'), MAX_JSON))));
  try { return await read(m[1]); } catch { /* email may have put spaces or line breaks into it */ }
  const bits = String(text).slice(String(text).indexOf('HOOK1.') + 6).split(/\s+/).slice(0, 120); let s = bits[0];
  for (const b of bits.slice(1)) { if (!/^[A-Za-z0-9_-]+$/.test(b)) break; s += b; try { return await read(s); } catch { /* keep adding */ } }
  throw new Error('This code is incomplete or damaged. Ask for it again and copy the whole thing.');
}

// ---------- backups: every saved design in one file or code ----------
export const BACKUP = 'HOOKB1.';
const joinLines = t => String(t).replace(/(?<=[A-Za-z0-9_-]{20,})\s*\n\s*(?=[A-Za-z0-9_-]+)/g, '');
export const isBackup = t => /HOOKB1\./.test(t) || /^\s*\{[\s\S]{0,80}"app"\s*:\s*"Hookitect"/.test(t);
export const backupFile = list => JSON.stringify({ app: 'Hookitect', kind: 'backup', version: 1, saved: new Date().toISOString(), designs: list }, null, 1);
export async function backupCode(list) { return BACKUP + b64(await pipe(new TextEncoder().encode(JSON.stringify(list)), new CompressionStream('deflate'))); }
// Returns [{id, t, p}] with every design checked. Designs that can't be read are counted, not hidden.
export async function readBackup(text) {
  let raw;
  try {
    const m = /HOOKB1\.([A-Za-z0-9_-]+)/.exec(joinLines(text));
    raw = m ? JSON.parse(new TextDecoder().decode(await pipe(unb64(m[1]), new DecompressionStream('deflate'), 20_000_000))) : JSON.parse(text).designs;
  } catch { throw new Error('This backup is incomplete or damaged. Try the file, or copy the whole code again.'); }
  if (!Array.isArray(raw)) throw new Error('This file isn’t a Hookitect backup.');
  const list = []; let bad = 0;
  for (const e of raw.slice(0, 1000)) {
    try { list.push({ id: /^[a-z0-9]{6,24}$/.test(e.id) ? e.id : null, t: num(e.t, 0, Date.now(), Date.now()), p: pack(unpack(e.p)) }); } catch { bad++; }
  }
  return { list, bad: bad + Math.max(0, raw.length - 1000) };
}

// ---------- design code hidden inside a PNG text chunk ----------
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = u => { let c = 0xffffffff; for (const b of u) c = crcT[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export function pngWithText(png, entries) {
  const enc = new TextEncoder(), chunks = Object.entries(entries).map(([k, v]) => {
    // iTXt: keyword, no compression, no language, UTF-8 text
    const body = enc.encode(`iTXt${k}\0\0\0\0\0${v}`), c = new Uint8Array(body.length + 8), dv = new DataView(c.buffer);
    dv.setUint32(0, body.length - 4); c.set(body, 4); dv.setUint32(body.length + 4, crc(body)); return c;
  });
  const at = 33, out = new Uint8Array(png.length + chunks.reduce((a, c) => a + c.length, 0)); // after IHDR
  out.set(png.subarray(0, at)); let o = at; for (const c of chunks) { out.set(c, o); o += c.length; } out.set(png.subarray(at), o); return out;
}
export function codeFromPng(u) {
  if (u.length < 40 || u[0] !== 0x89 || u[1] !== 0x50) return null;
  const dv = new DataView(u.buffer, u.byteOffset, u.length);
  for (let o = 8; o + 12 <= u.length;) {
    const len = dv.getUint32(o), type = String.fromCharCode(...u.subarray(o + 4, o + 8));
    if (o + 12 + len > u.length) break;
    if (type === 'iTXt' && len < 500_000) { const t = new TextDecoder().decode(u.subarray(o + 8, o + 8 + len)); if (t.startsWith('Hookitect\0')) return t.slice(t.lastIndexOf('\0') + 1); }
    o += 12 + len;
  }
  return null;
}
