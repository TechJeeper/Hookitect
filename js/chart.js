// Stitch symbol charts (SVG), using the common international crochet symbols.
import { BASES } from './stitches.js';
import { cornerAt, turnCh, borderOf, borderStitches } from './engine.js';
const f = n => Math.round(n * 100) / 100;

// SVG path for one leg from (x1,y1) up to (x2,y2); u = symbol size
// `w` marks a stitch worked in one loop or around a post
export function legPath(base, x1, y1, x2, y2, u, w) {
  if (w && w !== 'sp' && !(base === 'fp' || base === 'bp' || base === 'blo' || base === 'flo')) {
    const L = Math.hypot(x2 - x1, y2 - y1) || 1, dx = (x2 - x1) / L, dy = (y2 - y1) / L, Q = (t, s) => `${f(x1 + dx * u * t - dy * s * u)} ${f(y1 + dy * u * t + dx * s * u)}`, k = w === 'fp' ? 1 : -1;
    return legPath(base, x1, y1, x2, y2, u) + (w === 'fp' || w === 'bp' ? `M${Q(0.05, 0)}Q${Q(-0.12, 0.36 * k)} ${Q(0.24, 0.34 * k)}` : w === 'bl' ? `M${Q(0.06, -0.3)}Q${Q(-0.12, 0)} ${Q(0.06, 0.3)}` : `M${Q(-0.06, -0.3)}Q${Q(0.12, 0)} ${Q(-0.06, 0.3)}`);
  }
  const L = Math.hypot(x2 - x1, y2 - y1) || 1, dx = (x2 - x1) / L, dy = (y2 - y1) / L, nx = -dy, ny = dx;
  const P = (t, s) => `${f(x1 + dx * L * t + nx * s * u)} ${f(y1 + dy * L * t + ny * s * u)}`;
  const stem = `M${P(0.06, 0)}L${P(0.94, 0)}`, top = `M${P(0.94, -0.3)}L${P(0.94, 0.3)}`, slash = (t, d = 0.1) => `M${P(t - d, -0.22)}L${P(t + d, 0.22)}`;
  const oval = t => `M${P(t, -0.38)}C${P(t + 0.25 * u / L, -0.38)} ${P(t + 0.25 * u / L, 0.38)} ${P(t, 0.38)}C${P(t - 0.25 * u / L, 0.38)} ${P(t - 0.25 * u / L, -0.38)} ${P(t, -0.38)}Z`;
  const lens = b => `M${P(0.04, 0)}C${P(0.3, -b)} ${P(0.7, -b)} ${P(0.94, 0)}C${P(0.7, b)} ${P(0.3, b)} ${P(0.04, 0)}Z`;
  switch (base) {
    case 'ch': return oval(0.8);
    case 'slst': return `M${P(0.8, -0.1)}L${P(0.8, 0.1)}M${P(0.75, 0)}L${P(0.85, 0)}`;
    case 'sc': return `${stem}M${P(0.5, -0.28)}L${P(0.5, 0.28)}`;
    case 'blo': return `${stem}M${P(0.5, -0.28)}L${P(0.5, 0.28)}M${P(0.1, -0.3)}Q${P(-0.05, 0)} ${P(0.1, 0.3)}`;
    case 'flo': return `${stem}M${P(0.5, -0.28)}L${P(0.5, 0.28)}M${P(0, -0.3)}Q${P(0.15, 0)} ${P(0, 0.3)}`;
    case 'hdc': return stem + top;
    case 'dc': return stem + top + slash(0.55);
    case 'tr': return stem + top + slash(0.48) + slash(0.66);
    case 'dtr': return stem + top + slash(0.4) + slash(0.56) + slash(0.72);
    case 'fp': return stem + top + slash(0.6) + `M${P(0.06, 0)}Q${P(-0.04, 0.35)} ${P(0.18, 0.3)}`;
    case 'drop': return stem + top + slash(0.55) + `M${P(0.24, -0.2)}L${P(0.06, 0)}L${P(0.24, 0.2)}`; // the arrow points to the row it reaches down to
    case 'bp': return stem + top + slash(0.6) + `M${P(0.06, 0)}Q${P(-0.04, -0.35)} ${P(0.18, -0.3)}`;
    case 'bobble': return lens(0.42) + stem + top;
    case 'puff': return lens(0.42) + lens(0.18);
    case 'popcorn': return lens(0.42) + stem + oval(0.95);
    case 'loop': return `${stem}M${P(0.5, 0)}C${P(0.2, 0.6)} ${P(0.9, 0.6)} ${P(0.5, 0)}`;
    case 'picot': return `M${P(0.6, 0)}C${P(0.8, -0.5)} ${P(1.3, -0.4)} ${P(1.2, 0)}C${P(1.3, 0.4)} ${P(0.8, 0.5)} ${P(0.6, 0)}`;
  } return stem;
}

// Icon for a stitch definition in a 28x28 box
export function iconPath(def) {
  const y0 = 25, tall = def.deco ? 1 : Math.max(0.4, ...def.out.map(b => BASES[b].h)), y1 = tall <= 1 ? 8 : tall < 2 ? 6 : 3;
  if (def.deco) return legPath(def.deco, 14, 24, 14, 10, 16);
  if (!def.out.length) return 'M5 22Q14 6 23 22M23 22L22 15M23 22L16 21';
  const O = def.out.length, L = Math.max(def.use, O), sp = Math.min(9, 20 / Math.max(1, L - 1)); let d = '';
  for (let l = 0; l < L; l++) {
    const x = (l - (L - 1) / 2) * sp, fan = def.use <= 1 || O > def.use ? [0.12, 1] : O === 1 ? [1, 0.12] : [1, 1], b = def.out[Math.floor((l / L) * O)];
    d += b === 'ch' ? legPath('ch', 14 + x, 26, 14 + x, y1 + (L > 1 ? 0 : 6), 15) : legPath(b, 14 + x * fan[0], y0, 14 + x * fan[1], y1, L > 2 ? 9 : L > 1 ? 11 : 15);
  } return d;
}

export function chartSvg(comp, part, colors, { hi = [], gauge = { st: 16, rows: 18 }, upto = null } = {}) {
  const U = 16, flat = part.mode === 'flat', by = new Map(), rows = comp.rows, H = [0]; let ext = 0, labels = '', rings = '', dim = false;
  const later = (row, leg) => upto != null && (row > upto.row || (row === upto.row && leg > upto.leg)); // not worked yet: drawn faintly
  // number every row, or every fifth or tenth when they would run into each other
  const last = rows.length - 1, shown = (i, room, font) => { const s = room >= font * 1.2 ? 1 : room * 5 >= font * 1.2 ? 5 : 10; return s === 1 || i === last || ((i === 1 || i % s === 0) && last - i >= s * 0.6); };
  const push = (c, d, row) => { const k = c + (hi.includes(row) ? 'h' : '') + (dim ? 'f' : ''); by.set(k, (by.get(k) || '') + d); };
  // a stack of chains climbing from one height to the next: (x,y) at its foot, (dx,dy) the way it climbs
  const climb = (c, row, n, x, y, dx, dy, len) => { const s = Math.min(U, len / n / 0.8); for (let k = 0; k < n; k++) { const t = (k + 0.5) * len / n, cx = x + dx * t, cy = y + dy * t; push(c, legPath('ch', cx - dy * 0.8 * s, cy + dx * 0.8 * s, cx + dy * 0.2 * s, cy - dx * 0.2 * s, s * 0.85), row); } };
  if (flat) {
    const W = Math.max(...rows.map(r => r.count)) * U; let y = 0; const Y = [0]; for (let i = 1; i < rows.length; i++) Y.push(y += Math.max(0.8, rows[i].h) * U * 1.1);
    const font = Math.max(9, Math.max(W, y) * 0.028), digits = String(last).length * font * 0.6, gap = y / Math.max(1, last);
    const X = (i, p) => { const n = rows[i].count, x = (p - n / 2) * U; return i % 2 ? -x : x; };
    rows.forEach((r, i) => { for (const [li, l] of r.legs.entries()) { dim = later(i, li); const x2 = X(i, l.b), top = -Y[i], bot = i ? -Y[i - 1] : 8, px = l.own || !i ? x2 : -X(i - 1, l.ca ?? l.a), tx = X(i, l.cb ?? l.b);
      const low = l.pl ? [X(l.row, l.q), -Y[l.row] + (l.pl.w === 'fp' || l.pl.w === 'bp' ? U * 0.3 : 0)] : [px, bot]; push(l.c, legPath(l.base, ...low, tx, bot + (top - bot) * l.t, U, l.pl?.w), i); }
      dim = later(i, 0); if (i) climb(r.c, i, turnCh(r), i % 2 ? r.count * U / 2 + 9 : -r.count * U / 2 - 9, -Y[i - 1], 0, -1, Y[i] - Y[i - 1]);
      if (i && shown(i, gap * 2, font)) labels += `<text x="${f((i % 2 ? 1 : -1) * (r.count * U / 2 + 24))}" y="${f(-(Y[i] + Y[i - 1]) / 2 + font * 0.35)}" text-anchor="${i % 2 ? 'start' : 'end'}">${i}</text>`; });
    const bd = borderOf(comp, part, gauge), side = 24 + digits + 8;
    if (bd) { // follows the outline of the piece, a little way off so the row numbers still have room
      const w = i => rows[i].count * U / 2 + side, mid = i => (i ? (i === last ? -y - 10 : -Y[i]) : 24), edge = s => rows.map((_, i) => [s * w(i), mid(i)]);
      const st = borderStitches([[[[-w(0), 24], [w(0), 24]], bd.base], [edge(1), bd.side], [[[w(last), -y - 10], [-w(last), -y - 10]], bd.top], [edge(-1).reverse(), bd.side]], bd.rounds.length, U, { cw: last % 2 === 1, gap: 2.4, fan: 1 }), nth = {}, small = U * 0.7;
      for (const s of st) { const k = nth[s.k] = (nth[s.k] ?? -1) + 1; dim = later(rows.length + s.k, k); push(bd.c, legPath('sc', ...s.a, ...s.b, Math.min(U, s.w * 1.3)), rows.length + s.k); }
      // each round starts with a chain and closes with a slip stitch, and has its number beside them
      for (const { k, a, b } of st.starts) {
        const row = rows.length + k, s1 = st.find(s => s.k === k), dx = s1.b[0] - b[0], dy = s1.b[1] - b[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const vx = (b[0] - a[0]) / U, vy = (b[1] - a[1]) / U, at = (t, up) => [m[0] + ux * t + vx * up, m[1] + uy * t + vy * up];
        dim = later(row, 0); push(bd.c, legPath('ch', ...at(U * 0.7 - 0.5 * U * 0.8, -1), ...at(U * 0.7 + 0.5 * U * 0.8, -1), U * 0.8), row);
        dim = later(row, bd.rounds[k] - 1); push(bd.c, legPath('slst', ...at(U * 0.2, 5), ...at(U * 1.2, 5), U), row);
        const [tx, ty] = at(-U * 0.55, 0); labels += `<text x="${f(tx)}" y="${f(ty + small * 0.35)}" text-anchor="middle" font-size="${f(small)}">B${k + 1}</text>`;
      }
      dim = false; const xs = st.flatMap(s => [s.b[0]]), ys = st.flatMap(s => [s.b[1]]), x0 = Math.min(...xs) - 8, y0 = Math.min(...ys) - 8; return wrap(x0, y0, Math.max(...xs) + 8 - x0, Math.max(...ys) + 8 - y0, font);
    }
    return wrap(-W / 2 - side, -y - 16, W + side * 2, y + 44, font);
  }
  // Radii grow with the stitch height, or wider when a round needs the space
  let r = part.start.type === 'ring' ? Math.max((part.start.ch || 0) * U * 0.15, part.form === 'square' ? 8 + rows[1 % rows.length].count * 0.45 : 8) : (rows[0].count * U) / 6.283; const Rr = [r], sq = part.form === 'square', round = sq ? 8 : 6.283;
  for (let i = 1; i < rows.length; i++) { r = Math.max(r + Math.max(0.8, rows[i].h) * U, Math.min((rows[i].count * U * 0.72) / round, r + rows[i].h * U * 2.5)); Rr.push(r); }
  ext = r + 26; const font = Math.max(9, ext * 0.052), corner = rows.map(cornerAt), joined = part.join === 'join';
  // every round leaves a small gap where it starts, and its number goes there
  const pt = (i, a, t = 1) => {
    const R0 = Rr[Math.max(0, i - 1)], rr = R0 + (Rr[i] - R0) * t, room = font * 1.7 + (joined ? U * 1.1 : 0);
    if (!sq) { const g = i ? Math.min(0.16, room / (6.283 * Math.max(R0, 1))) : 0, th = (g / 2 + a * (1 - g)) * 6.283185 - Math.PI / 2; return [Math.cos(th) * rr, Math.sin(th) * rr]; }
    const f = (((a - corner[i]) % 1) + 1) % 1 * 4, side = Math.floor(f) % 4, q0 = 1 - corner[i] * 4; let q = f - Math.floor(f);
    if (side === 3 && i) { const g = Math.min(0.3, room / (2 * Math.max(rr, 1))) / 2, last = a > 0.5; q = last ? q * Math.max(0, q0 - g) / q0 : 1 - (1 - q) * Math.max(0, 1 - q0 - g) / (1 - q0); }
    const v = q * 2 - 1, [x, y] = [[1, v], [-v, 1], [-1, -v], [v, -1]][side]; return [x * rr, y * rr];
  };
  const startOf = i => { const R0 = Rr[i - 1], rr = (R0 + Rr[i]) / 2; return sq ? [(1 - corner[i] * 4) * 2 * rr - rr, -rr] : [0, -rr]; };
  if (part.start.type === 'ring' && !part.start.ch) rings += `<circle r="6"/>`;
  // Round pieces are drawn the way charts are printed: stitches evenly spaced, increases as a V and decreases as its opposite
    const room = Math.min(...rows.slice(1).map((_, i) => Rr[i + 1] - Rr[i])); // one spacing for the whole chart
  rows.forEach((row, i) => { const N = row.count || 1, M = rows[Math.max(0, i - 1)].count || 1;
    for (const [li, l] of row.legs.entries()) { dim = later(i, li); const b = pt(i, (l.cb ?? l.b) / N, l.t), even = i > 1 && (!sq || !row.legs.some(x => x.multi > 2 || x.base === 'ch')), a = even && !l.own ? pt(i, (l.mid ?? (l.cb != null ? l.cb + Math.sign(l.b - l.cb) * Math.min(Math.abs(l.b - l.cb) * 1.5, (N * U * 0.4) / (6.283 * Rr[i - 1])) : l.b)) / N, 0) : l.own || !i ? pt(i, l.b / N, 0) : i === 1 && sq && part.start.type === 'ring' ? b.map(v => (v * 11) / Math.hypot(...b)) : pt(i - 1, i === 1 && part.start.type === 'ring' ? l.b / N : (l.ca ?? l.a) / M); if (!i) { a[0] *= 0.9; a[1] *= 0.9; } if (l.pl && l.row > 0) { const f0 = pt(l.row, l.q / (rows[l.row].count || 1)); if (l.pl.d > 1 || l.pl.o || Math.hypot(f0[0] - b[0], f0[1] - b[1]) < (Rr[i] - Rr[l.row]) * 2) a.splice(0, 2, ...f0); } push(l.c, legPath(l.base, ...a, ...b, U, l.pl?.w), i); }
    dim = later(i, 0); if (i && row.count) { const [x0, y] = startOf(i), x = x0 - (joined ? U * 0.55 : 0); if (joined) { const cx = x0 + font * 0.75, len = Rr[i] - Rr[i - 1], n = turnCh(row); climb(row.c, i, n, cx, -Rr[i - 1], 0, -1, len); if (n) push(row.c, legPath('slst', cx - U * 0.8, -Rr[i] - 2, cx + U * 0.2, -Rr[i] - 2, U), i); } if (shown(i, room, font)) labels += `<text x="${f(x)}" y="${f(y + font * 0.35)}" text-anchor="middle">${i}</text>`; } });
  return wrap(-ext, -ext, ext * 2, ext * 2, font);
  function wrap(x, y, w, h, font) {
    const vis = k => { const c = colors[parseInt(k, 10)]?.hex || '#333', n = parseInt(c.slice(1), 16), lum = ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) / 255; return lum > 0.72 ? '#' + [[16, 0x5a], [8, 0x3b], [0, 0x20]].map(([s, d]) => Math.round(((n >> s) & 255) * 0.55 + d * 0.45).toString(16).padStart(2, '0')).join('') : c; };
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}" role="img" aria-label="Stitch chart" fill="none" stroke-linecap="round" stroke-width="1.5"><rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="#fff" stroke="none"/><g stroke="#2c1a30">${rings}</g>${[...by].map(([k, d]) => `<path d="${d}" style="stroke:${vis(k)}" stroke-width="${k.includes('h') ? 2.8 : 1.5}"${k.endsWith('f') ? ' opacity=".14"' : ''}/>`).join('')}<g fill="#2c1a30" stroke="#fff" stroke-width="3" paint-order="stroke" font-family="sans-serif" font-size="${f(font)}">${labels}</g></svg>`;
  }
}
