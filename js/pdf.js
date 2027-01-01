// Reads the text out of a PDF, on this device. It only does what patterns need: find the words,
// where they sit on the page, and the order a person would read them in (columns included).
// No pictures, no drawing. Works in the browser and in Node.

const WS = /[\0\t\n\f\r ]/, END = /[\0\t\n\f\r ()<>[\]{}/%]/;
const MAX_PAGES = 80, MAX_OUT = 60_000_000;
class Ref { constructor(n) { this.n = n; } }
class Op { constructor(o) { this.o = o; } }
class Str { constructor(s) { this.s = s; } }

// ---------- the PDF language ----------
class Lexer {
  constructor(s, i = 0, end = s.length) { this.s = s; this.i = i; this.end = end; }
  skip() {
    const { s } = this;
    for (; this.i < this.end; this.i++) {
      if (s[this.i] === '%') { while (this.i < this.end && s[this.i] !== '\n' && s[this.i] !== '\r') this.i++; } else if (!WS.test(s[this.i])) return;
    }
  }
  // undefined at the end; Op for a bare word
  next(refs = true, depth = 0) {
    this.skip();
    const { s } = this;
    if (this.i >= this.end || depth > 60) return undefined;
    const c = s[this.i];
    if (c === '/') { let j = ++this.i; while (j < this.end && !END.test(s[j])) j++; const t = s.slice(this.i, j); this.i = j; return '/' + (t.includes('#') ? t.replace(/#([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))) : t); }
    if (c === '(') return this.string();
    if (c === '<' && s[this.i + 1] === '<') {
      this.i += 2; const d = {};
      for (;;) { this.skip(); if (this.i >= this.end) return d; if (s[this.i] === '>') { this.i += 2; return d; } const k = this.next(refs, depth + 1), v = this.next(refs, depth + 1); if (typeof k !== 'string') { if (v === undefined) return d; continue; } d[k.slice(1)] = v; }
    }
    if (c === '<') { const e = s.indexOf('>', this.i), hex = s.slice(this.i + 1, e < 0 ? this.end : e).replace(/[^0-9a-f]/gi, ''); this.i = e < 0 ? this.end : e + 1; let o = ''; for (let k = 0; k < hex.length; k += 2) o += String.fromCharCode(parseInt(hex.slice(k, k + 2).padEnd(2, '0'), 16)); return new Str(o); }
    if (c === '[') { this.i++; const a = []; for (;;) { this.skip(); if (this.i >= this.end) return a; if (s[this.i] === ']') { this.i++; return a; } const v = this.next(refs, depth + 1); if (v === undefined) return a; a.push(v); } }
    if (c === ']' || c === '>' || c === ')' || c === '{' || c === '}') { this.i++; return new Op(c); }
    let j = this.i; while (j < this.end && !END.test(s[j])) j++;
    const w = s.slice(this.i, j); this.i = j;
    if (/^[+-]?[\d.]/.test(w)) {
      const n = parseFloat(w) || 0;
      if (refs && Number.isInteger(n) && n >= 0) { const m = /^[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![\w])/.exec(s.slice(j, j + 24)); if (m) { this.i = j + m[0].length; return new Ref(n); } }
      return n;
    }
    return w === 'true' ? true : w === 'false' ? false : w === 'null' ? null : new Op(w);
  }
  string() {
    const { s } = this; let o = '', depth = 1; this.i++;
    for (; this.i < this.end; this.i++) {
      const c = s[this.i];
      if (c === '\\') {
        const n = s[++this.i], oct = /^[0-7]{1,3}/.exec(s.slice(this.i, this.i + 3));
        if (oct) { o += String.fromCharCode(parseInt(oct[0], 8) & 255); this.i += oct[0].length - 1; } else if (n === '\r') { if (s[this.i + 1] === '\n') this.i++; } else if (n !== '\n') o += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[n] ?? n ?? '';
      } else if (c === '(') { depth++; o += c; } else if (c === ')') { if (!--depth) { this.i++; break; } o += c; } else o += c;
    }
    return new Str(o);
  }
}

const latin = u => { const out = []; for (let i = 0; i < u.length; i += 16384) out.push(String.fromCharCode.apply(null, u.subarray(i, i + 16384))); return out.join(''); };
// Damaged endings are common, so keep whatever came out before the error
async function inflate(u, kind = 'deflate') {
  const ds = new DecompressionStream(kind), w = ds.writable.getWriter(), rd = ds.readable.getReader(), out = []; let n = 0;
  w.write(u).catch(() => {}); w.close().catch(() => {});
  try { for (;;) { const { done, value } = await rd.read(); if (done) break; out.push(value); n += value.length; if (n > MAX_OUT) { rd.cancel().catch(() => {}); break; } } } catch { if (!n && kind === 'deflate' && u.length > 2) return inflate(u.subarray(2), 'deflate-raw'); }
  const all = new Uint8Array(n); let o = 0; for (const c of out) { all.set(c, o); o += c.length; } return all;
}
function ascii85(s) {
  const out = []; let t = [], end = s.indexOf('~'); if (end < 0) end = s.length;
  const put = n => { let v = 0; for (let i = 0; i < 5; i++) v = v * 85 + (t[i] ?? 84); for (let i = 0; i < n; i++) out.push(Math.floor(v / 256 ** (3 - i)) & 255); t = []; };
  for (let i = 0; i < end; i++) { const c = s[i]; if (WS.test(c)) continue; if (c === 'z' && !t.length) { out.push(0, 0, 0, 0); continue; } t.push(s.charCodeAt(i) - 33); if (t.length === 5) put(4); }
  if (t.length > 1) put(t.length - 1);
  return Uint8Array.from(out);
}

class Doc {
  constructor(bytes) {
    this.u = bytes; this.s = latin(bytes); this.at = new Map(); this.got = new Map(); this.packed = new Map();
    for (const m of this.s.matchAll(/(?:^|[^\d])(\d{1,8})[ \r\n\t]+\d{1,5}[ \r\n\t]+obj\b/g)) this.at.set(+m[1], m.index + m[0].length);
  }
  get(v) {
    for (let k = 0; v instanceof Ref && k < 20; k++) {
      const n = v.n;
      if (!this.got.has(n)) { const p = this.at.get(n); this.got.set(n, p === undefined ? this.packed.get(n) ?? null : this.object(p)); }
      v = this.got.get(n);
    }
    return v;
  }
  object(p) {
    const lx = new Lexer(this.s, p), v = lx.next();
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Ref) && !(v instanceof Str)) {
      lx.skip();
      if (this.s.startsWith('stream', lx.i)) { let a = lx.i + 6; if (this.s[a] === '\r') a++; if (this.s[a] === '\n') a++; Object.defineProperty(v, 'at', { value: a }); }
    }
    return v;
  }
  async data(d) {
    if (d?.at === undefined) return new Uint8Array(0);
    let len = this.get(d.Length), e = d.at + len;
    if (typeof len !== 'number' || !/^\s*endstream/.test(this.s.slice(e, e + 14))) { e = this.s.indexOf('endstream', d.at); if (e < 0) e = this.s.length; }
    let u = this.u.subarray(d.at, e); const f = [this.get(d.Filter) ?? []].flat().map(x => this.get(x));
    for (const x of f) {
      if (x === '/FlateDecode' || x === '/Fl') u = await inflate(u);
      else if (x === '/ASCII85Decode' || x === '/A85') u = ascii85(latin(u).replace(/^\s*<~/, ''));
      else if (x === '/ASCIIHexDecode' || x === '/AHx') u = Uint8Array.from(latin(u).replace(/[^0-9a-f]/gi, '').match(/../g) || [], h => parseInt(h, 16));
      else return new Uint8Array(0);
    }
    return u;
  }
  async open() {
    let root = null, locked = false;
    const trailer = t => { if (t?.Encrypt) locked = true; if (t?.Root) root = t.Root; };
    for (const m of this.s.matchAll(/\btrailer\b/g)) trailer(new Lexer(this.s, m.index + 7).next());
    const streams = [];
    for (const [n, p] of this.at) if (/\/(?:ObjStm|XRef)\b/.test(this.s.slice(p, p + 400))) { const d = this.get(new Ref(n)); if (d?.Type === '/XRef') trailer(d); else if (d?.Type === '/ObjStm') streams.push(d); }
    if (locked) throw new Error('This PDF is locked against copying. If the pattern is yours to use, open it in your PDF reader and type or paste the rows here instead.');
    for (const d of streams) {
      const s = latin(await this.data(d)), first = this.get(d.First) || 0, head = new Lexer(s, 0, first), count = this.get(d.N) || 0;
      for (let i = 0; i < count; i++) { const n = head.next(false), o = head.next(false); if (typeof n !== 'number' || typeof o !== 'number') break; if (!this.at.has(n)) this.packed.set(n, new Lexer(s, first + o).next()); }
    }
    const pages = [], seen = new Set();
    const walk = (r, up) => {
      if (r instanceof Ref) { if (seen.has(r.n)) return; seen.add(r.n); }
      const d = this.get(r); if (!d || typeof d !== 'object' || pages.length >= MAX_PAGES) return;
      const own = { Resources: d.Resources ?? up.Resources, MediaBox: d.MediaBox ?? up.MediaBox, Rotate: d.Rotate ?? up.Rotate };
      const kids = this.get(d.Kids); if (Array.isArray(kids)) for (const k of kids) walk(k, own); else if (d.Contents || d.Type === '/Page') pages.push({ ...own, Contents: d.Contents });
    };
    walk(this.get(root)?.Pages, {});
    if (!pages.length) for (const n of [...this.at.keys(), ...this.packed.keys()]) { const d = this.get(new Ref(n)); if (d?.Type === '/Page') walk(new Ref(n), {}); }
    return pages;
  }
}

// ---------- letters ----------
const WIN = { 128: '€', 130: '‚', 131: 'ƒ', 132: '„', 133: '…', 134: '†', 135: '‡', 137: '‰', 138: 'Š', 139: '‹', 140: 'Œ', 142: 'Ž', 145: '‘', 146: '’', 147: '“', 148: '”', 149: '•', 150: '–', 151: '—', 152: '˜', 153: '™', 154: 'š', 155: '›', 156: 'œ', 158: 'ž', 159: 'Ÿ', 160: ' ', 173: '-' };
const MAC = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';
const GLYPH = { space: ' ', nbspace: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", parenleft: '(', parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', minus: '−', period: '.', slash: '/', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~', quoteleft: '‘', quoteright: '’', quotedblleft: '“', quotedblright: '”', bullet: '•', endash: '–', emdash: '—', ellipsis: '…', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', f_f: 'ff', f_i: 'fi', f_f_i: 'ffi', onehalf: '½', onequarter: '¼', threequarters: '¾', onethird: '⅓', twothirds: '⅔', fraction: '⁄', degree: '°', multiply: '×', copyright: '©', registered: '®', trademark: '™', eacute: 'é', egrave: 'è', aring: 'å', ae: 'æ', oslash: 'ø', Aring: 'Å', AE: 'Æ', Oslash: 'Ø', adieresis: 'ä', odieresis: 'ö', udieresis: 'ü', ccedilla: 'ç' };
const glyph = n => GLYPH[n] ?? (/^[A-Za-z]$/.test(n) ? n : /^uni[0-9A-F]{4}/.test(n) ? String.fromCharCode(parseInt(n.slice(3, 7), 16)) : /^u[0-9A-F]{4,5}$/.test(n) ? String.fromCodePoint(Math.min(0x10ffff, parseInt(n.slice(1), 16))) : /^[^.]+\./.test(n) ? glyph(n.slice(0, n.indexOf('.'))) : undefined);
const code = s => { let v = 0; for (let i = 0; i < s.length; i++) v = v * 256 + s.charCodeAt(i); return v; };
const utf16 = s => { let o = ''; for (let i = 0; i + 1 < s.length; i += 2) o += String.fromCharCode(s.charCodeAt(i) * 256 + s.charCodeAt(i + 1)); return s.length === 1 ? s : o; };
function readCMap(s) {
  const map = new Map(), lx = new Lexer(s); let st = [], bytes = 0, budget = 70000;
  for (;;) {
    const v = lx.next(false); if (v === undefined) break;
    if (!(v instanceof Op)) { st.push(v); continue; }
    if (v.o === 'endcodespacerange') bytes = Math.max(bytes, ...st.filter(x => x instanceof Str).map(x => x.s.length));
    if (v.o === 'endbfchar') for (let i = 0; i + 1 < st.length; i += 2) if (st[i] instanceof Str && st[i + 1] instanceof Str) map.set(code(st[i].s), utf16(st[i + 1].s));
    if (v.o === 'endbfrange') for (let i = 0; i + 2 < st.length; i += 3) {
      if (!(st[i] instanceof Str) || !(st[i + 1] instanceof Str)) break;
      const a = code(st[i].s), b = code(st[i + 1].s), t = st[i + 2];
      if (Array.isArray(t)) t.forEach((x, k) => { if (x instanceof Str) map.set(a + k, utf16(x.s)); });
      else if (t instanceof Str) { const u = utf16(t.s), h = u.slice(0, -1), l = u.charCodeAt(u.length - 1); for (let k = a; k <= b && budget-- > 0; k++) map.set(k, h + String.fromCharCode(l + k - a)); }
    }
    st = [];
  }
  return { map, bytes };
}
async function readFont(doc, ref) {
  const f = doc.get(ref) || {}, wide = f.Subtype === '/Type0', tu = doc.get(f.ToUnicode), uni = tu?.at !== undefined ? readCMap(latin(await doc.data(tu))) : null, widths = new Map();
  if (wide) {
    const d = doc.get((doc.get(f.DescendantFonts) || [])[0]) || {}, W = doc.get(d.W) || [], dw = doc.get(d.DW) ?? 1000;
    for (let i = 0; i < W.length;) { const a = doc.get(W[i]), b = doc.get(W[i + 1]); if (Array.isArray(b)) { b.forEach((w, k) => widths.set(a + k, doc.get(w))); i += 2; } else { const w = doc.get(W[i + 2]); for (let k = a; k <= b && k - a < 9000; k++) widths.set(k, w); i += 3; } }
    return { size: 2, text: c => uni?.map.get(c) ?? '', width: c => (widths.get(c) ?? dw) / 1000, space: c => uni?.map.get(c) === ' ' };
  }
  const enc = doc.get(f.Encoding), base = typeof enc === 'string' ? enc : doc.get(enc?.BaseEncoding), diff = new Map(), first = doc.get(f.FirstChar) || 0, k = f.Subtype === '/Type3' ? Math.abs((doc.get(f.FontMatrix) || [0.001])[0]) : 0.001;
  let at = 0; for (const x of doc.get(enc?.Differences) || []) { const v = doc.get(x); if (typeof v === 'number') at = v; else if (typeof v === 'string') diff.set(at++, glyph(v.slice(1))); }
  (doc.get(f.Widths) || []).forEach((w, i) => widths.set(first + i, doc.get(w)));
  const plain = c => (c < 32 ? '' : c < 127 ? String.fromCharCode(c) : base === '/MacRomanEncoding' ? MAC[c - 128] ?? '' : WIN[c] ?? (c > 160 ? String.fromCharCode(c) : ''));
  return { size: 1, text: c => uni?.map.get(c) ?? diff.get(c) ?? plain(c), width: c => (widths.get(c) || (widths.size ? 0 : 500)) * k, space: c => c === 32 };
}

// ---------- where the words sit ----------
const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
async function pageRuns(doc, page, fonts) {
  const runs = [], turn = ((doc.get(page.Rotate) || 0) % 360 + 360) % 360, view = { 90: [0, -1, 1, 0, 0, 0], 180: [-1, 0, 0, -1, 0, 0], 270: [0, 1, -1, 0, 0, 0] }[turn] || [1, 0, 0, 1, 0, 0];
  const draw = async (s, res, ctm, depth) => {
    const fdict = doc.get(res?.Font) || {}, xobj = doc.get(res?.XObject) || {}, lx = new Lexer(s), saved = [];
    let st = [], tm = [1, 0, 0, 1, 0, 0], tl = tm, g = { ctm, f: null, size: 1, tc: 0, tw: 0, th: 1, lead: 0, rise: 0 };
    const move = (x, y) => { tl = mul([1, 0, 0, 1, x, y], tl); tm = tl; };
    const show = str => {
      const f = g.f; if (!f || !(str instanceof Str)) return;
      let text = '', w = 0; const m0 = mul(tm, g.ctm);
      for (let i = 0; i + f.size <= str.s.length; i += f.size) { const c = f.size === 2 ? str.s.charCodeAt(i) * 256 + str.s.charCodeAt(i + 1) : str.s.charCodeAt(i); text += f.text(c); w += (f.width(c) * g.size + g.tc + (f.size === 1 && c === 32 ? g.tw : 0)) * g.th; }
      tm = mul([1, 0, 0, 1, w, 0], tm);
      const m1 = mul(tm, g.ctm), sz = Math.hypot(m0[2], m0[3]) * Math.abs(g.size);
      if (text && Math.abs(m0[1]) <= Math.abs(m0[0]) * 0.2 && m0[0] > 0 && sz > 1.5) runs.push({ t: text, x: m0[4], y: m0[5] + g.rise * m0[3], e: m1[4], s: sz });
    };
    for (let n = 0; n < 2_000_000; n++) {
      const v = lx.next(false); if (v === undefined) break;
      if (!(v instanceof Op)) { st.push(v); if (st.length > 400) st.shift(); continue; }
      const a = st; st = [];
      switch (v.o) {
        case 'q': saved.push({ ...g }); break;
        case 'Q': if (saved.length) g = saved.pop(); break;
        case 'cm': if (a.length >= 6) g.ctm = mul(a, g.ctm); break;
        case 'BT': tm = tl = [1, 0, 0, 1, 0, 0]; break;
        case 'Tf': { const r = fdict[String(a[0]).slice(1)], key = r instanceof Ref ? r.n : r; if (r && !fonts.has(key)) fonts.set(key, await readFont(doc, r)); g.f = r ? fonts.get(key) : null; g.size = a[1] || 1; break; }
        case 'Td': move(a[0] || 0, a[1] || 0); break;
        case 'TD': g.lead = -(a[1] || 0); move(a[0] || 0, a[1] || 0); break;
        case 'Tm': if (a.length >= 6) tm = tl = a.slice(-6); break;
        case 'T*': move(0, -g.lead); break;
        case 'TL': g.lead = a[0] || 0; break;
        case 'Tc': g.tc = a[0] || 0; break;
        case 'Tw': g.tw = a[0] || 0; break;
        case 'Tz': g.th = (a[0] || 100) / 100; break;
        case 'Ts': g.rise = a[0] || 0; break;
        case 'Tj': show(a[0]); break;
        case "'": move(0, -g.lead); show(a[0]); break;
        case '"': g.tw = a[0] || 0; g.tc = a[1] || 0; move(0, -g.lead); show(a[2]); break;
        case 'TJ': for (const x of Array.isArray(a[0]) ? a[0] : []) if (typeof x === 'number') tm = mul([1, 0, 0, 1, (-x / 1000) * g.size * g.th, 0], tm); else show(x); break;
        case 'Do': { const o = doc.get(xobj[String(a[0]).slice(1)]); if (o?.Subtype === '/Form' && depth < 6) await draw(latin(await doc.data(o)), doc.get(o.Resources) || res, mul(doc.get(o.Matrix) || [1, 0, 0, 1, 0, 0], g.ctm), depth + 1); break; }
        case 'ID': { const e = /[\s]EI(?=[\s])/g; e.lastIndex = lx.i; const m = e.exec(s); lx.i = m ? m.index + 3 : s.length; break; }
        default:
      }
    }
  };
  const parts = []; for (const c of [doc.get(page.Contents) ?? []].flat()) parts.push(latin(await doc.data(doc.get(c))));
  await draw(parts.join('\n'), doc.get(page.Resources), view, 0);
  return runs;
}

// ---------- reading order ----------
// Runs that follow each other on one line become a piece of text. Following the order they were
// drawn in keeps text printed twice in one spot from getting mixed together.
function pieces(runs) {
  const out = []; let p = null;
  for (const r of runs) {
    const em = r.s, gap = p ? r.x - p.e : 0;
    if (p && Math.abs(r.y - p.y) < 0.45 * Math.max(em, p.s) && gap > -0.35 * em && gap < 1.1 * em && r.x >= p.x) {
      p.t += (gap > 0.17 * em && !/\s$/.test(p.t) && !/^\s/.test(r.t) ? ' ' : '') + r.t; p.e = Math.max(p.e, r.e); if (r.s > p.s) { p.s = r.s; p.y = r.y; }
    } else { if (p) out.push(p); p = { ...r }; }
  }
  if (p) out.push(p);
  const seen = new Set();
  return out.filter(q => { const lead = q.t.length - q.t.trimStart().length; q.x += lead * q.s * 0.25; q.t = q.t.replace(/\s+/g, ' ').trim(); q.n = q.t.length; const k = `${q.t}|${Math.round(q.x / 3)}|${Math.round(q.y / 3)}`; if (!q.n || seen.has(k)) return false; seen.add(k); return true; });
}
const chars = l => l.reduce((a, p) => a + p.n, 0);
function lines(ps) {
  const rows = [];
  for (const p of [...ps].sort((a, b) => b.y - a.y || a.x - b.x)) { const r = rows.at(-1); if (r && Math.abs(r.y - p.y) < 0.42 * Math.max(p.s, r.s) && !r.p.some(q => Math.min(q.e, p.e) - Math.max(q.x, p.x) > 0.6 * Math.min(p.s, q.s))) { r.p.push(p); } else rows.push({ y: p.y, s: p.s, p: [p] }); }
  return rows.map(r => ({ y: r.y, s: r.s, t: r.p.sort((a, b) => a.x - b.x).reduce((t, p, i, a) => t + (i ? (p.x - a[i - 1].e > 1.5 * p.s ? '\t' : ' ') : '') + p.t, '') }));
}
// Two columns: a clear strip with a real amount of text on both sides. Short pieces on the right,
// such as "(18)" stitch counts, belong to the line they sit on.
function columns(ps, depth = 0) {
  // a page number on its own at the foot or head of the page sits right in the gap between two columns
  if (!depth && ps.length > 12) { const q = [...ps].sort((a, b) => a.y - b.y); for (const [p, next] of [[q[0], q[1]], [q.at(-1), q.at(-2)]]) if (/^\W{0,2}\d{1,3}\W{0,2}$/.test(p.t) && Math.abs(next.y - p.y) > 1.2 * p.s) ps = ps.filter(x => x !== p); }
  const total = chars(ps);
  if (depth < 4 && total > 160) {
    let best = null;
    for (const x of new Set(ps.map(p => Math.round(p.x)))) {
      const L = [], R = [], C = []; for (const p of ps) (p.e <= x + 1 ? L : p.x >= x - 2 ? R : C).push(p);
      if (L.length < 4 || R.length < 4) continue;
      const l = chars(L), r = chars(R), c = chars(C);
      const flush = R.filter(p => p.x < x + 6).length / R.length, gut = x - Math.max(...L.map(p => p.e));
      if (l < 60 || r < 60 || Math.min(l, r) < total * (flush > 0.7 && gut > 5 ? 0.03 : 0.12) || c > total * 0.3 || gut < (flush > 0.6 ? 0 : 3)) continue;
      const per = side => { const t = lines(side); return t.reduce((a, q) => a + q.t.length, 0) / t.length; }; if (per(R) < 11 || per(L) < 9) continue;
      const top = Math.min(Math.max(...L.map(p => p.y)), Math.max(...R.map(p => p.y))), low = Math.max(Math.min(...L.map(p => p.y)), Math.min(...R.map(p => p.y))); if (top - low < 30) continue;
      // "(18)" counts at the edge belong to the column on their left, and "12.)" labels to the one on their right
      const near = R.filter(p => p.x < x + 16), ends = L.filter(p => p.e > x - 45 && p.x > x - 60); if (near.length > 3 && near.filter(p => /^[([]\s*=?\s*\d+[^()[\]]{0,8}[)\]]$/.test(p.t)).length > near.length * 0.6) continue; if (ends.length > 3 && ends.filter(p => /^\d{1,3}\s*[.:)]*\s*(?:-\s*\d{1,3}\s*[.:)]*)?$/.test(p.t)).length > ends.length * 0.6) continue;
      // text starting together at the gutter is what a column looks like
      const score = Math.min(l, r) / total - c / total + flush * 0.4 + Math.min(gut, 30) / 100;
      if (!best || score > best.score) best = { score, L, R, C };
    }
    if (best) {
      const cuts = lines(best.C).map(c => c.y).sort((a, b) => b - a), out = []; let hi = Infinity;
      for (const y of [...cuts, -Infinity]) {
        for (const side of [best.L, best.R]) { const b = side.filter(p => p.y < hi - 0.01 && p.y > y); if (b.length) out.push(...columns(b, depth + 1), null); }
        if (y > -Infinity) out.push(...lines([...best.C, ...best.L, ...best.R].filter(p => p.y === y || (best.C.includes(p) && Math.abs(p.y - y) < 0.5))));
        hi = y;
      }
      return out;
    }
  }
  return lines(ps);
}
function flow(rows) {
  let out = '', prev = null;
  for (const r of rows) { if (!r) { prev = null; out += '\n'; continue; } if (prev && (prev.y - r.y > 1.75 * Math.max(r.s, 6) || r.s > prev.s * 1.25)) out += '\n'; out += r.t + '\n'; prev = r; }
  return out;
}

// The largest words near the start are nearly always the name of the pattern
function biggest(ps) {
  const ok = ps.filter(p => /[a-z]{3}/i.test(p.t) && p.n < 60 && !/www\.|\.com|crochet pattern|free pattern|^crochet$|^pattern$|abbreviations|materials|instructions|skill level|^(?:super )?(?:bulky|medium|light|fine)$/i.test(p.t)), top = Math.max(0, ...ok.map(p => p.s));
  const all = ps.map(p => p.s).sort((a, b) => a - b), usual = all[all.length >> 1] || 0; if (top < usual * 1.2) return '';
  return lines(ok.filter(p => p.s > top * 0.88)).slice(0, 3).map(l => l.t).join(' ').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 80);
}

// Gives { text, title }. Pages are separated by a form feed
export async function pdfText(bytes) {
  if (latin(bytes.subarray(0, 1024)).indexOf('%PDF') < 0) throw new Error('This isn’t a PDF file.');
  const doc = new Doc(bytes), pages = await doc.open(), fonts = new Map(), out = []; let title = '';
  for (const p of pages) { try { const ps = pieces(await pageRuns(doc, p, fonts)); if (!title && out.length < 2) title = biggest(ps); out.push(flow(columns(ps))); } catch { out.push(''); } }
  const text = out.join('\f').normalize('NFKC').replace(/[\u0000-\u0008\u000b\u000e-\u001f\ue000-\uf8ff]/g, '');
  if (text.replace(/\s/g, '').length < 80) throw new Error('This PDF is made of pictures, so there’s no text to read. Type or paste the rows instead.');
  return { text, title };
}
