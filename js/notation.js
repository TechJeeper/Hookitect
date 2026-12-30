// Row shorthand: "2 sc, [5 sc, inc] x6, sc *".  `*` means "repeat to the end of the row".
// `@B` after a stitch works it in colour B.
// Token = {s, n, c?} or a repeat {g: [tokens], n}.  n === 0 means fill.

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const colorLetter = i => LETTERS[i] || '?';
const MAXN = 999;

export function parseSeq(text, lookup) {
  let i = 0;
  const fail = m => { throw new Error(m); };
  const ws = () => { while (/[\s,;]/.test(text[i] || '')) i++; };
  const sp = () => { while (/\s/.test(text[i] || '')) i++; };
  const num = () => { const m = /^\d+/.exec(text.slice(i)); if (!m) return null; i += m[0].length;
    const v = +m[0]; if (v < 1 || v > MAXN) fail(`Use a number from 1 to ${MAXN}.`); return v; };
  const times = () => { sp();
    if (text[i] === '*') { i++; sp(); const n = num(); return n ?? 0; }
    if (/^[x×]\s*\d/i.test(text.slice(i))) { i++; sp(); return num(); }
    if (/^(around|across|to end)\b/i.test(text.slice(i))) { i += /^(around|across|to end)/i.exec(text.slice(i))[0].length; return 0; }
    return null; };
  const list = depth => {
    const out = [];
    for (;;) {
      ws();
      const ch = text[i];
      if (ch === undefined) { if (depth) fail('A repeat is missing its closing bracket.'); return out; }
      if (ch === ']' || ch === ')') { if (!depth) fail('There is a closing bracket with no opening one.'); i++; return out; }
      if (ch === '[' || ch === '(') {
        if (depth) fail('Repeats can only be one level deep.');
        i++; const g = list(1); if (!g.length) fail('A repeat needs at least one stitch.');
        const n = times(); out.push({ g, n: n ?? 1 }); continue;
      }
      let n = num(); sp();
      const m = /^[a-z][a-z0-9-]*/i.exec(text.slice(i));
      if (!m) fail(`"${text.slice(i, i + 8)}" isn't a stitch.`);
      i += m[0].length;
      const s = lookup(m[0]);
      if (!s) fail(`"${m[0]}" isn't a stitch in this design.`);
      const tok = { s, n: 1 };
      const colour = () => { sp(); const c = /^@([A-Z])/i.exec(text.slice(i)); if (c) { i += 2; tok.c = LETTERS.indexOf(c[1].toUpperCase()); } };
      colour();
      if (n === null) { const t = times(); if (t !== null) n = t; else { sp(); n = num(); } }
      colour();
      tok.n = n ?? 1;
      if (depth && tok.n === 0) fail('Put the * after the bracket, not inside it.');
      out.push(tok);
    }
  };
  return list(0);
}

export function formatSeq(seq, name, tight = false) {
  const x = tight ? 'x' : ' x', sep = tight ? ',' : ', ';
  const one = t => {
    if (t.g) return `[${t.g.map(one).join(sep)}]${t.n === 0 ? (tight ? '*' : ' *') : x + t.n}`;
    const c = t.c != null ? `@${colorLetter(t.c)}` : '';
    if (t.n === 0) return `${name(t.s)}${c}${tight ? '*' : ' *'}`;
    return `${t.n > 1 ? t.n + ' ' : ''}${name(t.s)}${c}`;
  };
  return seq.map(one).join(sep);
}

export function lookupFor(stitches, terms) {
  const m = new Map();
  for (const d of stitches.values()) m.set((terms === 'UK' ? d.ukAbbr : d.abbr).toLowerCase(), d.id);
  return k => m.get(k.toLowerCase());
}
