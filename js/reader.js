// Reads a written crochet pattern and turns it into parts and rows.
// Patterns are written by people, so nothing is trusted: every row is worked out, counted, and compared
// with the stitch count the pattern gives. Each one ends up as
//   ok     it adds up
//   check  read, but it doesn't add up or part of the wording wasn't understood
//   guess  not understood, so a plain row with the right stitch count stands in for it
// No DOM here, so it can be tested in Node.
import { BUILTIN, STITCHES, YARNS, stitchMap, useOf1, MAX_DOWN } from './stitches.js';
import { depthOf, MAX_DEPTH } from './notation.js';
import { MOST, sanitize, newPart } from './codec.js';
import { compilePart, layoutPart, shapeRow, tally } from './engine.js';
import { readSides } from './sides.js';
import { relay } from './layout.js';

// ---------- tidy text ----------
const FRACTION = { '½': '.5', '¼': '.25', '¾': '.75', '⅓': '.33', '⅔': '.67', '⅛': '.125' };
const tidy = s => String(s).replace(/(\d?)\s?([½¼¾⅓⅔⅛])/g, (m, d, f) => (d || '0') + FRACTION[f]).replace(/(\d)1⁄2/g, '$1.5').replace(/(\d)1⁄4/g, '$1.25').replace(/(\d)3⁄4/g, '$1.75').normalize('NFKC')
  .replace(/[‐‑‒–—―−]/g, '-').replace(/[“”„‟″«»]/g, '"').replace(/[‘’‚′`´]/g, "'").replace(/[×✕]/g, 'x').replace(/[•●▪◦·]/g, '•').replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').replace(/^\s*\u0327\s*/gm, '').replace(/^\s*❤.*$/gm, '').replace(/\brst\b/g, 'first').replace(/\btwenty-(one|two|three|four|five|six|seven|eight|nine)\b/gi, (m, d) => 20 + ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].indexOf(d.toLowerCase()) + 1).replace(/[\u00a0\t ]+/g, ' ').replace(/\r\n?/g, '\n');
const STITCHY = /\b(?:\d*(?:fp|bp)?(?:sc|hdc|dc|tr|htr|dtr|ch|inc|dec|incr|decr)\d*(?:tog|inc|dec|bl)?s?|sts?|stitch(?:es)?|crochet|chains?|chs|mr|mg|magic ring|sl ?st|ss|bobble|popcorn|shell|puff|cluster|picot|cast on)\b/i;
const LABEL_WORD = '(?:rounds?|rnds?|rows?|rds?)';
const DIR = '(?:\\s*[([]\\s*(?:rs|ws|right side|wrong side)[^)\\]]{0,20}[)\\]]|\\s*-\\s*(?:this will be the )?(?:right|wrong) side)?';

// Every way the start of a row is written. Returns [from, to, rest, kind]
const LABELS = [
  [new RegExp(`^\\W{0,3}(?:${LABEL_WORD}|r)\\s*(\\d{1,3})(?:\\s*(?:-|to|and|&|\\+|,)\\s*(?:${LABEL_WORD}|r)?\\s*(\\d{1,3}))?(?:\\s*\\(\\d+(?:\\s*-\\s*\\d+)?\\))?(\\s*(?:and|&) (?:all|every)[^:]{0,40})?${DIR}\\s*(?:[:.)]+-?|-(?=\\s)|,(?=\\s)|(?=\\s+(?:[A-Z(*\\["]|\\d+\\s*(?:sc|dc|hdc|tr|htr|ch)\\b)))\\s*`, 'i'), 'word'],
  [new RegExp(`^\\W{0,3}(\\d{1,3})(?:st|nd|rd|th)(?:\\s*(?:-|to|and|&)\\s*(\\d{1,3})(?:st|nd|rd|th))?(\\s*and (?:alt|every|all)[^:]{0,24}?)?\\s*(?:(?:set-?\\s?up|foundation|base)\\s+)?${LABEL_WORD}${DIR}\\s*(?:[:.)]+|-(?=\\s))\\s*`, 'i'), 'word'],
  [new RegExp(`^\\W{0,3}(\\d{1,3})\\s*\\.?\\s*(?:-\\s*(\\d{1,3})\\s*\\.?\\s*)?()${LABEL_WORD}\\s*(?:[:)]|-)\\s*`, 'i'), 'word'],
  [/^(\d{1,3})\s*\.?\s*\)?\s*(?:-\s*(\d{1,3})\s*)?()[.):][.):]*\s*(?=\S)/, 'num'],
  [new RegExp(`^\\W{0,3}(?:next|joining|last|following|final|foundation|set-?up)(?:\\s+(\\d{1,2}))?()()\\s+${LABEL_WORD}${DIR}\\s*[:.]\\s*`, 'i'), 'next'],
];
function labelOf(line) {
  for (const [re, kind] of LABELS) {
    const m = re.exec(line); if (!m) continue;
    if (kind === 'next') return { next: +m[1] || 1, rest: line.slice(m[0].length), text: m[0].trim() };
    const a = +m[1], b = m[2] ? +m[2] : a;
    if (a > 400 || b < a || b - a > 250) continue;
    return { a, b, setup: /\b(?:set-?\s?up|foundation|base)\s/i.test(m[0]), alt: m[3] ? (/wrong/i.test(m[3]) ? 2 : 2) : 0, num: kind === 'num', flat: /row/i.test(m[0]) ? true : /r(?:ou)?nd/i.test(m[0]) ? false : null, rest: line.slice(m[0].length), text: m[0].trim().replace(/[:.\s)-]+$/, '').replace(/([([])([^)\]]*)$/, (q, o, x) => `${o}${x}${o === '(' ? ')' : ']'}`) };
  }
  return null;
}

const BARE = new RegExp(`^${LABEL_WORD}\\s*\\d{1,3}(?:\\s*(?:-|to|and|&)\\s*\\d{1,3})?\\s*:?$`, 'i'); // "Round 4" on its own is a heading, even at the top of a page
// Headers and footers that repeat on every page would otherwise cut rows in half
function toLines(text) {
  const pages = tidy(text).split('\f').map(p => p.split('\n').map(l => l.trim())), seen = new Map(), key = l => l.toLowerCase().replace(/\d+/g, '#');
  for (const p of pages) { const q = p.filter(Boolean); for (const k of new Set([...q.slice(0, 3), ...q.slice(-3)].map(key))) seen.set(k, (seen.get(k) || 0) + 1); }
  const junk = l => /copyright|©|all rights reserved|^page \d+|\b\d+ of \d+\b|www\.|https?:|\.com\b|last updated|personal use only|accessibility support/i.test(l);
  const out = [];
  for (const p of pages) {
    const at = p.map((l, i) => (l ? i : -1)).filter(i => i >= 0), edge = new Set([...at.slice(0, 3), ...at.slice(-3)]);
    p.forEach((l, i) => {
      if (!l) return out.push('');
      if (/^\W*\d{1,3}\W*$/.test(l) && edge.has(i)) return;
      const lab = labelOf(l), row = lab && STITCHY.test(lab.rest);
      if (!row && junk(l) && (l.length < 170 || seen.get(key(l)) > 1)) return;
      if (!row && !BARE.test(l) && !/^\W*\d* ?(?:sc|hdc|dc|htr|tr)\b *,.*\b\d* ?(?:sc|hdc|dc|htr|tr)\b.*\(\d+/i.test(l) && pages.length > 1 && edge.has(i) && seen.get(key(l)) > 1 && l.length < 110 && !/^(?:fasten|sew|weave|cut|stuff)/i.test(l)) return;
      // rows that run on in one line: "(6) 2. Work 2 sc in each st. (12) 3. Work ..."
      if (/^\d{1,2}[.,)]? /.test(l) && /\b(?:ch|chain|next|last|first|sk|skip|miss)$/i.test(p[i - 1] || '') && out.length) { out[out.length - 1] += ` ${l}`; return; } // "Ch" at the end of one line, "1. Miss next sc" on the next
      let s = l.replace(new RegExp(`([.):;\\]]|\\bturn|\\bagain)\\s+(?=(?:\\d{1,3}(?:st|nd|rd|th)(?:\\s*(?:to|and|-)\\s*\\d+(?:st|nd|rd|th))?|next(?: \\d+)?) ${LABEL_WORD}${DIR}\\s*:|(?:${LABEL_WORD}|R)\\s?\\d{1,3}(?:\\s*-\\s*(?:${LABEL_WORD}|R)?\\s?\\d{1,3})?${DIR}\\s*:)`, 'gi'), '$1\n');
      s = s.replace(/((?:\(\d+(?: sts?)?\)|[.):])\s?)\s+(?=\d{1,3}(?:\.\)?|\))\s*(?:-\s*\d{1,3}\.?\)?\s*)?(?:"|\*|\(|(?:start|begin|make|work|crochet|change|sc|dc|ch|mr|mg|with|repeat|\d+ ?(?:sc|dc|ch|hdc))\b))/gi, '$1\n');
      out.push(...s.split('\n').map(x => x.trim()));
    });
  }
  // "Row 1" as a heading, with its stitches on the next line
  const alone = new RegExp(`^${LABEL_WORD}\\s*\\d{1,3}(?:\\s*(?:-|to|and|&)\\s*\\d{1,3})?(?:\\s*-[^.:]{3,50})?\\s*[:.-]?$`, 'i');
  out.forEach((l, i) => { if (!alone.test(l) || /\d+\s+\d+\s*$/.test(l)) return; let j = i + 1; while (j < i + 3 && out[j] === '') j++; if (!out[j] || (labelOf(out[j]) && !labelOf(out[j]).num) || alone.test(out[j]) || !STITCHY.test(out[j])) return; out[i] = `${/^[^-]*\d(?:\s*(?:-|to|and|&)\s*\d+)?/.exec(l)[0].trim()}: ${out[j]}`; out[j] = ''; let n = j + 1; while (out[n] && !alone.test(out[n]) && !labelOf(out[n]) && STITCHY.test(out[n])) { out[i] += ` ${out[n]}`; out[n++] = ''; } });
  return out;
}

// ---------- sizes ----------
const TUPLE = /(?:(\d+(?:\.\d+)?)\s*)?\(\s*(\d+(?:\.\d+)?(?:\s*[-,/]\s*\d+(?:\.\d+)?)*)\s*\)/g;
const list = s => s.split(/\s*[-,/]\s*/).map(Number);
// "Sizes: Small (Medium, Large)"
const listed = all => { const m = /\bsizes?\b\s*:?\s*([^\n(:]{1,18}?)\s*\(([^)\n]{1,90})\)/i.exec(all); return m && !/\bmm\b|\bcm\b|U\.?S|\"|hook/i.test(m[0]) ? [m[1], ...m[2].split(/\s*[,/]\s*|(?<=\d)-(?=\d)|\)\s*\(/)].map(x => x.trim()).filter(Boolean) : []; };
function countSizes(all) {
  if (!/written (?:for|thus|with)|(?:smallest|smaller|larger|largest|other) sizes?|\bsizes?\b[^.\n]{0,90}\(|parenthes[ei]s/i.test(all)) return 1;
  const n = {}; for (const m of all.matchAll(/(\d+(?:\.\d+)?)\s*\(\s*(\d+(?:\.\d+)?(?:\s*[-,/]\s*\d+(?:\.\d+)?)*)\s*\)\s*(?=(sc|dc|hdc|tr|htr|sts?|stitch|ch|times|rows|rnds|more)?)/gi)) { if (!m[3] && !/\b(?:ch|chain|next|first|last)\s*$/i.test(all.slice(Math.max(0, m.index - 8), m.index))) continue; const k = 1 + list(m[2]).length; n[k] = (n[k] || 0) + 1; }
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0]; return best && best[1] >= (listed(all).length === +best[0] ? 2 : 3) && +best[0] <= 12 ? +best[0] : 1;
}
function pickSize(t, k, size, block) {
  if (k < 2) return t;
  return t.replace(TUPLE, (m, lead, rest) => {
    const v = [...(lead === undefined ? [] : [+lead]), ...list(rest)];
    if (v.length === k) return String(v[size]) + ' ';
    if (block && v.length === block.length && block.includes(size)) return String(v[block.indexOf(size)]) + ' ';
    if (lead === undefined) return v.length === k - 1 && size > 0 && k > 2 ? String(v[size - 1]) + ' ' : m;
    return v.length > 1 ? String(v[Math.min(size, v.length - 1)]) + ' ' : m;
  });
}
const ONLY = /^\W*(?:for )?(all|both|sizes?)\b\s*([^:.]*?)(?:\s*only)?\s*:\s*/i;
function sizeNames(lines, k) {
  if (k < 2) return [];
  const names = new Set(), all = lines.join(' ');
  for (const l of lines) { const m = ONLY.exec(l); if (m && /^size/i.test(m[1]) && /only/i.test(m[0])) for (const n of m[2].split(/\s*(?:,|\band\b|&)\s*/)) { const x = n.replace(/^sizes?\s*/i, '').trim(); if (x && x.length < 20) names.add(x.replace(/\s*mos?\.?$/i, '')); } }
  const from = all.search(/\bSIZES?\b/), at = n => { const i = all.indexOf(n, Math.max(0, from)); return i < 0 ? 1e9 : i; };
  return names.size === k ? [...names].sort((a, b) => at(a) - at(b)) : listed(lines.join('\n')).length === k ? listed(lines.join('\n')).map(x => x.slice(0, 24)) : [];
}

// ---------- one row ----------
const NUMBER = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, once: 1, twice: 2, thrice: 3 };
const UNIT = '(?:sts?|stitch(?:es)?|scs?|hdcs?|dcs?|trs?|htrs?|clusters?|shells?)';
function takeCount(t) {
  { const m = /\b(?:for )?a total (?:of )?(\d+) (?:sc|hdc|dc|tr|sts?|stitches)\b/i.exec(t); if (m && m.index > 20) { const cut = t.slice(0, m.index).search(/\s[-–]+\s*\d+ [a-z-]+s?\b[^.;]*$/i); if (cut > 10) return { n: +m[1], before: t.slice(0, cut), after: '' }; } }
  // "(4 x 2 puff groups, 16 dc, 4 ch 2 sp)"
  t = t.replace(/[([][^()[\]]*\d+ ?x ?\d+ [^()[\]]*[)\]]\.?\s*$/, m => m.replace(/(\d+) ?x ?(\d+) ([a-z-]+)(?: (?:st|sts|stitch|stitches))?(?: groups?| sets?)?/gi, (q, x, y, w) => `${x * y} ${w}`)).replace(/([([][^()[\]]*\d+ ch) (\d) ?(?=sps?\b|spaces?\b)/i, '$1-$2 ');
  for (const m of t.matchAll(new RegExp(`[([]\\s*(?:total\\s*:?|=)?\\s*(\\d+)\\s*(?:total\\s*)?(${UNIT}(?:\\s*(?:total|in total|in all|rem\\w*|around|left))?)?\\s*\\.?\\s*[)\\]]`, 'gi'))) {
    const after = t.slice(m.index + m[0].length); if (/^\s*(?:x\s*\d|\d*\s*times|twice|in\b|around|across)/i.test(after) || (m[2] && /^\s*,?\s*(?:repeat|rep)/i.test(after))) continue;
    if (!/[a-z]/i.test(t.slice(0, m.index))) continue;
    return { n: +m[1], before: t.slice(0, m.index), after };
  }
  const rds = /\(\s*\d+ (?:rounds|rows|rnds)\s*,\s*(\d+)[^)]*\)/i.exec(t); if (rds) return { n: +rds[1], before: t.slice(0, rds.index), after: t.slice(rds.index + rds[0].length) };
  const tot = /\{([^{}]*\btotal[^{}]*)\}?/i.exec(t); if (tot) { const n = /\/ ?(\d+) sts?/.exec(tot[1]); return { n: n && !/side/i.test(tot[1]) ? +n[1] : null, before: t.slice(0, tot.index), after: t.slice(tot.index + tot[0].length) }; }
  for (const all of [...t.matchAll(/[([]([^()[\]]*)[)\]](?!\s*(?:x|\d|twice|in(?:to)?\b|all\b|over\b|around|\*|rep|,))/g)].reverse()) if (/[a-z]/i.test(t.slice(0, all.index))) {
    const whole = /\b(\d+) (?:sts?|stitches) (?:in total|total|altogether)/i.exec(all[1]), bits = all[1].split(/\s*(?:,|;|\+|&|\band\b)\s*/).filter(Boolean).map(b => /^(\d+) ?((?:standing |bobble |puff |popcorn )?[a-z][\w-]*)(?: (?:sts?|stitch(?:es)?|sps?|spaces?|clusters?|corners?))?\.?$/i.exec(b));
    const n = whole ? +whole[1] : bits.length > 1 && bits.every(Boolean) ? bits.filter(b => !/^(?:ch|sp|corner|picot)/i.test(b[2])).reduce((a, b) => a + +b[1], 0) : 0;
    if (n > 1) return { n, before: t.slice(0, all.index), after: t.slice(all.index + all[0].length) };
  }
  // "turn-12 sc, 6 bobbles, 2 ch-1 sps" is counted together
  const lot = /[a-z\d)\]]\s*-+\s*((?:\d+ (?:ch-?\d*(?: sps?)?|(?:mod-)?(?:fp|bp)?(?:sc|hdc|dc|tr)s?|bobbles?|popcorns?|puffs?|clusters?|v-sts?|shells?|sl sts?|picots?)(?:,? and |, )?){2,})\.?\s*$/i.exec(t);
  if (lot) { const n = [...lot[1].matchAll(/(\d+) (\S+)/g)].filter(m => !/^ch/i.test(m[2])).reduce((a, m) => a + +m[1], 0), at = t.lastIndexOf(lot[1]); if (n) return { n, before: t.slice(0, at).replace(/-+\s*$/, ''), after: '' }; }
  const sum = /(?:(?:^|[.;])\s*|\s[-–]\s*|[[(]\s*)((?:\d+ (?:(?:standing|front post|back post) )?(?:ch-?\d*(?: ?sps?| spaces?)?|(?:fp|bp)?\d?(?:sc|hdc|dc|trc|tr|htr|dtr)(?:cl|inc|blo?)?s?|bobbles?|popcorns?|puffs?|clusters?|v-?sts?|shells?|picots?)(?: sts?)?(?:,? and |[,;] ?)?){2,})[\])]?[.\s]*$/i.exec(t);
  if (sum && sum.index > 20) { const n = [...sum[1].matchAll(/(\d+) (\S+)/g)].filter(m => !/^(?:ch|picot)/i.test(m[2])).reduce((a, m) => a + +m[1], 0); if (n > 2) return { n, before: t.slice(0, sum.index), after: '' }; }
  let last = null;
  for (const m of t.matchAll(new RegExp(`(?:-+|=)\\s*(\\d+)\\s*${UNIT}(?=\\s*(?:$|[.,;)]|rem|and\\b|total|made|around|at end|fasten|rep|place|leav|cut|now|note|cont|do not|sew))`, 'gi'))) last = m;
  if (!last) for (const m of t.matchAll(new RegExp(`(?:^|[.;]\\s*|\\bturn,?\\s+|\\bjoin,?\\s+)(\\d+)\\s*${UNIT}(?:\\s*(?:rem\\w*|total|across|on [^.]{0,30}|at end of[^.]*))?\\s*(?=\\.|$)`, 'gi'))) if (m.index > 3 && +m[1] > 1) last = m;
  if (!last) last = /(?<=[a-z)\]\d]\s*)=\s*(\d+)\s*\.?\s*$/i.exec(t);
  if (!last) { const m = new RegExp(`[-,.;(]?\\s*\\b(?:you(?:'ll| will| should)?(?: now)? have|for a total of|total of|totall?ing)\\s+(\\d+)\\s*${UNIT}\\b[^.;)]*[.;)]?`, 'i').exec(t); if (m && m.index > 5) last = m; }
  return last ? { n: +last[1], before: t.slice(0, last.index), after: t.slice(last.index + last[0].length) } : { n: null, before: t, after: '' };
}

const ST = { sc: 'sc', hdc: 'hdc', dc: 'dc', tr: 'tr', trc: 'tr', dtr: 'dtr', inc: 'inc', dec: 'dec', invdec: 'invdec', slst: 'slst', ch: 'ch', sk: 'sk', bobble: 'bob', bob: 'bob', popcorn: 'pop', pop: 'pop', pc: 'pop', puff: 'puff', shell: 'shell', cluster: 'bob', picot: 'picot', fpdc: 'fpdc', bpdc: 'bpdc', fphdc: 'hdc', bphdc: 'hdc', fpsc: 'sc', bpsc: 'sc', fptr: 'tr', bptr: 'tr', fpdtr: 'dtr', bpdtr: 'dtr', hdcfp: 'hdc', hdcbp: 'hdc', dcfp: 'fpdc', dcbp: 'bpdc', blsc: 'blsc', flsc: 'flsc', vst: 'vst', hdcinc: 'hdcinc', dcinc: 'dcinc', hdcdec: 'hdcdec', dcdec: 'dcdec', lpst: 'lpst' };
const NEAR = { cluster: 'a cluster is drawn as a bobble' };
const postOf = s => (/^(?:fp|bp)(?=sc|hdc|dc|tr|dtr)/.exec(s) || /(?:fp|bp)$/.exec(s))?.[0];
const UK = { dc: 'sc', htr: 'hdc', tr: 'dc', dtr: 'tr', ttr: 'dtr' };
const FILLER = new Set('create the a an and then work working make making crochet crocheting do of st sts stitch stitches with as so row rows round rounds rnd rnds this up all loosely evenly now on total have you will is are turn turning again it instructions begin beginning beg start starting to by for same-colour each-other single follows following-way more rep repeat from at both thicknesses normal normally regular space sp sps loop loops join place'.split(' '));

// Words into a small, regular language. UK stitch names become US ones on the way.
// "in the front loop of the next 2 sts 2 rounds below" becomes "in next 2 st AT2fl": where a stitch goes when it isn't the row below.
// `no` is the number of the round, so "of round 3" can be counted back from it. ATSK is a stitch skipped earlier on.
const COUNTS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 }, RND = '(?:rounds?|rnds?|rows?|r)', INTO = '\\b(?:in|into|around|over|through|onto) ((?:(?!\\b(?:in|into|around|and|then|over)\\b)[^,.;()*[\\]]){0,60}?)';
const FAR = new RegExp(`${INTO}\\b(two|three|four|five|six|[2-9]) ${RND} (?:below|down|before|prior|back)\\b`, 'g'), OF = new RegExp(`${INTO} ?\\b(?:of|from|in|on) (?:the )?${RND} ?(\\d+|${Object.keys(COUNTS).join('|')})\\b(?! ?(?:sts?|sc|dc|hdc|ch)\\b)`, 'g');
function places(t, no) {
  const go = (mid, d) => {
    const w = /front (?:loop|half|lp)|\bflo?\b/.test(mid) ? 'fl' : /back (?:loop|half|lp)|\bblo?\b/.test(mid) ? 'bl' : /back post|post from the back/.test(mid) ? 'bp' : /\bpost\b/.test(mid) ? 'fp' : /\bch(?:ain)?s?[- ]?\d*[- ]?(?:sps?|spaces?|loops?)\b|\b(?:sps?|spaces?)\b/.test(mid) ? 'sp' : '';
    const k = /\b(?:next|following|skipped|the|all) (\d+|two|three|four|five|six)\b(?![- ]?ch)/.exec(mid)?.[1]; return ` in ${/\b(?:each|every)\b/.test(mid) && !k ? 'each' : 'next'} ${k ? `${COUNTS[k] || k} ` : ''}st AT${d}${w} `;
  };
  t = t.replace(FAR, (m, mid, n) => go(mid, COUNTS[n] || +n));
  if (no) t = t.replace(OF, (m, mid, n) => { const k = COUNTS[n] || +n; return no - k > 1 && no - k <= MAX_DOWN ? go(mid, no - k) : m; });
  t = t.replace(/\b(?:in|into|around) (?:the )?(?:(?:first|second|next|last|same|previous(?:ly)?) )?(?:(\d+|two|three) )?skipped (?:sts?|stitch(?:es)?|sc|dc|hdc|tr|chs?)\b/g, (m, k) => ` in next ${k ? `${COUNTS[k] || k} ` : ''}st ATSK `);
  t = t.replace(/\b(?:in|into|around) (?:the )?previous (?:post )?(?:sts?|stitch|(?:fp|bp)?(?:sc|hdc|dc|tr))\b(?: \(that [^)]*\))?/g, ' in next st ATPREV ');
  // "1 hdc between the 2 puffs", after working into the first of them: an extra stitch in the gap
  t = t.replace(/\b(in (?:the )?next (puff|bobble|popcorn|cluster|shell|group)s?(?: ?sts?)?[,;]? *(?:and )?1 (?:sc|hdc|dc|tr)) between (?:the |these |those )?(?:2|two) \2s?(?: ?sts?)?/g, '$1 in next st ATGAP');
  t = t.replace(/[[(]\s*work(?:ing)? in front of [^()[\]]*[)\]]/g, ' ');
  return /\bAT\d/.test(t) ? t.replace(/((?:[[(]\s*)?)\b(work(?:ing|ed)? (behind|in front of))\b/g, (m, a, b, c) => ` ${c === 'behind' ? 'BACK' : 'FRONT'} ${a}${b}`) : t;
}
// a key of abbreviations printed beside the rows ends up in the middle of them
const KEY = /\b(?:approx|beg|bpdc|ch|cl|cont|dc|dcbp|dcfp|dec|dtr|fpdc|hdc|inc|lp|mc|pat|pm|rem|rep|rnd|rs|sc|sc2tog|sl st|sp|st|tog|tr|ws|yo|yoh)(?:\(s\))? = (?:approximate(?:ly)?|beginning|chain|cluster|continue|decrease|(?:half )?double (?:treble )?(?:crochet)?|increase|loop|main colou?r|place marker|pattern|remaining|repeat|round|right side|wrong side|single crochet|slip ?stitch|space|stitch|together|treble crochet|yarn over(?: hook)?)(?:\(e?s\)|s)?(?= |$)/gi;
// Squares are often written without brackets: "2 dc, ch 2, 2 dc into ch 2 corner sp", with slip stitches to reach the first corner
const SS = '(?:sl(?:ip)?\\.?[ -]?st(?:itch)?|ss)', TRAVEL = new RegExp(`^\\W*(?:${SS} (?:in|to|into|over to|across to) [^,.;*()[\\]]*[,.;]? *(?:and )?)+(?=\\()`, 'i'), CLOSE = new RegExp(`[,.;]? *\\bjoin(?:ed|ing)? with (?:an? )?${SS} (?:in|to|into) [^*,.;()]*[.;]?\\s*$`, 'i');
// A round that starts in the middle of a corner: "ch 3, dc in same sp, *dc to next sp, (2 dc, ch 2, 2 dc) in sp; rep from * 2 more times, dc to first sp, 2 dc in first sp, ch 2".
// Put together, that is the same side and corner all the way around.
const HALF = /^([^*]*?)\bch ?-?\d\b(?:\s*\([^)]*\))?[,;]?\s*(?:and )?(?:\d )?(?:dc|sc|hdc|tr)s? in (?:the )?(?:same|first|1st)[^*]{0,40}\*([^]+?)[;,.]?\s*rep(?:eat)?\.? from \*[^,;.*]*?(?:times?|around|twice)[^,;.*]*[,;.]\s*([^]+)$/i;
// The same with the first corner written out: "(sc, ch 2, sc) in first corner, [sc to next corner, (sc, ch 2, sc) in next corner] 5 times, sc to end"
const FIRST = /^[^[*]*?\([^()]*\bch ?-?\d[^()]*\) in (?:the )?(?:same|first|any|next|1st)\b[^,;.[*]*[,;.]\s*(?:\[([^[\]]+)\]|\*([^*]+?)[;,.]?\s*rep(?:eat)?\.? from \*)\s*(?:around )?(?:\d+|two|three|four|five|six|seven)(?: more)? times[^,;.]*[,;.]?\s*([^]*)$/i, CORNER = /\([^()]*\bch ?-?\d[^()]*\) in\b/i;
// "(standing dc, dc) in any sp, *..., (2 dc, 2 ch, 2 dc) in sp, rep from * 2 more times, ..., (2 dc, 2 ch) in first sp"
const OPEN = /^([^*]*?)\((?![^()]*\bch\b)[^()]*(?:sc|hdc|dc|tr)[^()]*\) in (?:the )?(?:any|same|first|1st|next)\b[^*]{0,30}\*([^]+?)[;,.]?\s*rep(?:eat)?\.? from \*[^,;.*]*?(?:times?|around|twice)[^,;.*]*[,;.]\s*([^]+)$/i;
// starts in a corner with the chain alone, and closes that corner at the end
const ENDCORNER = /^[^*]*?\bch ?\d\s*\(counts as (?:first )?(?:sc|hdc|dc|tr)\b[^)]*\)[,;]?\s*\*([^*]+?)[;,.]?\s*rep(?:eat)?\.? from \*[^,;]*[,;]\s*[^*]*?\b(?:\d )?(?:sc|hdc|dc|tr) in (?:the )?(?:first|same|1st) (?:corner )?(?:ch ?-? ?\d )?(?:corner )?(?:sps?|spaces?|corner)\b[,;]? ch ?\d\b[^*]*$/i;
// Points and valleys kept with markers: "*skip the marked dc and the next, dc to the shell, shell, dc to the next marked dc"
const VALLEY = /^[^*]*\*\s*sk(?:ip)? ([^,;*]{1,40}),([^*]*?)\bto (?:\d+ (?:sts?|stitch(?:es)?|dc|sc) before )?(?:the )?next marked (?:dc|sc|hdc|st|stitch)\b([^*]*?)[;,.]\s*rep(?:eat)?\.? from \*[^]*$/i;
function whole(t) {
  { const m = VALLEY.exec(t), n = m && (/marked/i.test(m[1]) ? (/\band (?:the )?next/i.test(m[1]) ? 2 : 1) : +(/\d+/.exec(m[1])?.[0] || 1)); if (m && !(n % 2)) return `*sk ${n / 2} sts,${m[2]} to next ch-2 sp${m[3]}, sk ${n / 2} sts; rep from * around.`; }
  { const m = ENDCORNER.exec(t); if (m && CORNER.test(m[1])) return `*${m[1]}; rep from * around.`; }
  const f = FIRST.exec(t); if (f && CORNER.test(f[1] || f[2]) && !CORNER.test(f[3]) && !/[*[]/.test(f[3]) && /\b(?:sc|hdc|dc|tr)\b/i.test(f[3])) return `*${f[1] || f[2]}; rep from * around. `;
  const m = HALF.exec(t) || OPEN.exec(t); if (!m || /\*/.test(m[2]) || /\b(?:sc|hdc|dc|tr)\b/i.test(m[1].replace(/\bsl(?:ip)? ?st[^.,;]*/gi, ''))) return t;
  return /\([^()]*(?:\bch ?-?\d|\d ?ch\b)[^()]*\) in\b/i.test(m[2]) && /\bin (?:the )?(?:first|same|beg\w*|1st)[^.;]*(?:sp|space|corner)/i.test(m[3]) ? `*${m[2]}; rep from * around. ` : t;
}
function corners(t) {
  t = t.replace(/,? *\b(?:and )?(?:join with )?(?:sl(?:ip)?\.? ?st|ss|join) (?:in|to|into) (?:the )?(?:standing |st)(?:sc|hdc|dc|tr)\b[^.;]*/gi, ' . ').replace(/\bin each (st|sc|hdc|dc|tr)s? and (?:each )?ch(?:s|ain)?\b(?! ?\d)/gi, 'in each $1');
  t = whole(t);
  t = t.replace(CLOSE, ' ').replace(/(^|[*[(,.;]\s*)(?:ch ?-?(\d), ?(?:and )?)?(\d*) ?(sc|hdc|dc|tr)s?, ?ch ?-?(\d), ?(\d*) ?\4s? in(?:to)? (?:the )?(?:next |same |first )?(?:ch ?-?(\d) (?:corner )?(?:sp|space)|corner(?: ch ?-?\d)?(?: sp| space)?)\b(?! of)/gi, (m, a, lead, n, s, ch, k, sp) => {
    const x = +n || 1, y = +k || 1, on = lead >= 2 && x + 1 === y; if (!on && x !== y || y > 5) return m;
    return `${a}${lead && !on ? `ch ${lead}, ` : ''}(${y} ${s}, ch ${ch}, ${y} ${s}) in next ${sp ? `ch ${sp} sp` : 'corner sp'}`;
  });
  // the space the slip stitches lead to is the one the corner goes in
  const go = TRAVEL.exec(t); if (!go) return t; const to = [...go[0].matchAll(/\bch ?-?(\d) (?:corner )?(?:sp|space)/gi)].at(-1)?.[1]; t = t.slice(go[0].length);
  return to ? t.replace(/^(\([^()]*\) in next ch )\d(?= sp)/, `$1${to}`) : t;
}
// Stitches a pattern explains for itself: "Shell = (2 dc, ch 2, 2 dc) in indicated stitch"
const OWNST = /(?:^|\n)\W*((?:corner |double |large |small )?(?:shell|fan|v[- ]?st(?:itch)?)s?)(?: (?:stitch|st))?(?: ?\([^()\n]{1,14}\))?\s*[:=–-]?\s*(?:work |make )?(?:\(([^()]{5,90})\)|((?:\d+ )?(?:dc|hdc|tr|sc) ?\d?,[^().:=]{4,80}?))[,\s]*(?:all )?(?:worked )?(?:in\b|into\b|\n|\.)/gi;
function ownStitches(all) {
  const found = new Map(); for (const m of all.matchAll(OWNST)) { const body = (m[2] || m[3]).replace(/\s+/g, ' ').replace(/\b(sc|hdc|dc|tr) (\d)\b/gi, '$2 $1').replace(/\b(\d) ?ch\b/gi, 'ch $1').trim().toLowerCase(), bits = body.split(/\s*(?:,|\+| and )\s*/); if (bits.length < 2 || !bits.every(b => /^(?:\d+ ?)?(?:sc|hdc|dc|tr)$|^ch ?-?\d*$/.test(b))) continue; const k = m[1].toLowerCase().replace(/[- ]/g, '').replace(/s$/, '').replace(/stitch$/, 'st'); if (!found.has(k)) found.set(k, `(${bits.join(', ')})`); }
  return [...found].sort((a, b) => b[0].length - a[0].length).map(([k, body]) => [new RegExp(`\\b(?:beg(?:inning)?[- ]?)?${k.replace(/^(corner|double|large|small)/, '$1 ?').replace(/vst$/, 'v[- ]?st(?:itch)?')}s?(?: st(?:itch)?)?(?= (?:in|into)\\b)`, 'gi'), body]);
}
function canon(t, terms, no = 0) {
  // "Ch 3. 4 dc in same space" is 5 dc in that space
  t = t.replace(/^(\W*(?:sl ?st [^.,;*]{2,40}[.,;]\s*)?)ch ?3\b(?!\s*\([^)]*not)(?:\s*\([^)]*\))?[.,;]\s*([1-9]) dc in (?:the )?same ((?:ch ?-? ?\d )?(?:sp|space))\b/i, (m, a, n, s) => `${+n + 1} dc in next ${s}`);
  // the chain that opens a round and the stitches beside it make one whole group
  t = t.replace(/^\W*(?:turn[,;.]? )?(?:sl ?st [^,;*]{2,40}[,;]\s*)?ch ?\d\s*\(counts as (?:first |1st |a )?(sc|hdc|dc|tr)(?:,| and| \+)? ?(?:a )?ch ?-? ?(\d)[^)]*\)[,;]? (\d? ?(?:sc|hdc|dc|tr)) in (?:the )?same ((?:ch ?-? ?\d )?(?:sps?|spaces?|st|stitch))\b/i, '($1, ch $2, $3) in next $4').replace(/\b(in(?:to)?) (?:the )?(?:next )?(ch ?-? ?\d+) (?:sps?|spaces?) of (?:the )?(?:first|next|each|same|1st) (?:shell|v[- ]?st(?:itch)?|fan|corner|group)s?\b/gi, '$1 next $2 sp').replace(/\b(to (?:the )?(?:next )?ch ?-? ?\d+ (?:sps?|spaces?)) of (?:the )?(?:first|next|each|same|1st) (?:shell|v[- ]?st(?:itch)?|fan|corner|group)s?\b/gi, '$1').replace(/,? *(?:and )?(?:move|place|put) (?:the |a )?(?:stitch )?markers? (?:to|in|on|around) (?:the )?(?:last|first|next|that|this) \w+(?: (?:just )?made)?/gi, ' ').replace(/\b(in(?:to)?) (?:the )?(?:center|centre|middle)(?: sts?)? of (?:the |each |next |a )*(?:[\d-]+ ?(?:sc|hdc|dc|tr)[ -])?(?:shell|cluster|fan|group|v-?st(?:itch)?)s?\b(?: below(?: the next [\w-]+ (?:sps?|spaces?))?)?/gi, '$1 next st').replace(/\bin (?:the )?beg(?:inning|\.)? (sc|hdc|dc|tr|st)\b/gi, 'in first $1').replace(/\bin (?:the )?(?:\d(?:st|nd|rd|th)|top|first)(?: ch)? of (?:the )?(?:beg\w*\.? |turning |starting |first |t-?)?ch ?-? ?\d\b/gi, 'in last st');
  t = corners(t.replace(KEY, ' ')).replace(/^\W*(?:re)?(?:attach|join) (?:new |the )?[^.;,*([]{1,50}[;,.] *(?=(?:ch ?\d|\d* ?(?:sc|dc|hdc)\b))/i, ' ').replace(/\b(?:in|into) (?:the )?(bl|fl)\b(?!,? ?(?:sc|dc|hdc|tr)\b)/gi, ' in $1o').replace(/\b2 (puff|bobble|popcorn|cluster)s?(?: sts?)? (?:in (?:the )?(?:space|sp) )?between (?:the )?next (?:2|two) (?:puff|bobble|popcorn|cluster)s?(?: sts?)?\b/gi, '2 $1 in next 2 sts').replace(/\b(sk(?:ip)?) (?:next )?(\d+) ch(?:s|ains?)?(?=\s*[,;.])/gi, (m, a, n) => (/from (?:the )?(?:hook|hk)\b/i.test(t) ? `${a} ${n} sts` : m))
    .replace(/\b((?:\d+ )?(?:sc|hdc|dc|tr)) in (\w+ ch(?:ain)? from (?:the )?hook),? ?\(?(ch ?\d+),? (?:and )?((?:\d+ )?(?:sc|hdc|dc|tr)) in (?:the )?same (?:ch(?:ain)?|st(?:itch)?|place)(?: as [\w ]{4,12}(?=[;,.]))?/gi, '($1, $3, $4) in $2').replace(/\bf[il] (?=first|five|flat)/gi, '').replace(/\b([2-9])\. (?=ch(?:ain)?s? from)/gi, (m, n) => `${n}${n === '2' ? 'nd' : n === '3' ? 'rd' : 'th'} `)
    .replace(/,? *(?:while )?(?:changing|change|switching) (?:the )?(?:colou?rs?|yarns?)? ?(?:\((?:see|refer)[^)]*\) ?)?to [\w -]{2,30}? in (?:the )?last (?:st(?:itch)?|sc|hdc|dc)\b/gi, ' ')
    .replace(/\b((?:\d+ )?(?:inc|dec)) (?:in )?(?:flo|blo)\b/gi, '$1')
    .replace(/\b(sc|hdc|dc|tr|sl ?st|ss)( in (?:the )?(?:\w+ ch(?:ain)?(?:st)? from (?:the |your )?hook|(?:next|same|first) (?:st|ch|sc|dc|hdc)))(?:,? and|,) (?:then )?(?:in )?(?:each of )?(?:the )?(?:next|remaining) (\d+) (?=ch|st|sc|dc|hdc)/gi, '$1$2, $1 in next $3 ')
    .replace(/\b(\d+ (?:sc|hdc|dc|tr)) in (?:the )?(?:circle|loop)\b/gi, '$1 in ring')
    .replace(/\bin (?:the )?ends? of (?:the )?next (\d+) rows\b/gi, 'in next $1 sts').replace(/\bbean(?: ?st(?:itch)?)?(?= in\b)/gi, 'puff')
    .replace(/\balternate (?:1 )?(\w+) and (?:1 )?((?:sl )?\w+)(?: across| around)?/gi, '[$1 in next st, $2 in next st] across')
    .replace(/(\]|\)) (\d{1,2})(?=\s*(?:[,.;]|$))/g, '$1 $2 times').replace(/\bend(?:ing)? (?:(?:the )?(?:last|final) (?:rep\w*|time)? ?)?(?:at|with) (?=\*\*)/gi, 'ENDAT ').replace(/\bps\b(?= ?(?:,|in\b|\)))/g, 'puff').replace(/\b(?:sc|hdc|dc)V\b/g, 'v-st');
  t = ` ${t} `.toLowerCase().replace(/\((?:see|refer)\b[^)]*\)/g, ' ').replace(/\bhk\b/g, 'hook').replace(/\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)(?= (?:more )?times?\b)/g, m => NUMBER[m]).replace(/[,.;]? *(?:and )?omit(?:ting|s)? (?:the )?(?:final|last) (?:\d+ )?(?:\([^)]*\)|[^.;,()*[\]]*)/g, ' ').replace(/\b(fp|bp)(?:tc|trc)\b/g, '$1tr').replace(/\b(sc|hdc|dc|tr) (\d) times in (?=(?:the )?(?:next|same|last|first))/g, '$2 $1 in ').replace(/\bbo\b/g, 'bobble').replace(/together\b/g, 'tog').replace(/\b(\d+) ?x ?\(([^()]*)\)/g, '($2) x$1').replace(/\bnext next\b/g, 'next').replace(/<+/g, '[').replace(/>+/g, ']').replace(/\bst(sc|hdc|dc)\b/g, '$1').replace(/[{]/g, '[').replace(/[}]/g, ']').replace(/\b\d* ?t-?ch\b/g, ' ').replace(/"([^"]{1,220}?)"/g, (m, a) => `*${a}*`).replace(/\bnd\b(?= \d)/g, 'rnd');
  t = t.replace(/\(?\b(?:yoh|yo|yarn over|draw up)\b[^]*?-\s*(?:beg(?:inning)? )?((?:sc|dc|hdc|tr)\d?tog|cluster|bobble|popcorn|puff|shell)s? made/g, ' $1 ').replace(/\b(beg|beginning) (?=cluster|bobble|popcorn|puff|shell)/g, '');
  t = places(t.replace(/\b(\d+)(?=(?:puff|bobble|popcorn|cluster|shell|picot|v-?st)s?\b)/g, '$1 ').replace(/,? *\bpulling (?:the |your |each |this )?(?:[a-z]+ )?up\b[^,.;()*[\]]*/g, ' '), no);
  t = t.replace(/\b(sl(?:ip)?[ -]?st(?:itch)?(?:es)?)\b[^.;,()*]*? (?:to|over to|across to|into|in) (?:the )?(?:next |first |same |center (?:of )?)?(?:corner )?(ch ?-?\d (?:corner )?(?:sp|space)|corner(?: sp(?:ace)?)?|sp(?:ace)?)\b(?= *[.,;]\s*(?:\(|\d|(?:ch|sc|hdc|dc|tr)\b|ch-?\d))/g, '$1 in next $2');
  t = t.replace(/\b(?:across |around |up |evenly )?(?:to|until|till|before) (?:you reach )?(?:the |each )?(?:next |last |first )?(?:corner(?: (?:ch ?-?\d )?(?:sps?|spaces?|sts?|stitch))?|ch ?-?\d (?:corner )?(?:sps?|spaces?)|center (?:sc|st|dc) of (?:the )?corner)\b/g, ' to end ');
  // remarks between dashes, and places described from another round
  t = t.replace(/(^|[\s,;)])-(?=[a-z])(?!(?:sc|dc|hdc|tr|ch|sk)\b)([^;*]{6,260}?[a-z)\d])-(?=\s*[,.;)(*[\]]|\s*$|\s+[a-z(])/g, '$1 ')
    .replace(/\b(?:begin|start|join(?: [a-z ]{1,24}?)?)(?:ning|ing)? (?:the round )?with (?:a |an )?(?:standing |beginning )?(?=(?:fp|bp)?(?:sc|hdc|dc|tr|trc|htr|dtr)\b)/g, ' ').replace(/\bstanding (?=\w)/g, ' ')
    .replace(/^\s*(?:color \d+ *)?(?:with [^,.*[]{1,40}, *)?(?:color \d+ *)?join (?:in |with )?[^,.*[]{1,60}, /, ' ')
    .replace(/\bin (?:the )?(?:space|sp) between (?:the )?(?:next|first|second) (?:(?:2|two|and|second|third|fourth|next) )*[a-z0-9-]+\b|\bbetween (?:the )?next (?:2|two) [a-z0-9-]+\b/g, 'in next st').replace(/\b2 (sc|dc|hdc) in space in next st\b/g, '2 $1 in next st')
    .replace(/\b(in|around) (?:any|the marked|marked)\b/g, '$1 next').replace(/\b(?:of|from|on|in) (?:each |any |the |a )?(?:previous |last )?(?:rounds?|rnds?|rows?|r) ?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, ' ').replace(/\bof (?:any|each|the|a) (?:(?:next|first|marked|previous|3|5|7) )?(?:corner|shell|petal|group|cluster|flower|3 ?[a-z]+|\d ?dc)[a-z -]*?(?=[,.;)\]*]|$)/g, ' ')
    .replace(/\b(?:already )?made (?:in|on|around|before|after|over) [^,.;()*[\]]*/g, ' ').replace(/ (?:(?:just|directly) )?(?:before|after|behind|in front of|underneath|above|below) (?:the |any |that |those |these |your )[^,.;()*[\]]*/g, ' ')
    .replace(/\baround (?:the )?(?:post of )?(?:the )?(?:same|next|each|first|last)? ?(\d+ )?(?=(?:fp|bp)(?:sc|hdc|dc|tr|dtr|trc)\b)/g, (m, n) => (/each/.test(m) && !n ? 'in each ' : `in next ${n || ''}`))
    .replace(/\b(\d{1,2})x(?=[\s,.;)\]*]|$)/g, 'x$1').replace(/\b(\d*)(?:trc|tc)\b/g, '$1 tr').replace(/\bdv-?st/g, 'v-st').replace(/\b(fl|bl)b(sc|hdc|dc)\b/g, (m, a, b) => `${b} ${a}o`).replace(/\b(?:sc|hdc|dc|tr)cl\b/g, 'cluster').replace(/ - (?:[a-z0-9-]+ )?(?:corner|shell|cluster|v-st|[a-z]+ st) made\b/g, ' ').replace(/ ?- ?counts? as (?:the )?(?:first )?\d* ?[a-z]+\b/g, ' ').replace(/\bfrom (?:the )?hook,? and across\b/g, 'from hook and in each ch across').replace(/\b(?:extended |e)(sc|hdc|dc)\b/g, '$1').replace(/\b(?:hb|hbl|bb)-?(sc|hdc|dc)\b/g, '$1 blo').replace(/\b(blo|flo)-?(sc|hdc|dc|slst)\b/g, '$2 $1').replace(/\b(popcorn|cluster|puff)[- ](?:of )?\d+ ?(?:fp|bp)?(?:sc|hdc|dc|tr)\b/g, '$1').replace(/\b(\d)[- ]?(?:sc|hdc|dc|tr)[- ](?=(?:cluster|popcorn|puff|bobble)\b)/g, ' ').replace(/\bdouble v-?st/g, 'v-st').replace(/\b(fp|bp)(sc|hdc|dc|tr|dtr)-(?:reverse|\w+)\b/g, '$1$2')
    // tapestry: "sc 10 in color 1, 2 in color 2"
    .replace(/\b(sc|hdc|dc) (\d+) in colou?r \w+((?:,? (?:and )?\d+ in colou?r \w+)+)/g, (m, a, n, more) => `${n} ${a}` + more.replace(/(\d+) in colou?r \w+/g, `$1 ${a}`).replace(/ and /g, ' '));
  t = t.replace(/[([]\s*counts? as [^)\]]*[)\]]/g, ' ').replace(/\bmod-(fp|bp)?(sc|hdc|dc|tr)\b/g, '$1$2').replace(/\bskip same\b,?/g, ' ').replace(/\bsk(\d+)\b/g, 'sk $1').replace(/\b(ch(?:ain)?[- ]?\d+)[- ]corner[- ](sps?|spaces?)/g, '$1 $2')
    // asides, corners written as a list, and the slip stitch that closes the round
    .replace(/[{[(]\s*work(?:ing)? (?:in|over|around|behind)[^{}[\]()]*[}\])]/g, ' ').replace(/\bin(?:to)? the skipped (?:sts?|stitch(?:es)?) from (?:\d+|two|the) (?:rounds?|rows?) below/g, 'in the next st')
    .replace(/(^|[*[(.]\s*)(sc|hdc|dc), ?ch ?-?(\d), ?\2 in(?:to)? the (?:next )?ch ?-?\d (?:corner )?(?:sp|space)\b/g, '$1($2, ch $3, $2) in next ch $3 sp')
    .replace(/\bsl(?: ?st|ip stitch) (?:in|to|into) (?:the )?(?:top of )?(?:the )?(?:first|1st) (?:sc|hdc|dc|st)\b(?: and over into the (?:first|1st|next) ch ?-?\d (?:sp|space))?[^*]*$/g, ' ')
    // (sc white) x 4: the colour is reported, the stitches are kept
    .replace(/\((sc|hdc|dc) (?!in\b|into\b|inc|dec|\d)[a-z ]+\) ?x ?(\d+)/g, '$2 $1')
    // (a, b), repeat (to) 4 more times
    .replace(/[([]([^()[\]]*)[)\]][,.]? *(?:and )?repeat (?:[([]to[)\]] )?(?:(\d+) more times?|(\d+) times?)/g, (m, a, more, n) => (/\bto[)\]]/.test(m) || more ? `(${a}) x${more ? +more + 1 : n}` : m))
    // a bracket inside a repeat is written out, because a design repeats one level deep
    .replace(/([*[][^*[\]]*)\(([^()*[\]]*,[^()*[\]]*)\) ?x ?(\d+)(?=[^*[\]]*[*\]])/g, (m, a, g, n) => (+n < 9 ? a + Array(+n).fill(g).join(', ') : m));
  // names
  t = t.replace(/\bhalf[- ]double crochets?\b/g, 'hdc').replace(/\b(?:double treble)(?: crochets?)?\b/g, 'dtr').replace(/\bhalf[- ]trebles?(?: crochets?)?\b/g, 'htr').replace(/\bsingle crochets?\b/g, 'sc').replace(/\bdouble crochets?\b/g, 'dc').replace(/\btrebles?(?: crochets?)?\b/g, 'tr').replace(/\bslip[- ]?st(?:itch(?:es)?|s)?\b|\bsl[ .-]*sts?\b|\bss\b|\bslst\b/g, 'slst').replace(/\bchains?\b|\bchs\b/g, 'ch')
    .replace(/\binv(?:isible|\.)?[ -]?dec(?:rease)?s?\b/g, 'invdec').replace(/\binc(?:rease|r)?s?\b(?!')/g, 'inc').replace(/\bdec(?:rease|r)?s?\b/g, 'dec').replace(/\b(?:skip|miss|sk)\b(?:ping)?/g, 'sk').replace(/\bpopcorns?\b/g, 'popcorn').replace(/\b(sc|hdc|dc|tr|htr|bobble|shell|cluster|popcorn|puff)s\b/g, '$1').replace(/\bv[- ]?(?:st|stitch)(?:es)?\b/g, 'vst').replace(/\bmagiv\b/g, 'magic')
    .replace(/\bfront[- ]post (hdc|dc|sc|tr|htr)\b/g, 'fp$1').replace(/\bback[- ]post (hdc|dc|sc|tr|htr)\b/g, 'bp$1').replace(/(\d)(sc|hdc|dc|tr|htr|ch|inc|dec)\b/g, '$1 $2').replace(/\b(sc|hdc|dc|tr|htr|ch|inc|dec)(\d+)(?!\d*tog)\b/g, '$1 $2');
  t = t.replace(/(\d?)(?<![a-z])(sc|hdc|dc|tr)(inc|dec)\b/g, '$1 $2 $3').replace(/\b(?:tbl|blo only|bl only)\b/g, 'blo').replace(/(?<![a-z])(sc|hdc|dc)(bl|fl)o?\b/g, '$1 $2o').replace(/^\s*(?:in|with|using) (?:(?!blo|flo|each|every|all|next|first|same|last|ring|magic|the|back|front|sc|hdc|dc|tr|ch|st|sts|\d)[a-z-]+ ){0,3}(?!ring|st|sts|blo|flo)[a-z-]+ *, */, ' ').replace(/\bdec ?2 ?tog\b/g, 'dec').replace(/\bin all (?:the )?(\d+)(?= (?:st|sc|hdc|dc))/g, 'in next $1').replace(/\bin all (?:the )?(?=sts?\b|sc\b)/g, 'in each ').replace(/\b(\d+ (?:sc|dc|hdc|tr)) (?=(?:one|same) st\b)/g, '$1 in ').replace(/\b(sc|hdc|dc|tr)( blo?| flo)? all\b/g, '$1$2 in each st')
    .replace(/(^|[,;.] *| )(\d+) ?[([]((?=[^)\]]*\b(?:sc|hdc|dc|tr|inc|dec)\b)[^()[\]]*,[^()[\]]*)[)\]](?! *(?:x|\d+ times|in\b))/g, '$1($3) x$2')
    .replace(/[,;.]? *\b(?:do not|don't) join\b[^.;]*|[,;] *work(?:ed|ing)? in (?:a )?(?:continuous|spiral)[^.;]*/g, ' ').replace(/\b(?:now |then )?(?:continue|cont|work(?:ing)?)?(?: to)?(?: work(?:ing)?)?(?: back)?(?: again)?(?: along| down)? ?(?:on |in |along |down )(?:the )?(?:other|opposite) side of (?:the )?(?:foundation |starting |beginning )?(?:ch(?:-row)?|row|piece)\b[,:.]?/g, ', ').replace(/\b(?:rotate|turn) (?:the |your )?(?:piece|work)(?: around)?(?: to)?\b(?= *,)/g, ' ').replace(/ again(?= *,)/g, ' ');
  if (terms === 'UK') t = t.replace(/\b(fp|bp)?(ttr|dtr|htr|tr|dc)(?=\b|\d+ ?tog)/g, (m, p, s) => (p || '') + UK[s]); else t = t.replace(/\b(fp|bp)?htr\b/g, '$1hdc');
  t = t.replace(/ as (?:the )?(?:last |join\w* |beg\w* )+(?:slst|join|ch|sc|dc|hdc)?\b|\bas slst\b/g, ' ');
  t = t.replace(/\b(hdc|dc|sc|tr)-(inc|dec)\b/g, '$1 $2').replace(/\b(?:rep(?:eat)?\b\s*)?(?:all )?through(?:out)?\s*[.]?\s*$/, m => (/rep/.test(m) ? 'around' : ' END ')).replace(/\banother (\d+) times\b/g, (m, n) => `x${+n + 1}`);
  t = t.replace(/\b(?:end|finish) (?:off )?with (?:a |an |1 )?(?=slst)/g, '');
  // decreases and increases
  t = t.replace(/\b(\d+) x (?:\d )?(?:sc|dc) inc\b/g, '$1 inc');
  t = t.replace(/\b(\d+) (sc|hdc|dc|tr) (?:worked )?tog(?:ether)?\b/g, '$2$1tog').replace(/\b(sc|hdc|dc|tr) (?:over )?(?:the )?(?:following |next )?(\d+|two|three)(?: sts?)? ?tog(?:ether)?\b/g, (m, s, n) => `${s}${NUMBER[n] || n}tog`).replace(/\b(sc|hdc|dc|tr)[ -]?(\d) ?(?:tog|together)\b/g, '$1$2tog');
  t = t.replace(/\b[12] (?:sc|dc) inc\b/g, 'inc').replace(/\b(?:sc|dc) inc\b/g, m => (m[0] === 's' ? 'inc' : 'dcinc')).replace(/\bhdc inc\b/g, 'hdcinc').replace(/\b1 (sc|hdc|dc) dec\b/g, '$1 dec').replace(/(\d) sc dec\b/g, '$1 sc , dec').replace(/\bsc dec\b/g, 'dec').replace(/\b(hdc|dc) dec\b/g, '$1dec');
  t = t.replace(/\b(dec|invdec|hdcdec|dcdec|(?:sc|hdc|dc|tr)2tog) (?:in|over|across|using|with) (?:the )?next (?:2|two) (?:sts?|stitch(?:es)?|sc|hdc|dc)\b/g, '$1');
  // places and repeats
  t = /[,;]/.test(t.trim().replace(/[.,;]$/, '')) ? t : t.replace(/^(.*?\b(?:sc|hdc|dc))( in)? (blo|flo)\b/, '$3 , $1');
  t = t.replace(/\b(?:in|of|from|on|to) (?:the )?(?:(?:row|round|rnd) below|(?:previous|prev|last) (?:row|round|rnd)|(?:foundation |beginning |starting )?(?:ch|chain|row|round|rnd))\b(?! ?\d|[- ]?sp)/g, m => (/^(?:in|on|to) (?:the )?(?:ch|chain)\b/.test(m) ? m : ' ')).replace(/\b(?:beginning |starting |begin |start )?(?:from|in) (?:the )?(second|third|fourth|\d\w\w) (?:loop|st|stitch|ch) from (?:the )?hook ?[:,](?= *\d+ (?:sc|hdc|dc|tr)\b)/g, (m, n) => ` HOOK${{ second: 2, third: 3, fourth: 4 }[n] || parseInt(n, 10)} `);
  t = t.replace(/\b(?:into|inside|over|through|onto)\b/g, 'in').replace(/\b(?:every|ea)\b/g, 'each').replace(/\bfollowing\b|\bnxt\b/g, 'next').replace(/\bremaining\b|\brem\b/g, 'remaining').replace(/\bch[- ]?(\d+)[- ](?:sps?|spaces?|loops?)\b/g, 'sp$1').replace(/\b(?:ch|corner)[- ](?:sps?|spaces?)\b/g, 'sp').replace(/\b(\d+)[- ]ch[- ](?:sps?|spaces?)\b/g, 'sp$1')
    .replace(/\b(?:magic|adjustable|slip)[- ](?:ring|circle|loop)\b|\bmr\b|\bmg\b|(?<=\bin (?:the |a )?)mc\b|\bmc(?= with \d)/g, 'ring').replace(/\b(?:(?:in )?(?:the )?(?:back|rear) loops?(?: only)?|(?:in )?(?:the )?\bblo?\b)/g, ' BLO ').replace(/\b(?:in )?(?:the )?front loops?(?: only)?|\b(?:in )?flo\b/g, ' FLO ');
  t = t.replace(/\b(?:from |of )?(?:the )?(?:rest|remainder) of (?:the )?(?:row|round|rnd|ch)\b|\b(?:to|until|till)(?: the)? (?:very )?end(?: of(?: the| each)? (?:row|round|rnd|rd|ch|chain))?\b|\b(?:on|in|for|around) (?:the )?(?:entire|whole|complete) (?:row|round|rnd)\b|\b(?:all (?:the way )?|through(?:out)? the )(?:round|around|row|across)\b|\bin the (?:round|row)\b(?! )|\bin the (?:rnd|round|row)\b/g, ' END ')
    .replace(/\b(?:to|until|till|up to)(?: the)? last (?:(\d+|two|three|four|five|six)(?![\w-]) *)?(?:remaining )?(?:sts?|stitch(?:es)?|sc|hdc|dc|tr|ch)?\b/g, (m, n) => ` LAST${NUMBER[n] || n || 1} `).replace(/\b(?:across )?until (?:you |there )?(?:have |are )?(?:only )?(\d+) (?:sts?|stitch(?:es)?) (?:left|remain(?:ing)?)\b/g, ' LAST$1 ');
  t = t.replace(/\bch-(\d+)\b/g, 'ch $1').replace(/[,.] *\b(?:working|skipping|being careful|having|making|noting|omitting)\b(?! in (?:BLO|FLO)| +(?:BLO|FLO)| \d| (?:one|two) (?:sc|dc|hdc))[^,.;*[\]()]*/g, ' ');
  t = t.replace(/\bsk ((?:the )?(?:next |first |last )?(?:\d+ )?)(?:sc|hdc|dc|tr)\b(?! in)/g, 'sk $1st').replace(/(^\s*|[,;.]\s*|\bworking\s+)(BLO|FLO)\s+(?=(?:\d+ )?(?:sc|dc|hdc|inc|dec|slst)\b)/g, '$1$2 , ').replace(/[,.;] *(?:and )?(?:pull|tighten|close)\b[^.;]*/g, ' ');
  return t.replace(/from (?:the )?(?:crochet |needle\b ?)?(?:hook|needle)?\b/g, m => (/hook|needle/.test(m) ? 'from hook ' : m)).replace(/\s+/g, ' ');
}
// *...* and "repeat from *" become [ ... ] with how many times
function stars(t) {
  t = t.replace(/^(\s*(?:(?:\d+ )?ch \d*[,.]? *(?:turn[,.]? *)?)?)[[(]([^()[\]]*\b(?:sc|hdc|dc|tr|inc|dec)\b[^()[\]]*,[^()[\]]*)[\])]\s*[.,]?\s*$/, '$1[$2]@ '); // a bracket on its own goes all the way around
  if (/\brep(?:eat)?\.? (?:from )?\*\*(?! *(?:to|until))/.test(t) && /\*\*/.test(t.replace(/rep(?:eat)?\.? (?:from )?\*\*/, ''))) t = t.replace(/\*\*/g, '^');
  t = t.replace(/[†‡#~]/g, '^'); if ((t.match(/\^/g) || []).length < 2) t = t.replace(/\^/g, ' ');
  const more = s => { if (!s) return 0; if (/twice/.test(s)) return 2; if (/once/.test(s)) return 1; const m = /\d+/.exec(s); return m ? +m[0] : 0; };
  t = t.replace(/\*([^*]+)\*\s*[.,;]?\s*,?\s*(?:rep(?:eat)?\.?)\s*(?:from|between|instructions from)?\s*\*\s*(?:to|-|and)?\s*\*\s*/g, '[$1]@ ');
  if (!/[*[\]]/.test(t)) t = t.replace(/^\s*((?:[^.]|\.(?=\s*\d))+?)\s*[.,;]\s*rep(?:eat)?\b\.?\s*(?:a total of )?(\d+) times?(?: in total)?/, '[$1] x$2 ').replace(/^\s*([^.]+?)\s*[.,;]\s*rep(?:eat)?\b\.?\s*(?:this )?(?=END|around|across|$)/, '[$1] ');
  const deep = /\^/.test(t); for (let k = 0; k < 6; k++) { if (deep && (k === 3 || !t.includes('*'))) t = t.replace(/\^/g, '*'); t = t.replace(/\*([^*]+?)(?:\*\*([^*]*?))?[.,;]?\s*[([]?\s*(?:rep(?:eat)?|cont(?:inue)?)\.?\s*(?:around |across )?(?:instructions |pattern )?from\s*\*(?:\s*to (?:\*\*|\*))?\s*((?:(?:twice|once|\d+)\s*(?:more\s*)?(?:times?)?(?:\s*more)?)?)((?:(?!\bend(?:ing|at)?\b|\bthen\b)[^.,;*(])*)(?:(?:,|ending|endat|end|then)[^*.;]*\*\*[^.,;]*)?/g, (m, a, b, n, rest) => {
    const x = more(n), half = b !== undefined && /\*\*/.test(m.slice(m.search(/rep|cont/)));
    if (b !== undefined && !/[a-z]/.test(b)) return `[${a}] ${x ? 'x' + (x + 1) : 'END'} `;
    return b !== undefined ? `[${a}, ${b}] ${x ? 'x' + (/then/.test(m) ? x + 1 : x) : 'END'} ${half ? ', ' + a : ''}` : `[${a}] ${x ? 'x' + (x + 1) : 'END'} ${/LAST/.test(rest) ? rest.match(/LAST\d+/)[0] : ''} `;
  }); }
  t = t.replace(/\*\*/g, ' '); if ((t.match(/\*/g) || []).length === 1 && !/[[\]]/.test(t)) t = t.replace(/^([^*]{0,40})\*\s*(.+?)[\s.,;]*$/, '$1[$2] around');
  return t.replace(/\*([^*]+)\*/g, '[$1]@ ').replace(/\*/g, ' ').replace(/\]@?\s*(?:a total of )?(\d+) times?(?: in total| total)?(?! more)\b\.?/g, '] x$1, ');
}

// words that come before "in the next" without being a stitch
const STEPS = new Set('yarn hook insert loop loops lp lps marker markers place worked made up back front down over left right eyes eye stuffing colour color ends end tail needle and only side sides once twice thrice times before after between off fasten secure see shown photo picture round row one two three four five six sts st pm move put sew pull draw wrap leaving leave hole holes edge middle top bottom center corner that which it them this these those ring sample chart size sizes pattern piece pieces unworked skipped marked free visible slip knot join joining same around also then but or not'.split(' '));
const PLACE = /^(?:st|sts|stitch|stitches|sc|hdc|dc|tr|dtr|ch|sp\d*|sps|space|spaces|loop|loops|corner|slst|ring|bobble|cluster|shell|popcorn|post|picot|puff|center|hook|inc|dec|fpdc|bpdc|join|joining)$/;
class Unread extends Error {}
// Stitches a pattern makes up on the spot, such as 4 dc in one stitch
export class Made {
  constructor(list = []) { this.by = new Map(list.map(c => [c.how + JSON.stringify(c.parts), c.id])); this.list = clone(list); }
  get(how, parts, abbr, name) {
    const key = how + JSON.stringify(parts); if (this.by.has(key)) return this.by.get(key);
    if (this.list.length >= 40 || parts.length > 12) return null;
    let id, z = this.list.length + 1; do id = '~p' + (z++).toString(36); while (this.list.some(c => c.id === id)); let a = abbr.slice(0, 12), k = 2; while (this.list.some(c => c.abbr === a) || STITCHES.some(s => s.abbr === a || s.ukAbbr === a)) a = `${abbr.slice(0, 9)}-${k++}`;
    this.by.set(key, id); this.list.push({ id, name: name.slice(0, 40), abbr: a, parts, how, look: 'auto', text: '' }); return id;
  }
  many(s, n) {
    if (n === 1) return s; const own = { sc: { 2: 'inc', 3: 'inc3' }, hdc: { 2: 'hdcinc' }, dc: { 2: 'dcinc', 3: 'dcinc3', 5: 'shell' } }[s]?.[n]; if (own) return own;
    const d = BUILTIN.get(s); if (!d || n > 12) return null; return this.get('same', [{ s, n }], `${d.abbr}-${n}in1`, `${n} ${d.name.toLowerCase()} in one`);
  }
  tog(s, n) {
    const own = { sc: { 2: 'dec' }, hdc: { 2: 'hdcdec' }, dc: { 2: 'dcdec', 3: 'cl' } }[s]?.[n]; if (own) return own;
    const d = BUILTIN.get(s); return n > 1 && n < 13 ? this.get('tog', [{ s, n }], `${d.abbr}${n}tog`, `${d.name} ${n} together`) : null;
  }
  same(toks) {
    const parts = []; for (const t of toks) { if (t.g || !BUILTIN.has(t.s)) { const c = this.list.find(x => x.id === t.s); if (!c || c.how !== 'same') return null; for (let k = 0; k < t.n; k++) parts.push(...c.parts.map(p => ({ ...p }))); continue; } const b = { inc: ['sc', 2], inc3: ['sc', 3], hdcinc: ['hdc', 2], dcinc: ['dc', 2], dcinc3: ['dc', 3], shell: ['dc', 5] }[t.s] || [t.s, 1], n = b[1] * (t.n || 1), q = parts.at(-1); if (q?.s === b[0]) q.n += n; else parts.push({ s: b[0], n }); }
    if (!parts.length || parts.some(p => p.n > 12)) return null; if (parts.length === 1) return this.many(parts[0].s, parts[0].n);
    const sig = parts.map(p => p.s + p.n).join(); if (sig === 'dc1,ch1,dc1') return 'vst';
    const what = parts.map(p => (p.s === 'ch' ? `ch ${p.n}` : `${p.n} ${BUILTIN.get(p.s).abbr}`)).join(', '); return this.get('same', parts, 'group', `Group of ${what}`);
  }
}

function parseRow(src, made, prevGap = 1) {
  const info = { unk: [], near: new Set(), ring: false, hook: 0, last: 0, words: 0 };
  let blo = null; if (/^\W*(?:[a-z ,]*?)(?:BLO|FLO)/.test(src)) blo = /BLO/.test(src) && !/FLO/.test(src.slice(0, src.indexOf('BLO'))) ? 'blsc' : 'flsc';
  let behind = false; const T = src.replace(/([[\]().,;@*:])/g, ' $1 ').replace(/\b(\d+)-(?=\D)/g, '$1 ').split(/\s+/).filter(Boolean); let i = 0;
  const num = w => (/^\d+$/.test(w || '') ? +w : NUMBER[w] && w !== 'once' && w !== 'twice' && w !== 'thrice' ? NUMBER[w] : null);
  const isSt = w => w in ST || /^(?:sc|hdc|dc|tr|dtr)\dtog$/.test(w || '');
  const quiet = w => FILLER.has(w);
  const times = starred => {
    const at = i; while (quiet(T[i]) || ((T[i] === '.' || T[i] === ',') && /^(?:rep|repeat)$/.test(T[i + 1] || ''))) i++;
    let n = null; const w = T[i];
    if (/^x\d*$/.test(w || '')) { const v = w.length > 1 ? +w.slice(1) : num(T[i + 1]); if (v) { n = v; i += w.length > 1 ? 1 : 2; if (/^times?$/.test(T[i] || '')) i++; } }
    else if (w === 'twice' || w === 'once' || w === 'thrice') { n = NUMBER[w]; i++; if (T[i] === 'more') { n++; i++; } }
    else if (num(w) !== null && (/^(?:times?|x)$/.test(T[i + 1] || '') || (T[i + 1] === 'more' && /^times?$/.test(T[i + 2] || '')))) { n = num(w); i++; if (T[i] === 'more') { n++; i++; } i++; if (T[i] === 'more') { n++; i++; } }
    else if (w === 'END' || w === 'around' || w === 'across') { n = 0; i++; }
    else if (/^LAST\d/.test(w || '')) { n = 0; info.last = +w.slice(4); i++; }
    if (n === null) { i = at; return starred ? 0 : null; }
    // "6 times around" or "x 6 to the end"
    if (/^(?:END|around|across)$/.test(T[i] || '')) i++;
    return n;
  };
  const placement = () => {
    const p = { k: null, n: 0 }; let seen = false, thing = false;
    for (;; i++) {
      const w = T[i]; if (w === undefined || /^[[\]().,;@:]$/.test(w)) break;
      if (w === 'in' || w === 'the' || w === 'of' || w === 'to' && /^(?:next|each|first)$/.test(T[i + 1] || '')) { if (thing && w === 'in') break; seen = true; continue; }
      if (w === 'BLO' || w === 'FLO') { p.blo = w === 'BLO' ? 'blsc' : 'flsc'; seen = true; continue; }
      if (w === 'END' || w === 'around' || w === 'across') { if (w !== 'END' && /^(?:the|next|each|first|last|post|same|\d+)$/.test(T[i + 1] || '') && !thing) { seen = true; continue; } p.end = true; i++; break; }
      if (/^LAST\d/.test(w)) { p.end = true; info.last = +w.slice(4); i++; break; }
      if (thing) { if (/^(?:sp\d*|sps?|spaces?|st|sts|loops?|made)$/.test(w)) { if (/^sp/.test(w)) p.sp = +w.slice(2) || p.sp || prevGap; continue; } if (w === 'from') { continue; } if (w === 'hook') { p.hook = true; i++; break; } if (w === 'and' && /^(?:in|each|next)$/.test(T[i + 1] || '')) break; break; }
      if (w === 'each') { p.each = true; seen = true; continue; }
      if (w === 'next' || w === 'first' || w === 'last' || w === 'remaining' || w === 'center') { p[w] = true; seen = true; continue; }
      if (w === 'same') { p.same = true; seen = true; continue; }
      if (/^\d+(?:st|nd|rd|th)$/.test(w) || w === 'second' || w === 'third' || w === 'fourth') { p.nth = parseInt(w, 10) || { second: 2, third: 3, fourth: 4 }[w]; seen = true; continue; }
      if (seen && num(w) !== null && p.k === null) { p.k = num(w); continue; }
      if (seen && PLACE.test(w)) { thing = true; if (w === 'ring') p.ring = true; if (w === 'ch' && p.nth && p.nth < 6 && p.blo && !p.k) p.hook = true; if (/^sp/.test(w) || w === 'corner') p.sp = +w.slice(2) || prevGap; if (w === 'hook') { p.hook = true; i++; break; } continue; }
      if (!seen) return null;
      if (w === 'a' || w === 'this' || w === 'that' || w === 'as' || w === 'all') continue;
      break;
    }
    return seen || p.end ? p : null;
  };
  const seq = depth => {
    const out = []; let hold = null, prev = null;
    let into = null, cur = null; const push = t0 => { let t = into && t0.s !== 'ch' && !t0.at ? { ...t0, at: into } : t0; if (cur && !t.p && !/^(?:ch|sk|picot)$/.test(t.s)) t = t.g ? { ...t, g: t.g.map(x => (x.s === 'sk' ? x : { ...x, p: cur })) } : { ...t, p: { ...cur } }; const q = out.at(-1); if (q && !q.g && !t.g && q.s === t.s && q.at === t.at && same(q.p, t.p) && q.n && t.n) q.n += t.n; else out.push(t); };
    const mark = () => { const m = /^AT(SK|PREV|GAP|\d+)([a-z]{2})?$/.exec(T[i] || ''); if (!m) return null; i++; if (m[1] === 'PREV') return { o: 2, u: 0 }; if (m[1] === 'GAP') return { u: 0 }; return m[1] === 'SK' ? { skipped: true } : { d: +m[1], ...(m[2] ? { w: m[2] } : {}), ...(behind ? { z: 1 } : {}) }; };
    const uses = t => (t.g ? t.g.reduce((a, x) => a + uses(x), 0) * (t.n || 1) : (t.p?.u ?? BUILTIN.get(t.s)?.use ?? 1) * (t.n || 1));
    const put = (s0, n, p, pl = null) => {
      if (pl?.skipped) { // back to a stitch passed over earlier in this row, or else in the row before
        let k = out.length - 1, back = 0; while (k >= 0 && out[k].s !== 'sk') back += uses(out[k--]); const gone = k >= 0 && out[k].at !== 'gap' ? out[k].back || 0 : 0;
        if (k >= 0 && out[k].at !== 'gap' && gone < out[k].n && !out.slice(k).some(t => t.n === 0)) { const many = Math.min(p?.k || n || 1, out[k].n - gone), s = many > 1 || !(n > 1) ? s0 : made.many(s0, n); if (!s) throw new Unread('too many in one'); const w = pl.w ? { w: pl.w } : {}; for (let j = 0; j < many; j++) out.push({ s, n: 1, p: { ...w, o: back + out[k].n - gone - j, u: 0 } }); out[k].back = gone + many; prev = { s: s0, n }; return; }
        pl = { d: 2, ...(pl.w ? { w: pl.w } : {}) };
      }
      into = p?.sp && !(pl?.d > 1) ? 'sp' : null; cur = pl; try { set(s0, n, p); } finally { into = null; cur = null; }
    };
    const set = (s0, n, p) => {
      let s = s0; const b = p?.blo || blo; if (b && s === 'sc') { if (!cur) s = b; } else if (b && !cur && /^(?:hdc|dc|tr|dtr)$/.test(s)) cur = { w: b === 'blsc' ? 'bl' : 'fl' };
      prev = { s: s0, n };
      if (s === 'sk') { const k = n || p?.k || 1; return push({ s, n: p?.sp > 1 ? k * p.sp : k }); }
      if (!p) return push({ s, n: n ?? 1 });
      if (p.blo && !(p.k || p.each || p.next || p.first || p.last || p.same || p.end || p.nth || p.sp || p.remaining || p.center || p.ring || p.hook)) return push({ s, n: n ?? 1 });
      if (p.ring) { info.ring = true; return push({ s, n: n ?? 1 }); }
      if (p.hook) { info.hook = p.nth || 2; const m = made.many(s, n ?? 1); if (!m) throw new Unread('too many in one'); return push({ s: m, n: 1 }); }
      if (s === 'ch' || s === 'picot') return push({ s, n: n ?? 1 });
      const single = BUILTIN.get(s)?.use === 1, m = n > 1 && single ? made.many(s, n) : s; if (!m) throw new Unread('too many in one');
      if (p.same) { const q = out.at(-1); if (q && !q.g && q.n && q.s !== 'sk' && q.s !== 'ch' && (cur || q.p)) return push({ s: m, n: 1, p: { ...cur, u: 0 } }); if (q && !q.g && q.n && q.s !== 'sk' && q.s !== 'ch') { if (--q.n === 0) out.pop(); const j = made.same([{ s: q.s, n: 1 }, { s: m, n: 1 }]); if (!j) throw new Unread('same stitch'); return push({ s: j, n: 1 }); } return push({ s: m, n: 1 }); }
      if (p.end && !p.k) return push({ s: p.each || (n ?? 1) === 1 ? m : s, n: p.each || (n ?? 1) === 1 ? 0 : n });
      if (p.each && !p.k && !p.next && !p.first && !p.last) return push({ s: m, n: 0 });
      if (p.remaining && !p.k) return push({ s: m, n: 0 });
      const k = p.k || 1, gap = p.sp > 1 ? p.sp - 1 : 0;
      if (gap) { if (k === 1) { push({ s: 'sk', n: gap, at: 'gap' }); return push({ s: m, n: 1 }); } return push({ g: [{ s: 'sk', n: gap, at: 'gap' }, { s: m, n: 1, at: 'sp' }], n: k }); }
      if (!single) return push({ s, n: n ?? 1 });
      if (n > 1 && (k === 1 || p.each)) return push({ s: m, n: k });
      return push(!n || n === 1 || n === k ? { s, n: k } : { s: m, n: k });
    };
    for (;;) {
      const w = T[i];
      if (w === undefined || w === ']' || w === ')') return out;
      if (/^[.,;@:]$/.test(w)) { i++; continue; }
      if (w === '[' || w === '(') {
        const round = w === '(', u = info.unk.length; i++; const g = seq(depth + 1); if (T[i] === ']' || T[i] === ')') i++;
        const star = T[i] === '@'; if (star) i++;
        const at = i, n = times(star);
        if (round && n === null && (info.unk.length > u || !g.length)) { info.unk.length = u; continue; } // a remark in parentheses
        if (!g.length) continue;
        if (n === null && /^(?:in|all)$/.test(T[i] || '')) {
          if (T[i] === 'all') i++; const p = placement();
          if (p?.ring) { info.ring = true; const t2 = times(false); if (t2 === null) out.push(...g); else out.push({ g: g.flatMap(x => (x.g ? Array(x.n || 1).fill(x.g).flat() : [x])), n: t2 }); continue; }
          if (p) { const pl = mark(), own = g.filter(x => x.p); if (own.length && !g.some(x => x.g || !x.n) && !(p.k > 1) && !p.each && !p.end) { let first = true; for (const x of g) for (let k = 0; k < x.n; k++) { if (x.s === 'ch' || x.s === 'sk') push({ s: x.s, n: 1 }); else { out.push({ s: x.s, n: 1, p: { ...pl, ...x.p, ...(first ? (p.sp > 1 ? { u: p.sp } : {}) : { u: 0 }) } }); first = false; } } continue; }
            cur = pl?.skipped ? { d: 2 } : pl; const j = g.some(x => x.g || !x.n) ? null : made.same(g); if (!j) throw new Unread('group'); const c4 = g.map(x => x.s + x.n).join(), corner = p.sp === 2 && (c4 === 'dc2,ch2,dc2' || c4 === 'dcinc1,ch2,dcinc1' || c4 === 'dc3,ch2,dc3' && false) ? 'corner' : p.sp === 2 && c4 === 'sc1,ch2,sc1' ? 'sccorner' : null; into = p.sp ? 'sp' : null; if (corner) push({ s: corner, n: p.each || p.end ? 0 : p.k || 1 }); else { if (p.sp > 1) push({ s: 'sk', n: p.sp - 1, at: 'gap' }); push({ s: j, n: (p.each && !p.k) || p.end ? 0 : p.k || 1 }); } into = null; cur = null; continue; }
          i = at;
        }
        if (n === null) { for (const t of g) push(t); continue; }
        const flat = g.flatMap(t => (t.g ? (t.n ? Array.from({ length: t.n }, () => t.g.map(x => ({ ...x }))).flat() : [null]) : [t])); if (flat.includes(null) || flat.some(t => !t.n && flat.length > 1)) { if (depth > 0) throw new Unread('nested'); info.inner = true; out.push({ g, n, inner: true }); continue; } if (flat.length > 200) { if (depth === 0 && n > 0 && n * g.length <= 60 && g.every(x => !x.g || (x.g.length <= 40 && x.g.every(y => !y.g)))) { for (let k = 0; k < n; k++) out.push(...structuredClone(g)); continue; } if (depth === 0 && n === 0) { info.inner = true; out.push({ g, n, inner: true }); continue; } throw new Unread('long'); }
        if (flat.length === 1) push({ s: flat[0].s, n: n === 0 ? 0 : (flat[0].n || 1) * n, ...(flat[0].at ? { at: flat[0].at } : {}), ...(flat[0].p ? { p: flat[0].p } : {}) }); else push({ g: flat, n });
        continue;
      }
      // "in the 2nd ch from the hook, work 1 sc" comes before its stitch; "and in each ch across" after it
      if (w === 'in' || w === 'each' || w === 'BLO' || w === 'FLO' || ((w === 'next' || w === 'same') && !isSt(T[i + 1] || ''))) {
        const p = placement(); if (!p) { i++; continue; } const pl = mark(); if (pl) p.pl = pl; let j = i; while (T[j] === ',' || quiet(T[j])) j++;
        const st = isSt(T[j] || '') || (num(T[j]) !== null && isSt(T[j + 1] || ''));
        if (p.blo && !p.k && !p.each && !p.hook) { blo = p.blo; if (!p.end) continue; }
        if (st && !(prev && p.each && p.end)) hold = p; else if (prev) put(prev.s, prev.n, p, p.pl); continue;
      }
      if (w === 'BACK' || w === 'FRONT') { behind = w === 'BACK'; i++; continue; }
      if (/^AT(?:SK|PREV|GAP|\d)/.test(w)) { i++; continue; }
      if (/^HOOK\d/.test(w)) { info.hook = +w.slice(4); i++; continue; }
      if (w === 'END' || w === 'around' || w === 'across') { i++; const q = out.at(-1); if (q && !out.some(t => !t.n)) q.n = q.g || q.n === 1 ? 0 : q.n; continue; }
      let n = num(w); if (n !== null) { i++; while (T[i] === 'more' || T[i] === 'normal') i++; if (!isSt(T[i] || '')) { info.unk.push(w); continue; } }
      const s = T[i]; info.words++;
      if (!isSt(s) && T[i + 1] === 'in' && /^(?:the|next|each|first|last|same|\d+)$/.test(T[i + 2] || '') && /^[a-z][a-z0-9/-]{1,11}$/.test(s) && !quiet(s) && !STEPS.has(s)) { i++; info.unk.push(s); (info.sub ??= new Set()).add(s); put('sc', n, placement()); continue; }
      if (!isSt(s)) { i++; if (s === 'ring') info.ring = true; else if (!quiet(s) && !/^(?:st|sts|ch|rs|ws|beg|times?|from|x|mm)$/.test(s)) info.unk.push(s); continue; }
      i++; if (NEAR[s]) info.near.add(NEAR[s]);
      const tog = /^(\w+?)(\d)tog$/.exec(s), id = tog ? made.tog(tog[1], +tog[2]) : ST[s]; if (!id) throw new Unread(s);
      while (/^(?:st|sts|stitch|stitches)$/.test(T[i] || '') && !tog) i++;
      if (n === null && num(T[i]) !== null && !/^(?:times?|x|more)$/.test(T[i + 1] || '') && (id === 'ch' || id === 'sk' || !isSt(T[i + 1] || ''))) { n = num(T[i]); i++; }
      if (id === 'sk') { const p = placement(); put('sk', n, p); hold = null; continue; }
      let p = null; if (/^(?:in|each|next|around|across|END|LAST\d+|BLO|FLO|same|to|the|first|last|remaining)$/.test(T[i] || '')) { const at = i; p = placement(); if (!p) i = at; }
      let pl = mark(); const post = postOf(s); const x = times(false);
      if (tog) { p = p?.end || (p?.each && !p.k) ? { end: true } : null; }
      if (hold) { p = p || hold; pl ||= hold.pl; hold = null; }
      let base = id; if (post && (id !== 'fpdc' && id !== 'bpdc' || pl)) { base = id === 'fpdc' || id === 'bpdc' ? 'dc' : id; pl = { ...pl, w: post }; }
      if (x !== null && x > 0) { const from = out.length, was = out.at(-1)?.n; put(base, n, p, pl); if (out.length > from) { const q = out.at(-1); if (q.n) q.n *= x; } else { const q = out.at(-1); q.n = was + (q.n - was) * x; } } else put(base, n, x === 0 && !p ? { end: true } : p, pl);
    }
  };
  const toks = seq(0); while (i < T.length) { i++; toks.push(...seq(0)); }
  return { toks, ...info };
}

// ---------- counting ----------
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sizeOf = (toks, sm) => { let use = 0, out = 0; const add = (t, k) => { if (t.g) return t.g.forEach(x => add(x, k * (t.n || 1))); const d = sm.get(t.s); if (d) { use += useOf1(t, sm) * (t.n || 1) * k; out += d.out.length * (t.n || 1) * k; } }; toks.forEach(t => add(t, 1)); return { use, out }; };
const hasFill = toks => toks.some(t => t.n === 0);
// Patterns say "3 dc in the next ch-2 space" and leave out the stitches passed on the way there.
// This follows the row before, stitch by stitch, and writes those in.
const outsOf = (toks, sm) => { const o = [], one = t => { const d = sm.get(t.s); for (const b of d?.out || []) o.push(b === 'ch' ? 'c' : 's'); }; const go = (l, in1) => { for (const t of l) for (let n = 0; n < (in1 ? t.n || 1 : t.n) && o.length < 3000; n++) if (t.g) go(t.g, true); else one(t); }; go(toks); return o; };
// tight: "3 dc in the next space" after skipping a group can be the gap between groups. over: "dc in next dc" steps over the chains between.
function follow(toks, prev, custom, tight = false, over = false) {
  const flat = toks.flatMap(t => t.g || [t]); let hop = false; if (!prev || !prev.includes('c') || !(over || flat.some(t => t.at === 'sp')) || toks.some(t => t.inner)) return null;
  const sm = stitchMap({ custom }), len = prev.length, add = (o, s, n, p) => { if (n <= 0) return; const q = o.at(-1); if (q?.s === s && same(q.p, p)) q.n += n; else o.push({ s, n, ...(p ? { p } : {}) }); };
  const step = (list, p) => { const o = []; for (const t of list) { if (t.at === 'gap') continue; const u = useOf1(t, sm);
    if (over && t.at !== 'sp' && u && !t.p) { for (let k = 0; k < t.n; k++) { for (let j = 0; j < u; j++) if (prev[p + j] === 'c' && !(u > 1 && j)) { let e = p + j; while (prev[e] === 'c') e++; add(o, 'sk', e - p); p = e; } add(o, t.s, 1); p += u; if (p > len) return null; } hop = t.s === 'sk'; continue; }
    if (t.at !== 'sp') { if (t.s !== 'ch') hop = t.s === 'sk'; add(o, t.s, t.n, t.p); p += u * t.n; if (p > len) return null; continue; }
    for (let k = 0; k < t.n; k++) { const was = hop; hop = false; if (tight && was && p && p <= len && prev[p] !== 'c' && prev[p - 1] !== 'c') { add(o, t.s, 1, { u: 0 }); continue; } let q = p; while (q < len && prev[q] !== 'c') q++; if (q >= len) return null; let e = q; while (prev[e] === 'c') e++; if (e - q < u) return null; if (u === 1) { add(o, 'sk', q - p); add(o, t.s, 1, { ...t.p, w: 'sp', ...(e - q > 1 ? { u: e - q } : {}) }); } else { add(o, 'sk', e - u - p); add(o, t.s, 1, t.p); } p = e; } } return { o, p }; };
  const free = toks.findIndex(t => t.n === 0), run = reps => {
    let p = 0; const out = [];
    for (const [i, t] of toks.entries()) {
      const g = t.g || [{ ...t, n: 1 }], n = i === free ? reps : t.g || t.at === 'sp' ? t.n : 1, its = []; if (!t.g && t.at !== 'sp' && i !== free) { const r = step([t], p); if (!r) return null; out.push(...r.o); p = r.p; continue; }
      for (let k = 0; k < n; k++) { const r = step(g, p); if (!r) return null; its.push(r.o); p = r.p; }
      if (!its.length) continue; const key = its.map(x => JSON.stringify(x)); let d = 1; while (d < n && !(n % d === 0 && key.every((x, k) => x === key[k % d]))) d++;
      const one = its.slice(0, d).flat(); if (d < n && one.length <= 200) out.push({ g: one, n: n / d }); else out.push(...its.flat());
    }
    return { p, out };
  };
  let best = null; for (let k = free < 0 ? 0 : 1; k < 400; k++) { const r = run(k); if (!r) break; best = r; if (free < 0) break; }
  if (!best || best.out.length > 240 || prev.slice(best.p).includes('c')) return null; if (best.p < len) best.out.push({ s: 'sk', n: len - best.p });
  return best.out;
}
const plainToks = toks => toks.map(t => { const { at, inner, back, ...x } = t; return x.g ? { ...x, g: plainToks(x.g) } : x; });
// Runs that repeat are written once, as a repeat inside the repeat
function fold(list, level = 0) {
  // nothing but the same few stitches over and over
  if (!level && list.length >= 6 && !list.some(t => t.g || !t.n)) for (let k = 2; k <= list.length / 3; k++) if (list.length % k === 0 && list.every((t, i) => JSON.stringify(t) === JSON.stringify(list[i % k]))) return [{ g: list.slice(0, k), n: list.length / k }];
  list = list.map(t => (t.g ? { ...t, g: fold(t.g, level + 1) } : t)); if (list.length < (level ? 5 : 13)) return list;
  const key = list.map(t => JSON.stringify(t)), out = [];
  for (let i = 0; i < list.length;) {
    let best = null; for (let d = 2; i + 2 * d <= list.length; d++) { const run = list.slice(i, i + d); if (run.some(t => !t.n) || level + 1 + depthOf(run) > MAX_DEPTH) break; let n = 1; while (i + (n + 1) * d <= list.length && key.slice(i, i + d).every((k, j) => k === key[i + n * d + j])) n++; const saved = (n - 1) * d; if (saved > 2 && saved > (best?.saved || 0)) best = { saved, d, n, run }; }
    if (best) { out.push({ g: best.run, n: best.n }); i += best.d * best.n; } else out.push(list[i++]);
  }
  return level && out.length === 1 ? list : out;
}
const small = (list, level = 0) => list.length <= (level ? 40 : 60) && list.every(t => !t.g || small(t.g, level + 1));
const deepIn = list => list.some(t => (t.g ? deepIn(t.g) : t.p?.d > 1 && t.p.u == null));
// A long stitch hides the one behind it. Some patterns say to skip that one, some take it as read, and some work into it as well.
function ways(toks) {
  if (!deepIn(toks)) return [toks]; const deep = t => t?.p?.d > 1 && t.p.u == null;
  const drop = side => { const go = list => { const q = list.map(t => (t.g ? { ...t, g: go(t.g) } : { ...t })); q.forEach((t, i) => { const k = q[i + side]; if (deep(t) && t.n && k?.s === 'sk' && !k.at && k.n >= t.n) k.n -= t.n, k.cut = true; }); return q.filter(t => !(t.cut && !t.n)).map(({ cut, ...t }) => t); }; return go(toks); };
  const free = list => list.map(t => (t.g ? { ...t, g: free(t.g) } : deep(t) && t.n ? { ...t, p: { ...t.p, u: 0 } } : t));
  return [toks, drop(1), drop(-1), free(toks)].filter((x, i, a) => a.findIndex(y => same(x, y)) === i);
}
// "sc in each stitch to the corner, corner" four times: how many stitches fit on each side?
function sides(toks, avail, custom, before) {
  const sm = stitchMap({ custom }), out = [], open = x => x.n === 0;
  for (const reps of [...new Set([before, 4, 6, 8, 3, 5, 12, 10, 2])].filter(Boolean)) {
    const fill = k => toks.flatMap(t => { if (!t.inner) return clone(t); const whole = t.g.map(x => ({ ...clone(x), n: open(x) ? k : x.n })).filter(x => x.n > 0); if (whole.reduce((a, x) => a + (x.g ? x.g.length * x.n : 1), 0) > 200) return Array.from({ length: t.n || reps }, () => clone(whole)).flat(); const g = t.g.flatMap(x => (x.g ? Array.from({ length: Math.min(open(x) ? k : x.n, 201) }, () => clone(x.g)).flat() : [{ ...x, n: open(x) ? k : x.n }])).filter(x => x.n > 0), q = []; for (const x of g) { if (q.at(-1)?.s === x.s && same(q.at(-1).p, x.p)) q.at(-1).n += x.n; else q.push(x); } return { g: q, n: t.n || reps }; });
    const a = sizeOf(fill(0), sm).use, b = sizeOf(fill(1), sm).use - a; if (b === 0 && a > 0) { if (a === avail) out.push(fill(0)); } else if (b > 0 && avail >= a) { const k = Math.floor((avail - a) / b), q = fill(k); if (q.length <= 240 && q.every(t => !t.g || (t.g.length && t.g.length <= 200))) out.push(q); }
    if (toks.every(t => !t.inner || t.n)) break;
  }
  return out;
}
function work(toks, avail, custom) {
  const sm = stitchMap({ custom }), c = compilePart(newPart({ start: { type: 'tube', n: avail }, rows: [{ seq: toks, c: 0, x: 1, note: '' }] }), sm, 1e5), r = c.rows[1], { sts, ch, gaps } = r ? tally(r) : { sts: 0, ch: 0, gaps: [] };
  return { row: r, used: r?.used ?? 0, sts, all: sts + ch, gaps, ok: !!r && r.used === avail, dense: r?.count ?? 0 };
}
const tall = n => (n >= 5 ? 'dtr' : n >= 4 ? 'tr' : n >= 3 ? 'dc' : 'hdc');
const mainOf = toks => { const n = {}, add = (t, k) => { if (t.g) return t.g.forEach(x => add(x, t.n || 20)); const b = BUILTIN.get(t.s)?.out[0]; if (b && b !== 'ch' && b !== 'slst') { const s = b === 'hdc' || b === 'dc' ? b : 'sc'; n[s] = (n[s] || 0) + (t.n || 20) * k; } }; toks.forEach(t => add(t, 1)); return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || 'sc'; };
const clone = t => structuredClone(t);

// ---------- the whole pattern ----------
const STOP = /^\W*(?:(?:[\w-]+ ){0,4}(?:stitch|crochet)|abbreviations?|materials?(?: needed| used| list| required)?|materialer|instructions?|patterns?|pattern info.*|gauges?|tension|sizes?|finished size|finishing|assembly|assembling.*|notes?|tips?|info.*|important.*|skill.*|page|questions.*|special (?:stitch|tech).*|yarn.*|hooks?|colou?rs?(?: used)?|measurements?|shaping|shape\b.*|you (?:will )?need.*|enjoy.*|video.*|how to.*|step.*|chart.*|key|diagram.*|say goodbye.*|happy.*|buy.*|hashtags.*|crochet|easy|beginner|intermediate|adult.*only|next|and|of|terms.*|tools.*|general.*|about.*|description.*|.*skill level.*|(?:crochet |worked )?in (?:the )?(?:rows|rounds?)\b.*|crochet in .*|(?:bernat|lily|red heart|caron|patons)\b.*|(?:photo |video )?tutorial.*|version .*|guide|pattern\W.*|round \d+|row \d+|(?:next|last|first) (?:row|round|rnd).*|shop kit.*|.*\d+ balls?\b.*|.*\b(?:ombres?|solids)\b.*|[a-z]{2,4}\d{3,}.*|\w+: .*|make a magic ring.*|work .*|please note.*|stitch markers?|sku.*|cont .*|proceed.*|sizes?\/.*|x®.*|main|(?:\w+ ){0,3}notes?|tapestry needle.*|.*(?:back|front) loops? only.*|scheme \d+.*|usage|important.*|ombres.*|rs of.*|set up .*|\d+\w\w rows?.*|from .*|continue.*|.*pattern)\W*$/i;
const NOTPART = /^(?:fasten|sew|weave|cut|stuff|fold|join|repeat|rep|turn|continue|cont|work|place|insert|attach|pull|with (?:rs|ws|right|wrong)|note|see|begin|start|leave|add|fill|change|do not|don't|now|finish|break|using|finally|use|make sure|for |the |this |you |if |when |place|remember|these|all sizes|both sizes|size |sizes |with |skip |miss |row |repeat|work |once |after |on |to |at |in |from |approx|alternat)/i;
const MAKE = /\(?\s*-?\s*(?:make|crochet|x|work)\s*:?\s*(\d+|two|three|four|five|six|both)\b(?:\s*(?:pcs|pieces|of (?:these|them)))?\s*\)?|\(?\b(\d+)\s*(?:x|pcs|pieces?|details?|times)\b\s*\)?/i;
function heading(line) {
  const l = line.replace(/^[*•\s]+/, ''); if (l.length > 74 || l.length < 2 || !/^[A-Z0-9"'(]/.test(l) || labelOf(l) && STITCHY.test(labelOf(l).rest)) return null;
  const bare = l.replace(/\(.*?\)/g, ' ').replace(MAKE, ' ').replace(/[,:-]?\s*\b(?:in|with|using)?\s*(?:colou?r|col\.?)\s*(?:no\.?\s*)?[a-z0-9]{1,3}\b.*$/i, ' ').replace(/\s*[,-]?\s*\bin \d+\b.*$/i, '').replace(/[:*•]+\s*$/, '').replace(/\s+-\s*$/, '').replace(/^\d+[.)]+\s*/, '').replace(/\s+/g, ' ').trim(), words = bare.split(' ').length;
  if (/^[A-Za-z]{1,5} - /.test(l) || /\b(?:terminology|abbreviations?)\b|^changing\b|^before\b|^(?:glossary|abbreviations?)\b|\bas follows\b|\bch ?\d|^stitches for\b|^(?:light|medium|(?:super )?bulky|(?:super )?chunky|worsted|aran|fine|sport|jumbo|dk)$/i.test(bare)) return null;
  if (/\b(?:and|or|of|the|a|an|with|to|for|in|from|your)$/i.test(bare)) return null; // half a sentence
  if (!/[a-z]{3}/i.test(bare) || /^[^a-z0-9"'(]/i.test(bare) || words > 7 || NOTPART.test(l) || /[.!?]$/.test(bare) && words > 3 || /^\d+[ .]/.test(bare) || /=|\bcm\b|\bmm\b|\d"/.test(l)) return null;
  if (/\b(?:sc|dc|hdc|htr|sts|ch|inc|dec|rnd|rnds|hook|yarn|page|cont|continued|\w+\d?tog|rep|repeat|times|pdf|skeins?|total|terms|downloads?|printable|newsletter|video|scissors|yardage|stitch or stitches)\b/i.test(bare)) return null;
  const caps = l === l.toUpperCase(), marked = /:\s*(?:-?\s*make.*)?$/i.test(l) || MAKE.test(l) || caps; if (!marked && (words > 5 || /[,;]/.test(bare) || !/^[A-Z]/.test(l))) return null;
  const mk = MAKE.exec(l), n = mk ? +(mk[1] ?? mk[2]) || { both: 2 }[(mk[1] || '').toLowerCase()] || NUMBER[(mk[1] || '').toLowerCase()] || 1 : 1;
  return { needs: n, name: (caps ? bare.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : bare).replace(/\.$/, ''), make: Math.min(12, n), stop: STOP.test(bare), marked };
}

const TAIL = /^\W*(?:stuff|fasten|fold|sew\b|attach|cut\b|insert|leave|weave|pm\b|place|break|do not|don't|note\b|see\b|add\b|fill|now\b|this\b|you\b|if\b|remove|pull|keeping|continue|rep(?:eat)?\.? (?:last|rows?|rnds?|rounds?|\d+(?:st|nd|rd|th)|the last)|change|the\b|use\b|put\b|start now|finish off|end off|when\b|remember|safety|we\b|here\b|quick)/i;
const REPEAT = new RegExp(`\\brep(?:eat)?\\.?\\s+(?:the\\s+)?(?:last\\s+(\\d+|two|three|four)?\\s*${LABEL_WORD}|(?:${LABEL_WORD}\\s*(\\d+)(?:\\s*(?:-|to|and|&)\\s*(\\d+))?|(\\d+)(?:st|nd|rd|th)(?:\\s*(?:-|to|and)\\s*(\\d+)(?:st|nd|rd|th))?\\s*${LABEL_WORD}))\\s*([^.;:]*)`, 'i');
const COLOR = [/\b(?:change|switch|continue|cont)(?: yarn| colou?r)? (?:to|with|in) (?:colou?r |col\.? |yarn )?(?:no\.? ?|#)?([a-z]+|\d+)\b/i, /\b(?:with|using|join|in) (?:colou?r |col\.? |yarn )(?:no\.? ?|#)?([a-z]|\d+|[a-z]{3,12})\b/i, /\b(?:with|using|join|in|begin in|start in) (MC|CC|[A-H]|\d{2,4})\b(?! ?(?:mm|cm|rows|sts?|times|sc|dc|hdc))/];
const colorIn = t => { for (const re of COLOR) { const m = re.exec(t); if (m && !/^(?:the|work|same|next|a|yarn|new|sl|sc|for|rs|ws|which|each|back|to|with)$/i.test(m[1])) return m[1].length < 3 ? m[1].toUpperCase() : m[1].toLowerCase(); } return null; };
// A color named in a sentence, such as "change to navy" or "using C2,"
// Which yarn a few words name: "B", "046 Old Rose", "smokey orange", "color 3"
function hueKey(s, loose) {
  s = String(s).replace(/^\W*(?:the )?(?:(?:colou?r|col|yarn|no|nr)\b\.?\s*[:#]?\s*)*/i, '').replace(/\s*\b(?:yarn|colou?r)\W*$/i, '').replace(/\W+$/, ''); let m;
  if (/^(?:MC|CC|[A-H]|C\d)$/i.test(s)) return s.toUpperCase(); if ((m = /^(\d{1,4})\b(?! ?(?:sc|dc|hdc|sts?|ch|mm|cm|x)\b)/.exec(s))) return m[1];
  const w = s.toLowerCase().split(/\s+/); if (w.length > 3 || !w.every(x => /^[a-z-]+$/.test(x))) return null; return Object.hasOwn(HUES, w.at(-1)) || (loose && s.length > 2 && !/^(?:of|your|any|each|as|see|used|change|changes|choice)$/.test(w[0])) ? w.join(' ') : null;
}
// A line that only says which yarn comes next
const OWNHUE = /^\W*(?:(?:change|switch|swap|go back)(?: back)?(?: the)?(?: yarn| colou?rs?)? to|join|attach|with|using|use|in|(?:start|begin|continue|work) (?:with|in)|(colou?r)\b\s*:?)\s+(.{1,34}?)\W*$/i;
const CHANGE = /\b(?:change|switch|swap|changing|switching)(?: back)?(?: the)?(?: yarn| colou?rs?)?(?: back)? to ([^.,;:()*]{1,30}?)(?= in (?:the )?last| at | for |\s*(?:[.,;:()*]|$))/gi;
// "12 sc, change to blue" changes the yarn for what follows, not for this round
function lateHue(src) {
  const m = [...src.matchAll(CHANGE)].at(-1); if (!m) return null; const before = src.slice(0, m.index), after = src.slice(m.index + m[0].length).replace(/^ in (?:the )?last [^.;,]*/i, ''), key = hueKey(m[1]);
  return key && /\d|\b(?:each|every|around|across)\b/i.test(before) && STITCHY.test(before) && !/\b(?:sc|dc|hdc|tr|htr|sts?|stitch(?:es)?)\b/i.test(after) ? { key, src: `${before} ${after}` } : null;
}
const sentenceColor = t => { const m = /\b(?:change|switch|swap)(?: back)? to (?:the )?(C\d|[a-z]+)\b/i.exec(t) || /\b(?:using|with|in) (C\d)(?= yarn|,)/i.exec(t); if (!m) for (const q of t.matchAll(/\b(?:using|with|in) (?:the )?((?:[a-z]+ ){0,2}?([a-z]+))(?= yarn|,| and\b|\.?$)/gi)) if (Object.hasOwn(HUES, q[2].toLowerCase())) return q[1].toLowerCase(); const c = m && (/^C\d$/i.test(m[1]) ? m[1].toUpperCase() : m[1].toLowerCase()); return c && (/^C\d$/.test(c) || Object.hasOwn(HUES, c)) ? c : null; };
const HUES = { white: '#ffffff', cream: '#fff4e0', ecru: '#f6e8cf', beige: '#d9c2a0', brown: '#8a5a3b', black: '#1c1a1e', grey: '#8d8a92', gray: '#8d8a92', red: '#cf2027', coral: '#ff7a59', orange: '#f58220', peach: '#ffc3a0', yellow: '#ffd43b', gold: '#e0a526', lime: '#b8d04a', mint: '#a8e0c0', green: '#3b9c45', teal: '#167c80', aqua: '#7fd4d9', turquoise: '#35c2c4', blue: '#2f78d0', navy: '#1d2b55', lilac: '#c8a9e0', lavender: '#c3b1e8', purple: '#7d45a8', pink: '#f59ab5', rose: '#e8517f', magenta: '#d42a8c', nude: '#eac4a6', skin: '#f0c9a4', tan: '#cfa77b', camel: '#c19a6b', caramel: '#b9773a', taupe: '#9a8877', sand: '#dcc9a3', ivory: '#fff8e7', mustard: '#d8a21b', salmon: '#fa8b76', olive: '#8a8b3a', plum: '#7a3b69', burgundy: '#7d1f34', silver: '#c0c3c9', charcoal: '#45474d' };
const SPARE = ['#e23d36', '#fff1da', '#5f8f4e', '#2f78d0', '#ffb11b', '#7d45a8', '#35c2c4', '#8a5a3b', '#f59ab5', '#1d2b55', '#a8e0c0', '#4a4750'];

function readGauge(all, terms) {
  const g = {}, wide = [], hooks = [...all.matchAll(/(\d+(?:[.,]\d+)?)\s*mm\b/gi)].filter(m => /hook|\bsize\b/i.test(all.slice(Math.max(0, m.index - 60), m.index + 30)) && !/eye|bead|nose|ring|ball/i.test(all.slice(m.index - 22, m.index + 22))).map(m => +m[1].replace(',', '.')).filter(n => n >= 0.6 && n <= 25);
  if (hooks.length) g.hook = hooks[0];
  const w = [[/super bulky|super chunky|#6\b/i, 6], [/\bjumbo\b/i, 7], [/\bbulky\b|\bchunky\b/i, 5], [/\bworsted\b|\baran\b/i, 4], [/\bdk\b|light worsted|double knit/i, 3], [/\bsport\b/i, 2], [/fingering|\bsock\b|\b8\/4\b|4 ?ply/i, 1]].find(([re]) => re.test(all));
  g.yarn = w ? w[1] : g.hook ? YARNS.reduce((a, y) => (Math.abs(y.hook - g.hook) < Math.abs(a.hook - g.hook) ? y : a)).id : 4;
  const std = YARNS[g.yarn], us = s => (terms === 'UK' ? UK[s] || s : s); let st = std.st, rows = std.rows, said = false;
  const m = /(\d+(?:\.\d+)?)\s*(sc|hdc|dc|htr|tr|sts?|stitches)\b[^=\n]{0,24}?(?:and|x|by|,|\+|&)\s*(\d+(?:\.\d+)?)\s*(?:rows?|rnds?|rounds?|r)\b[^=\n]{0,24}=\s*(?:about |approx\.? )?(\d+(?:\.\d+)?)\s*(cm|"|in)?/i.exec(all);
  if (m) { const cm = /cm/i.test(m[5] || '') || (!m[5] && +m[4] === 10) ? +m[4] : +m[4] * 2.54, near = all.slice(m.index, m.index + 110), s = us((/^st/i.test(m[2]) ? /\bin (hdc|dc|sc|htr|tr)\b/i.exec(near)?.[1] || 'sc' : m[2]).toLowerCase()), k = { sc: 1, hdc: 1.5, dc: 2, tr: 3 }[s] || 1; const a = (+m[1] * 10) / cm, b = (+m[3] * 10 * k) / cm; if (a >= 2 && a <= 60 && b >= 2 && b <= 70) { st = a; rows = b; said = true; if (s === 'hdc' || s === 'dc') g.in = s; if (/\bin\s+(?:the )?pat/i.test(near)) wide.push(b / k); } }
  // no gauge given: a hook that isn't the usual one for the yarn changes the size of the stitches
  else if (g.hook) { const k = Math.min(1.6, Math.max(0.65, std.hook / g.hook)); st *= k; rows *= k; }
  const r1 = x => Math.round(x * 10) / 10; return { gauge: { yarn: g.yarn, st: r1(st), rows: r1(rows), hook: g.hook || std.hook, ...(g.in ? { in: g.in } : {}) }, said, deep: wide[0] ? 10 / wide[0] : 0 };
}

// Returns { title, terms, gauge, saidGauge, sizes, sizeNames, size, parts, custom, colors, counts }
export function readPattern(text, opts = {}) {
  // every way of looking at the layout gets a try, and the one that reads best is kept
  text = String(text); const flat = /\t/.test(text) ? text.replace(/\t/g, ' ') : null, tries = [flat ?? text, flat !== null && text, relay(text), flat !== null && relay(flat)].filter(t => typeof t === 'string');
  const score = r => r.counts.ok * 3 + r.counts.check - r.counts.guess * 0.25; let best = null; for (const t of new Set(tries)) { const r = readText(t, opts); if (!best || score(r) > score(best)) best = r; } return best;
}
// "Fsc 27" or "27 fdc": a first row made without a chain. Same stitches as a chain with a row worked into it.
const BASE = { sc: [1, '2nd'], hdc: [2, '3rd'], dc: [3, '4th'] };
const ground = t => t.replace(/\bfoundation (single|half[- ]double|double) crochets?\b/gi, (m, a) => `foundation ${/^s/i.test(a) ? 'sc' : /^h/i.test(a) ? 'hdc' : 'dc'}`).replace(/^[^\S\n]*#{1,6}[^\S\n]+/gm, '').replace(/^[^\S\n]*(\*\*|__)([^*_\n]{2,60})\1[^\S\n]*$/gm, '$2')
  // "UK 6.)": the language printed at the edge of the page
  .replace(/^[^\S\n]*(?:UK|US|GB|EN|ENG)[^\S\n]+(?=\d{1,3}[^\S\n]*(?:\.|\)|-))/gm, '')
  .replace(/\n\s*OR\s*\n\s*f(?:sc|dc|hdc)\b[^\n]*/gi, '\n')
  // "Round 3 color B" or "Round 3 - Color B" on a line of its own, with the stitches underneath
  .replace(/^([^\S\n]*\W?(?:rounds?|rnds?|rows?)\.?\s*\d{1,3})\s*[-–—:,(]*\s*(colou?r \w{1,12})\)?\s*:?[^\S\n]*\n+(?=\s*\S)/gim, '$1: With $2, ')
  .replace(/\bMC(?=,? (?:ch|chain) ?\d|,? \d+ (?:sc|dc|hdc))(?=[^\n]{0,80}\b(?:circle|ring|mc)\b)/g, 'magic ring').replace(/\b(\d+ (?:sc|hdc|dc|tr)) in(?:to)? (?:the )?circle\b/gi, '$1 in ring')
  .replace(/^([^\S\n]*\W?(?:rows?|r)\.?\s*\d{1,3})\s*(?:--+|—)\s*/gim, '$1: ')
  .replace(/^([^\S\n]*\W?(?:(?:(?:foundation|base|set-?up) )?(?:row|r)\.?\s*1?|1(?=\s*[).:]))\s*(?:\([^)\n]{1,14}\))?\s*[-–—:.)]*\s*(?:(?:with|using|in) [\w ]{1,20}[,:] *)?)(?:work )?(?:(\d{1,3}) )?f(?:oundation )?(sc|hdc|dc)s?(?: (\d{1,3}))?\b(?!\s*\d)([^\n]*)(?:\n\s*OR\s*\n[^\n]*(?:\n(?!\s*\n|\W*(?:rows?|r)\s*\d)[^\n]*)*)?/gim, (m, lab, a, st, b, rest) => { const n = +(a || b); if (!n) return m; const [k, nth] = BASE[st.toLowerCase()]; return `${/\d/.test(lab) ? lab : 'Row 1: '}ch ${n + k}, ${st.toLowerCase()} in ${nth} ch from hook and in each ch across. (${n} sts)`; });
// Some files give the whole pattern twice, in UK and in US terms. One is enough.
function oneVersion(text) {
  const ls = text.split('\n'), at = []; ls.forEach((l, i) => { const uk = /\b(?:UK|U\.K\.?|british)\b/i.test(l), us = /\b(?:US|U\.S\.?|american)\b/.test(l) || /\bamerican\b/i.test(l); if (uk !== us && l.trim().length < 60 && /\b(?:terms?|terminology|version|pattern|instructions)\b/i.test(l)) at.push([i, uk ? 'UK' : 'US']); });
  const part = at.map(([i, k], n) => ({ k, a: i, b: at[n + 1]?.[0] ?? ls.length })).map(s => ({ ...s, n: ls.slice(s.a, s.b).filter(l => labelOf(l.trim()) && STITCHY.test(l)).length })).filter(s => s.n > 1);
  if (!part.some(s => s.k === 'UK') || !part.some(s => s.k === 'US')) return null; for (const s of part) if (s.k === 'UK') ls.fill('', s.a, s.b); return ls.join('\n');
}
// A heading with its yarn on the line below: "Wings", then "Light Grey, make 2"
function underName(lines) {
  lines.forEach((l, i) => {
    const m = /^\W*([A-Z][a-z]+(?: [A-Z]?[a-z]+){0,2})\W*?(?:\(?\bmake (\d+|two)\b\)?)?\W*$/i.exec(l); if (!m || !m[1].split(' ').every((w, k, a) => (k < a.length - 1 ? /^(?:light|dark|pale|deep|bright|dusty|baby|sky|old|medium)$/i.test(w) || Object.hasOwn(HUES, w.toLowerCase()) : Object.hasOwn(HUES, w.toLowerCase())))) return;
    let k = i - 1; while (k >= 0 && !lines[k] && i - k < 3) k--; const up = lines[k]; if (k < 0 || !up || !/^[A-Z][A-Za-z' ()&-]{1,32}:?$/.test(up) || labelOf(up) || STITCHY.test(up) || !heading(up) || Object.hasOwn(HUES, up.toLowerCase()) || !lines.slice(i + 1, i + 6).some(x => x && labelOf(x))) return;
    lines[k] = m[2] ? `${up.replace(/:$/, '')} (make ${m[2]})` : `${up.replace(/:$/, '')}:`; lines[i] = `Color: ${m[1]}`;
  }); return lines;
}
// A copyright line from the foot of the page that landed in the middle of a round
const FOOT = /\bNo (?:pattern|part|portion)[^.\n]{0,60}\bmay be (?:reproduced|copied)[^.]{0,120}?(?:including|permission|means)\b[,.]?/gi;
function readText(text, { size = 0, name = '', on = null } = {}) {
  text = ground(String(text)).replace(FOOT, ' '); const once = oneVersion(text); if (once) text = once;
  const lines = underName(toLines(text)), all = lines.join('\n'), k = countSizes(all), names = sizeNames(lines, k); size = Math.min(size, k - 1);
  // says so itself, and mostly uses dc: a US pattern can mention UK terms in a conversion table
  const uses = re => (all.match(re) || []).length, told = /\b(?:uses?|using|written in|all in) (?:british|uk) (?:crochet )?(?:terms|terminology)/i.test(all) && uses(/(?:\b|\d)sc\b/gi) * 4 < uses(/(?:\b|\d)dc\b/gi);
  const terms = on ? on.terms : told || !/\bsc\b|single crochet|sc2tog|\bhdc\b|half double/i.test(all) && (/\bhtr\b|half treble|\bUK\b|\btension\b|\bdc2tog\b|\bdc 2 tog|(?:ring|mr) with \d+ dc|\b6 dc (?:in|into)\b|\b1\W{1,3}6 dc\b/i.test(all)) && !/\bch ?-?3\b[^.\n]{0,24}(?:counts? as|stands? for|=)[^.\n]{0,14}\bdc\b/i.test(all) && /\bdc\b|double crochet/i.test(all) ? 'UK' : 'US';
  const ownSt = ownStitches(all); const { gauge, said: saidGauge, deep: rowDeep } = readGauge(all, terms), made = new Made(on?.custom), parts = [], palette = [];
  let part = null, cur = null, preface = [], title = null, block = null, off = false, blanks = 0;
  const color = key => { if (!key) return null; let i = palette.indexOf(key); if (i < 0) { if (palette.length >= 12) return 11; palette.push(key); i = palette.length - 1; } return i; };
  const begin = (h, auto) => { part = { name: h?.name || `Part ${parts.length + 1}`, make: h?.make || 1, auto: !h, rows: [], preface: preface.join(' ') }; parts.push(part); if (auto) part.auto = true; };
  // a square written one side at a time is read as a whole, and its lines are left out of what follows
  const sq = readSides(lines, terms, { canon, parse: t => parseRow(stars(t), made).toks, same: g => made.same(g), def: s => stitchMap({ custom: made.list }).get(s), color: t => colorIn(t) || sentenceColor(t) });
  if (sq) for (const [a, b] of sq.used) lines.fill('', a, b + 1);
  const heads = []; let lastHead = null, since = 99; const twoLayer = (all.match(/\bdc ?\((?:f|b|v)\)|\([fb]\)\d|\b(?:drop )?[AB][- ]colou?red yarn/gi) || []).length > 20;
  let hue = null; for (const [li, raw] of lines.entries()) {
    if (!raw) { blanks++; continue; }
    let line = raw; since++;
    const only = k > 1 && ONLY.exec(line);
    if (only) { if (/^(?:all|both)/i.test(only[1])) { block = null; off = false; cur = null; line = line.slice(only[0].length); } else if (/only|size/i.test(only[0]) && only[2]) { const ids = names.map((n, i) => (only[2].includes(n) ? i : -1)).filter(i => i >= 0); block = ids.length ? ids : null; off = !!block && !block.includes(size); cur = null; line = line.slice(only[0].length); } if (!line) { continue; } }
    // "(make 2)" under the heading, and a line that only names a yarn
    if (lastHead && !lastHead.stop && !cur && since > 1) { const m = /^\W*(?:make|crochet|work)\s*:?\s+(\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|twelve|both)\b(?! ?(?:sc|dc|hdc|ch|st|row|r(?:ou)?nd))[^.\n]{0,24}\W*$/i.exec(line); if (m && lastHead.make === 1 && lastHead !== part?.head) { lastHead.make = +m[1] || (/both/i.test(m[1]) ? 2 : NUMBER[m[1].toLowerCase()]) || 1; continue; } }
    { const m = OWNHUE.exec(line), key = m && hueKey(m[2], !!m[1]); if (key && !STITCHY.test(line)) { if (cur && !cur.text.trim()) cur.hue = key; else hue = key; continue; } }
    // "... between / rnds 18 - 19, 7 sts apart": the end of a sentence that began on the line above
    const midway = /^\W*(?:rounds?|rnds?|rows?)\b/.test(line) && /\b(?:between|of|to|from|on|in|at|and|until|after|before|over|around|through|by|for|with|last|next|previous|the|these|repeat|rep|as|past|during)\s*$/i.test(lines[li - 1] || '');
    const lab = midway ? null : labelOf(line), num = lab && !lab.next, body = lab ? lab.rest : '';
    let isRow = !!lab && (STITCHY.test(body) || /\brep(?:eat)?\b|\bas (?:row|rnd|round|\d)/i.test(body) || /^\W*$/.test(body) && !lab.num);
    if (!isRow && num && !lab.num && /[:.]\s*$/.test(line.slice(0, line.length - body.length)) && STITCHY.test(lines.slice(li + 1, li + 3).filter(l => l && !labelOf(l)).join(' '))) isRow = true; // the stitches start on the next line
    if (!isRow && num && lab.num && lab.a === part?.rows.at(-1)?.b + 1 && since < 14 && /^\W*note\b/i.test(body) && STITCHY.test(lines.slice(li + 1, li + 5).filter(Boolean).join(' '))) isRow = true;
    if (isRow && lab.num) { const at = part?.rows.at(-1)?.b; isRow = lab.a === 1 ? /\b(?:\d*\s*(?:sc|dc|hdc|ch|htr|tr)\d*|ring|mr|mg|magic|chain|cast|foundation|f(?:sc|dc|hdc))\b/i.test(body) : at !== undefined && lab.a > at && lab.a <= at + 6 && since < 40; if (/^\W*(?:insert|pull|sew|now|using|take|put|find)\b/i.test(body) && !/\b\d+ (?:sc|dc|hdc|htr|tr|ch)\b/i.test(body)) isRow = false; }
    if (!isRow && num && part && !off && /^\W*(?:rows?|rnds?|rounds?)\b/i.test(lab.text) && part.rows.length && (lab.a === part.rows.at(-1).b + 1 || (lab.a > part.rows.at(-1).b && lab.a < part.rows.at(-1).b + 9 && /:\s*$/.test(line.slice(0, line.length - body.length)))) && since < 40) isRow = true; // a numbered row in words we don't know is still a row
    if (isRow && lab.next && !part) isRow = false;
    // "round 74: ..." inside round 75 says where to work, it isn't a new row
    if (isRow && num && cur && lab.a > 1 && lab.a <= cur.b && /^\W*rounds?\b/.test(line)) { if (cur.text.length < 1400) cur.text += ` ${body}`; continue; }
    if (isRow) {
      const last = part?.rows.at(-1), after = num && part?.rows.length && part.rows.every(r => r.setup), again = num && last && !after && lab.a <= Math.max(...part.rows.map(r => r.b || 0)) && !(twoLayer && lab.a === last.b);
      if (!part || (num && lab.a === 1 && part.rows.length && !after) || again || (lastHead && !lastHead.stop && lastHead !== part.head && (lab.a === 1 || lab.next === undefined && lab.a <= 2))) {
        if (off && !(num && lab.a === 1)) continue; // rows of another size
        const h = lastHead && !lastHead.stop ? lastHead : null; begin(h && h !== parts.at(-1)?.head ? h : null, !h); part.head = h; if (part.auto && parts.length > 1 && parts.at(-2).head === h && h) { part.name = `${h.name} ${parts.filter(p => p.head === h).length}`; part.make = h.make; part.auto = false; }
      }
      preface = []; if (off) { cur = null; continue; }
      cur = { a: lab.setup ? 0 : lab.a, b: lab.setup ? 0 : lab.b, setup: lab.setup, next: lab.next, alt: lab.alt, flat: lab.flat, label: lab.text.replace(/\s*[:.]+$/, ''), text: body, block, hue }; hue = null; part.rows.push(cur); since = 0; blanks = 0; continue;
    }
    if (off) continue;
    if (lastHead && !lastHead.stop && !cur && lastHead !== part?.head) lastHead.said = `${lastHead.said || ''} ${line}`.slice(0, 700);
    const h = heading(line);
    const done = cur && takeCount(cur.text).n !== null && /[.)\]]\s*$/.test(cur.text);
    if (h && (!cur || done || h.marked || /[.)]\s*$/.test(cur.text) && blanks)) { if (!title && !h.stop && !parts.length && !/\b(?:stuff|designs?|studios?|creations|crafts?)$/i.test(h.name)) title = h.name; if (!(h.stop && lastHead && !lastHead.stop && !lastHead.used)) lastHead = h; if (!h.stop) heads.push(Object.assign(h, { after: parts.length })); hue = null; const base = cur ? null : preface.findLast(l => /^.{0,50}\b(?:ch|chain|cast on) ?\d+(?: ?sts?| stitches)?\W*$/i.test(l)); cur = null; preface = base ? [base, line] : [line]; blanks = 0; continue; }
    if (cur && cur.text.length < 1400 && !(done && /^[A-Z•]/.test(line))) { cur.text += (/[a-z]-$/.test(cur.text) ? '' : ' ') + line; } else { if (cur) { cur.tail = `${cur.tail || ''} ${line}`; } preface.push(line); if (preface.length > 14) preface.shift(); if (cur && blanks) cur = null; }
    blanks = 0;
  }
  // ---------- work out each part ----------
  // Rounds from a ring make a toy or a hat, but in a blanket they make a square or a flat circle
  const flatWork = /blanket|afghan|\bthrow\b|granny|motif|\bsquares?\b|doil(?:y|ies)|coaster|mandala|hexagon|potholder|dishcloth|washcloth|\brug\b|placemat|table ?runner|bedspread|coverlet/i;
  const about = `${name} ${title || ''} ${lines.filter(Boolean).slice(0, 12).join(' ')}`;
  const flatDoc = flatWork.test(about) || ((all.match(new RegExp(flatWork.source, 'gi')) || []).length > 3 && !/amigurumi|\bstuff(?:ing|ed)?\b|fiberfill|safety eyes/i.test(all));
  const lies = (res, was) => {
    if (res.form === 'square' && res.rows.slice(1).every(r => r.status === 'ok')) return 'square';
    const rows = compilePart({ ...newPart({ start: res.start }), rows: res.rows }, stitchMap({ custom: made.list }), 9000).rows.slice(1), sure = res.rows.flatMap(r => (r.loop ? [] : Array(r.x).fill(r.status !== 'guess'))), n = rows.length;
    const corners = r => { const t = tally(r).gaps, g = Math.max(0, ...t), m = Math.max(0, ...r.legs.map(l => l.multi || 0)); return (g > 1 && t.filter(x => x === g).length === 4) || (m > 2 && r.legs.filter(l => l.multi === m).length === 4); };
    const seen = rows.filter((r, i) => sure[i] !== false), four = seen.filter(corners).length, grows = rows.filter((r, i) => !i || r.count > rows[i - 1].count).length;
    if (n > 1 && four >= 2 && four >= seen.length * 0.6 && grows >= n * 0.7) return 'square';
    const cornered = res.rows.filter(r => !r.loop && /\bcorners?\b/i.test(r.src || '')).length; // corners in words, even where the stitches weren't understood
    if (n > 2 && /square/i.test(`${was} ${about}`) && cornered >= Math.max(2, res.rows.length * 0.3) && /\bcorners?\b/i.test(res.rows.filter(r => !r.loop).slice(-2).map(r => r.src).join(' ')) && rows.at(-1).count >= 12) return 'square';
    const solid = /\b(?:head|body|bod(?:y|ies)|legs?|arms?|ears?|tail|nose|muzzle|snout|feet|foot|hands?|paws?|beak|hat|beanie|sleeves?|sock|horns?|hair|ball|pillow|cushion|bag|basket|sweater|cap|crown|sides?)\b/i.test(was);
    return !solid && !res.stuff && (flatWork.test(was) || /\b(?:flower|petals?|leaf|leaves|circle|applique|octagon|sun|star|heart)\b/i.test(was) || flatDoc) && (n < 4 || (grows >= n * 0.5 && rows.at(-1).count >= 0.6 * Math.max(...rows.map(r => r.count)))) ? 'disc' : 'round';
  };
  const out = [], skipped = [], asked = [], pats = new Map(); let lastNo = 0, left = null;
  for (const p of parts) {
    let res = { name: (/[a-z]/.test(p.name) ? p.name : p.name.toLowerCase().replace(/[a-z]/, m => m.toUpperCase())).slice(0, 40), make: p.make, mode: 'round', form: 'round', start: null, join: false, stuff: /stuff|fill|filling/i.test(p.rows.map(r => r.text + (r.tail || '')).join(' ')), rows: [], notes: [] };
    let avail = null, c = color(colorIn(p.preface) || sentenceColor(p.preface)) ?? null, gap = 1, flatVotes = 0, turns = 0, pending = null, lastReps = 0, before = null; const byNo = new Map();
    const pre = canon(pickSize(p.preface, k, size, null), terms), chain = t => { const m = [...t.matchAll(/\bch (\d+)\b|\bcast on (\d+)/g)].at(-1) || [...t.matchAll(/\b(\d+) ch\b/g)].at(-1); return m ? +(m[1] ?? m[2]) : 0; };
    pending = chain(pre); let closed = /join[^.]*(?:ring|round|circle|first ch|slst)|form (?:a )?(?:ring|circle)/.test(pre) && pending > 5;
    // "ch 4, join to form a ring": the first round goes into a ring of chains, not a magic ring
    let loop = /join[^.]*(?:ring|round|circle|first ch|slst)|slst[^.]*(?:ring|circle|first ch)|form (?:a )?(?:ring|circle|loop)/.test(pre) || /\bjoin\b[^.]*\b(?:ring|circle|loop|first)\b|\b(?:sl ?st|ss|slip stitch)\b[^.]*\b(?:ring|circle|loop|first)\b/i.test(p.preface) ? pending : 0;
    if (on && !on.first) { res.start = { type: 'tube', n: on.n }; res.mode = on.mode; avail = on.n; before = on.outs; } const first0 = res, thru = new Map(); let then = null; let raw = null; const add = (row, src, status, why) => { res.rows.push(Object.assign(row, { raw: row.raw ?? raw, src, status, why })); };
    // a repeated row meets a slightly different row below, so its spaces are looked up again
    const refit = (x, s) => { if (!x.raw || !before || work(s, avail, made.list).ok) return s; const from = res.mode === 'flat' ? [...before].reverse() : before; if (x.raw.toks.some(t => t.inner)) { const z = sides(clone(x.raw.toks), avail, made.list, points(x.raw.src || '')).find(q => work(q, avail, made.list).ok); if (z) return fold(plainToks(z)); } for (const t of [x.raw.lead >= 2 && [{ s: tall(x.raw.lead), n: 1 }, ...clone(x.raw.toks)], x.raw.toks]) { const z = t && follow(clone(t), from, made.list); if (z && work(z, avail, made.list).ok) return z; } return s; };
    const whole = res.name; let pieces = 1;
    const points = s => { const b = before && /\bmarked (?:dc|sc|hdc|st)/i.test(s) ? before.join('').match(/c+/g) : null; if (!b) return lastReps; const top = Math.max(...b.map(x => x.length)), n = b.filter(x => x.length === top).length; return n > 2 && n < 40 ? n : lastReps; }; // how many spaces the row below has to work into
    const keep = () => {
      Object.assign(res, { from: p, head: p.head, base: whole });
      // a part nobody could draw from still comes in when its rounds are plainly crochet: flagged, with the pattern's own words on every one
      const real = res.rows.filter(r => !r.loop && STITCHY.test(r.src || '') && /\d|each|around|across|rep/i.test(r.src || '')).length, sure = res.rows.some(r => r.status === 'ok');
      const lost = !res.start || !res.rows.length || (!sure && real < 2 && (res.start.n <= 2 || res.rows.every(r => r.status === 'guess')));
      if (lost) { if (p.head && !skipped.includes(res.name)) skipped.push(res.name); return; }
      if (res.mode === 'round' && res.start.type === 'ring' && res.rows.length === 1 && res.rows[0].status === 'guess') return;
      // a border goes round a finished piece, which can't be drawn on its own
      if (res.mode === 'round' && /^(?:\w+ ){0,2}(?:border|edging)s?\b/i.test(res.name) || /\b(?:across|along|around) (?:each|every|all) (?:the )?squares?\b|\b(?:around|round) the (?:whole |entire |outside of the )?(?:blanket|afghan)\b/i.test(res.rows[0]?.src || '')) { res.border = true; if (res.start.type === 'ring') { res.start = { type: 'tube', n: Math.max(3, res.start.n) }; } out.push(res); return; }
      if (res.mode === 'round' && (res.start.type === 'ring' || res.start.n <= 12)) res.form = lies(res, whole);
      if (res.mode === 'flat' && flatVotes < 0 && !turns) res.mode = 'round', res.start.type = 'tube';
      // sections of one piece that follow on, such as "Shape top", are kept as their own part
      out.push(res);
    };
    const steps = [];
    // "Rows 2-5 create the pattern. Repeat the pattern 3 more times."
    const PATROWS = /\brows? (\d+)\s*(?:-|to|and|&)\s*(\d+) (?:create|form|make|are|set|establish)\w* (?:the |a |this )?(?:\w+ )?(?:pattern|pat|repeat)\b[^.\n]*\.?/i; let pat = null;
    if (p.rows[0]?.a) { const a = p.rows[0].a; if (a > 1 && lastNo && a > lastNo + 1 && a < lastNo + 40) for (let n = lastNo + 1; n < a; n++) res.notes.push(n); else if (a > 1 && a < 9 && a !== lastNo + 1) for (let n = 1; n < a; n++) res.notes.push(n); } lastNo = p.rows.findLast(r => r.b)?.b || 0;
    for (const r of p.rows) {
      for (const key of ['text', 'tail']) if (r[key]) { const m = PATROWS.exec(r[key]); if (m) { pat = [+m[1], +m[2]]; r[key] = r[key].replace(PATROWS, ' '); } if (pat) r[key] = r[key].replace(/\brep(?:eat)?\.? (?:the |this )?(?:pat(?:tern)?)(?: rows?| repeat)?\b/gi, `Repeat rows ${pat[0]}-${pat[1]}`); }
      const t0 = pickSize(r.text, k, size, r.block);
      if (r.alt) r.every = true;
      const prev = steps.at(-1); if (r.a && prev?.b && r.a > prev.b + 1) { const alt = steps.find(s => s.every); for (let n = prev.b + 1; n < r.a; n++) if (alt && (n - alt.a) % 2 === 0) steps.push({ ...alt, a: n, b: n, every: false, label: `${alt.label.replace(/\d.*/, '')}${n}`.trim(), text: alt.text, t0: alt.t0, copyOf: alt.a }); else res.notes.push(n); }
      steps.push({ ...r, t0 });
    }
    const emit = (toks, o) => { // one design row
      const w = work(toks, avail, made.list); avail = w.dense; before = w.row ? outsOf(w.row.tokens, stitchMap({ custom: made.list })) : null; gap = w.gaps.length ? Math.max(1, Math.round(w.gaps.reduce((a, b) => a + b, 0) / w.gaps.length)) : 1; return w;
    };
    const repeatRows = (from, times, label, src, status, why, cc) => { // rows already read, worked again
      // a copy is only as sure as the row it copies
      const same = status === 'ok' && from.some(x => x.status !== 'ok'); if (same) { status = 'check'; why = 'Repeats a row that needs checking.'; }
      const seqs = from.map(x => clone(x.seq)); let n = 0;
      const tailRows = res.rows.slice(-from.length); if (times > 1 && from.length > 1 && tailRows.every((x, i) => x === from[i] && x.x === 1 && !x.loop)) {
        let a = avail, fits = true; for (const s of seqs) { const w = work(s, a, made.list); if (!w.ok) fits = false; a = w.dense; } if (fits && a === avail) { res.rows.push({ loop: from.length, x: Math.min(200, times), copy: same, c: 0, label, src, status, why, sts: from.at(-1).sts, seq: [] }); return times * from.length; } }
      for (let t = 0; t < times && n < 160; t++) { let bad = false; for (const [q, s0] of seqs.entries()) { const last = res.rows.at(-1), s = refit(from[q], s0), w = emit(s, {}); n++; if (!w.ok) bad = true; if (last && !last.loop && (t > 0 || q > 0) && (from.length === 1 || last.c === (cc ?? from[q].c)) && JSON.stringify(last.seq) === JSON.stringify(s) && last.src === src) { last.x++; continue; } add({ seq: clone(s), x: 1, raw: from[q].raw, c: cc ?? from[q].c, copy: same || t > 0 || q > 0, label: t === 0 && q === 0 ? label : '', sts: w.sts }, src, w.ok ? status : 'check', w.ok ? why : `Doesn’t fit the row before it when repeated${times > t + 1 ? `, so ${times - t - 1} more repeat${times - t > 2 ? 's are' : ' is'} left out` : ''}.`); if (bad) break; } if (bad) break; if (!t && times > 2 && from.length > 1 && !same) { const last = res.rows.slice(-from.length); if (last.length === from.length && last.every(x => x.x === 1 && !x.loop)) { let a = avail, fits = true; for (const x of last) { const w = work(x.seq, a, made.list); if (!w.ok) fits = false; a = w.dense; } if (fits && a === avail) { res.rows.push({ loop: from.length, x: Math.min(200, times - 1), copy: false, c: 0, label: '', src, status, why, sts: last.at(-1).sts, seq: [] }); return times * from.length; } } } }
      return n;
    };
    const flatRows = () => { const o = []; for (const r of res.rows) if (r.loop) { const src = o.slice(-r.loop); for (let k = 0; k < r.x; k++) o.push(...src); } else for (let k = 0; k < r.x; k++) o.push(r); return o; };
    for (const r of steps) {
      raw = null; const src = r.t0.trim().replace(/([a-z\d)\]}*"])\s+(?=(?:The|Fill|Add|Insert|Stuff|Sew|Cut|Fold|Fasten|Place|Attach|Embroider|Now|Put|See|Weave|Break|Flatten|UK (?=[A-Z])) )/g, '$1. '), label = r.label; if (then) { c = color(then); then = null; } if (r.hue) c = color(r.hue); const late = lateHue(src), cc = colorIn(late?.src ?? src) || sentenceColor(late?.src ?? src); if (cc) c = color(cc); if (late) then = late.key; let times = r.next ?? r.b - r.a + 1;
      const took = takeCount(src); let stated = took.n, main = took.before, tail = `${took.after} ${r.tail || ''}`;
      const atEnd = stated !== null && times > 1 && /\b(\d+) [a-z]+\.? (?:at|by) (?:the )?end\b|\bat (?:the )?end of\b[^.]*\d|\d (?:sc|hdc|dc|tr|sts?)\b[^.]*\bin (?:rnd|round|row) \d+\W*$/i.test(src) ? stated : null; if (atEnd !== null) stated = null;
      if (/\bturn\b/i.test(r.text)) turns++; if (r.flat === true) flatVotes++; if (r.flat === false) flatVotes--;
      if (/\bjoin\b|\bslst\b|sl(?:ip)?\.? ?st/i.test(src) && !/without join/i.test(src)) res.join = true;
      const swap = /\bjoin (MC|CC|[A-H])\b/.exec(src);
      // the whole row is "repeat rows 2-11"
      const asRow = /^\W*(?:as|same as|work as)(?: for)? (?:(?:row|rnd|round)\s*(\d+)|(\d+)(?:st|nd|rd|th))/i.exec(src), rp = REPEAT.exec(src);
      if (asRow || (rp && rp.index < 12)) {
        const a = asRow ? +(asRow[1] ?? asRow[2]) : +(rp[2] ?? rp[4]), b = asRow ? a : +(rp[3] ?? rp[5] ?? a), lastN = rp && !rp[2] && !rp[4] ? NUMBER[rp[1]] || +rp[1] || 1 : 0;
        const from = lastN ? flatRows().slice(-lastN) : Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => byNo.get(a + i)).filter(Boolean);
        if (from.length && avail) { const want = r.next ? from.length : times, full = Math.max(1, Math.ceil(want / from.length)); const before = res.rows.length; let left = want; for (let t = 0; t < full && left > 0; t++) { const some = from.slice(0, left); repeatRows(some, 1, t ? '' : label, src, 'ok', '', cc && !/\b(?:change|switch|swap)\b/i.test(src) ? c : null); left -= some.length; const z = res.rows.at(-1); if (left > 0 && z?.status === 'check' && /^Doesn’t fit/.test(z.why || '')) { z.why = `Doesn’t fit the row before it when repeated, so ${left} more ${left > 1 ? 'rows are' : 'row is'} left out.`; break; } } flatRows().slice(-want).forEach((x, i) => r.a && byNo.set(r.a + i, x)); const says0 = stated ?? atEnd; if (res.rows.length > before && says0 && res.rows.at(-1).sts !== says0) { res.rows.at(-1).status = 'check'; res.rows.at(-1).why = `The pattern says ${says0} stitches. This makes ${res.rows.at(-1).sts}.`; } continue; }
      }
      // what comes after the end of the row is not part of it
      { const end = /[.;)\]*]\s+(?:(?:fasten|finish|bind) off|finishing\b|weave in|special stitch|colou?r chart|cut (?:the )?yarn|break (?:the )?(?:yarn|off)|border\b\s*[-:])/i.exec(main); if (end && end.index > 12 && /\d|each|around|across/.test(main.slice(0, end.index))) { tail = `${main.slice(end.index + 1)} ${tail}`; main = main.slice(0, end.index + 1); } }
      main = main.replace(/^\W*(?:re)?(?:attach|join) (?:new |the )?[^.;,*([]{1,50}[;,.] *(?=(?:ch ?\d|\d* ?(?:sc|dc|hdc)\b))/i, ' ');
      // "Pat to last 2 sts": the stitches of the row before, carried on
      let inPat = ''; if (/\bpat(?:t|tern)?\b(?! ?(?:rep|row))/i.test(main)) {
        if (avail === null && left && left.head === p.head && left.n > 2 && (/\bPat\b/.test(main) || /\bunworked\b/i.test(main))) { avail = left.n; res.mode = left.mode; res.start = { type: left.mode === 'flat' ? 'chain' : 'tube', n: Math.min(400, avail) }; }
        const prev = flatRows().at(-1), st = prev ? mainOf(prev.seq) : left?.st || 'sc', was = main; main = main.replace(/\b(?:work |cont(?:inue)? )?(?:even )?(?:in )?pat(?:t|tern)? (?:across|over) (?:the )?(?:next |first )?(\d+)\s*(?:sts?|stitches)\b/gi, `1 ${st} in each of next $1 sts`).replace(/\b(?:work |cont(?:inue)? )?(?:even )?(?:in )?pat(?:t|tern)? (?:across )?to (?:the )?last (\d+\s+)?(?:sts?|stitches)\b/gi, (m, n) => `1 ${st} in each st to last ${n || ''}sts`).replace(/\b(?:work |cont(?:inue)? )?(?:even )?(?:in )?pat(?:t|tern)? (?:across|to end)(?: of (?:the )?row)?\b/gi, `1 ${st} in each st to end of row`); if (main !== was) inPat = `The pattern says to carry on in pattern here. It’s shown in plain ${st}.`;
      }
      main = main.replace(/\bsl ?st (?:across|in(?:to)? (?:each of )?)(?: ?(?:the )?)(?:first|next) (\d+) sts?[.,;] *ch \d[.,;]? *(?:\([^)]*\)[.,;]? *)?1 (sc|hdc|dc) in (?:the )?same (?:sp|st|place)(?: as (?:the )?last sl ?st)?/gi, (m, n, s) => `Skip next ${n - 1} sts. 1 ${s} in next st`);
      // sentences that are not stitches go to the notes
      const said = []; let nth = 0; main = main.split(/(?<=[.;!])\s+(?=[A-Z(*["\d•])/).filter(s => { if (nth++ && !/\d|\*|[[\](]|\b(?:each|every|next|around|across|to end|rep(?:eat)?|twice|same|last|first|inc|dec|all)\b/i.test(s) || /^\W*(?:with [a-z ]{2,24},? (?:embroider|sew|tack|stitch)|embroider|using (?:image|photo|picture)|eyes?\b|position|pin\b|insert)/i.test(s)) { said.push(s); return false; } if (!/(?:^|[^a-z])(?:\d*(?:sc|hdc|dc|tr|htr|ch|inc|dec|incr|decr)\d*(?:tog|inc|dec|bl|fl)?s?|sts?|repeat|rep|rnd|around|across|chain|dc-?\w*|blo|\w+tog)\b|single|double|treble|stitch|increase|decrease|popcorn|bobble|cluster|shell|puff|picot|\*|\bring\b|loops? only/i.test(s)) { said.push(s); return false; } if (TAIL.test(s) && !/(?:other|opposite) side/i.test(s) && !/^\W*(?:work|this)\b[^.]*\b\d+ (?:sc|dc|hdc)\b/i.test(s) && !/\b\d+ (?:sc|dc|hdc|htr) in\b|\bin each\b/i.test(s)) { said.push(s); return false; } return true; }).join(' ');
      tail = `${said.join(' ')} ${tail}`.trim();
      main = main.replace(/,?\s*(?:for |a )*(?:total of )?\b(\d+) (?:rounds|rows|rnds)\b(?: in total)?/i, (m, n) => { if (times === 1 && +n < 100 && /for|total/i.test(m)) { times = +n; return ''; } return /for|total/i.test(m) ? '' : m; }).replace(/\(?make (\d+) rows[^)]*\)?/i, (m, n) => { if (times === 1 && +n < 100) times = +n; return ' '; });
      for (const [re, body] of ownSt) if (re.test(main)) { const beg = /^\W*(?:sl ?st[^,;*]*[,;]\s*)?(beg(?:inning)?[- ]?\w+ in (?:the )?)(?:same|first)\b/i; main = main.replace(beg, '$1next').replace(re, body); }
      let t = canon(main, terms, r.a || 0).replace(/\((?:rs|ws|right side|wrong side)\)/g, ' ').replace(/\b(?:change|switch) (?:to |colou?r )[^.,:;()]*[.,:]?/g, ' ').replace(/\b(?:with|using|join|in) (?:mc|cc|[a-h]|(?:colou?r|col\.?|yarn)(?: no\.?)? ?\w{1,8}|\d{2,4})\b(?! ?(?:st|sc|dc|hdc|ch))[,:]?/g, ' ').replace(/\bwith (?:the )?(?:rs|ws|right side|wrong side) facing,?/g, ' ');
      // the first row can be a chain
      const opening = avail === null, chained = opening && /\bcast on\b|\bch \d+|\b\d+ ch\b/.test(t), rest0 = t.replace(/\bcast on (\d+) ?chs?\b|\bcast on (\d+)\b/g, (m, a, b) => `ch ${a || b}`).replace(/\b(?:beginning |starting |begin |start )?(?:from|in) the (second|third|fourth) (?:loop|st|stitch) from (?:the )?hook ?:?/g, ' in $1 ch from hook ');
      if (opening && chained && !/\b(?:sc|dc|hdc|tr|dtr|puff|bobble|popcorn|cluster|shell)\b(?!tog)/.test(rest0.replace(/\bjoin.*/, '')) ) { const n = chain(rest0); if (n) { pending = n; closed = /join|gather|ring|slst|circle/.test(rest0) && n > 5; if (/join|slst|form/.test(rest0)) loop = n; if (r.a) byNo.set(r.a, null); if (r.a === 1) res.shift = 1; continue; } }
      t = rest0.replace(/\b\d+ turning (?:loop|ch)s?\b,?/g, ' ').replace(/[,.;]?\s*(?:and )?\b(?:join|close|finish(?:ing)?|end(?:ing)?)\b(?: (?:rnd|round|row|last))?(?: \w+)?(?: with| in)?(?: a| 1)?(?: slst)?(?: (?:in|to|with|on|at)\b[^.;,([]*)?/g, ' . ').replace(/\bslst (?:in|to) (?!(?:the )?\d\w\w ch from)(?:the )?(?:top|first|beg\w*|\d\w\w ch|initial|join)[^.;,([]*(?:to join|(?=\s*(?:[.,;]|$)))/g, (m, at, s) => (/^\W*$/.test(s.slice(at + m.length)) || /top|join|ch/.test(m) ? ' . ' : m)).replace(/\bturn\b/g, ' . ').replace(/\bjoin\b/g, ' . ');
      if (opening) t = t.replace(/^[\s.,;]*(?:with [a-z ]+, *)?(?:ch (\d+)|(\d+) ch)\b[,;.]? *(?:and |then )?(?:join\b[^.;,]*? )?(?:with |by )?(?:a )?(?:slst|join)[^.;]*?\b(?:ring|circle|first ch|1st ch|beginning ch|loop)\b[^.;,]*[.;,]\s*(?=\S)/, (m, a, b) => { pending = loop = +(a || b); closed = true; return ' '; });
      if (!opening) t = t.replace(/^[\s.,;]*slst [^.;,()[\]*]*?(?:sp\d*|sts?|dc|sc|hdc|ch)\b[^.;,()[\]*]*[.,;]\s*(?=ch [2-7]\b)/, ' ').replace(/^[\s.,;]*slst [^.;,()[\]*]*?(?:sp\d*)\b[^.;,()[\]*]*[.,;]\s*(?=\(|ch 1\b|\d* ?(?:sc|dc|hdc)\b)/, ' ');
      t = t.replace(/^([\s.,;:]*)(?:work(?:ing)? )?(?:in )?(BLO|FLO)[\s.,;:]+(ch \d+|\d+ ch)\b[\s.,;:]*/, '$3 , $2 , ');
      let lead = 0; const dropLead = s => s.replace(/^[\s.,;:]*(?:\bch\b ?)?/, m => m), lm = /^[\s.,;:]*(?:ch (\d+)|(\d+) ch)\b(?:\s*\([^)]*\))?/.exec(t);
      if (opening && lm && /from hook|from the hook|\bring\b/.test(t)) { lead = +(lm[1] ?? lm[2]); if (!/\bring\b/.test(t) || !pending) pending = lead; t = t.slice(lm[0].length); } else if (lm && !/\bin (?:the )?(?:ring|sp)/.test(lm[0])) { const after = t.slice(lm[0].length); if (!/^\s*(?:x|\d+ times|\])/.test(after)) { lead = +(lm[1] ?? lm[2]); t = dropLead(after); } }
      t = t.replace(/[\s.,;]*\bch \d+\s*[.,;\s]*$/, m => ((/\bch 1\b|turn/.test(m) && !/\bch ?-? ?1[,;]? *(?:and )?join\b/i.test(src)) || turns ? ' ' : m)); // the chain that turns the work
      let up; const split = /counts? as (?:an? |the )?(?:first )?(?:\d )?(dc|hdc|tr|htr)s?,? ?(?:\+|plus|and|&)? ?(?:an? )?ch/i.exec(main)?.[1].toLowerCase(); up = { hdc: 2, htr: 2, dc: 3, tr: terms === 'UK' ? 3 : 4 }[split]; const front0 = up && lead > up && (/throughout/i.test(main) && thru.set(lead, up), 1), front = () => ((up = up || thru.get(lead)) && lead > up ? [{ s: { 2: 'hdc', 3: 'dc', 4: 'tr' }[up], n: 1 }, { s: 'ch', n: lead - up }] : [{ s: tall(lead), n: 1 }]);
      const counted = /counts? as|instead of|replac|= ?1/.test(main.toLowerCase());
      let got = null, fail = null; try { got = parseRow(stars(t), made, gap); } catch (e) { if (!(e instanceof Unread)) throw e; fail = e; }
      let toks = got?.toks.filter(x => x.g || x.s) || [];
      // the first side written out, then "repeat to the end": one repeat all the way around
      { const g = toks.at(-1), head = toks.slice(0, -1); if (!opening && g?.g && !g.n && head.length === g.g.length && head.length > 1 && JSON.stringify(head) === JSON.stringify(g.g)) toks = [g]; }
      const wide = toks.some(x => x.inner), open0 = wide && !opening ? clone(toks) : null; if (wide) { if (avail === null) toks = []; else { const q = sides(toks, avail, made.list, points(src)), hit = q.find(x => { const w = work(x, avail, made.list); return w.ok && (stated === null || w.sts === stated || w.all === stated); }); toks = hit || q[0] || []; } } if (toks.length > 240) { toks = []; }
      { const deepest = flatRows().length, fix = q => q.forEach(x => { if (x.g) fix(x.g); else if (x.p?.d > deepest && !on) { const { d, z, ...rest } = x.p; x.p = deepest > 1 ? { ...rest, d: deepest, ...(z ? { z } : {}) } : rest; if (!Object.keys(x.p).length) delete x.p; } }); fix(toks); }
      if (toks.length > 1 && toks.at(-1).s === 'ch' && toks.at(-1).n <= 4 && /\bturn/i.test(src)) toks = toks.slice(0, -1); // the turning chain belongs to the next row
      if (/unworked/i.test(r.text) && got?.last) toks.push({ s: 'sk', n: got.last });
      while (toks.length && toks.at(-1).s === 'slst' && toks.at(-1).n === 1 && toks.length > 1 && !hasFill([toks.at(-1)]) && opening) toks.pop();
      const sm = () => stitchMap({ custom: made.list }), odd = got ? got.unk.length : 9, words = got ? got.words : 0;
      if (!toks.length && !stated && /^[\s.,;:]*$/.test(t)) continue;
      if (!toks.length && !stated) { if (opening && !pending) { continue; } if (!STITCHY.test(main) || /\b(?:edging|border|surface|seam)\b/i.test(src)) continue; }
      if (/\b(?:edging|border)\b/i.test(label)) continue;
      if (opening && /\bjoin/i.test(src)) while (toks.length > 2 && !toks[0].g && (toks[0].s === 'slst' || (toks[0].s === 'sk' && toks[0].at === 'gap' && toks[1]?.s === 'slst') || (toks[0].s === 'ch' && toks[0].n === 1 && toks[1]?.s !== 'sk'))) toks.shift();
      let status = 'ok', why = '';
      if (!opening && toks.length > 1 && toks[0].s === 'ch' && toks[0].n === 1 && !toks[0].g && !/^(?:sk|ch)$/.test(toks[1].s || '') && !toks[1].g) toks = toks.slice(1);
      if (!opening && toks.length && !hasFill(toks) && /\bleav\w*\b[^.;]{0,60}\b(?:unworked|free)\b|\b(?:sts?|stitches) unworked/i.test(r.text)) { const u = sizeOf(toks, sm()).use; if (u > 0 && u < avail && toks.at(-1).s !== 'sk') toks.push({ s: 'sk', n: avail - u }); }
      // "48 dc" is the whole round, so it is also the number to end up with
      else if (!opening && !odd && main.trim().length < 70 && stated === null && toks.length === 1 && !toks[0].g && toks[0].n > 2 && toks[0].n !== avail && !toks[0].p && /^(?:sc|hdc|dc|tr|blsc|flsc)$/.test(toks[0].s) && !/\bmore\b|\btimes\b/i.test(main)) { if (toks[0].n < avail && (r.flat || res.mode === 'flat') && /\bturn/i.test(src)) toks.push({ s: 'sk', n: avail - toks[0].n }); else stated = toks[0].n; }
      // "inc 8 sts evenly on every round"
      { const m = times > 1 && !opening && /\b(inc|dec)(?:r?eas\w*)?\.? (\d{1,2}) (?:sts?|stitches|sc|dc|hdc)?\b[^.;]*\b(?:every|each|per) (?:r(?:ou)?nd|row)/i.exec(main), d = m && (m[1].toLowerCase() === 'inc' ? +m[2] : -m[2]); if (m && avail + d > 2 && Math.abs(d) <= avail) { const st = flatRows().length ? mainOf(flatRows().at(-1).seq) : 'sc'; for (let n = 0; n < times && avail + d > 2; n++) { const q = shapeRow(avail, d, st), w = emit(q), row = { seq: q, x: 1, c: c ?? -1, label: n ? '' : label, sts: w.sts }; add(row, src, 'ok', ''); if (r.a) byNo.set(r.a + n, row); } const z = res.rows.at(-1); if (stated !== null && z.sts !== stated) { z.status = 'check'; z.why = `The pattern says ${stated} stitches at the end. This makes ${z.sts}.`; } continue; } }
      // a body that carries on from the legs
      if (opening && res.mode === 'round' && stated > 5 && !got?.ring && /\bcontinu\w* (?:on |on to |in )?from\b|\b(?:left|right|first|second|other|both) (?:leg|foot|feet|legs)\b/i.test(src)) { res.start = { type: 'tube', n: Math.min(400, stated) }; res.onto = true; avail = res.start.n; const q = [{ s: toks.length ? mainOf(toks) : 'sc', n: 0 }], w = emit(q), row = { seq: q, x: 1, c: c ?? -1, label, sts: w.sts }; add(row, src, 'check', `This round joins pieces together, so it starts here as a loop of ${avail} stitches.`); if (r.a) byNo.set(r.a, row); continue; }
      const loose = q => q.flatMap(x => { const c = made.list.find(m => m.id === x.s && m.how === 'same' && m.parts.length === 1); if (x.n !== 1) return [x]; if (c) return [{ s: c.parts[0].s, n: c.parts[0].n }]; const own = { inc: ['sc', 2], inc3: ['sc', 3], hdcinc: ['hdc', 2], dcinc: ['dc', 2], dcinc3: ['dc', 3], shell: ['dc', 5] }[x.s]; return own ? [{ s: own[0], n: own[1] }] : [x]; });
      // round 60 of a blanket that began in another booklet, or a border: it goes onto stitches we can't see, so a loop of the right size stands in for them
      const onto = opening && res.mode === 'round' && !pending && !got?.ring && !got?.hook && !/\bring\b/.test(t) && (r.a > 1 || /\b(?:border|edging|trim)\b/i.test(res.name) || /\b(?:corner|each (?:st|sc|dc|hdc|square|side|motif)|sp\d?)\b/.test(t));
      if (onto) {
        const list = sm(), fits = n => { const w = work(toks, n, made.list); return w.ok && (stated === null || w.sts === stated || w.all === stated); }; let n = 0;
        if (toks.length && !hasFill(toks)) n = sizeOf(toks, list).use; else if (toks.length) for (let k = stated ? 3 : 24; k <= 400; k++) if (fits(k)) { n = k; break; }
        if (n < 3 || n > 400) n = Math.min(400, Math.max(3, stated || 24));
        res.start = { type: 'tube', n }; res.onto = true; avail = n;
      } else if (opening) {
        const ring = got?.ring || /\bring\b/.test(t) || (got?.hook && pending && pending <= 5 && r.flat !== true && toks.length === 1 && !hasFill(toks));
        if (ring || (!pending && !got?.hook)) {
          if (got?.hook) toks = loose(toks);
          if (toks.length > 1 && toks[0].s === 'ch' && toks[0].n === 1 && toks[1].s !== 'sk') toks = toks.slice(1);
          if (toks.length > 1 && toks[0].s === 'ch' && toks[0].n >= 2) { lead = toks[0].n; toks = toks.slice(1); }
          let z = sizeOf(toks, sm()); if (!toks.length && stated) toks = [{ s: 'sc', n: stated }], z = { use: stated }, status = 'guess', why = 'Couldn’t read this one.';
          if (hasFill(toks) || !z.use) { const f = toks.find(x => x.n === 0); if (f && stated && !f.g) f.n = Math.max(1, stated); else if (f) f.n = f.g ? 4 : 6; z = sizeOf(toks, sm()); }
          // chains that stand for the first stitch
          const plain = outsOf(toks, sm()).filter(x => x === 's').length; if (lead >= 2 && (stated ? plain < stated && (plain === stated - 1 || counted) : (plain % 4 === 3 && toks.length > 2) || /\bmore\b/i.test(src))) { toks = [{ s: tall(lead), n: 1 }, ...toks]; if (toks[1].s === toks[0].s) { toks[1].n++; toks.shift(); } z = sizeOf(toks, sm()); }
          if (!z.use) continue; res.start = { type: 'ring', n: Math.min(400, Math.max(2, z.use)) }; if (!loop) { const m = /^\W*(?:with [\w ]{1,20}, *)?(?:ch(?:ain)? ?(\d+)|(\d+) ch(?:ains)?)\b[^.]{0,30}?\b(?:join|sl ?st|ss|slip stitch)\b[^.]{0,50}?\b(?:ring|circle|loop|first|1st)\b/i.exec(src); if (m) loop = +(m[1] || m[2]); } if (loop > 2 && loop < 41 && !/\bmagic\b|\bmr\b/i.test(`${p.preface} ${src}`)) res.start.ch = loop; avail = res.start.n;
          if (toks.length === 1 && !toks[0].g) toks[0].n = 0;
          const last = toks.at(-1); if (toks.length === 1 && last.g && last.n === 4 && last.g.some(x => x.s === 'ch')) res.form = 'square';
        } else if (closed && !got?.hook) { res.start = { type: 'tube', n: Math.min(400, Math.max(3, pending)) }; avail = res.start.n; }
        else {
          const skip = (got?.hook || +(/(\d)(?:nd|rd|th) ch(?:ain)?s? from/i.exec(main) || [])[1] || 2) - 1, base = Math.max(1, (pending || stated || 20) - skip); let n = base; res.mode = 'flat';
          if (skip >= 3 && toks.length && (counted || stated === base + 1 || stated === null)) { toks = [{ s: tall(skip), n: 1 }, ...toks]; n++; }
          if (toks.length) { const uses = sizeOf(toks, sm()).use; if (!hasFill(toks)) { if ((Math.abs(uses - n) <= 3 || ((pending || 0) < 3 && !got?.hook)) && uses > 0) n = uses; } else if (stated && work(toks, n, made.list).sts !== stated) for (const d of [1, -1, 2, -2, 3, -3]) { const w = n + d > 0 ? work(toks, n + d, made.list) : { ok: false }; if (w.ok && w.sts === stated) { n += d; break; } } }
          const oval = pending && !hasFill(toks) && r.flat !== true && sizeOf(toks, sm()).use > n && (sizeOf(toks, sm()).use > n * 1.5 || /other side|opposite side|back of|both sides|last (?:ch|st|loop)|clockwise/i.test(r.text)); if (oval) { n = sizeOf(toks, sm()).use; res.mode = 'round'; res.start = { type: 'ring', n: Math.min(400, n) }; status = 'check'; why = 'Worked around a chain, which makes an oval. Here it’s drawn as a circle.'; }
          else res.start = { type: 'chain', n: Math.min(400, n) };
          avail = res.start.n;
        }
      }
      if (!avail) break;
      // try the readings a person would try, and keep the one that adds up
      if (/\b(?:leav\w+|rem\w*)\b[^.]*\bunworked\b/i.test(src) && toks.length && !hasFill(toks)) { const u = sizeOf(toks, sm()).use; if (u > 1 && u < avail) toks.push({ s: 'sk', n: avail - u }); }
      raw = { toks: open0 || clone(toks), lead, src }; const tries = []; const consider = q => { if (q?.length) for (const z of ways(q)) if (small(fold(plainToks(z)))) tries.push({ toks: z, w: work(z, avail, made.list) }); };
      const twin = lead >= 2 && !opening && /^\W*(?:with [\w ]+, *)?ch(?:ain)? ?\d+\)?[^;.]{0,45}?[,;.)] *(?:and )?(?:1 )?(?:sc|hdc|dc|tr)s? in(?:to)? (?:the )?(?:very )?same\b/i.test(src); const mergeLead = () => { const s = tall(lead), f0 = toks[0]; if (f0?.s === 'sk' && toks[1] && !toks[1].g && toks[1].n === 1) { const j = made.same([{ s, n: 1 }, { s: toks[1].s, n: 1 }]); return j ? [clone(f0), { ...clone(toks[1]), s: j, n: 1 }, ...clone(toks.slice(2))] : null; } const f = toks[0]; if (!f || f.g || f.n !== 1) return [{ s, n: 1 }, ...clone(toks)]; const j = made.same([{ s, n: 1 }, { s: f.s, n: 1 }]); return j ? [{ ...clone(f), s: j, n: 1 }, ...clone(toks.slice(1))] : null; };
      if (toks.length) {
        if (twin) consider(mergeLead()); else if (lead >= 2 && !opening && /\bcounts? as\b/i.test(src) && !/\bsame\b/i.test(src.slice(0, 90))) consider([...front(), ...clone(toks)]); if (!hasFill(toks) || stated !== null) consider(toks);
        if (!opening && before) { const from = res.mode === 'flat' || turns > 1 ? [...before].reverse() : before, go = q => { { const z = q && follow(q, from, made.list); if (z) consider(z); } }; if (lead >= 2) { if (/^\W*sk first\b/.test(t) && toks[0].s === 'sk' && toks[0].n === 1) { go([...front(), ...clone(toks.slice(1))]); consider([...front(), ...clone(toks.slice(1))]); } if (/same/.test(t)) go(mergeLead()); go([...front(), ...clone(toks)]); } go(toks); }
        consider(toks);
        if (!opening) { if (lead >= 2) { consider([...front(), ...clone(toks)]); if (/same/.test(t)) consider(mergeLead()); }
          if (lead > 3) consider([{ s: 'dc', n: 1 }, { s: 'ch', n: lead - 3 }, ...clone(toks)]);
          if (toks.length > 1 && toks.at(-1).s === 'slst' && toks.at(-1).n === 1) consider(clone(toks.slice(0, -1)));
          // "sc in 2, [corner, 4 sc] 4 times, omit the last 2" is the same round, started part of the way along
          const og = /\bomit/i.test(src) || /\*\*/.test(src) ? toks.findIndex(x => x.g) : -1; if (og > 0) { const q = clone(toks.slice(og)); consider(q); if (before) { const runs = []; before.forEach((b, i) => { if (b === 'c' && before[i - 1] !== 'c') runs.push([i, 1]); else if (b === 'c') runs.at(-1)[1]++; }); const top = Math.max(0, ...runs.map(r => r[1])), at = runs.find(r => r[1] === top); if (at) { const e = at[0] + top, z = follow(q, [...before.slice(e), ...before.slice(0, e)], made.list); if (z) consider(z); } } }
          // less usual ways to meet the row before: between two groups, over its chains, or starting part of the way into the repeat
          if (before && !tries.some(x => x.w.ok && (stated === null || x.w.sts === stated || x.w.all === stated))) {
            const from = res.mode === 'flat' || turns > 1 ? [...before].reverse() : before, steps2 = /in (?:the )?next (?:\d+ )?(?:sc|dc|hdc|tr|sts?)\b/i.test(src) ? [false, true] : [false], g = toks.length === 1 && toks[0].g && toks[0].n === 0 ? toks[0].g.filter(x => x.at !== 'gap') : null;
            const forms = [toks, lead >= 2 && [...front(), ...clone(toks)], ...(g ? g.map((x, i) => i && x.at === 'sp' && [{ g: [...clone(g.slice(i)), ...clone(g.slice(0, i))], n: 0 }]) : [])].filter(Boolean);
            for (const q of forms) for (const over of steps2) for (const tight of [false, true]) { const z = follow(q, from, made.list, tight, over); if (z) consider(z); }
          }
          // the number is a total, and the group fills the row
          if (toks.length === 1 && !hasFill(toks)) consider([{ ...clone(toks[0]), n: 0 }]);
          // the pattern leaves the last few stitches out, or counts the turning chain
          const f = toks.findIndex(x => x.g && x.n); if (f >= 0 && !hasFill(toks)) { const q = toks.map((x, i) => (i === f ? { ...clone(x), n: 0 } : clone(x))); if (work(q, avail, made.list).row?.tokens[f].n * 2 >= toks[f].n) consider(q); } }
      }
      const fits = x => x.w.ok, side = x => ((x.toks.length <= 3 && x.toks.some(q => q.g && q.n === 4)) || (lastReps === 4 && x.toks.length > 7 && x.toks.length % 4 === 0)) && (x.w.sts === stated * 4 || x.w.all === stated * 4), says = x => stated === null || x.w.sts === stated || x.w.all === stated || side(x);
      let best = tries.find(x => fits(x) && says(x)) || tries.find(fits) || (stated !== null ? null : tries[0]);
      // read without a doubt and it makes the number given: the mistake is further back, so keep what this round says
      if (!best && !odd && !opening && flatDoc && res.mode === 'round' && res.start.type === 'ring') best = tries.filter(x => says(x) && x.w.used > avail * 0.4 && x.w.used < avail * 2.5).sort((a, b) => Math.abs(a.w.used - avail) - Math.abs(b.w.used - avail))[0] || null;
      if (best && stated === null && !fits(best) && odd > 0) best = best.w.used > 0 && best.w.used <= avail && odd < 3 ? best : null;
      if (best) {
        if (!fits(best)) { status = 'check'; const d = avail - best.w.used; why = d > 0 ? `Leaves ${d} stitch${d > 1 ? 'es' : ''} of the row before unworked.` : `Needs ${-d} more stitch${d < -1 ? 'es' : ''} than the row before has.`; if (/unworked/i.test(src) && d > 0) { best = { toks: [...best.toks, { s: 'sk', n: d }], w: null }; best.w = work(best.toks, avail, made.list); status = 'ok'; why = ''; } }
        else if (!says(best) && (() => { const f = (avail * stated) / Math.max(1, best.w.sts); for (let b = Math.max(1, Math.floor(f) - 6); b <= f + 6; b++) if (b !== avail) { const w = work(best.toks, b, made.list); if (w.ok && (w.sts === stated || w.all === stated)) return true; } return false; })()) { best = { toks: shapeRow(avail, stated - avail, mainOf(toks)) }; best.w = work(best.toks, avail, made.list); status = 'guess'; why = `The row before should leave a different number of stitches, so this is a plain row that gets back to ${stated}.`; if (best.w.sts !== stated) why = `The pattern says ${stated} stitches, which can’t follow from the row before. A step may be missing.`; }
        else if (!says(best)) { status = 'check'; why = `The pattern says ${stated} stitches. Its instructions make ${best.w.sts}.`; }
        else if (stated === null && odd > 1 && !(best.w.used >= 12 && words >= 3 && !hasFill(best.toks))) { status = 'check'; why = why || 'Some of the wording wasn’t understood.'; }
      } else {
        const m = toks.length ? mainOf(toks) : 'sc', goal = stated ?? avail; best = { toks: shapeRow(avail, goal - avail, m) }; best.w = work(best.toks, avail, made.list); status = 'guess';
        why = stated === null ? 'Couldn’t read this one, so it’s a plain row for now.' : best.w.sts === stated ? `Couldn’t read this one, so it’s a plain row that makes ${stated} stitches.` : `Couldn’t read this one. The pattern says ${stated} stitches.`;
      }
      // a flat piece never divides, so a jump in the count is a round that wasn't understood: get to the count and carry on
      if (status !== 'guess' && stated === null && !opening && ((avail > 24 && (best.w.sts > avail * 3.2 || best.w.all > avail * 4.4)) || (avail > 6 && /\b(?:center|centre|middle)\b[^.;,]{0,20}\b(?:shell|fan|group|cluster)/i.test(src) && best.w.sts > avail * 2))) { best = { toks: [{ s: mainOf(toks), n: 0 }] }; best.w = work(best.toks, avail, made.list); status = 'guess'; why = 'Read literally, this would make a row several times as wide as the one before, so it’s a plain row for now.'; }
      if (status === 'guess' && stated > avail && best.w.sts !== stated && !opening && res.mode === 'round' && res.start.type === 'ring' && !res.stuff && flatDoc && stated <= avail * 9) {
        const m = toks.length ? mainOf(toks) : 'sc', k = Math.floor(stated / avail), more = stated - k * avail, one = made.many(m, k), two = more ? made.many(m, k + 1) : one, put = (s, n) => (n > 0 ? [{ s, n }] : []);
        if (one && two) { const every = more ? Math.floor(avail / more) : 0, q = more ? [{ g: [...put(one, every - 1), { s: two, n: 1 }], n: more }, ...put(one, avail - every * more)] : [{ s: one, n: 0 }], w = work(q, avail, made.list); if (w.ok && w.sts === stated) { best = { toks: q, w }; why = `Couldn’t read this one, so it’s a plain round that makes ${stated} stitches.`; } }
      }
      // the count can't get there from the row before, as when a body divides into legs: carry on as a new part
      if (status === 'guess' && stated > 2 && best.w.sts !== stated && !opening && (res.rows.length > 1 || pieces === 1)) {
        const plain = [{ s: toks.length ? mainOf(toks) : 'sc', n: 0 }]; let n = stated, q = plain;
        for (const t of tries) { const from = [stated, ...Array.from({ length: Math.min(300, stated * 2) }, (_, i) => i + 1)].find(x => { const w = work(t.toks, x, made.list); return w.ok && w.sts === stated; }); if (from) { n = from; q = t.toks; break; } }
        const old = avail; keep(); pieces++; res = { ...res, name: `${whole.slice(0, 32)}, part ${pieces}`, form: 'round', start: { type: res.mode === 'flat' ? 'chain' : 'tube', n: Math.min(400, n) }, rows: [], notes: [] };
        avail = res.start.n; best = { toks: clone(q), w: work(q, avail, made.list) }; status = 'check'; why = `The count goes from ${old} to ${stated} here, so this starts a new part. It may be where the work divides, or a step may be missing.`;
      }
      if (inPat && status === 'ok') { status = 'check'; why = inPat; }
      if (got?.sub && status === 'ok') { status = 'check'; why = `${[...got.sub].slice(0, 3).map(x => `“${x}”`).join(', ')} isn’t a stitch Hookitect knows, so it’s shown as single crochet.`; }
      if (got?.near.size && status === 'ok') why = [...got.near].join('. ').replace(/^./, x => x.toUpperCase()) + '.';
      if (status === 'ok' && (/\bin colou?r \w+[^.]*\bin colou?r \w+/i.test(src) || /\((?:sc|hdc|dc) (?!in\b|into\b|inc|dec|\d)[a-z ]+\) ?x ?\d/i.test(src))) why = 'The colours within this row aren’t shown. The note keeps them.';
      best.toks = fold(plainToks(best.toks)); const seq = best.toks; let first = null; { const g = seq.find(x => x.g && x.n > 2 && x.n < 13) || (/\bcorner/i.test(src) && seq.length > 7 && seq.length % 4 === 0 ? { n: 4 } : null); if (g && status === 'ok') lastReps = g.n; }
      if (best.w.dense === 0) { best = { toks: [{ s: 'sc', n: 0 }] }; best.w = work(best.toks, avail, made.list); status = 'guess'; why = 'Couldn’t read this one, so it’s a plain row for now.'; seq.splice(0, seq.length, ...best.toks); }
      times = Math.min(200, Math.max(1, times)); let run = times; const w1 = emit(seq); first = { seq, x: 1, c: c ?? -1, label, sts: stated !== null && stated === w1.all ? stated : w1.sts };
      add(first, src, status, why); if (r.a) byNo.set(r.a, first);
      if (swap) c = color(swap[1]);
      if (status === 'guess' && run > 1 && !(seq.length === 1 && seq[0].n === 0 && w1.dense === w1.used)) { // get to the count once, then keep it
        const row = { seq: [{ s: mainOf(seq), n: 0 }], x: run - 1, c: c ?? -1, label: '', sts: avail }; add(row, src, status, why); if (r.b) byNo.set(r.b, row); run = 1;
      }
      while (--run > 0) { const same = work(seq, avail, made.list); if (same.dense === w1.dense && same.ok) { first.x++; if (r.b) byNo.set(r.b - run + 1, first); continue; } if (!same.ok) { const z = refit(first, seq), w2 = z !== seq && work(z, avail, made.list); if (w2 && w2.ok) { const w = emit(z), row = { seq: clone(z), x: 1, c: c ?? -1, label: '', sts: w.sts }; add(row, src, status === 'guess' ? 'check' : status, why); if (r.b) byNo.set(r.b - run + 1, row); continue; } } if (!same.ok && !hasFill(seq)) { first.status = 'check'; first.why ||= `The pattern works this ${times} times, but it only fits once.`; break; } const w = emit(seq); const row = { seq: clone(seq), x: 1, c: c ?? -1, label: '', sts: w.sts }; add(row, src, w.ok ? status : 'check', why); if (r.b) byNo.set(r.b - run + 1, row); }
      if (atEnd === null && stated !== null && times > 1) { const z = res.rows.at(-1); if (z !== first && z.sts !== stated && z.status === 'ok') { z.status = 'check'; z.why = `The pattern says ${stated} stitches. By the last of these it makes ${z.sts}.`; } }
      if (atEnd !== null) { const z = res.rows.at(-1); if (z.sts !== atEnd && z.status === 'ok') { z.status = 'check'; z.why = `The pattern says ${atEnd} stitches at the end. This makes ${z.sts}.`; } }
      // "Repeat last row 5 times more" after the row
      const had = flatRows().length, more = REPEAT.exec(tail) || REPEAT.exec(said.join(' ')); if (more) {
        const n = NUMBER[more[1]] || +more[1] || 1, word = more[6] || '', a = +(more[2] ?? more[4]), b = +(more[3] ?? more[5] ?? a), from = a ? Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => byNo.get(a + i)).filter(Boolean) : flatRows().slice(-n);
        const cnt = /(\d+|twice|once|two|three|four|five|six|seven|eight|nine|ten)\s*(?:more\s*)?(?:times?)?/i.exec(word.replace(/\buntil.*/i, '')), till = /(\d+(?:\.\d+)?)\s*(?:\(\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)*\)\s*)?("(?! ?[a-z]{3})|in\b|ins\b|inch|cm)/i.exec(pickSize(tail.slice(more.index), k, size, r.block));
        if (from.length && cnt && !/^\s*until/i.test(word)) repeatRows(from, Math.min(120, NUMBER[cnt[1].toLowerCase()] || +cnt[1]), 'Repeat', more[0].trim(), 'ok', '');
        else if (from.length && till) { const cm = +till[1] * (/cm/i.test(till[2]) ? 1 : 2.54), high = q => rowDeep || q.seq.reduce((x, s) => Math.max(x, ...(s.g || [s]).map(y => sm().get(y.s)?.h || 1)), 0.4) * (10 / gauge.rows), have = /from (?:the )?(?:beg|start|cast)|piece|work/i.test(tail.slice(more.index)) ? flatRows().reduce((x, q) => x + high(q), 0) : 0, one = from.reduce((x, q) => x + high(q), 0), n2 = Math.max(0, Math.min(120, Math.round((cm - have) / one))); if (n2) pats.set(whole.toLowerCase(), from), repeatRows(from, n2, 'Repeat', more[0].trim(), 'ok', `Repeated ${n2} time${n2 > 1 ? 's' : ''} to reach about ${till[1]} ${/cm/i.test(till[2]) ? 'cm' : 'in'} at this gauge.`); }
      } else {
        // "Cont in pat as given for Back for 5 more rows"
        const few = /\bcont(?:inue)?\.? (?:even )?(?:in|with) (?:the |same )?pat(?:tern)?\b(?: as (?:given |set |worked )?(?:for|on) (?:the )?([a-z]+(?: [a-z]+)?))? for (\d{1,2}) (?:more )?rows?\b/i.exec(tail), how = few && ([...pats].find(([n]) => few[1] && few[1].toLowerCase().startsWith(n))?.[1] || pats.get(whole.toLowerCase()));
        if (how) for (let left0 = +few[2], t = 0; left0 > 0 && t < 40; t++) { const some = how.slice(0, left0); repeatRows(some, 1, t ? '' : 'Continue', few[0].trim(), 'ok', ''); left0 -= some.length; }
        // "Cont in pat as given for Back until work measures 7 in"
        const m = /\bcont(?:inue)?\.? (?:even )?(?:in|with) (?:the |same )?pat(?:tern)?\b(?: as (?:given |set |worked )?(?:for|on) (?:the )?([a-z]+(?: [a-z]+)?))?[^.;]*?\b(?:until|for|to)\b[^;]*?(\d+(?:\.\d+)?)\s*(?:\(\d[^)]*\)\s*)?("|in\b|inch|cm)/i.exec(pickSize(tail, k, size, r.block)), from = m && ([...pats].find(([n]) => m[1] && m[1].toLowerCase().startsWith(n))?.[1] || pats.get(whole.toLowerCase()));
        if (from) { const cm = +m[2] * (/cm/i.test(m[3]) ? 1 : 2.54), one = rowDeep || 10 / gauge.rows, rows = Math.round(cm / one) - flatRows().length, n2 = Math.max(0, Math.min(120, Math.round(rows / from.length))); if (n2) repeatRows(from, n2, 'Repeat', m[0].trim(), 'ok', `Repeated ${n2} time${n2 > 1 ? 's' : ''} to reach about ${m[2]} ${/cm/i.test(m[3]) ? 'cm' : 'in'} at this gauge.`); }
      }
      if (r.b) flatRows().slice(had).forEach((x, i) => { if (!byNo.has(r.b + 1 + i)) byNo.set(r.b + 1 + i, x); });
    }
    // rounds that are in the numbering but never made it into the part
    first0.notes = [...new Set([...first0.notes, ...steps.filter(s => s.a && !s.copyOf && !byNo.has(s.a)).map(s => s.a)])].filter(n => !byNo.has(n)).sort((a, b) => a - b);
    if (p.head?.needs > p.make) asked.push({ name: whole, n: p.head.needs, make: p.make });
    { const z = flatRows().at(-1); if (z && avail) left = { head: p.head, n: avail, mode: res.mode, st: mainOf(z.seq) }; } keep();
    if (p.head) { p.head.done = out.length; if (!out.some(o => o.from === p)) { p.head.said = p.rows.map(r => r.text).join(' '); } }
  }
  // "LEFT FRONT: work from ** to ** as given for Right Front", "Leg 2: repeat as for Leg 1"
  for (const h of heads) {
    if (!h.said || out.some(o => o.head === h)) continue; const m = [...h.said.matchAll(/\b(?:as (?:given |written |worked |made |described )?(?:for|on|per)|same as|like|identical to) (?:the )?([a-z][a-z]*(?: [a-z0-9]+){0,2})/gi)];
    const base = m.map(x => out.filter(o => !o.twin && o.base && x[1].toLowerCase().startsWith(o.base.toLowerCase())).sort((a, b) => b.base.length - a.base.length)[0]?.base).find(Boolean); if (!base || base.toLowerCase() === h.name.toLowerCase()) continue;
    const all = out.filter(o => o.base === base && !o.twin), at = out.indexOf(all.at(-1)) + 1, made2 = all.map((o, i) => ({ ...clone({ ...o, from: null, head: null }), name: i ? `${h.name}, part ${i + 1}`.slice(0, 40) : h.name.slice(0, 40), make: h.make, twin: true }));
    Object.assign(made2[0].rows[0], { status: 'check', why: `Copied from ${base}, because the pattern says to work it the same way. Anything that differs, such as shaping on the other side, is in the original wording.`, src: h.said.trim() }); out.splice(at, 0, ...made2); const k = skipped.indexOf(h.name); if (k >= 0) skipped.splice(k, 1);
  }
  for (const o of out) for (const k of ['from', 'head', 'base', 'twin']) delete o[k];
  if (sq) { const name = /\b(?:the )?((?:first |granny |basic )?squares?)\b/i.test(all) ? 'Square' : 'Motif'; out.unshift({ name, make: 1, mode: 'round', form: 'square', start: { type: 'ring', n: 4 * sizeOf(sq.rows[0].seq, stitchMap({ custom: made.list })).use }, join: true, stuff: false, notes: [], rows: sq.rows.map(r => ({ seq: r.seq, x: 1, c: color(r.color) ?? 0, label: `Round ${r.n}`, src: r.text.replace(/\s*¶\s*/g, ' ').trim(), status: r.status, why: r.why, sts: r.sts })) }); }
  const layered = (all.match(/\bdc ?\((?:f|b|v)\)|\b(?:drop )?[AB][- ]colou?red yarn/gi) || []).length > 20;
  const firstNo = Math.min(...parts.flatMap(p => p.rows.map(r => r.a || 999))), midway = firstNo > 4 && firstNo < 999 ? firstNo : 0;
  const counts = { ok: 0, check: 0, guess: 0 }; out.forEach(p => p.rows.forEach(r => r.copy || counts[r.status]++));
  { const rows = out.flatMap(p => p.rows), bare = rows.some(r => r.c === -1) && palette.length ? (rows[0].c === -1 ? color('main') : 0) : 0; rows.forEach(r => { if (r.c === -1) r.c = bare; }); }
  const colors = palette.map((key, i) => paint(key, i, all));
  return { title: (title || name || 'Imported pattern').slice(0, 80), terms, gauge, saidGauge, sizes: k, sizeNames: names, size, layers: layered, twice: !!once, asked, from: midway || parts.length ? midway : (n => (n.length > 2 && Math.min(...n) > 2 ? Math.min(...n) : 0))(lines.map(labelOf).filter(l => l && l.a > 0).map(l => l.a)), knit: (all.match(/(?<![[(])\b(?:[KP]\d+|kfb|k2tog|ssk|knit(?:ting)?|purl|p2tog)\b/gi) || []).length > 7, chart: /\b(?:see|follow\w*|read\w*|work\w*|from|on|in|of) (?:the )?(?:\w+ )?charts?\b|corner.to.corner|\bc2c\b|\bfilet\b/i.test(all), parts: out, skipped: skipped.filter(n => !out.some(p => p.name === n)), custom: made.list, colors: colors.length ? colors : [{ name: 'Yarn', hex: SPARE[0] }], counts };
}
function paint(key, i, all) {
  // C1, C2 and C3 are shades of one color when the pattern says so
  const shade = /^C(\d)$/.exec(key), of = shade && /\bshades? of (?:the )?([a-z]+)\b/gi; if (of) { let m, hue = null; while (!hue && (m = of.exec(all))) if (Object.hasOwn(HUES, m[1].toLowerCase())) hue = m[1].toLowerCase(); if (hue) { const n = (+shade[1] - 1) % 3, to = ['#ffffff', '', '#000000'][n], h = HUES[hue], mix = to ? '#' + [1, 3, 5].map(k => Math.round(parseInt(h.slice(k, k + 2), 16) * 0.72 + parseInt(to.slice(k, k + 2), 16) * 0.28).toString(16).padStart(2, '0')).join('') : h; return { name: `${hue[0].toUpperCase()}${hue.slice(1)} (${key})`, hex: mix }; } return { name: `Color ${key}`, hex: SPARE[(i + 3) % SPARE.length] }; }
  if (key === 'main') return { name: 'Main yarn', hex: '#fff1da' };
  const near = /^(?:MC|CC|[A-H])$/.test(key) ? new RegExp(`(?:Contrast |Main Color |colou?r )?\\(?\\b${key}\\)?\\s*[:=)-]?\\s*\\(?([A-Z][A-Za-z' ]{2,22})`).exec(all)?.[1] : /^\d+$/.test(key) ? (new RegExp(`\\b${key}[ ,:-]+(?!(?:sc|dc|hdc|sts?|ch|rows?|rounds?)\\b)([A-Za-z][A-Za-z ]{2,20})`, 'i').exec(all) || new RegExp(`(?!(?:colou?r|no|to|with)\\b)\\b([A-Z][A-Za-z ]{2,20})[ (,-]+${key}\\b`).exec(all))?.[1] : key;
  // "chain 1 to close the puff" does not name color 1
  if (/^\d$/.test(key) && near && !Object.keys(HUES).some(h => near.toLowerCase().includes(h)) && !new RegExp(`^\\W*(?:colou?r |yarn )?${key}\\W{1,4}${near.trim()}`, 'im').test(all)) return { name: `Color ${key}`, hex: ["#2f78d0", "#fff1da", "#5f8f4e", "#7d45a8", "#35c2c4", "#8a5a3b"][i % 6] };
  const hue = near && Object.keys(HUES).find(h => near.toLowerCase().includes(h)); return { name: (hue ? `${/^[A-Z]/.test(key) || /^\d/.test(key) ? `${hue[0].toUpperCase()}${hue.slice(1)} (${key})` : key[0].toUpperCase() + key.slice(1)}` : /^[a-z]{3}/.test(key) ? key[0].toUpperCase() + key.slice(1) : near && /^\d/.test(key) ? `${near.trim()} (${key})` : `Color ${key}`).slice(0, 24), hex: hue ? HUES[hue] : SPARE[i % SPARE.length] };
}

// One row in a designer's own words, worked onto the row that is there. Gives { seq, custom } or null.
export function readRow(text, { n, row = null, mode = 'round', custom = [], terms = 'US', first = false }) {
  let t = String(text).replace(/\s+/g, ' ').trim().replace(/\b(?:a )?(?:shell|fan)s? (?:made )?(?:of|with) (\d{1,2}) ([a-z]{2,4})\b(?: (?=in\b))?/gi, '$1 $2 '); if (/\brep(?:eat)?\.? from \*/i.test(t) && t.split('*').length === 2) t = t.replace(/^(\W*(?:r(?:ou)?n?d|row) ?\d+ ?[:.)])?\s*/i, '$&*'); // the star it goes back to was left out
  const l = labelOf(t), on = { n, mode, custom, terms, first, outs: row?.tokens ? outsOf(row.tokens, stitchMap({ custom })) : null }; if (!STITCHY.test(t)) return null;
  const r = readText(`Round 1: ${l && !l.next ? l.rest : t}`, { on }), x = r.parts[0]?.rows[0]; return x && x.status !== 'guess' && x.seq.length && (!first || r.parts[0].start.type === 'ring') ? { ...(first ? { start: r.parts[0].start.n } : {}), seq: x.seq, custom: r.custom, sts: x.sts, why: x.status === 'check' ? x.why : '' } : null;
}

// Is this pasted text a written pattern, rather than a code or a note?
const roundsIn = t => (t.match(/^\W*(?:rows?|rnds?|rounds?|r)?\s*\d+(?:st|nd|rd|th)?\b[^\n]*\b(?:\d*(?:sc|dc|hdc|htr|tr|ch|inc|dec)\d*|crochet)\b/gim) || []).length;
export const looksWritten = t => roundsIn(t) > 1 || roundsIn(relay(t) || '') > 1;

// ---------- into a design ----------
// `use` lists the parts to bring in. They are laid out apart, ready to be put together.
export function toDesign(read, use = read.parts.map((_, i) => i)) {
  const parts = []; let left = 0, cut = false;
  for (const i of use) {
    const p = read.parts[i], make = Math.max(1, p.make), copies = []; for (let n = make; n > 0; n -= 2) copies.push(n > 1);
    copies.forEach((pair, q) => { if (parts.length >= MOST.parts) { left++; return; }
      const rows = []; for (const r of p.rows) for (let x = r.x; x > 0; x -= 200) if (r.loop) { rows.push({ loop: r.loop, x: Math.min(200, r.x) }); break; } else rows.push({ seq: clone(r.seq), c: r.c || 0, x: Math.min(200, x), note: (r.status !== 'ok' || /colours within/.test(r.why || '')) && r.src ? `${r.status !== 'ok' && r.why ? `${r.status === 'guess' ? 'Approximate' : 'Check'}: ${r.why}\n` : ''}Original${r.label ? ` ${r.label}` : ''}: ${r.src}`.slice(0, MOST.note) : '' });
      if (rows.length > MOST.rows) cut = true;
      parts.push(newPart({ name: (q ? `${p.name} ${q + 1}` : p.name).slice(0, 40), mode: p.mode, form: p.form, start: { ...p.start }, join: p.join ? 'join' : 'spiral', stuff: p.stuff && p.mode === 'round' && p.start.type === 'ring' && p.form === 'round' ? 0.6 : 0, pair, rows: rows.slice(0, MOST.rows) })); });
  }
  const d = sanitize({ title: read.title, terms: read.terms, gauge: read.gauge, colors: read.colors.length ? read.colors : [{ name: 'Main yarn', hex: '#4a7fb5' }], custom: read.custom, parts }), sm = stitchMap(d);
  // In rows, tallest at the back so nothing hides. Pairs mirror across the middle, so they get rows of their own
  const box = d.parts.map(p => { const z = layoutPart(compilePart(p, sm, 6000), p, d.gauge).size; return { p, w: Math.min(z.d ?? z.w ?? 5, 300), t: Math.min(z.h || 1, 300), deep: Math.min(z.d ?? 2, 300) }; });
  const span = x => (x.p.pair ? 2 : 1) * (x.w + 3), wide = Math.max(...box.map(span), Math.sqrt(box.reduce((n, x) => n + span(x) * (Math.max(x.deep, x.t) + 3), 0)) * 1.5), lines = [];
  for (const pair of [false, true]) { let l = null; for (const x of box.filter(q => !!q.p.pair === pair)) { if (!l || l.w + span(x) > wide + 0.01) lines.push(l = { pair, w: 0, t: 0, deep: 0, list: [] }); l.list.push(x); l.w += span(x); l.t = Math.max(l.t, x.t); l.deep = Math.max(l.deep, x.deep); } }
  lines.sort((m, n) => n.t - m.t); const tenth = v => Math.max(-200, Math.min(200, Math.round(v * 10) / 10)), full = lines.reduce((n, l) => n + l.deep + 3, -3); let z = -full / 2;
  for (const l of lines) { let x = l.pair ? 1.5 : -l.w / 2 + 1.5; for (const q of l.list) { q.p.pos = [tenth(x + q.w / 2), 0, tenth(z + l.deep / 2)]; x += q.w + 3; } z += l.deep + 3; }
  return { design: d, left, cut };
}
