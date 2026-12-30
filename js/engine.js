// Turns a part (rows of tokens) into counted stitches, then into 3D positions.
// No DOM and no three.js here, so it can be tested in Node.
import { BASES, yarnOf } from './stitches.js';

export const MAX_LEGS = 24000;
export const MAX_ROWS = 400;

const useOf = (t, sm) => (t.g ? t.g.reduce((a, c) => a + useOf(c, sm) * (c.n || 1), 0) : sm.get(t.s)?.use ?? 0);
const isFill = t => t.n === 0;

// Work out how many times each token really happens given `avail` stitches to work into.
export function resolveSeq(seq, avail, sm) {
  let fixed = 0, fill = -1;
  seq.forEach((t, i) => { if (isFill(t) && fill < 0) fill = i; else fixed += useOf(t, sm) * (t.n || 1); });
  const out = seq.map((t, i) => {
    let n = t.n || 1;
    if (i === fill) { const u = useOf(t, sm); n = u ? Math.max(0, Math.floor((avail - fixed) / u)) : 1; }
    return { ...t, n, filled: i === fill };
  });
  const used = out.reduce((a, t) => a + useOf(t, sm) * t.n, 0);
  return { tokens: out, used, hasFill: fill >= 0 };
}

// Expand "repeat last k rows" items into a flat list of rows to work.
export function expandItems(items) {
  const out = [];
  items.forEach((it, idx) => {
    if (out.length >= MAX_ROWS) return;
    if (it.loop) {
      const src = [];
      for (let j = idx - 1; j >= 0 && src.length < it.loop && !items[j].loop; j--) src.unshift(j);
      for (let t = 0; t < it.x; t++) for (const j of src) for (let k = 0; k < items[j].x; k++)
        if (out.length < MAX_ROWS) out.push({ row: items[j], item: idx, loop: idx, src: j, copy: t });
    } else for (let k = 0; k < it.x; k++) if (out.length < MAX_ROWS) out.push({ row: it, item: idx });
  });
  return out;
}

export function compilePart(part, sm, budget = MAX_LEGS) {
  const start = part.start, issues = [], yarn = {};
  const first = part.rows.find(r => !r.loop);
  const base = { no: 0, item: -1, count: start.n, avail: 0, used: 0, h: start.type === 'ring' ? 0 : 0.4, legs: [], tops: Array(start.n).fill(1), c: first?.c ?? 0, tokens: [] };
  if (start.type !== 'ring') for (let j = 0; j < start.n; j++) base.legs.push({ a: j + 0.5, b: j + 0.5, base: 'ch', c: base.c, t: 1, wide: 1, own: true });
  yarn[base.c] = start.type === 'ring' ? 12 : start.n * BASES.ch.yarn;
  const rows = [base];
  let total = base.legs.length, truncated = false;

  for (const e of expandItems(part.rows)) {
    const prev = rows[rows.length - 1], ring = rows.length === 1 && start.type === 'ring';
    const avail = prev.count, res = resolveSeq(e.row.seq, avail, sm), no = rows.length;
    const r = { no, item: e.item, loop: e.loop, src: e.src, copy: e.copy, avail, used: res.used, tokens: res.tokens, c: e.row.c, note: e.row.note, legs: [], tops: [], count: 0, h: 0 };
    let k = 0, j = 0;
    const heights = [], place = (t, c) => {
      const d = sm.get(t.s); if (!d) return;
      const col = t.c ?? c;
      yarn[col] = (yarn[col] || 0) + yarnOf(d);
      const O = d.out.length, L = O ? Math.max(d.use, O) : 0;
      for (let l = 0; l < L; l++) {
        const b = d.out[Math.floor((l / L) * O)];
        r.legs.push({ a: k + ((l + 0.5) / L) * d.use, b: j + ((l + 0.5) / L) * O, base: b, c: col, h: b === 'ch' ? 0 : d.custom ? d.h : BASES[b].h, wide: Math.max(0.62, O / L), own: d.use === 0 || b === 'ch', ...(O > d.use && d.use && d.use <= 2 ? { ca: k + d.use / 2, mid: j + O / 2 } : d.use > O && O === 1 ? { cb: j + 0.5 } : {}), multi: O > 2 && l === 0 ? O : 0, st: d.id });
      }
      if (d.deco) r.legs.push({ a: k, b: j, base: d.deco, c: col, h: 0, wide: 1, own: true, deco: true, st: d.id });
      for (const b of d.out) heights.push(b === 'ch' ? 0 : d.custom ? d.h : BASES[b].h);
      k += d.use; j += O;
    };
    outer: for (const t of res.tokens) for (let n = 0; n < t.n; n++) {
      if (total + r.legs.length > budget) { truncated = true; break outer; }
      if (t.g) { for (const c of t.g) for (let m = 0; m < (c.n || 1); m++) place(c, e.row.c); } else place(t, e.row.c);
    }
    if (truncated) { issues.push({ item: e.item, row: no, kind: 'big', text: 'This design has reached the size limit, so later stitches are not shown or counted.' }); break; }
    r.count = j;
    r.h = Math.max(0.4, ...heights);
    r.tops = heights.map(h => (h ? Math.min(1, h / r.h) : 1));
    for (const l of r.legs) l.t = l.h ? Math.min(1, l.h / r.h) : 1;
    total += r.legs.length;
    const R = part.mode === 'flat' ? 'Row' : 'Round';
    const seen = issues.some(x => x.item === e.item);
    if (!ring && !seen) {
      const left = avail - r.used;
      if (left > 0) issues.push({ item: e.item, row: no, kind: 'left', n: left, text: `${R} ${no} leaves ${left} ${left > 1 ? 'stitches' : 'stitch'} unworked.` });
      if (left < 0) issues.push({ item: e.item, row: no, kind: 'over', n: -left, text: `${R} ${no} needs ${-left} more ${left < -1 ? 'stitches' : 'stitch'} than round ${no - 1} has.`.replace('than round', `than ${R.toLowerCase()}`) });
    }
    if (!r.count && !seen) issues.push({ item: e.item, row: no, kind: 'empty', text: `${R} ${no} has no stitches yet.` });
    rows.push(r);
    if (!r.count) break;
  }
  return { rows, issues, yarn, total, truncated };
}

// Chains are counted apart from stitches, the way crocheters count them
export function tally(r) {
  const at = []; let run = 0; for (const l of r.legs) if (!l.deco) { if (l.base === 'ch') run++; else { if (run) at.push(run); run = 0; } } if (run) at.push(run);
  const ch = at.reduce((a, b) => a + b, 0); return { sts: r.count - ch, ch, gaps: at };
}

// ---------- shape ----------
export const unitSize = g => ({ w: 10 / g.st, h: 10 / g.rows });
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

function roundProfile(comp, part, { w, h }) {
  const square = part.form === 'square', n = comp.rows.length;
  const r = [part.start.type === 'ring' ? w * 0.22 : (comp.rows[0].count * w) / TAU], y = [0], target = [r[0]], len = [0], excess = [1];
  for (let i = 1; i < n; i++) {
    const R = comp.rows[i], H = R.h * h, tr = Math.max(w * 0.2, (R.count * w) / TAU), p = r[i - 1];
    len.push(H);
    if (square) { r.push(p + H); y.push(0); target.push(r[i]); excess.push((R.count * w) / (8 * r[i])); continue; }
    const q = (tr - p) / H;
    if (q >= 1) { r.push(p + H); y.push(y[i - 1]); }
    else if (q <= -1) { r.push(Math.max(w * 0.12, p - H)); y.push(y[i - 1] + H * 0.12); }
    else { let dy = Math.sqrt(1 - q * q); if (q > 0.78) dy *= (1 - q) / 0.22; r.push(tr); y.push(y[i - 1] + H * dy); }
    target.push(tr); excess.push(tr / r[i]);
  }
  // a flat square settles between what its rows measure and what its stitches measure
  if (square && n > 1) { const f = Math.min(1.3, Math.max(0.8, (comp.rows[n - 1].count * w) / 8 / r[n - 1])), k = (1 + f) / 2; for (let i = 1; i < n; i++) { r[i] *= k; target[i] = r[i]; excess[i] /= k; } }
  if (!square && part.stuff > 0 && n > 3) relax(r, y, target, len, part.stuff, w);
  // every part sits on its own base, whichever end it starts from
  const lo = Math.min(...y), hi = Math.max(...y); for (let i = 0; i < n; i++) y[i] = part.flip ? y[i] - hi : y[i] - lo;
  return { r, y, excess, square };
}

// Inflate the profile: pressure pushes outward, yarn length holds it back.
function relax(r, y, target, len, amount, w) {
  const n = r.length, p = w * 0.09 * amount, nr = Array(n), ny = Array(n);
  for (let it = 0; it < 220; it++) {
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dr = r[b] - r[a], dy = y[b] - y[a], l = Math.hypot(dr, dy) || 1;
      nr[i] = dy / l; ny[i] = -dr / l;
    }
    for (let i = 1; i < n - 1; i++) { r[i] += nr[i] * p; y[i] += ny[i] * p; }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < n; i++) {
        const dr = r[i] - r[i - 1], dy = y[i] - y[i - 1], l = Math.hypot(dr, dy) || 1e-6, k = ((l - len[i]) / l) * 0.5;
        r[i - 1] += dr * k; y[i - 1] += dy * k; r[i] -= dr * k; y[i] -= dy * k;
      }
      r[0] = target[0];
      for (let i = 1; i < n; i++) r[i] = Math.min(target[i] * 1.05, Math.max(target[i] * (1 - 0.3 * amount), r[i]));
    }
  }
}

// How far round the first corner of a square sits. Rounds without corners line up with the ones before them.
export function cornerAt(R) {
  const big = Math.max(0, ...R.legs.map(l => l.multi)), m = big && R.legs.find(l => l.multi === big), gap = !m && R.legs.find((l, i) => l.base === 'ch' && R.legs[i + 1]?.base === 'ch'), k = (R.count - 12) / 8;
  if (gap) return Math.ceil(gap.b) / R.count; // first round: the corners are the chain spaces
  return (m ? Math.floor(m.b) + big / 2 : (Number.isInteger(k) && k > 0 ? k : 0) + 0.5) / R.count;
}
// The next round of a square. Double crochet squares turn on a chain space and gain 16 a round; single crochet
// squares put 3 in the corner stitch and gain 8. `prev` is the row being worked into.
export function squareRow(prev, count, s) {
  const list = prev?.seq?.flatMap(t => t.g || [t]) || [], spaced = list.some(t => t.s === 'ch' || t.s === 'corner'), t = (st, n) => (n > 0 ? [{ s: st, n }] : []);
  if (spaced) { const k = (count - 20) / 16 + 2; if (!Number.isInteger(k) || k < 2) return null; return [{ g: [...t('dc', 2 * k - 1), { s: 'corner', n: 1 }, ...t('dc', 2 * k - 4)], n: 0 }]; }
  const k = (count - 12) / 8; if (!Number.isInteger(k) || k < 0) return null;
  const st = s === 'sc' ? 'sc' : 'dc', c = { s: s === 'sc' ? 'inc3' : 'dcinc3', n: 1 }, side = count / 4 - 1;
  return k ? [...t(st, k), c, { g: [...t(st, side), c], n: 3 }, ...t(st, side - k)] : [{ g: [c, ...t(st, side)], n: 0 }];
}

function layoutRound(comp, part, u) {
  const { w } = u, P = roundProfile(comp, part, u), n = comp.rows.length, sign = part.flip ? -1 : 1;
  const phase = comp.rows.map(R => {
    if (!P.square || !R.count) return 0;
    return -cornerAt(R);
  });
  const at = (i, frac, t, out = 0) => {
    const j = Math.max(0, i - 1), r = lerp(P.r[j], P.r[i], t), y = lerp(P.y[j], P.y[i], t);
    let tr = P.r[i] - P.r[j], ty = P.y[i] - P.y[j]; const l = Math.hypot(tr, ty) || 1; tr /= l; ty /= l;
    if (!i) { tr = P.r[1] - P.r[0] || 0; ty = P.y[1] - P.y[0] || 1; const m = Math.hypot(tr, ty) || 1; tr /= m; ty /= m; }
    let f = frac + phase[i];
    if (P.square) {
      f = ((f % 1) + 1) % 1; const s = f * 4, side = Math.floor(s) % 4, v = (s - Math.floor(s)) * 2 - 1;
      const [x, z] = [[1, -v], [-v, -1], [-1, v], [v, 1]][side];
      // flat squares face the viewer
      return { p: [x * r, z * r, out], n: [0, 0, 1] };
    }
    const th = f * TAU, c = Math.cos(th), s = Math.sin(th);
    const e = lerp(P.excess[j], P.excess[i], t), ruf = e > 1.14 ? Math.min(0.55, (e - 1.14) * 0.9) * r * 0.5 * Math.sin(th * 7) : 0;
    const nr = ty, ny = -tr, o = out + ruf, rr = Math.max(0.01, r + nr * o);
    return { p: [rr * s, (y + ny * o) * sign, rr * c], n: [nr * s, ny * sign, nr * c] };
  };
  const legs = [];
  for (let i = 0; i < n; i++) {
    const R = comp.rows[i], pr = comp.rows[Math.max(0, i - 1)], N = R.count || 1, M = pr.count || 1;
    const width = Math.min(w * 1.25, P.square ? (8 * P.r[i]) / N : (TAU * P.r[i]) / N);
    for (const L of R.legs) {
      const B = at(i, L.b / N, L.t);
      let A;
      if (L.own || !i) { A = i ? at(i, L.b / N, L.base === 'ch' ? Math.max(0, 1 - 0.4 / R.h) : 0) : { p: B.p.slice(), n: B.n }; if (!i) A.p[1] -= 0.4 * u.h * sign; }
      else if (i === 1 && part.start.type === 'ring') A = at(0, L.b / N - phase[0] + phase[1], 1);
      else A = at(i - 1, L.a / M, pr.tops[Math.min(M - 1, Math.floor(L.a))] ?? 1);
      legs.push({ base: L.base, c: L.c, row: i, a: A.p, b: B.p, n: B.n, w: width * L.wide });
    }
  }
  const strips = []; // surface used for backing and picking
  const seg = P.square ? 8 : 40;
  for (let i = 1; i < n; i++) {
    const a = [], b = [];
    for (let k = 0; k <= seg; k++) {
      const f = k / seg;
      a.push(at(i - 1, f - phase[i - 1], 1, -0.14 * w).p); b.push(at(i, f - phase[i], 1, -0.14 * w).p);
    }
    strips.push({ row: i, a, b });
  }
  const ys = P.y, rm = Math.max(...P.r);
  const size = P.square ? { w: rm * 2, h: rm * 2, flat: true } : { d: rm * 2, h: Math.max(...ys) - Math.min(...ys) };
  const shape = [];
  P.excess.forEach((e, i) => { if (i > 1 && !P.square && e > 1.2) shape.push({ row: i, item: comp.rows[i].item, kind: 'ruffle' }); });
  return { legs, strips, size, shape };
}

function layoutFlat(comp, part, u) {
  const { w, h } = u, n = comp.rows.length, X = [], Y = [0], off = [];
  // x of position p (in worked order) on row i; rows alternate direction because the work is turned
  const xs = (i, p) => X[i].x0 + X[i].d * p * w;
  const offAt = (i, p) => {
    const o = off[i], N = o.length; if (!N) return 0;
    const q = Math.min(N - 1, Math.max(0, p - 0.5)), k = Math.floor(q), f = q - k; return lerp(o[k], o[Math.min(N - 1, k + 1)], f);
  };
  X.push({ x0: (-comp.rows[0].count * w) / 2, d: 1 }); off.push(Array(comp.rows[0].count).fill(0));
  for (let i = 1; i < n; i++) {
    const R = comp.rows[i], prev = comp.rows[i - 1], d = -X[i - 1].d;
    let s = 0, m = 0;
    for (const L of R.legs) if (!L.own) { s += xs(i - 1, prev.count - L.a) - d * L.b * w; m++; }
    X.push({ x0: m ? s / m : (-d * R.count * w) / 2, d });
    Y.push(Y[i - 1] + R.h * h);
    // Leaning stitches tilt the row: this is what makes ripples ripple.
    const slope = Array(R.count).fill(0), cnt = Array(R.count).fill(0);
    for (const L of R.legs) if (!L.own) {
      const j = Math.min(R.count - 1, Math.floor(L.b)), lean = (xs(i, L.b) - xs(i - 1, prev.count - L.a)) / (R.h * h);
      slope[j] += Math.max(-1, Math.min(1, lean)); cnt[j]++;
    }
    const o = Array(R.count).fill(0); let acc = 0, sum = 0;
    for (let j = 0; j < R.count; j++) { acc -= (slope[j] / (cnt[j] || 1)) * d * w * 0.8; o[j] = acc; sum += acc; }
    const mean = sum / (R.count || 1);
    off.push(o.map((v, j) => lerp(v - mean, offAt(i - 1, ((R.count - j - 0.5) / R.count) * prev.count), i > 1 ? 0.45 : 0.1)));
  }
  const at = (i, p, t, z = 0) => {
    if (!i) return [xs(0, p), offAt(0, p) - (1 - t) * 0.4 * h, z];
    const x = xs(i, p), below = Y[i - 1] + offAt(i - 1, comp.rows[i - 1].count * (1 - p / (comp.rows[i].count || 1)));
    return [x, lerp(below, Y[i] + offAt(i, p), t), z];
  };
  const legs = [], nn = [0, 0, 1];
  let minX = 1e9, maxX = -1e9;
  for (let i = 0; i < n; i++) {
    const R = comp.rows[i], prev = comp.rows[i - 1];
    for (const e of [0, R.count]) { minX = Math.min(minX, xs(i, e)); maxX = Math.max(maxX, xs(i, e)); }
    for (const L of R.legs) {
      const b = at(i, L.b, L.t), p = i ? prev.count - L.a : 0;
      const a = L.own || !i ? at(i, L.b, 0) : at(i - 1, p, prev.tops[Math.max(0, Math.min(prev.count - 1, Math.floor(p)))] ?? 1);
      legs.push({ base: L.base, c: L.c, row: i, a, b, n: nn, w: w * L.wide });
    }
  }
  const strips = [];
  for (let i = 1; i < n; i++) {
    const a = [], b = [], S = 24, N = comp.rows[i].count, M = comp.rows[i - 1].count;
    for (let k = 0; k <= S; k++) { const f = k / S; a.push(at(i - 1, (1 - f) * M, 1, -0.12 * w)); b.push(at(i, f * N, 1, -0.12 * w)); }
    strips.push({ row: i, a, b });
  }
  return { legs, strips, size: { w: maxX - minX, h: Y[n - 1], flat: true }, shape: [] };
}

export const layoutPart = (comp, part, gauge) => (part.mode === 'flat' ? layoutFlat : layoutRound)(comp, part, unitSize(gauge));

// ---------- helpers for building rows ----------
const FAMILY = { sc: ['sc', 'inc', 'dec'], hdc: ['hdc', 'hdcinc', 'hdcdec'], dc: ['dc', 'dcinc', 'dcdec'] };
export function mainStitch(row) {
  const flat = (row?.seq || []).flatMap(t => t.g || [t]);
  const hit = flat.map(t => t.s).find(s => ['hdc', 'hdcinc', 'hdcdec', 'dc', 'dcinc', 'dcdec', 'dcinc3', 'corner', 'tr', 'dtr'].includes(s));
  if (hit === 'tr' || hit === 'dtr') return hit;
  return hit?.startsWith('hdc') ? 'hdc' : hit ? 'dc' : 'sc';
}
export function shapeRow(count, delta, stitch = 'sc') {
  const [s, inc, dec] = FAMILY[stitch] || FAMILY.sc, D = Math.abs(delta), up = delta > 0;
  if (!delta || count < 1) return [{ s, n: 0 }];
  if (up && D >= count) return [{ s: inc, n: 0 }];
  if (!up && D * 2 >= count) return [{ s: dec, n: 0 }];
  const q = Math.floor(count / D), rem = count % D, cost = up ? 1 : 2, op = up ? inc : dec;
  const grp = (k, n) => ({ g: [...(k > 0 ? [{ s, n: k }] : []), { s: op, n: 1 }], n });
  if (!rem) return [{ ...grp(q - cost, 0) }];
  return [grp(q - cost, D - rem), grp(q + 1 - cost, rem)];
}
