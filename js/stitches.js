// Stitch vocabulary. Every stitch says how many stitches of the previous row it
// uses (`use`) and what it leaves behind for the next one (`out`, a list of bases).

// Bases are the primitive shapes we can draw. h = height in sc rows, yarn = length in stitch widths.
export const BASES = {
  ch: { h: 0.4, yarn: 3.5, open: true }, slst: { h: 0.4, yarn: 3.5 },
  sc: { h: 1, yarn: 6.7 }, blo: { h: 1, yarn: 6.7 }, flo: { h: 1, yarn: 6.7 },
  hdc: { h: 1.5, yarn: 9 }, dc: { h: 2, yarn: 12 }, tr: { h: 3, yarn: 16 }, dtr: { h: 4, yarn: 20 },
  fp: { h: 2, yarn: 13 }, bp: { h: 2, yarn: 13 },
  bobble: { h: 1.25, yarn: 40 }, puff: { h: 1.2, yarn: 26 }, popcorn: { h: 1.25, yarn: 46 },
  loop: { h: 1, yarn: 14 }, drop: { h: 1, len: 2, yarn: 13 }, // reaches down past the row below, and is as tall as a single crochet above it
  picot: { h: 1, yarn: 10 },
};

const S = (id, name, uk, ukAbbr, use, out, level, how, extra = {}) =>
  ({ id, abbr: id, name, uk, ukAbbr, use, out, level, how, h: Math.max(0, ...out.map(b => BASES[b].h)), ...extra });

export const STITCHES = [
  S('ch', 'Chain', 'Chain', 'ch', 0, ['ch'], 1, 'Yarn over, pull through the loop on your hook.'),
  S('slst', 'Slip stitch', 'Slip stitch', 'ss', 1, ['slst'], 1, 'Insert hook, yarn over, pull through the stitch and the loop on your hook.'),
  S('sc', 'Single crochet', 'Double crochet', 'dc', 1, ['sc'], 1, 'Insert hook, yarn over, pull up a loop, yarn over, pull through both loops.'),
  S('hdc', 'Half double crochet', 'Half treble', 'htr', 1, ['hdc'], 1, 'Yarn over, insert hook, pull up a loop, yarn over, pull through all three loops.'),
  S('dc', 'Double crochet', 'Treble', 'tr', 1, ['dc'], 1, 'Yarn over, insert hook, pull up a loop, [yarn over, pull through 2 loops] twice.'),
  S('tr', 'Treble crochet', 'Double treble', 'dtr', 1, ['tr'], 1, 'Yarn over twice, insert hook, pull up a loop, [yarn over, pull through 2 loops] three times.'),
  S('dtr', 'Double treble', 'Triple treble', 'ttr', 1, ['dtr'], 1, 'Yarn over three times, insert hook, pull up a loop, [yarn over, pull through 2 loops] four times.'),
  S('inc', 'Increase', 'Increase', 'inc', 1, ['sc', 'sc'], 1, 'Work 2 single crochet in the same stitch. Adds one stitch.', { ukHow: 'Work 2 double crochet in the same stitch. Adds one stitch.' }),
  S('dec', 'Decrease', 'Decrease', 'dec', 2, ['sc'], 1, 'Pull up a loop in each of the next 2 stitches, yarn over, pull through all three loops. Removes one stitch.'),
  S('sk', 'Skip', 'Miss', 'miss', 1, [], 1, 'Leave the next stitch unworked.'),
  S('bob', 'Bobble', 'Bobble', 'bob', 1, ['bobble'], 1, 'Work 5 double crochet in the same stitch, but leave the last loop of each one on your hook. Yarn over and pull through all 6 loops.', { ukHow: 'Work 5 trebles in the same stitch, but leave the last loop of each one on your hook. Yarn over and pull through all 6 loops.' }),

  S('invdec', 'Invisible decrease', 'Invisible decrease', 'invdec', 2, ['sc'], 2, 'Insert hook in the front loop only of each of the next 2 stitches, yarn over, pull through both front loops, yarn over, pull through the 2 loops left. Hardly shows on toys.'),
  S('blsc', 'Back loop single', 'Back loop double', 'bldc', 1, ['blo'], 2, 'Work a single crochet in the back loop only. Leaves a neat ridge.', { ukHow: 'Work a double crochet in the back loop only. Leaves a neat ridge.' }),
  S('flsc', 'Front loop single', 'Front loop double', 'fldc', 1, ['flo'], 2, 'Work a single crochet in the front loop only.', { ukHow: 'Work a double crochet in the front loop only.' }),
  S('inc3', '3 single crochet in one', '3 double crochet in one', 'inc3', 1, ['sc', 'sc', 'sc'], 2, 'Work 3 single crochet in the same stitch. Adds two stitches.', { ukHow: 'Work 3 double crochet in the same stitch. Adds two stitches.' }),
  S('hdcinc', 'Half double crochet increase', 'Half treble increase', 'htrinc', 1, ['hdc', 'hdc'], 2, 'Work 2 half double crochet in the same stitch.', { ukHow: 'Work 2 half trebles in the same stitch.' }),
  S('hdcdec', 'Half double crochet 2 together', 'Half treble 2 together', 'htrdec', 2, ['hdc'], 2, '[Yarn over, insert hook in the next stitch, pull up a loop] twice, yarn over, pull through all 5 loops. Removes one stitch.', { abbr: 'hdc2tog', ukAbbr: 'htr2tog' }),
  S('dcinc', 'Double crochet increase', 'Treble increase', 'trinc', 1, ['dc', 'dc'], 2, 'Work 2 double crochet in the same stitch.', { ukHow: 'Work 2 trebles in the same stitch.' }),
  S('dcinc3', '3 double crochet in one', '3 treble in one', 'trinc3', 1, ['dc', 'dc', 'dc'], 2, 'Work 3 double crochet in the same stitch. Adds two stitches.', { ukHow: 'Work 3 trebles in the same stitch. Adds two stitches.' }),
  S('corner', 'Square corner', 'Square corner', 'corner', 2, ['dc', 'dc', 'ch', 'ch', 'dc', 'dc'], 2, 'Work (2 double crochet, chain 2, 2 double crochet) into the chain space at the corner.', { ukHow: 'Work (2 trebles, chain 2, 2 trebles) into the chain space at the corner.', yarn: 55 }),
  S('sccorner', 'Single corner', 'Double corner', 'dc-corner', 2, ['sc', 'ch', 'ch', 'sc'], 2, 'Work (single crochet, chain 2, single crochet) into the chain space at the corner.', { ukHow: 'Work (double crochet, chain 2, double crochet) into the chain space at the corner.', abbr: 'sc-corner', yarn: 20 }),
  S('dcdec', 'Double crochet 2 together', 'Treble 2 together', 'trdec', 2, ['dc'], 2, 'Yarn over, insert hook in the next stitch, pull up a loop, yarn over, pull through 2 loops. Do the same in the stitch after it, then yarn over and pull through all 3 loops left. Removes one stitch.', { abbr: 'dc2tog', ukAbbr: 'tr2tog' }),
  S('fpdc', 'Front post double', 'Front post treble', 'fptr', 1, ['fp'], 2, 'Work a double crochet around the upright part (the post) of the stitch below, going in and out from the front. It sticks out towards you.', { ukHow: 'Work a treble around the upright part (the post) of the stitch below, going in and out from the front. It sticks out towards you.' }),
  S('bpdc', 'Back post double', 'Back post treble', 'bptr', 1, ['bp'], 2, 'Work a double crochet around the upright part (the post) of the stitch below, going in and out from the back. It sinks away from you.', { ukHow: 'Work a treble around the upright part (the post) of the stitch below, going in and out from the back. It sinks away from you.' }),
  S('dropdc', 'Drop double', 'Drop treble', 'drop-tr', 1, ['drop'], 2, 'Work a double crochet into the front loop of the stitch two rows below, in front of the row between. Leave the stitch behind it unworked. This is the long stitch of mosaic crochet.', { abbr: 'drop-dc', ukHow: 'Work a treble into the front loop of the stitch two rows below, in front of the row between. Leave the stitch behind it unworked. This is the long stitch of mosaic crochet.' }),
  S('puff', 'Puff', 'Puff', 'puff', 1, ['puff'], 2, '[Yarn over, insert hook, pull up a long loop] 4 times in the same stitch, yarn over, pull through all loops.'),
  S('pop', 'Popcorn', 'Popcorn', 'pop', 1, ['popcorn'], 2, 'Work 5 double crochet in one stitch, drop the loop, insert hook in the first of the 5, pull the loop through.', { ukHow: 'Work 5 trebles in one stitch, drop the loop, insert hook in the first of the 5, pull the loop through.' }),
  S('shell', 'Shell', 'Shell', 'shell', 1, ['dc', 'dc', 'dc', 'dc', 'dc'], 2, 'Work 5 double crochet in the same stitch.', { ukHow: 'Work 5 trebles in the same stitch.' }),
  S('vst', 'V stitch', 'V stitch', 'vst', 1, ['dc', 'ch', 'dc'], 2, 'Work (double crochet, chain 1, double crochet) in the same stitch.', { ukHow: 'Work (treble, chain 1, treble) in the same stitch.' }),
  S('cl', 'Cluster', 'Cluster', 'cl', 3, ['dc'], 2, 'Yarn over, insert hook in the next stitch, pull up a loop, yarn over, pull through 2 loops. Do the same in each of the 2 stitches after it, then yarn over and pull through all 4 loops left.'),
  S('lpst', 'Loop stitch', 'Loop stitch', 'lpst', 1, ['loop'], 2, 'Work a single crochet, holding a long loop of yarn at the back with your finger. Good for fur and fringe.', { ukHow: 'Work a double crochet, holding a long loop of yarn at the back with your finger. Good for fur and fringe.' }),
  S('picot', 'Picot', 'Picot', 'picot', 0, [], 2, 'Chain 3, slip stitch in the first chain. A small decorative point.', { deco: 'picot' }),
];
export const BUILTIN = new Map(STITCHES.map(s => [s.id, s]));

// Where a stitch goes, when that isn't the top of the next stitch. A token carries it as `p`:
// d: rows down (1 is the row below), w: which bit of the stitch, z: 1 when it passes behind the rows between,
// o: how many stitches back, counted from the next one, u: how many stitches of the row below it uses up.
export const SPOTS = { fl: 'Front loop', bl: 'Back loop', fp: 'Front post', bp: 'Back post', sp: 'Chain space' };
export const MAX_DOWN = 60;
export const canPlace = def => !!def && def.use > 0 && def.out.length > 0;
export function cleanPlace(p, def) {
  if (!p || typeof p !== 'object' || !canPlace(def)) return null; const n = (v, a, b) => (Number.isInteger(v) ? Math.min(b, Math.max(a, v)) : null), o = {};
  const d = n(p.d, 1, MAX_DOWN), back = n(p.o, 0, 99), u = n(p.u, 0, 20);
  if (d > 1) o.d = d; if (Object.hasOwn(SPOTS, p.w)) o.w = p.w; if (d > 1 && p.z) o.z = 1; if (back) o.o = back; if (u !== null && u !== def.use) o.u = u;
  return Object.keys(o).length ? o : null;
}
export const useOf1 = (t, sm) => t.p?.u ?? sm.get(t.s)?.use ?? 0;

export const METHODS = {
  same: 'All in the same stitch',
  tog: 'Worked together into one',
  row: 'One after another',
};
export const LOOKS = { auto: 'Match the stitches used', bobble: 'Bobble', puff: 'Puff', popcorn: 'Popcorn', loop: 'Fringe loop', fp: 'Raised post', blo: 'Ridge' };

// Turn a saved custom stitch into the same shape as a built-in one.
export function deriveCustom(c) {
  const parts = c.parts.flatMap(p => Array(p.n).fill(BUILTIN.get(p.s))).filter(Boolean);
  const outs = parts.flatMap(p => p.out);
  const tallest = outs.reduce((a, b) => (BASES[b].h > BASES[a]?.h || !a ? b : a), '') || 'ch';
  const sumUse = parts.reduce((t, p) => t + p.use, 0);
  let use = sumUse, out = outs;
  if (c.how === 'same') use = Math.min(1, sumUse);
  if (c.how === 'tog') out = [tallest];
  if (c.look && c.look !== 'auto') out = out.map(b => (b === 'ch' ? b : c.look));
  const yarn = parts.reduce((t, p) => t + yarnOf(p), 0);
  return { id: c.id, abbr: c.abbr, ukAbbr: c.abbr, name: c.name, uk: c.name, use, out, level: 1, custom: true, yarn,
    how: c.text || describeCustom(c, false), ukHow: c.text || describeCustom(c, true),
    h: c.h || Math.max(0.4, ...out.map(b => BASES[b].h)) };
}
export function describeCustom(c, uk) {
  const list = c.parts.map(p => { const s = BUILTIN.get(p.s); return p.s === 'ch' ? `ch ${p.n}` : `${p.n} ${uk ? s.ukAbbr : s.abbr}`; }).join(', ');
  if (c.how === 'same') return `Work (${list}) in the same stitch.`;
  if (c.how === 'tog') return `Work (${list}) together, finishing as one stitch.`;
  return `Work ${list}, one after another.`;
}
export function yarnOf(def) {
  if (def.yarn) return def.yarn;
  if (def.deco) return BASES[def.deco].yarn;
  return def.out.reduce((t, b) => t + BASES[b].yarn, 0) * (def.use > 1 && def.out.length ? def.use / def.out.length : 1);
}

// All stitches available in a design, keyed by id.
export function stitchMap(design) {
  const m = new Map(BUILTIN);
  for (const c of design.custom || []) m.set(c.id, deriveCustom(c));
  return m;
}
export const abbrOf = (def, terms) => (terms === 'UK' ? def.ukAbbr : def.abbr);
export const nameOf = (def, terms) => (terms === 'UK' ? def.uk : def.name);
export const howOf = (def, terms) => (terms === 'UK' && def.ukHow) || def.how;

// Typical starting points per 10 cm / 4 in. Always swatch.
export const YARNS = [
  { id: 0, name: 'Lace', st: 32, rows: 36, hook: 2 },
  { id: 1, name: 'Fingering', st: 26, rows: 29, hook: 2.75 },
  { id: 2, name: 'Sport', st: 19, rows: 22, hook: 4 },
  { id: 3, name: 'DK', st: 16, rows: 18, hook: 4.5 },
  { id: 4, name: 'Worsted', st: 14, rows: 16, hook: 5 },
  { id: 5, name: 'Bulky', st: 11, rows: 12, hook: 6.5 },
  { id: 6, name: 'Super bulky', st: 8, rows: 9, hook: 9 },
  { id: 7, name: 'Jumbo', st: 6, rows: 7, hook: 15 },
];
