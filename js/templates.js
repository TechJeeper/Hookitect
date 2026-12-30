// Starter designs and drag-in shapes, written in the same shorthand users can type.
import { newPart, sanitize, unpackRow, DEFAULT_COLORS } from './codec.js';
import { stitchMap } from './stitches.js';
import { compilePart, layoutPart, unitSize } from './engine.js';

const rows = list => list.map(r => unpackRow(r));
const seg = (k, op) => (k ? `[${k} sc, ${op}] *` : `${op} *`);

export function ballRows(n, even, c = 0) {
  const out = [['sc *', c]];
  for (let k = 0; k < n - 1; k++) out.push([seg(k, 'inc'), c]);
  out.push(['sc *', c, even]);
  for (let k = n - 2; k >= 0; k--) out.push([seg(k, 'dec'), c]);
  return rows(out);
}
const ball = (name, n, even, over = {}, c = 0) => newPart({ name, stuff: 0.7, rows: ballRows(n, even, c), ...over });
const tube = (name, n, len, over = {}, c = 0) => {
  const out = [['sc *', c]];
  for (let k = 0; k < n - 1; k++) out.push([seg(k, 'inc'), c]);
  out.push(['sc *', c, len]);
  return newPart({ name, stuff: 0.5, rows: rows(out), ...over });
};

export const SHAPES = [
  { id: 'ball', name: 'Ball', tip: 'Heads, bodies, noses', make: () => ball('Ball', 5, 5) },
  { id: 'tube', name: 'Tube', tip: 'Arms, legs, stems', make: () => tube('Tube', 3, 10) },
  { id: 'cone', name: 'Cone', tip: 'Beaks, horns, party hats', make: () => newPart({ name: 'Cone', stuff: 0.3, flip: true, rows: rows(['sc *', 'sc *', ...Array.from({ length: 6 }, (_, k) => [[seg(k, 'inc')], ['sc *']]).flat().map(x => (Array.isArray(x) ? x[0] : x))]) }) },
  { id: 'disc', name: 'Circle', tip: 'Coasters, bases, ears', make: () => newPart({ name: 'Circle', rows: rows(['sc *', ...Array.from({ length: 6 }, (_, k) => seg(k, 'inc'))]) }) },
  { id: 'square', name: 'Square', tip: 'Worked from the center out', make: () => square(4) },
  { id: 'panel', name: 'Panel', tip: 'Scarves, blankets, straps', make: () => newPart({ name: 'Panel', mode: 'flat', start: { type: 'chain', n: 20 }, rows: rows([['sc *', 0, 12]]) }) },
];

function square(n, colors = [0]) {
  const out = [['[3 dc, 2 ch] x4', colors[0]]];
  for (let k = 2; k <= n; k++) out.push([`[${2 * k - 1} dc, corner${k > 2 ? `, ${2 * k - 4} dc` : ''}] *`, colors[(k - 1) % colors.length]]);
  return newPart({ name: 'Square', form: 'square', start: { type: 'ring', n: 12 }, join: 'join', rows: rows(out) });
}

const D = o => sanitize({ colors: DEFAULT_COLORS, ...o });
const col = (...a) => a.map(([name, hex]) => ({ name, hex }));

// Nothing on the workspace yet
export const scratch = () => sanitize({ colors: DEFAULT_COLORS, gauge: { yarn: 4, st: 14, rows: 16, hook: 5 }, parts: [newPart({ name: 'Part 1', stuff: 0.5 })] });
export const isBlank = d => d.parts.length === 1 && !d.parts[0].rows.length && d.parts[0].start.type === 'ring';


// Shapes made to a size in centimeters. n sets how wide a shape is (rounds of shaping, or stitches across), m how long.
const cone = (n, m) => { const out = ['sc *']; let k = 0; for (let i = 1; i < m; i++) { const want = Math.floor(((i + 1) * n) / m + 1e-9); if (want > k) { out.push(seg(k++, 'inc')); } else out.push('sc *'); } return newPart({ name: 'Cone', stuff: 0.3, flip: true, rows: rows(out) }); };
export const SIZED = {
  ball: { ask: ['across'], max: [40], n: (a, u) => (Math.PI * a) / (6 * u.w), make: n => ball('Ball', Math.max(2, n), Math.max(1, n)) },
  tube: { ask: ['across', 'long'], max: [40, 200], n: (a, u) => (Math.PI * a) / (6 * u.w), m: (b, u) => b / u.h, make: (n, m) => tube('Tube', n, m) },
  cone: { ask: ['across', 'tall'], max: [40, 120], n: (a, u) => (Math.PI * a) / (6 * u.w) - 1, m: (b, u, a) => Math.hypot(b, a / 2) / u.h, make: (n, m) => cone(n, Math.max(m, n + 1)) },
  disc: { ask: ['across'], max: [50], n: (a, u) => (Math.PI * a) / (6 * u.w), make: n => newPart({ name: 'Circle', rows: rows(['sc *', ...Array.from({ length: n - 1 }, (_, k) => seg(k, 'inc'))]) }) },
  square: { ask: ['across'], max: [30], n: (a, u) => a / (4 * u.h), make: n => square(n) },
  panel: { ask: ['wide', 'long'], exact: true, max: [400, 800], n: (a, u) => a / u.w, m: (b, u) => b / u.h, make: (n, m) => newPart({ name: 'Panel', mode: 'flat', start: { type: 'chain', n }, rows: rows(Array.from({ length: Math.ceil(m / 200) }, (_, k) => ['sc *', 0, Math.min(200, m - k * 200)])) }) },
};
const PLAIN = stitchMap({ custom: [] });
export function measure(part, gauge) { const c = compilePart(part, PLAIN, 4e5), s = layoutPart(c, part, gauge).size; return { size: [s.d ?? s.w, s.h], most: Math.max(...c.rows.map(r => r.count)), rounds: c.rows.length - 1 }; }
// Crochet comes in whole stitches, so this finds the nearest size there is
export function sizedShape(id, want, gauge) {
  const S = SIZED[id], u = unitSize(gauge), clamp = (v, hi) => Math.max(1, Math.min(hi, Math.round(v))), near = (guess, hi, make, k) => {
    let v = clamp(guess, hi), best = [Infinity, v]; if (S.exact) return v;
    const seen = new Set(), look = x => { x = clamp(x, hi); if (seen.has(x)) return null; seen.add(x); const got = measure(make(x), gauge).size[k], e = Math.abs(got - want[k]); if (e < best[0] - 1e-6) best = [e, x]; return got; };
    for (let t = 0; t < 4; t++) { const got = look(v); if (!got) break; v = (v * want[k]) / got; } // stuffing changes the size, so correct the guess
    look(best[1] - 1); look(best[1] + 1); return best[1];
  };
  const m0 = S.m ? clamp(S.m(want[1], u, want[0]), S.max[1]) : 0, n = near(S.n(want[0], u), S.max[0], v => S.make(v, m0), 0);
  return S.make(n, S.m ? near(m0, S.max[1], v => S.make(n, v), 1) : 0);
}
export const TEMPLATES = [
  { id: 'toadstool', name: 'Toadstool', kind: 'Toy, 2 parts', bg: '#ffc933', make: () => D({
    title: 'Little toadstool', about: 'A pocket-sized mushroom with bobble spots.', tags: ['amigurumi', 'mushroom'], bg: '#ffc933',
    parts: [
      newPart({ name: 'Cap', flip: true, stuff: 0.75, pos: [0, 5.4, 0], rows: rows([
        'sc *', 'inc *', '[sc, inc] *', '[2 sc, inc] *', '[3 sc, inc] *', '[bob@B, 3 sc, inc] *', '[5 sc, inc] *', 'sc *', '[6 sc, bob@B] *', ['sc *', 0, 2], '[3 sc, bob@B, 3 sc] *', 'sc *',
        ['[5 blsc, dec] *', 1, 1, 'Join Cream. The back loop ridge makes the rim.'], ['[4 sc, dec] *', 1], ['[3 sc, dec] *', 1], ['[2 sc, dec] *', 1]]) }),
      newPart({ name: 'Stem', stuff: 0.6, pos: [0, 0, 0], rows: rows([['sc *', 1], ['inc *', 1], ['[sc, inc] *', 1], ['[2 sc, inc] *', 1], ['blsc *', 1], ['sc *', 1, 3], ['[6 sc, dec] *', 1], ['sc *', 1, 5]]) }),
    ] }) },
  { id: 'bear', name: 'Teddy', kind: 'Toy, 8 parts', bg: '#8fd3e8', make: () => D({
    title: 'Pocket teddy', about: 'A classic first toy: simple balls and tubes, sewn together.', tags: ['amigurumi', 'bear', 'toy'], bg: '#8fd3e8',
    colors: col(['Honey', '#c98a4b'], ['Oat', '#f6e3c5'], ['Cocoa', '#4a2f27']),
    parts: [
      ball('Head', 7, 6, { pos: [0, 6.6, 0] }), ball('Body', 6, 7, { pos: [0, 0, 0] }),
      newPart({ name: 'Ear', pair: true, stuff: 0.3, pos: [4.1, 14.6, 0], rot: [0, 0, 145], rows: rows(['sc *', 'inc *', '[sc, inc] *', ['sc *', 0, 2]]) }),
      newPart({ name: 'Arm', pair: true, stuff: 0.6, pos: [5.9, 2.8, 1.4], rot: [-14, 0, 42], rows: rows(['sc *', 'inc *', ['sc *', 0, 8]]) }),
      newPart({ name: 'Leg', pair: true, stuff: 0.6, pos: [3, 1.6, 6.5], rot: [-90, 0, 14], rows: rows([['sc *', 1], ['inc *', 1], '[5 sc, inc] *', ['sc *', 0, 6]]) }),
      newPart({ name: 'Muzzle', stuff: 0.4, pos: [0, 9.3, 5.1], rot: [-90, 0, 0], rows: rows([['sc *', 1], ['inc *', 1], ['[sc, inc] *', 1], ['sc *', 1]]) }),
      newPart({ name: 'Nose', stuff: 0.4, pos: [0, 9.9, 5.85], rot: [-90, 0, 0], rows: rows([['sc *', 2], ['sc *', 2]]) }),
      newPart({ name: 'Eye', pair: true, stuff: 0.4, pos: [1.9, 11.3, 4.5], rot: [-80, 0, -24], rows: rows([['sc *', 2], ['sc *', 2]]) }),
    ] }) },
  { id: 'beanie', name: 'Ribbed beanie', kind: 'Hat, from the top down', bg: '#f58fa8', make: () => D({
    title: 'Weekend beanie', about: 'Worked from the top down with a ribbed brim. It stretches, so it fits a head a little bigger than the size given.', tags: ['hat', 'wearable'], bg: '#f58fa8',
    colors: col(['Teal', '#167c80'], ['Cream', '#fff1da']),
    parts: [newPart({ name: 'Hat', flip: true, join: 'join', stuff: 0.4, start: { type: 'ring', n: 12 }, rows: rows([
      '12 dc', 'dcinc *', '[dc, dcinc] *', '[2 dc, dcinc] *', '[3 dc, dcinc] *', '[4 dc, dcinc] *', ['dc *', 0, 3], ['dc *', 1], ['dc *', 0], ['dc *', 1], ['dc *', 0], ['[fpdc, bpdc] *', 0, 3]]) })] }) },
  { id: 'ripple', name: 'Ripple blanket', kind: 'Flat, repeating', bg: '#5a3d8a', make: () => D({
    title: 'Sunset ripple', about: 'Chevrons from paired increases and decreases. Repeat until it is big enough.', tags: ['blanket', 'ripple'], bg: '#5a3d8a',
    colors: col(['Coral', '#ff7a59'], ['Butter', '#ffd98a'], ['Rose', '#e8517f'], ['Plum', '#a23c7a']),
    parts: [newPart({ name: 'Blanket', mode: 'flat', start: { type: 'chain', n: 64 }, rows: rows([0, 1, 2, 3].map(c => ['[dcinc, 5 dc, 2 dcdec, 5 dc, dcinc] *', c, 2]).concat([[4, 2]])) })] }) },
  { id: 'square', name: 'Solid square', kind: 'From the center out', bg: '#cfe05a', make: () => D({
    title: 'Sunny square', about: 'A solid square to join into blankets, bags and cushions.', tags: ['motif', 'square'], bg: '#cfe05a',
    colors: col(['Marigold', '#ffb11b'], ['Cream', '#fff4e0'], ['Sky', '#3f8fd2']), parts: [square(6, [0, 1, 2])] }) },
  { id: 'coaster', name: 'Shell coaster', kind: 'Flat round', bg: '#2f7fd6', make: () => D({
    title: 'Scallop coaster', about: 'An evening project with a shell edging.', tags: ['coaster', 'home'], bg: '#2f7fd6',
    colors: col(['Cream', '#fff4e0'], ['Tomato', '#ec4b3c'], ['Marigold', '#ffb11b']),
    parts: [newPart({ name: 'Coaster', join: 'join', start: { type: 'ring', n: 12 }, rows: rows([['12 dc', 2], ['dcinc *', 0], ['[dc, dcinc] *', 0], ['[2 dc, dcinc] *', 1], ['[slst, sk, shell, sk] *', 0]]) })] }) },
  { id: 'basket', name: 'Basket', kind: 'Home, sturdy', bg: '#ff9d66', make: () => D({
    title: 'Catch-all basket', about: 'A flat base, a back loop turn and straight sides.', tags: ['basket', 'home'], bg: '#ff9d66',
    colors: col(['Denim', '#2f5d8c'], ['Chalk', '#f7f2e8']), gauge: { yarn: 5, st: 13, rows: 14, hook: 6 },
    parts: [newPart({ name: 'Basket', rows: rows(['sc *', 'inc *', '[sc, inc] *', '[2 sc, inc] *', '[3 sc, inc] *', '[4 sc, inc] *', '[5 sc, inc] *', '[6 sc, inc] *', 'blsc *', ['sc *', 0, 5], ['sc *', 1, 4], ['[3 sc, puff] *', 1], ['sc *', 0, 2]]) })] }) },
  { id: 'round', name: 'Starter, in the round', kind: 'Starts with a magic ring', bg: '#ffc933', make: () => D({ title: 'Untitled design', parts: [newPart({ name: 'Part 1', stuff: 0.5, rows: rows(['sc *', 'inc *']) })] }) },
  { id: 'flat', name: 'Starter, back and forth', kind: 'Starts with a chain', bg: '#8fd3e8', make: () => D({ title: 'Untitled design', bg: '#8fd3e8', parts: [newPart({ name: 'Part 1', mode: 'flat', start: { type: 'chain', n: 16 }, rows: rows([['sc *', 0, 4]]) })] }) },
];
