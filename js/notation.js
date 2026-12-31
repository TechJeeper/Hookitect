// Row shorthand: "2 sc, [5 sc, inc] x6, sc *".  `*` means "repeat to the end of the row".
// `@B` after a stitch works it in colour B.
// `{fp 2down}` after a stitch says where it goes: fl, bl, fp, bp or sp, how many rows down, `behind`, `back2`, `uses0`.
// Token = {s, n, c?, p?} or a repeat {g: [tokens], n}.  n === 0 means fill.  Repeats can hold repeats.

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const colorLetter = i => LETTERS[i] || '?';
const MAXN = 999;
export const MAX_DEPTH = 3;
// Every stitch in a row once, whatever repeats it sits in
export const leaves = seq => (seq || []).flatMap(t => (t.g ? leaves(t.g) : [t]));
export const depthOf = seq => (seq || []).reduce((a, t) => Math.max(a, t.g ? 1 + depthOf(t.g) : 0), 0);
const SPOT = /^\{((?:[\s,]|(?:fl|bl|fp|bp|sp|behind)\b|(?:back|uses) ?\d+|\d+ ?(?:rows? |rounds? |rnds? )?down)+)\}/i;
const spotText = p => ['{', [p.w, p.d && `${p.d}down`, p.z && 'behind', p.o && `back${p.o}`, p.u != null && `uses${p.u}`].filter(Boolean).join(' '), '}'].join('');
const spotOf = t => { const m = re => re.exec(t)?.[1], p = {}, d = m(/(\d+) ?(?:\w+ )?down/i), o = m(/back ?(\d+)/i), u = m(/uses ?(\d+)/i), w = m(/\b(fl|bl|fp|bp|sp)\b/i); if (d) p.d = +d; if (w) p.w = w.toLowerCase(); if (/behind/i.test(t)) p.z = 1; if (o) p.o = +o; if (u) p.u = +u; return p; };

// Turn the way published patterns are written into our shorthand, so rows can be typed or pasted as they are
export function plainRow(text) {
  const kept = []; let t = String(text).replace(new RegExp(SPOT.source.slice(1), 'gi'), m => `\u0001${String.fromCharCode(0xe000 + kept.push(m) - 1)}`).replace(/[×✕]/g, 'x').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:rnds?|rounds?|rows?|r)\s*\d+(?:\s*[-–]\s*\d+)?\s*[:.)-]\s*/i, '').replace(/[.\s]*[([{]?\s*[-–=]?\s*\b\d+\s*(?:sts?|stitches|sc|dc|hdc|tr)?\s*(?:total)?[)\]}]\s*\.?$/i, m => (/^[.\s]*[([{]/.test(m) ? '' : m)).replace(/\.$/, '');
  t = t.replace(/,?\s*\b(?:and )?(?:sl ?st|ss)\b (?:in|into|to)\b.*?\b(?:join|first \w+|top.*)$/i, '').replace(/,?\s*\b(?:join|turn)\b\.?$/i, '').replace(/^ch \d+[^,.]*[,.]\s*(?:turn[,.]?\s*)?(?=\S)/i, '').replace(/^turn[,.]?\s*/i, '');
  t = t.replace(/\binv(?:isible)?\.? dec(?:rease)?s?\b/gi, 'invdec').replace(/\b(?:(?:2 )?sc )?inc(?:rease)?s?\b/gi, 'inc').replace(/\b(?:sc )?dec(?:rease)?s?\b/gi, 'dec').replace(/\bsingle crochets?\b/gi, 'sc').replace(/\bdouble crochets?\b/gi, 'dc');
  t = t.replace(/\b(?:to|till|until)(?: the)? end(?: of (?:the )?(?:row|round))?\b/gi, 'across').replace(/^(?:make|work)\s+/i, '').replace(/\b(?:around|across)\s+(?=x\s*\d)/gi, '');
  t = t.replace(/\s*(?:\bin each (?:st|stitch) )?(?:\b(?:across|around) )?\b(?:to|until|till) (?:the )?last (?:\w+ )?(?:sts?|stitch|stitches)\b/gi, ' *');
  t = t.replace(/\b1 (?=(?:sc|hdc|dc|tr|htr) in(?:to)? )/gi, '');
  t = t.replace(/[,;.]?\s*(?:and )?join(?:ed)? with (?:a )?(?:sl[ .-]?st|slst|ss)\b.*$/i, '').replace(/\bsl[ .-]st(?:itch(?:es)?)?\b\.?/gi, 'slst')
    .replace(/\(\s*2 (dc|tr), (?:ch 2|2 ch), 2 \1\s*\) in(?:to)? (?:the )?(?:each |next )?(?:corner(?: ch[- ]?2)?|ch[- ]?2)(?:[ -]?sp(?:ace)?)?/gi, 'corner')
    .replace(/\(\s*(sc|dc), (?:ch 2|2 ch), \1\s*\) in(?:to)? (?:the )?(?:each |next )?(?:corner(?: ch[- ]?2)?|ch[- ]?2)(?:[ -]?sp(?:ace)?)?/gi, '$1-corner')
    .replace(/\b(sc|dc) (?:in )?(?:the )?(blo|flo)\b(?: of)?/gi, (m, s, l) => l[0] + 'l' + s + (/of$/i.test(m) ? ' in' : '')).replace(/\b(blo|flo) (sc|dc)\b/gi, (m, l, s) => l[0] + 'l' + s)
    .replace(/(^|,\s*)\*\s*([^*]+?)[,;.]?\s*\*\s*(?:rep(?:eat)?\.?\s*)?(?:(?:x\s*)?(\d+)(?:\s*(?:times|x))?|around|across)/gi, (m, p, g, n) => (/\brep/i.test(g) ? m : `${p}[${g}] ${n ? 'x' + n : '*'}`))
    .replace(/([\])])\s*(\d+)\s*x(?=\s*(?:,|$))/gi, '$1 x$2').replace(/([\])])(\d+)(?=\s*(?:,|$))/g, '$1 x$2').replace(/\b(sc|hdc|dc|tr|htr|ch)(\d+)\b/gi, '$1 $2');
  const st = '(sc|hdc|dc|tr|htr)', place = '(?:stitches|stitch|sts|st|hdc|dc|sc|tr|chs|ch)\\b';
  t = t.replace(new RegExp(`\\b(\\d+) ${st} in(?:to)? (?:each|every) ${place}(?: (?:around|across))?`, 'gi'), '$2-$1in1 *')
    .replace(new RegExp(`\\b(\\d+) ${st} in(?:to)? (?:the )?(?:each of (?:the )?)?next (\\d+) ${place}`, 'gi'), '$3 $2-$1in1').replace(new RegExp(`\\b(\\d+) ${st} in(?:to)? (?:the )?(?:same|next|first|corner) ${place}`, 'gi'), '$2-$1in1')
    .replace(new RegExp(`\\b(\\w[\\w-]*) in(?:to)? (?:each|every) ${place}(?: (?:around|across))?`, 'gi'), '$1 *').replace(new RegExp(`\\b(\\w[\\w-]*) in(?:to)? (?:the )?(?:each of (?:the )?)?next (\\d+) ${place}`, 'gi'), '$2 $1').replace(new RegExp(`\\b(\\w[\\w-]*) in(?:to)? (?:the )?(?:same|next|first) ${place}`, 'gi'), '$1')
    .replace(/\b(?:in(?:to)?|around) (?:the )?(?:magic )?(?:ring|circle|loop)\b/gi, '').replace(/\bin(?:to)? mr\b/gi, '');
  t = t.replace(/^([^*[\]()]+?)\s*[;,.]\s*rep(?:eat)?\.?(?: from (?:the )?(?:start|beginning))?\s*(?:(around|across)|(\d+)(?: more)? times?(?: more)?)?$/i, (m, g, a, n) => `[${g}] ${n ? `x${+n + 1}` : '*'}`).replace(/([\])])\s*[;,.]\s*(?=rep)/gi, '$1 ').replace(/([\])])\s*rep(?:eat)?\.?$/i, '$1 *');
  const rep = /^(.*?)\*\s*([^*]+?)[;,.]?\s*(?:rep(?:eat)?\.?)(?: from)? \*?\s*(?:to \*\s*)?(around|across|to (?:the )?end|(\d+)(?: more)? times?)?(.*)$/i.exec(t);
  if (rep) t = `${rep[1]}[${rep[2].replace(/[;,.]\s*$/, '')}] ${rep[4] ? 'x' + (+rep[4] + 1) : '*'}${rep[5]}`;
  return t.replace(/([\])])\s*(?:repeat\s*)?(\d+) times\b/gi, '$1 x$2').replace(/([\])])\s*(?:rep(?:eat)?\.?\s*)?(?:around|across|to (?:the )?end|till (?:the )?end)\b/gi, '$1 *').replace(/\b(?:and|then)\b/gi, ',').replace(/\u0001(.)/g, (m, c) => kept[c.charCodeAt(0) - 0xe000]);
}
// The stitch count written at the end of a published row, if there is one
export const statedCount = text => { const m = /[([{]\s*[-–=]?\s*(\d+)\s*(?:total\s*)?(?:sts?|stitches|sc|dc|hdc|tr)?\s*(?:total)?\s*[)\]}]\s*\.?\s*$/i.exec(String(text)); return m ? +m[1] : null; };
// `raw` reads saved designs, which are always in our own shorthand
export function parseSeq(text, lookup, raw = false) {
  text = raw ? String(text) : plainRow(text); let i = 0;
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
        if (depth >= MAX_DEPTH) fail('Repeats can only be three levels deep.');
        i++; const g = list(depth + 1); if (!g.length) fail('A repeat needs at least one stitch.');
        const n = times(); if (depth && n === 0) fail('Only the outside repeat can use *. Give the inside one a number, like x2.'); out.push({ g, n: n ?? 1 }); continue;
      }
      let n = num(); sp();
      const m = /^[a-z][a-z0-9-]*/i.exec(text.slice(i));
      if (!m) fail(`"${text.slice(i, i + 8)}" isn't a stitch.`);
      i += m[0].length;
      const s = lookup(m[0]);
      if (!s && /^(sc|hdc)$/i.test(m[0])) fail(`"${m[0]}" is the US name. In UK terms it is ${m[0].toLowerCase() === 'sc' ? 'dc' : 'htr'}.`);
      if (!s) fail(`"${m[0]}" isn't a stitch in this design.`);
      const tok = { s, n: 1 };
      const colour = () => { sp(); const c = /^@([A-Z])/i.exec(text.slice(i)); if (c) { i += 2; tok.c = LETTERS.indexOf(c[1].toUpperCase()); } };
      const spot = () => { sp(); const q = SPOT.exec(text.slice(i)); if (q) { i += q[0].length; tok.p = spotOf(q[1]); } else if (text[i] === '{') fail('Placement in { } uses words like fp, bl, sp, 2down, behind or back2.'); };
      spot(); colour(); spot();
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
    const c = (t.p ? spotText(t.p) : '') + (t.c != null ? `@${colorLetter(t.c)}` : '');
    if (t.n === 0) return `${name(t.s)}${c}${tight ? '*' : ' *'}`;
    return `${t.n > 1 ? t.n + ' ' : ''}${name(t.s)}${c}`;
  };
  return seq.map(one).join(sep);
}

export function lookupFor(stitches, terms) {
  const m = new Map();
  for (const d of stitches.values()) m.set((terms === 'UK' ? d.ukAbbr : d.abbr).toLowerCase(), d.id);
  // the names other patterns use for the same thing
  const base = terms === 'UK' ? { sc: 'dc', hdc: 'htr', dc: 'tr' } : { sc: 'sc', hdc: 'hdc', dc: 'dc' };
  for (const [b, x, n] of [['sc', 'dec', '2tog'], ['hdc', 'hdcdec', '2tog'], ['dc', 'dcdec', '2tog'], ['dc', 'cl', '3tog'], ['sc', 'inc', '-2in1'], ['sc', 'inc3', '-3in1'], ['hdc', 'hdcinc', '-2in1'], ['dc', 'dcinc', '-2in1'], ['dc', 'dcinc3', '-3in1'], ['dc', 'shell', '-5in1']]) if (!m.has(base[b] + n)) m.set(base[b] + n, x);
  for (const [a, x] of [['dcdec', 'dcdec'], ['hdcdec', 'hdcdec'], ['trdec', 'dcdec'], ['htrdec', 'hdcdec'], ['skip', 'sk'], ['chain', 'ch'], ['ss', 'slst'], ['slst', 'slst'], ['bobble', 'bob']]) if (!m.has(a)) m.set(a, x);
  return k => m.get(k.toLowerCase());
}
