// Turns a part (rows of tokens) into counted stitches, then into 3D positions.
// No DOM and no three.js here, so it can be tested in Node.
import { BASES, BUILTIN, yarnOf, useOf1 } from './stitches.js';
import { leaves } from './notation.js';

export const MAX_LEGS = 24000;
export const MAX_ROWS = 1000;

const useOf = (t, sm) => (t.g ? t.g.reduce((a, c) => a + useOf(c, sm) * (c.n || 1), 0) : useOf1(t, sm));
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
  else if (start.ch) for (let j = 0; j < start.ch; j++) { const b = ((j + 0.5) * start.n) / start.ch; base.legs.push({ a: b, b, base: 'ch', c: base.c, t: 1, wide: start.n / start.ch, own: true }); }
  yarn[base.c] = start.type === 'ring' && !start.ch ? 12 : (start.ch || start.n) * BASES.ch.yarn;
  const rows = [base];
  let total = base.legs.length, truncated = false;

  for (const e of expandItems(part.rows)) {
    const prev = rows[rows.length - 1], ring = rows.length === 1 && start.type === 'ring';
    const avail = prev.count, res = resolveSeq(e.row.seq, avail, sm), no = rows.length;
    const r = { no, item: e.item, loop: e.loop, src: e.src, copy: e.copy, avail, used: res.used, tokens: res.tokens, c: e.row.c, note: e.row.note, legs: [], tops: [], count: 0, h: 0 };
    // a round of a square that begins with a corner begins at the first corner of the round before, not at its first stitch
    let k = 0, j = 0; const from = part.form === 'square' && !ring ? cornerStart(res.tokens, prev, sm) : 0;
    let far = 0; const heights = [], place = (t, c) => {
      const d = sm.get(t.s); if (!d) return;
      const col = t.c ?? c, p = d.id === 'dropdc' ? { d: 2, w: 'fl', ...t.p } : t.p, use = t.p?.u ?? d.use;
      yarn[col] = (yarn[col] || 0) + yarnOf(d);
      const O = d.out.length, L = O ? Math.max(use || 1, O) : 0, mid0 = from + k + (use ? use / 2 : -0.5), deep = p?.d > 1 ? Math.max(0, no - p.d) : no - 1;
      if (p?.d > no) far = Math.max(far, p.d);
      const over = rows.slice(deep + 1).reduce((a, q) => a + q.h, 0), tallOf = b => { const h = d.custom ? d.h : BASES[b].h; return b === 'drop' || !over ? h : Math.max(Math.min(1, h), h - over); }; // the part of a long stitch that lies over earlier rows adds no height
      for (let l = 0; l < L; l++) {
        const b0 = d.out[Math.floor((l / L) * O)], b = b0 === 'sc' && !(p?.d > 1) ? { fl: 'flo', bl: 'blo' }[p?.w] || b0 : b0 === 'dc' && !(p?.d > 1) ? { fp: 'fp', bp: 'bp' }[p?.w] || b0 : b0, a = use ? from + k + ((l + 0.5) / L) * use : mid0;
        r.legs.push({ a, b: j + ((l + 0.5) / L) * O, base: b, c: col, h: b === 'ch' ? 0 : tallOf(b), wide: Math.max(0.62, O / L), own: d.use === 0 || b === 'ch', ...(p && b !== 'ch' ? { pl: p, row: deep, q: below(rows, no - 1, deep, (p.w === 'sp' || O > use ? mid0 : a) - (use ? p.o || 0 : (p.o || 1) - 1), part.mode === 'flat') } : {}), ...(O > use && use <= 2 ? { ca: mid0, mid: j + O / 2 } : use > O && O === 1 ? { cb: j + 0.5 } : {}), multi: O > 2 && l === 0 ? O : 0, st: d.id });
      }
      if (d.deco) r.legs.push({ a: from + k, b: j, base: d.deco, c: col, h: 0, wide: 1, own: true, deco: true, st: d.id });
      for (const b of d.out) heights.push(b === 'ch' ? 0 : tallOf(b));
      k += use; j += O;
    };
    const work = list => { for (const t of list) for (let n = 0; n < (list === res.tokens ? t.n : t.n || 1); n++) {
      if (total + r.legs.length > budget) truncated = true; if (truncated) return;
      if (t.g) work(t.g); else place(t, e.row.c);
    } };
    work(res.tokens);
    if (truncated) { issues.push({ item: e.item, row: no, kind: 'big', text: 'The picture and chart stop here, because this design is very big. The written pattern still has every row.' }); break; }
    r.count = j;
    r.h = Math.max(0.4, ...heights);
    r.tops = heights.map(h => (h ? Math.min(1, h / r.h) : 1));
    for (const l of r.legs) l.t = l.h ? Math.min(1, l.h / r.h) : 1;
    // chains hang between the stitches beside them, so they are as high as the taller of those two, not the tallest stitch of the round
    const main = r.legs.filter(l => !l.deco), N0 = main.length, turns = part.mode !== 'flat';
    if (main.some(l => l.h)) for (let x = 0; x < N0; x++) if (main[x].base === 'ch' && (x === 0 || main[x - 1].base !== 'ch')) {
      let y = x; while (y < N0 && main[y].base === 'ch') y++;
      const wrap = turns ? main.find(l => l.h) : null, back = turns ? main.findLast(l => l.h) : null, t = Math.max((main[x - 1] || back)?.t || 0, (main[y] || wrap)?.t || 0) || 1;
      for (let z = x; z < y; z++) { main[z].t = t; if (!heights[Math.floor(main[z].b)]) r.tops[Math.floor(main[z].b)] = t; }
    }
    total += r.legs.length;
    const R = part.mode === 'flat' ? 'Row' : 'Round';
    const seen = issues.some(x => x.item === e.item);
    if (!ring && !seen) {
      const left = avail - r.used;
      if (left > 0) issues.push({ item: e.item, row: no, kind: 'left', n: left, text: `${R} ${no} leaves ${left} ${left > 1 ? 'stitches' : 'stitch'} unworked.` });
      if (left < 0) issues.push({ item: e.item, row: no, kind: 'over', n: -left, text: `${R} ${no} needs ${-left} more ${left < -1 ? 'stitches' : 'stitch'} than round ${no - 1} has.`.replace(/than round (\d+) has/, (m, k) => (k === '0' ? 'than the starting chain has' : `than ${R.toLowerCase()} ${k} has`)) });
    }
    if (far && !seen) issues.push({ item: e.item, row: no, kind: 'deep', text: `${R} ${no} has a stitch that goes ${far} ${R.toLowerCase()}s down, further than the start.` });
    if (!r.count && !seen) issues.push({ item: e.item, row: no, kind: 'empty', text: `${R} ${no} has no stitches yet.` });
    rows.push(r);
    if (!r.count) break;
  }
  return { rows, issues, yarn, total, truncated };
}

// Where position `a` of a row leads, followed stitch by stitch down to an earlier row. Rows that turn count from the other end.
function below(rows, i, to, a, flat) {
  const near = r => { if (r.up) return r.up; const s = [], n = []; for (const l of r.legs) if (!l.deco) { const j = Math.floor(l.b); s[j] = (s[j] || 0) + l.a; n[j] = (n[j] || 0) + 1; } Object.defineProperty(r, 'up', { value: s.map((v, j) => v / n[j]) }); return r.up; };
  for (;; i--) {
    const r = rows[i], n = r.count || 1; let q = flat ? n - a : a; q = flat ? Math.max(0.01, Math.min(n - 0.01, q)) : ((q % n) + n) % n;
    if (i <= to || i < 1) return q;
    const j = Math.floor(q), up = near(r); a = (up[j] ?? q) + (r.avail === n ? q - j - 0.5 : 0);
  }
}

function cornerStart(tokens, prev, sm) {
  const [t, u] = leaves(tokens), one = t && (t.s === 'sk' ? u : t), d = one && sm.get(one.s); if (!d || d.out.length < 3 || d.out[0] === 'ch' || d.out.at(-1) === 'ch' || !d.out.includes('ch')) return 0;
  const gap = prev.legs.find((l, i) => l.base === 'ch' && prev.legs[i + 1]?.base === 'ch'); return gap ? Math.floor(gap.b) : 0;
}

// Chains are counted apart from stitches, the way crocheters count them
export function tally(r) {
  const at = []; let run = 0; for (const l of r.legs) if (!l.deco) { if (l.base === 'ch') run++; else { if (run) at.push(run); run = 0; } } if (run) at.push(run);
  const ch = at.reduce((a, b) => a + b, 0); return { sts: r.count - ch, ch, gaps: at };
}

// ---------- shape ----------
// Front and back post stitches side by side make ribbing, which draws the fabric in: 1 is no pull
export const pullOf = R => { const n = b => R.legs.reduce((a, l) => a + (l.base === b), 0); return 1 - 0.18 * Math.min(1, (2 * Math.min(n('fp'), n('bp'))) / (R.count || 1)); };
export const unitSize = g => ({ w: 10 / g.st, h: 10 / g.rows });
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

function roundProfile(comp, part, { w, h }) {
  const square = part.form === 'square', disc = part.form === 'disc', lies = square || disc, edge = square ? 8 : TAU, n = comp.rows.length;
  const r = [part.start.type === 'ring' ? Math.max(w * 0.22, ((part.start.ch || 0) * w * 0.7) / TAU) : (comp.rows[0].count * w) / TAU], y = [0], target = [r[0]], len = [0], excess = [1];
  const pull = comp.rows.map(pullOf);
  for (let i = 1; i < n; i++) {
    const R = comp.rows[i], H = R.h * h, p = r[i - 1]; let tr = Math.max(w * 0.2, (R.count * w * pull[i]) / TAU);
    if (i > 1 && R.count === comp.rows[i - 1].count && (pull[i] < 1 || pull[i - 1] < 1)) tr = Math.max(p - 0.6 * H, Math.min(p + 0.6 * H, tr)); // draws in over a few rounds, not all at once
    len.push(H);
    if (lies) { r.push(p + H); y.push(0); target.push(r[i]); excess.push((R.count * w) / (edge * r[i])); continue; }
    const q = (tr - p) / H;
    if (q >= 1) { r.push(p + H); y.push(y[i - 1]); }
    else if (q <= -1) { r.push(Math.max(w * 0.12, p - H)); y.push(y[i - 1] + H * 0.12); }
    else { let dy = Math.sqrt(1 - q * q); if (q > 0.78) dy *= (1 - q) / 0.22; r.push(tr); y.push(y[i - 1] + H * dy); }
    target.push(q >= 1 ? Math.min(tr, r[i] * 1.1) : tr); excess.push(tr / r[i]); // a ruffle can't lie wider than its rows reach
  }
  // a piece that lies flat settles between what its rows measure and what its stitches measure
  if (lies && n > 1) { const f = Math.min(1.3, Math.max(0.8, (comp.rows[n - 1].count * w) / edge / r[n - 1])), k = (1 + f) / 2; for (let i = 1; i < n; i++) { r[i] *= k; target[i] = r[i]; excess[i] /= k; } }
  if (!lies && part.stuff > 0 && n > 3) relax(r, y, target, len, part.stuff, w, comp.rows[n - 1].count > 8 ? 1 : 1.05); // only a closed, stuffed piece stretches
  // every part sits on its own base, whichever end it starts from
  const lo = Math.min(...y), hi = Math.max(...y); for (let i = 0; i < n; i++) y[i] = part.flip ? y[i] - hi : y[i] - lo;
  return { r, y, excess, square, disc };
}

// Inflate the profile: pressure pushes outward, yarn length holds it back.
function relax(r, y, target, len, amount, w, give) {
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
      for (let i = 1; i < n; i++) r[i] = Math.min(target[i] * give, Math.max(target[i] * (1 - 0.3 * amount), r[i]));
    }
  }
}

// Pulled shut at the end: it grew, then narrowed to a few stitches
export const isClosed = c => c.rows.length > 4 && c.rows.at(-1).count <= 8 && c.rows.slice(1).some(r => r.count > c.rows.at(-1).count);
// How far round the first corner of a square sits. Rounds without corners line up with the ones before them.
export function cornerAt(R) {
  const big = Math.max(0, ...R.legs.map(l => l.multi)), m = big && R.legs.find(l => l.multi === big), gap = !m && R.legs.find((l, i) => l.base === 'ch' && R.legs[i + 1]?.base === 'ch'), k = (R.count - 12) / 8;
  if (gap) return Math.ceil(gap.b) / R.count; // first round: the corners are the chain spaces
  return (m ? Math.floor(m.b) + big / 2 : (Number.isInteger(k) && k > 0 ? k : 0) + 0.5) / R.count;
}
// The next round of a square. Double crochet squares turn on a chain space and gain 16 a round; single crochet
// squares put 3 in the corner stitch and gain 8. `prev` is the row being worked into.
export function squareRow(prev, count, s) {
  if (prev?.seq?.some(t => t.g?.some(x => x.g))) return null; const list = leaves(prev?.seq), corner = x => x === 'ch' || x === 'corner' || x === 'sccorner', t = (st, n) => (n > 0 ? [{ s: st, n }] : []);
  if (list.some(x => corner(x.s))) {
    const m = (count - 8) / 4; if (prev.seq.length !== 1 || !Number.isInteger(m) || m < 1) return null;
    // stitches worked before the first corner of the last round
    let p = 0; for (const x of list) { if (corner(x.s)) { p += x.s === 'ch' ? 0 : BUILTIN.get(x.s).out.length / 2 - 1; break; } const d = BUILTIN.get(x.s); if (!d) return null; p += d.out.length * (x.n || 1); }
    if (p > m) return null; const st = s === 'sc' ? 'sc' : 'dc';
    return [{ g: [...t(st, p), { s: s === 'sc' ? 'sccorner' : 'corner', n: 1 }, ...t(st, m - p)], n: 0 }];
  }
  const k = (count - 12) / 8; if (!Number.isInteger(k) || k < 0) return null;
  const st = s === 'sc' ? 'sc' : 'dc', c = { s: s === 'sc' ? 'inc3' : 'dcinc3', n: 1 }, side = count / 4 - 1;
  return k ? [...t(st, k), c, { g: [...t(st, side), c], n: 3 }, ...t(st, side - k)] : [{ g: [c, ...t(st, side)], n: 0 }];
}

// Where a placed stitch is held: how far up its foot row, and how far in front of the fabric its two ends are
const spot = ({ pl: { d = 1, w: at, z }, base }, w) => { const f = d > 1 ? (z ? -1 : 1) : 0, post = at === 'fp' ? 1 : at === 'bp' ? -1 : 0; return { t: post ? 0.5 : at === 'sp' ? 0.75 : 1, foot: w * (f * (base === 'drop' ? 0.2 : 0.32) + post * 0.12 + (at === 'fl' && !f ? 0.06 : 0)), top: base === 'drop' ? 0 : w * (f * 0.26 + (z ? 0 : post * 0.08)) }; };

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
    if (P.disc) return { p: [s * r, c * r, out], n: [0, 0, 1] };
    const e = lerp(P.excess[j], P.excess[i], t), ruf = e > 1.14 ? Math.min(0.55, (e - 1.14) * 0.9) * r * 0.5 * Math.sin(th * 7) : 0;
    const nr = ty, ny = -tr, o = out + ruf, rr = Math.max(0.01, r + nr * o);
    return { p: [rr * s, (y + ny * o) * sign, rr * c], n: [nr * s, ny * sign, nr * c] };
  };
  const legs = [];
  for (let i = 0; i < n; i++) {
    const R = comp.rows[i], pr = comp.rows[Math.max(0, i - 1)], N = R.count || 1, M = pr.count || 1;
    const width = Math.min(w * 1.25, P.square ? (8 * P.r[i]) / N : (TAU * P.r[i]) / N);
    for (const L of R.legs) {
      const s = L.pl && spot(L, w), B = at(i, L.b / N, L.t, s ? s.top : 0);
      let A;
      if (L.own || !i) { A = i ? at(i, L.b / N, L.base === 'ch' ? Math.max(0, 1 - 0.4 / R.h) : 0) : { p: B.p.slice(), n: B.n }; if (!i && part.start.type === 'ring') { const k = Math.max(0.35, 1 - (0.45 * w) / P.r[0]); A.p = P.square || P.disc ? [B.p[0] * k, B.p[1] * k, B.p[2]] : [B.p[0] * k, B.p[1], B.p[2] * k]; } else if (!i) A.p[1] -= 0.4 * u.h * sign; }
      else if (i === 1 && part.start.type === 'ring') A = at(0, L.b / N - phase[0] + phase[1], 1);
      else if (s) { const T = comp.rows[L.row]; A = !L.row && part.start.type === 'ring' ? at(0, L.b / N - phase[0] + phase[i], 1, s.foot) : at(L.row, L.q / (T.count || 1), s.t * (T.tops[Math.floor(L.q) % (T.count || 1)] ?? 1), s.foot); }
      else A = at(i - 1, L.a / M, pr.tops[Math.floor(L.a) % M] ?? 1);
      // where a round doesn't fit the one before, its feet would land far away: on a flat piece they go straight below instead
      if ((P.square || P.disc) && i > 1 && !L.own && Math.hypot(...A.p.map((v, k) => v - B.p[k])) > (s ? (P.r[i] - P.r[L.row]) * 1.6 + w * (1.5 + (L.pl.o || 0) * 1.4) : (P.r[i] - P.r[i - 1]) * 2.6 + w * 2)) A = s ? at(L.row, L.b / N + phase[i] - phase[L.row], s.t, s.foot) : at(i, L.b / N, 0);
      legs.push({ base: L.base, c: L.c, row: i, a: A.p, b: B.p, n: B.n, w: width * L.wide, ...(s ? { pl: L.pl } : {}) });
    }
  }
  const strips = []; // surface used for backing and picking
  const seg = P.square ? 8 : 40, shallow = !P.square && !P.disc && Math.max(...P.y) - Math.min(...P.y) < Math.max(...P.r) * 0.7, closed = isClosed(comp), inner = (shallow || !closed ? 0.12 : -0.14) * w; // open pieces are looked at from both sides
  for (let i = 1; i < n; i++) {
    const a = [], b = [];
    for (let k = 0; k <= seg; k++) {
      const f = k / seg;
      a.push(at(i - 1, f - phase[i - 1], 1, inner).p); b.push(at(i, f - phase[i], 1, inner).p);
    }
    strips.push({ row: i, a, b });
  }
  const ys = P.y, rm = Math.max(...P.r);
  const size = P.square || P.disc ? { w: rm * 2, h: rm * 2, flat: true } : { d: rm * 2, h: Math.max(...ys) - Math.min(...ys) };
  const shape = [];
  P.excess.forEach((e, i) => { if (i > 1 && !P.square && !P.disc && e > 1.2 && !comp.rows[i].legs.some(l => l.multi > 4)) shape.push({ row: i, item: comp.rows[i].item, kind: 'ruffle' }); });
  return { legs, strips, size, shape };
}

const soften = pts => { for (let r = 0; r < 3; r++) pts = pts.map((p, i) => (i && i < pts.length - 1 ? p.map((v, k) => (pts[i - 1][k] + v * 2 + pts[i + 1][k]) / 4) : p)); return pts; };
// Rounds of single crochet round an outline of four edges [points, stitches]: bottom, right, top, left. They follow its real shape, with 3 in each corner.
// They come in the order they are worked: from the corner where the last row ended, along the top first. `cw` is the way round, `gap` leaves room
// for that many stitches where a round starts, and `fan` (0 to 1) draws the feet of the 3 corner stitches together. Also returns the middle of each gap.
export function borderStitches(edges, rounds, h, { cw = false, gap = 0, fan = 0.5 } = {}) {
  const poly = [], from = []; for (const [pts] of edges) { from.push(poly.length); for (const p of pts.slice(0, -1)) { const q = poly.at(-1); if (!q || poly.length === from.at(-1) || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4) poly.push(p); } }
  const N = poly.length, area = poly.reduce((s, p, i) => { const q = poly[(i + 1) % N]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), sg = area > 0 ? 1 : -1;
  const nor = (p, q) => { const x = q[0] - p[0], y = q[1] - p[1], l = Math.hypot(x, y) || 1; return [(y / l) * sg, (-x / l) * sg]; };
  const out = poly.map((p, i) => { const a = nor(poly[(i + N - 1) % N], p), b = nor(p, poly[(i + 1) % N]), d = Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]); return [(a[0] + b[0]) / d, (a[1] + b[1]) / d]; });
  const line = (e, d) => { const pts = [], to = e + 1 < from.length ? from[e + 1] : N; for (let i = from[e]; i <= to; i++) { const k = i % N; pts.push([poly[k][0] + out[k][0] * d, poly[k][1] + out[k][1] * d]); } const at = [0]; for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, at, len: at.at(-1) || 1e-6 }; };
  const spot = (L, f) => { const s = f * L.len; let i = 1; while (i < L.at.length - 1 && L.at[i] < s) i++; const g = (s - L.at[i - 1]) / ((L.at[i] - L.at[i - 1]) || 1); return [0, 1].map(x => lerp(L.pts[i - 1][x], L.pts[i][x], g)); };
  const res = [], starts = [], mix = (p, q, t) => p.map((v, i) => lerp(v, q[i], t));
  for (let k = 0; k < rounds; k++) {
    const list = []; let first = 0;
    edges.forEach(([, n], e) => {
      const A = line(e, k * h), B = line(e, (k + 1) * h), q = n + 2 * (k + 1), here = e === (cw ? 3 : 1), g = here ? gap : 0, f = j => (j + (here && j >= (cw ? 2 : q - 1) ? g : 0)) / (q + g);
      if (here) { first = list.length + (cw ? 1 : q - 1); const m = ((cw ? 1.5 : q - 1.5) + g / 2) / (q + g); starts.push({ k, a: spot(A, m), b: spot(B, m) }); }
      // the first stitch of an edge sits on its corner, with one of the three on either side
      for (let j = 0; j < q; j++) list.push({ k, a: j === 1 ? mix(spot(A, f(j)), spot(A, 0), fan) : j === q - 1 ? mix(spot(A, f(j)), spot(A, 1), fan) : spot(A, f(j)), b: spot(B, f(j)), w: B.len / (q + g) });
    });
    const N = list.length; for (let j = 0; j < N; j++) res.push(list[(first + (cw ? -j : j) + N) % N]);
  }
  return Object.assign(res, { starts });
}
function layoutFlat(comp, part, u, border) {
  const { w, h } = u, n = comp.rows.length, X = [], Y = [0], off = [], W = [w];
  for (let i = 1; i < n; i++) { const R = comp.rows[i], c = R.count || 1, t = w * pullOf(R), s = (1.2 * R.h * h) / c; W.push(R.count === comp.rows[i - 1].count && i > 1 ? Math.max(W[i - 1] - s, Math.min(W[i - 1] + s, t)) : t); } // stitch width on each row: ribbing draws in
  // x of position p (in worked order) on row i; rows alternate direction because the work is turned
  const xs = (i, p) => X[i].x0 + X[i].d * p * W[i];
  const offAt = (i, p) => {
    const o = off[i], N = o.length; if (!N) return 0;
    const q = Math.min(N - 1, Math.max(0, p - 0.5)), k = Math.floor(q), f = q - k; return lerp(o[k], o[Math.min(N - 1, k + 1)], f);
  };
  X.push({ x0: (-comp.rows[0].count * w) / 2, d: 1 }); off.push(Array(comp.rows[0].count).fill(0));
  for (let i = 1; i < n; i++) {
    const R = comp.rows[i], prev = comp.rows[i - 1], d = -X[i - 1].d;
    let s = 0, m = 0;
    for (const L of R.legs) if (!L.own && L.pl?.u !== 0) { s += xs(i - 1, prev.count - L.a) - d * L.b * W[i]; m++; }
    X.push({ x0: m ? s / m : (-d * R.count * W[i]) / 2, d });
    Y.push(Y[i - 1] + R.h * h);
    // Leaning stitches tilt the row: this is what makes ripples ripple.
    const slope = Array(R.count).fill(0), cnt = Array(R.count).fill(0);
    if (R.count === prev.count && W[i] === W[i - 1]) for (const L of R.legs) if (!L.own && !L.pl) { // shaping that changes the count spreads out instead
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
      const s = i && L.pl && spot(L, w), b = at(i, L.b, L.t, s ? s.top : 0), p = i ? prev.count - L.a : 0;
      const a = L.own || !i ? at(i, L.b, 0) : s ? at(L.row, L.q, s.t * (comp.rows[L.row].tops[Math.floor(L.q)] ?? 1), s.foot) : at(i - 1, p, prev.tops[Math.max(0, Math.min(prev.count - 1, Math.floor(p)))] ?? 1);
      legs.push({ base: L.base, c: L.c, row: i, a, b, n: nn, w: W[i] * L.wide, ...(s ? { pl: L.pl } : {}) });
    }
  }
  const strips = [];
  for (let i = 1; i < n; i++) {
    const a = [], b = [], S = 24, N = comp.rows[i].count, M = comp.rows[i - 1].count;
    for (let k = 0; k <= S; k++) { const f = k / S; a.push(at(i - 1, (1 - f) * M, 1, 0.12 * w)); b.push(at(i, f * N, 1, 0.12 * w)); }
    strips.push({ row: i, a, b });
  }
  const size = { w: maxX - minX, h: Y[n - 1], flat: true };
  if (border) {
    const side = right => soften(Array.from({ length: n }, (_, i) => { const e = [0, comp.rows[i].count].map(p => at(i, p, 1)).sort((a, b) => a[0] - b[0]); return e[right ? 1 : 0]; }));
    const along = (i, N) => Array.from({ length: 41 }, (_, k) => at(i, (k / 40) * N, 1)).sort((a, b) => a[0] - b[0]);
    for (const s of borderStitches([[along(0, border.base), border.base], [side(true), border.side], [along(n - 1, border.top).reverse(), border.top], [side(false).reverse(), border.side]], border.rounds.length, h, { cw: n % 2 === 0 })) legs.push({ base: 'sc', c: border.c, row: n + s.k, a: [...s.a, 0], b: [...s.b, 0], n: nn, w: s.w });
    size.w += 2 * border.rounds.length * h; size.h += 2 * border.rounds.length * h;
  }
  return { legs, strips, size, shape: [] };
}

export const layoutPart = (comp, part, gauge) => (part.mode === 'flat' ? layoutFlat : layoutRound)(comp, part, unitSize(gauge), borderOf(comp, part, gauge));

// ---------- helpers for building rows ----------
const FAMILY = { sc: ['sc', 'inc', 'dec'], hdc: ['hdc', 'hdcinc', 'hdcdec'], dc: ['dc', 'dcinc', 'dcdec'] };
// The stitch a row is mostly made of
export function mainStitch(row) {
  const n = {}, add = (t, m) => { const b = BUILTIN.get(t.s)?.out[0], k = !b || b === 'ch' || b === 'slst' ? null : b === 'fp' || b === 'bp' ? 'dc' : BUILTIN.has(b) ? b : 'sc'; if (k) n[k] = (n[k] || 0) + (t.n || 40) * m; };
  const all = (list, m) => { for (const t of list) if (t.g) all(t.g, m * (t.n || 40)); else add(t, m); }; all(row?.seq || [], 1);
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || 'sc';
}
// Chains that lift you to the height of the row. They match its first stitch, not its tallest one.
export const turnCh = r => { const h = r.legs[0]?.deco ? r.h : r.legs[0]?.h ?? r.h; return h <= 0.5 ? 0 : h <= 1 ? 1 : h <= 1.6 ? 2 : h <= 2 ? 3 : h <= 3 ? 4 : 5; };
// A single crochet border round a flat piece: what it is worked into, and how many stitches each round has
export function borderOf(comp, part, gauge) {
  const n = comp.rows.length; if (!part.border || n < 2 || !comp.rows[n - 1].count) return null; const { w, h } = unitSize(gauge);
  const top = comp.rows[n - 1].count, base = comp.rows[0].count, side = Math.max(1, Math.round(comp.rows.slice(1).reduce((a, r, i) => a + Math.hypot(r.h * h, ((r.count - comp.rows[i].count) * w) / 2), 0) / w));
  return { top, base, side, c: part.border.c, rounds: Array.from({ length: part.border.n }, (_, k) => top + base + side * 2 + 8 * (k + 1)) };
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
