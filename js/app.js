import { STITCHES, stitchMap, abbrOf, nameOf, howOf, YARNS, METHODS, LOOKS, deriveCustom, describeCustom, BUILTIN } from './stitches.js';
import { parseSeq, statedCount, formatSeq, lookupFor } from './notation.js';
import { compilePart, layoutPart, shapeRow, squareRow, mainStitch, MAX_LEGS, unitSize, tally, borderOf } from './engine.js';
import { encode, decode, backupFile, backupCode, readBackup, isBackup, newPart, pngWithText, codeFromPng, sanitize, unpack } from './codec.js';
import { TEMPLATES, SHAPES, isBlank } from './templates.js';
import { analyse, buildPattern, toText, toHtml, jsonLd } from './pattern.js';
import { Stage } from './view3d.js';
import { iconPath, chartSvg } from './chart.js';
import { initDnd } from './dnd.js';
import { initPwa } from './pwa.js';
import { colorName, autoNamed } from './colors.js';
import { cssBackdrop, paintBackdrop } from './backdrop.js';
import { store } from './store.js';
import { $, h, svg, I, pop, closePop, dialog, toast, hush, stepper, download, copy, slug } from './ui.js';

const ui = { part: 0, row: 0, fresh: true, bad: null, said: null, tab: 'Stitches', view: '3d', arrange: null, step: null, typing: null };
let sm, comps = [], layouts = [], cache = new Map(), stage, playing = false;
const D = () => store.d, P = () => D().parts[ui.part], studio = () => store.prefs.mode === 'studio';
const icon = def => svg(iconPath(def), 28);
const ab = id => abbrOf(sm.get(id), D().terms);
const dot = c => h('span', { class: 'dot', css: { background: D().colors[c]?.hex || '#ccc' } });
const btn = (label, onclick, cls, extra = {}) => h('button', { onclick, class: cls, ...extra }, label);
const ibtn = (i, label, onclick, cls = 'icon', extra = {}) => h('button', { class: cls, title: label, 'aria-label': label, onclick, ...extra }, svg(I[i]));
const roundWord = (p = P()) => (p.mode === 'flat' ? 'row' : 'round');

// ---------- compute and redraw ----------
function commit(fn) { if (store.commit(fn)) { if (location.hash) history.replaceState(null, '', location.pathname + location.search); refresh(); if (store.failed) toast('Could not save on this device. Copy a share code to keep your work.'); } }
const row = (d, i = ui.row) => d.parts[ui.part].rows[i];

function compute() {
  const d = D(); sm = stitchMap(d); const g = JSON.stringify([d.gauge.st, d.gauge.rows, d.custom]), next = new Map(); let left = MAX_LEGS;
  comps = []; layouts = [];
  for (const p of d.parts) {
    const { pos, rot, name, pair, ...geo } = p, key = JSON.stringify(geo) + g + (left < 8000 ? left : '');
    let e = cache.get(key) || next.get(key); if (!e) { const c = compilePart(p, sm, left); e = { c, l: layoutPart(c, p, d.gauge), key }; }
    next.set(key, e); comps.push(e.c); layouts.push(e); left = Math.max(0, left - e.c.total * (pair ? 2 : 1));
  } cache = next;
}
const backdrop = () => cssBackdrop(document.body, D().bg, $('#canvas').getBoundingClientRect());
function refresh({ frame = false } = {}) {
  const d = D(); ui.part = Math.min(ui.part, d.parts.length - 1); ui.row = Math.min(Math.max(ui.row, 0), P().rows.length - 1); ui.step = null; playing = false;
  compute();
  backdrop();
  document.title = `${d.title} · Hookitect`;
  if (document.activeElement !== $('#title')) $('#title').value = d.title;
  $('#undo').disabled = !store.undo.length; $('#redo').disabled = !store.redo.length;
  const { w } = unitSize(d.gauge);
  if (stage) { if (stage.box?.isEmpty()) frame = true; stage.setBackdrop(d.bg); stage.setParts(d.parts.map((p, i) => ({ key: layouts[i].key, layout: layouts[i].l, pos: p.pos, rot: p.rot, pair: p.pair, w })), d.colors.map(c => c.hex)); if (frame) { stage.userMoved = false; stage.frame(); } else if (!ui.arrange) stage.follow(); stage.arrange(ui.arrange ? ui.part : null, ui.arrange || 'translate'); }
  draw();
}
// structured data for the open design, for browser tools and reader apps
const ld = h('script', { type: 'application/ld+json', id: 'design-ld' }); document.head.append(ld);
let ldTimer; const describe = () => { clearTimeout(ldTimer); ldTimer = setTimeout(() => { ld.textContent = JSON.stringify(jsonLd(makeDoc())); }, 600); };
function draw() { renderPalette(); renderParts(); renderRows(); renderCoach(); renderBar(); renderPlay(); mark(); if (ui.view === 'chart') renderChart(); describe(); }
const rowsOf = item => comps[ui.part].rows.filter(r => r.item === item).map(r => r.no);
function mark() { stage?.highlight(ui.part, ui.step == null ? rowsOf(ui.row) : []); }
function select(part, r, scroll) {
  const moved = part !== ui.part; ui.part = part; ui.row = r; if (moved) { ui.step = null; stage?.progress(0, null); if (ui.arrange) stage?.arrange(part, ui.arrange); }
  renderParts(); renderRows(); renderCoach(); renderPlay(); mark(); if (ui.view === 'chart') renderChart();
  if (scroll) document.querySelector(`[data-row="${r}"]`)?.scrollIntoView({ block: 'nearest' });
}

// ---------- palette ----------
const ROWKINDS = [
  ['even', 'Even', 'Same count as before', 'M4 9h16M4 15h16'], ['inc', 'Wider', 'Adds stitches evenly', 'M8 16h8M4 8h16'], ['dec', 'Narrower', 'Removes stitches evenly', 'M4 16h16M8 8h8'],
  ['stripe', 'Stripe', 'Next yarn color', 'M4 7h16M4 12h16M4 17h16'], ['double', 'Double', 'Increase in every stitch', 'M10 17h4M3 8h18'], ['loop', 'Repeat last 2', 'Work the two above again', 'M5 11a7 7 0 0 1 13-3M18 4v4h-4M19 13a7 7 0 0 1-13 3M6 20v-4h4'],
];
const block = (drag, art, title, sub, onclick) => h('button', { class: 'block', drag, onclick, title: sub }, art, h('span', {}, h('b', {}, title), sub && h('small', {}, sub)));
function renderPalette() {
  const d = D(), T = d.terms, tabs = ['Stitches', 'Rows', 'Shapes', 'Gauge', 'Yarn'];
  $('#ptabs').replaceChildren(...tabs.map(t => h('button', { role: 'tab', id: 'tab-' + t, 'aria-selected': String(t === ui.tab), onclick: () => { ui.tab = t; renderPalette(); $('#tab-' + t).focus(); } }, t)));
  const hint = t => h('p', { class: 'hint' }, t), out = [], stBlock = s => block({ kind: 'st', s: s.id }, icon(s), abbrOf(s, T), nameOf(s, T), () => addStitch(s.id));
  if (ui.tab === 'Stitches') {
    const custom = d.custom.map(c => { const s = sm.get(c.id); return h('div', { class: 'edit' }, stBlock(s), ibtn('pen', `Edit ${c.name}`, () => makerDialog(c), 'mini')); });
    out.push(hint('Drag onto a row or straight onto the 3D model. Click to add to the selected row.'),
      h('div', { class: 'grid' }, STITCHES.filter(s => s.level === 1).map(stBlock)), h('h3', {}, 'Repeat'),
      h('div', { class: 'grid' }, block({ kind: 'group' }, svg('M8 4H4v16h4M16 4h4v16h-4'), 'Repeat', 'Work a group again', () => addGroup(ui.row))),
      studio() && [h('h3', {}, 'More stitches'), h('div', { class: 'grid' }, STITCHES.filter(s => s.level === 2).map(stBlock))],
      h('h3', {}, 'Your stitches'), h('div', { class: 'grid' }, custom, h('button', { class: 'block', onclick: () => makerDialog() }, svg(I.plus), h('span', {}, h('b', {}, 'New stitch'), h('small', {}, 'Combine your own')))),
      !studio() && h('p', { class: 'hint', css: { 'margin-top': '14px' } }, 'Switch to Studio for post stitches, clusters, shells and more.'));
  }
  if (ui.tab === 'Rows') out.push(hint(`Drag between ${roundWord()}s. The stitch counts are worked out for you.`),
    h('div', { class: 'grid wide' }, ROWKINDS.map(([k, n, s, p]) => block({ kind: 'new', k }, svg(p), n, s, () => addRow(k, ui.fresh ? undefined : ui.row + 1)))),
    h('h3', {}, 'Row counts'), hint('Drop on a row to work it that many times.'),
    h('div', { class: 'times' }, [1, 2, 3, 4, 5, 6, 8, 10, 12, 20].map(n => h('button', { class: 'block', drag: { kind: 'times', n }, onclick: () => setTimes(ui.row, n), 'aria-label': `Work selected row ${n} times` }, `× ${n}`))));
  if (ui.tab === 'Shapes') out.push(hint('Drop a ready-made shape onto the workspace, then change anything you like.'),
    h('div', { class: 'grid wide' }, SHAPES.map(s => block({ kind: 'shape', id: s.id }, svg({ ball: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16', tube: 'M8 20V7a4 4 0 0 1 8 0v13z', cone: 'M12 3l7 17H5z', disc: 'M12 7c5 0 9 2 9 5s-4 5-9 5-9-2-9-5 4-5 9-5', square: 'M4 4h16v16H4zM9 9h6v6H9z', panel: 'M4 6h16v12H4zM4 10h16M4 14h16' }[s.id]), s.name, s.tip, () => addShape(s.id)))));
  if (ui.tab === 'Gauge') {
    const g = d.gauge, std = YARNS[g.yarn], own = g.st !== std.st || g.rows !== std.rows || g.hook !== std.hook, tall = { sc: 1, hdc: 1.5, dc: 2 }[g.in || 'sc'], lit = on => ({ 'aria-pressed': String(on), css: on ? { outline: '2.5px solid var(--hot)', 'outline-offset': '-2px' } : {} });
    out.push(hint('How thick your yarn is. Thicker yarn makes everything bigger. Click one, or enter your own swatch (a small test square) below.'), h('div', { class: 'grid wide' }, YARNS.map(y => h('button', { class: 'block', drag: { kind: 'gauge', id: y.id }, onclick: () => setGauge(y.id), ...lit(!own && g.yarn === y.id) }, svg(`M4 12c5 ${-2 - y.id} 11 ${2 + y.id} 16 0`), h('span', {}, h('b', {}, `${y.id} ${y.name}`), h('small', {}, `${y.st} sts, ${y.hook} mm hook`))))),
      h('h3', {}, 'My swatch'), h('div', { class: 'grid wide' }, h('button', { class: 'block', onclick: swatchDialog, ...lit(own) }, svg('M4 4h16v16H4zM4 9h4M4 14h4M9 4v4M14 4v4'), h('span', {}, h('b', {}, 'My swatch'), h('small', {}, `${+g.st.toFixed(1)} sts, ${+(g.rows / tall).toFixed(1)} rows of ${ab(g.in || 'sc')}`)))));
  }
  if (ui.tab === 'Yarn') out.push(hint(`Click a color to use it on the selected ${roundWord()}, or drop it on a ${roundWord()}, a stitch or the 3D model.`),
    h('div', { class: 'grid wide' }, d.colors.map((c, i) => h('div', { class: 'edit' }, block({ kind: 'color', c: i }, dot(i), c.name, null, () => ui.row >= 0 && setColor(ui.row, i)), ibtn('pen', `Edit ${c.name}`, e => colorPop(e.currentTarget, i), 'mini'))),
      d.colors.length < 12 && h('button', { class: 'block', onclick: () => commit(x => { const pal = ['#f2a33a', '#3f8fd2', '#8c5bb5', '#2f9c95', '#f28fb1', '#4a2f27', '#d9d2c5', '#23304a', '#b8d04a']; const hex = pal[(x.colors.length - 3 + 9) % 9]; x.colors.push({ name: colorName(hex, x.colors.map(c => c.name)), hex }); }) }, svg(I.plus), h('b', {}, 'Add yarn'))));
  if (ui.tab === 'Yarn' && P().rows.length > 1) out.push(h('h3', {}, 'Whole part'), h('div', { class: 'grid wide' }, d.colors.map((c, i) => h('button', { class: 'block', onclick: () => { commit(x => x.parts[ui.part].rows.forEach(r => { if (r.seq) r.c = i; })); toast(`${P().name} is now ${c.name}`); } }, dot(i), h('span', {}, h('b', {}, `All ${c.name}`))))));
  const top = $('#pbody').scrollTop, left = $('#pbody').scrollLeft, same = $('#pbody').dataset.tab === ui.tab; $('#pbody').replaceChildren(...out.flat().filter(Boolean)); $('#pbody').dataset.tab = ui.tab; $('#pbody').scrollTop = same ? top : 0; $('#pbody').scrollLeft = same ? left : 0;
  if (!same) { const on = $('#pbody [aria-pressed=true]'), t = $('#tab-' + ui.tab), box = $('#ptabs'); if (on && $('#pbody').scrollWidth > $('#pbody').clientWidth) $('#pbody').scrollLeft = on.offsetLeft - 40; if (t && box) box.scrollLeft = t.offsetLeft - 40; }
}
// Patterns quote gauge in whichever stitch they use, so take it in that stitch. Rows are kept as single crochet rows.
function swatchDialog() {
  const g = { ...D().gauge }, T = D().terms, tall = { sc: 1, hdc: 1.5, dc: 2 }; let s = g.in || 'sc'; const rows = h('input', { type: 'number', min: 1, max: 70, step: 0.5 }), show = () => { rows.value = +(g.rows / tall[s]).toFixed(1); }; show();
  const num = (v, o) => h('input', { type: 'number', value: v, ...o }), st = num(+g.st.toFixed(1), { min: 1, max: 300, step: 0.5 }), wide = num(10, { min: 2, max: 60, step: 0.5 }), high = num(10, { min: 2, max: 60, step: 0.5 }), hook = num(g.hook, { min: 0.5, max: 30, step: 0.25 }), keep = h('input', { type: 'checkbox', checked: !!store.prefs.gauge });
  const dlg = dialog('My swatch', h('div', { class: 'form' }, h('p', { class: 'sub' }, 'A swatch is a small test square. Crochet one, then count the stitches and rows and measure it. Copying the gauge from a pattern? That is usually over 10 cm (4 in), so leave the sizes as they are.'),
    h('label', {}, 'Made in', h('select', { onchange: e => { s = e.target.value; show(); } }, Object.keys(tall).map(k => h('option', { value: k, selected: k === s }, nameOf(BUILTIN.get(k), T))))),
    h('div', { class: 'two' }, h('label', {}, 'Stitches across', st), h('label', {}, 'Width measured, cm', wide)), h('div', { class: 'two' }, h('label', {}, 'Rows', rows), h('label', {}, 'Height measured, cm', high)), h('label', {}, 'Hook, mm', hook),
    h('label', { class: 'line' }, h('span', {}, 'Use it for new designs too'), keep)),
    [btn('Use this gauge', () => { const a = +st.value * 10 / +wide.value, b = +rows.value * tall[s] * 10 / +high.value, k = +hook.value; if (!(a >= 2 && a <= 60 && b >= 2 && b <= 70 && k >= 0.5 && k <= 30)) return toast('Check the numbers: they should come to 2 to 60 stitches in 10 cm, with a 0.5 to 30 mm hook.'); dlg.close(); commit(d => regauge(d, { ...d.gauge, st: a, rows: b, hook: k, in: s })); store.setPref('gauge', keep.checked ? { ...D().gauge } : null); toast('Gauge set. The sizes have been updated.'); }, 'primary')], { w: 460 });
}
function colorPop(a, i) {
  const c = D().colors[i], inUse = JSON.stringify(D().parts).match(new RegExp(`"c":${i}\\b`));
  pop(a, 'Yarn color', h('div', { class: 'line' }, h('input', { type: 'color', value: c.hex, 'aria-label': 'Color', onchange: e => commit(d => { const c = d.colors[i]; c.hex = e.target.value; if (autoNamed(c.name)) c.name = colorName(c.hex, d.colors.filter(x => x !== c).map(x => x.name)); }) }), h('input', { value: c.name, maxlength: 24, 'aria-label': 'Name', onchange: e => commit(d => { d.colors[i].name = e.target.value; }) })),
    inUse ? h('p', {}, 'In use, so it can’t be removed.') : D().colors.length > 1 && btn('Remove', () => { closePop(); commit(d => { d.colors.splice(i, 1); const fix = t => { if (t.c > i) t.c--; t.g?.forEach(fix); }; d.parts.forEach(p => { if (p.border) fix(p.border); p.rows.forEach(r => { fix(r); r.seq?.forEach(fix); }); }); }); }, 'danger'));
}

// ---------- edits ----------
// Resizing the stitches also resizes the gaps between parts, so an assembled toy stays assembled.
const regauge = (d, g) => { const k = d.gauge.st / g.st; d.parts.forEach(p => { p.pos = p.pos.map(v => v * k); }); d.gauge = g; };
const setGauge = id => { const y = YARNS[id]; commit(d => regauge(d, { yarn: id, st: y.st, rows: y.rows, hook: y.hook })); stage?.frame(); toast(`${y.name} gauge set`); };
const setColor = (i, c, ti, gi) => commit(d => { const r = row(d, i); if (!r?.seq) return; if (ti == null) r.c = c; else (gi == null ? r.seq[ti] : r.seq[ti].g[gi]).c = c; });
const setTimes = (i, n) => commit(d => { const r = row(d, i); if (r) r.x = n; });
const countBefore = at => { const it = comps[ui.part].rows.filter(r => r.item < at); return it.at(-1)?.count || 0; };
function makeRow(k, at) {
  const p = P(), prev = p.rows.slice(0, at).filter(r => r.seq).at(-1), n = countBefore(at), s = mainStitch(prev), c = prev?.c ?? 0, base = { c, x: 1, note: '' };
  const first = !prev && p.start.type === 'ring';
  if (k === 'loop') return at > 0 ? { loop: Math.min(2, p.rows.slice(0, at).filter(r => r.seq).length), x: 1 } : null;
  if (k === 'stripe') return { ...base, c: (c + 1) % D().colors.length, seq: [{ s, n: 0 }] };
  if (first || k === 'even') return { ...base, seq: [{ s, n: 0 }] };
  if (k === 'double') return { ...base, seq: shapeRow(n, n, s) };
  if (p.form === 'square' && (k === 'inc' || k === 'grow')) { const q = squareRow(prev, n, s); if (q) return { ...base, seq: q }; }
  if (k === 'grow') return { ...base, seq: [{ s, n: 0 }] };
  const d = s === 'dc' && p.mode === 'round' ? 12 : 6;
  if (k === 'dec' && p.mode === 'round' && n <= 6) return { stop: 'Only a few stitches are left, so this piece is ready to close.' };
  return { ...base, seq: shapeRow(n, p.mode === 'flat' ? (k === 'inc' ? 2 : -2) : k === 'inc' ? d : -d, s) };
}
function addRow(k, at = P().rows.length) { at = Math.max(0, Math.min(at, P().rows.length)); ui.fresh = false;
  // pressing Repeat again on a repeat works it one more time
  const last = P().rows[at - 1]; if (k === 'loop' && last?.loop) { if (last.x >= 200) return toast('200 is the most here.'); ui.row = at - 1; commit(d => { row(d, at - 1).x++; }); reveal(at - 1); return toast(`Now worked ${last.x + 1} more times.`); }
  const r = makeRow(k, at); if (!r || r.stop) return toast(r?.stop || `Add a ${roundWord()} first, then repeat it.`); ui.row = at; commit(d => d.parts[ui.part].rows.splice(at, 0, r)); reveal(at); }
const reveal = i => document.querySelector(`[data-row="${i}"]`)?.scrollIntoView({ block: 'nearest' });
function addStitch(s, i = ui.row, at = null, g = null, extra = {}) {
  if (s === 'ch' && isBlank(D())) { commit(d => { const p = d.parts[0]; p.mode = 'flat'; p.stuff = 0; p.start = { type: 'chain', n: 20 }; }); return toast('Started with a chain of 20. Add stitches to work back along it.'); }
  if (i < 0 || !P().rows[i]?.seq) { const n = P().rows.length; ui.row = n; commit(d => d.parts[ui.part].rows.push({ seq: [{ s, n: 0 }], c: d.parts[ui.part].rows.filter(r => r.seq).at(-1)?.c ?? 0, x: 1, note: '' })); return reveal(n); }
  ui.row = i; ui.fresh = false; const room = () => comps[ui.part].rows.find(r => r.item === i)?.tokens.find(t => t.filled), full = room(), only = P().rows[i].seq, def = sm.get(s);
  if (at == null && only.length === 1 && only[0].n === 0 && only[0].s === s) return toast(`This ${roundWord()} is already ${ab(s)} all the way ${P().mode === 'flat' ? 'across' : 'round'}.`);
  // Increase or decrease on an untouched round means all the way round, the way patterns use it
  if (at == null && only.length === 1 && only[0].n === 0 && !only[0].g && def.use && def.out.length && def.out.length !== def.use && sm.get(only[0].s).use === sm.get(only[0].s).out.length) { commit(d => { row(d, i).seq = [{ s, n: 0 }]; }); return toast(`${nameOf(def, D().terms)} all the way ${P().mode === 'flat' ? 'across' : 'round'}. Click the stitch in the ${roundWord()} to change how many.`); }
  commit(d => { const q = row(d, i).seq, list = g == null ? q : q[g].g, k = at ?? list.length, prev = list[k - 1]; if (prev && prev.s === s && prev.n > 0 && prev.c === extra.c) prev.n++; else list.splice(k, 0, { s, n: 1, ...extra }); });
  reveal(i); const lost = full && room() ? full.n - room().n : 0, what = full?.g ? `${lost > 1 ? `${lost} repeats` : '1 repeat'}` : `${lost} ${full && ab(full.s)}`;
  if (lost > 0) toast(`This ${roundWord()} was already full, so ${what} came out to make room. Undo puts it back.`);
}
function addGroup(i, at = null) { if (!P().rows[i]?.seq) return toast('Add a stitch first, then put a repeat around it.'); commit(d => { const r = row(d, i); if (at == null && r.seq.length && !r.seq.some(t => t.g)) r.seq = [{ g: r.seq.map(t => ({ ...t, n: t.n || 1 })), n: 0 }]; else r.seq.splice(at ?? r.seq.length, 0, { g: [{ s: mainStitch(r), n: 1 }], n: r.seq.some(t => t.n === 0) ? 2 : 0 }); }); }
function addShape(id) {
  const s = SHAPES.find(x => x.id === id), p = s.make(), names = D().parts.map(x => x.name); let n = p.name, k = 2; while (names.includes(n)) n = `${p.name} ${k++}`; p.name = n;
  const l = layoutPart(compilePart(p, sm), p, D().gauge), box = stage?.box, w = (l.size.d ?? l.size.w) / 2;
  const fresh = isBlank(D()); if (box && !box.isEmpty()) p.pos = [box.max.x + w + 1.5, Math.max(0, box.min.y), 0];
  if (D().parts.length >= 16) return toast('A design can have up to 16 parts.');
  commit(d => { if (fresh) d.parts = [p]; else d.parts.push(p); }); ui.part = D().parts.length - 1; ui.row = 0; ui.fresh = true; refresh({ frame: true }); $('#rows').scrollTop = 0; toast(fresh ? `${n} added` : `${n} added beside what you have. Use Move to place it, or Undo to take it away.`);
}
function addEmpty() {
  if (D().parts.length >= 16) return toast('A design can have up to 16 parts.'); const box = stage?.box, names = D().parts.map(p => p.name); let k = D().parts.length + 1; while (names.includes(`Part ${k}`)) k++;
  commit(d => d.parts.push(newPart({ name: `Part ${k}`, stuff: 0.5, pos: box && !box.isEmpty() ? [box.max.x + 3, Math.max(0, box.min.y), 0] : [0, 0, 0] }))); select(D().parts.length - 1, 0);
}
const fixes = {
  left(iss) { const p = P(), r = p.rows[iss.item]; if (r.loop) return null; const single = r.seq.length === 1 && r.seq[0].n > 0;
    if (single) return ['Fill the ' + roundWord(), d => { row(d, iss.item).seq[0].n = 0; }];
    return [`Add ${iss.n} ${ab(mainStitch(r))}`, d => row(d, iss.item).seq.push({ s: mainStitch(r), n: iss.n })]; },
  over(iss) { const r = P().rows[iss.item]; if (r.loop) return null;
    return ['Make it fit', d => { const q = row(d, iss.item), k = q.seq.findLastIndex(t => t.n > 0); if (!q.seq.some(t => t.n === 0) && k >= 0) { q.seq[k].n = 0; const c = compilePart(d.parts[ui.part], stitchMap(d)); if (!c.issues.some(x => x.item === iss.item)) return; } q.seq = [{ s: mainStitch(r), n: 0 }]; }]; },
  empty(iss) { return P().rows[iss.item].loop ? null : ['Add stitches', d => { row(d, iss.item).seq = [{ s: 'sc', n: 0 }]; }]; },
};
const issueText = iss => iss.text;

// ---------- parts ----------
function renderParts() {
  const d = D(); $('#parts').replaceChildren(...d.parts.map((p, i) => h('button', { 'aria-pressed': String(i === ui.part), onclick: () => { select(i, Math.min(ui.row, p.rows.length - 1)); ui.fresh = true; } }, p.name + (p.pair ? ' ×2' : ''))),
    ibtn('gear', `${P().name} settings`, e => partPop(e.currentTarget), 'mini'), ibtn('plus', 'Add a part', e => pop(e.currentTarget, 'Add a part', btn('Empty: build it yourself', () => { closePop(); addEmpty(); }), SHAPES.map(s => btn(`${s.name}: ${s.tip.toLowerCase()}`, () => { closePop(); addShape(s.id); }))), 'mini'));
}
function partPop(a) {
  const i = ui.part, p = P(), set = fn => commit(d => fn(d.parts[i])), check = (label, k, note) => h('label', { class: 'line' }, h('span', {}, label, note && h('p', {}, note)), h('input', { type: 'checkbox', checked: p[k], onchange: e => set(q => { q[k] = e.target.checked; }) }));
  const sel = (label, opts, v, on) => h('div', { class: 'line' }, h('label', { for: 'pp-' + label }, label), h('select', { id: 'pp-' + label, css: { width: '165px', flex: 'none' }, onchange: e => { on(e.target.value); partPop(document.querySelector('#parts .mini')); } }, opts.map(([k, n]) => h('option', { value: k, selected: k === v }, n))));
  const work = p.mode === 'flat' ? 'flat' : p.form === 'square' ? 'square' : 'round';
  pop(a, 'Part settings', h('input', { value: p.name, 'aria-label': 'Part name', maxlength: 40, onchange: e => set(q => { q.name = e.target.value; }) }),
    sel('Worked', [['round', 'In rounds'], ['square', 'As a square'], ['flat', 'Back and forth']], work, v => set(q => { q.mode = v === 'flat' ? 'flat' : 'round'; q.form = v === 'square' ? 'square' : 'round'; q.start = v === 'flat' ? { type: 'chain', n: 20 } : { type: 'ring', n: v === 'square' ? 12 : 6 }; if (v === 'square') q.join = 'join'; })),
    p.mode === 'round' && sel('Starts with', [['ring', 'Magic ring'], ['tube', 'Joined chain']], p.start.type, v => set(q => { q.start = { type: v, n: v === 'ring' ? 6 : 24 }; })),
    h('div', { class: 'line' }, h('span', {}, 'Starting stitches'), stepper('Starting stitches', p.start.n, 2, 400, n => set(q => { q.start.n = n; }))),
    p.mode === 'round' && [sel('Rounds', [['spiral', 'Continuous spiral'], ['join', 'Joined each time']], p.join, v => set(q => { q.join = v; })),
      p.form === 'round' && h('label', {}, 'Stuffing', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: p.stuff, onchange: e => set(q => { q.stuff = +e.target.value; }) })), p.form === 'round' && check('Start at the top', 'flip', 'For hats, caps and heads worked downwards')],
    p.mode === 'flat' && h('div', { class: 'line' }, h('span', {}, 'Border rounds'), stepper('Border rounds', p.border?.n || 0, 0, 10, n => { const was = !!p.border; set(q => { if (n) q.border = { n, c: q.border?.c ?? q.rows.find(r => r.seq)?.c ?? 0 }; else delete q.border; }); if (was !== !!n) partPop(document.querySelector('#parts .mini')); })),
    p.border && h('div', { class: 'line wrap' }, D().colors.map((c, k) => h('button', { class: 'sw', title: c.name, 'aria-label': `Border in ${c.name}`, 'aria-pressed': String(p.border.c === k), css: { background: c.hex }, onclick: () => { set(q => { q.border.c = k; }); partPop(document.querySelector('#parts .mini')); } }))),
    i > 0 && sel('Attached by', [['sew', 'Sewing'], ['crochet', 'Crocheting edges together']], p.attach || 'sew', v => set(q => { if (v === 'crochet') q.attach = v; else delete q.attach; })),
    check('Make a mirrored pair', 'pair', 'Ears, arms and legs'),
    studio() && [['Position, cm', 'pos', 200], ['Rotation, degrees', 'rot', 360]].map(([l, k, lim]) => h('div', {}, h('span', {}, l), h('div', { class: 'line' }, ['x', 'y', 'z'].map((ax, j) => h('input', { type: 'number', step: k === 'pos' ? 0.5 : 5, value: p[k][j], 'aria-label': `${l} ${ax}`, css: { flex: '1', width: '0' }, onchange: e => set(q => { q[k][j] = Math.max(-lim, Math.min(lim, +e.target.value || 0)); }) }))))),
    h('div', { class: 'line' }, btn('Duplicate', () => { closePop(); if (D().parts.length >= 16) return toast('A design can have up to 16 parts.'); commit(d => { const c = structuredClone(d.parts[i]); c.name = (c.name + ' copy').slice(0, 40); c.pos[0] += 6; d.parts.splice(i + 1, 0, c); }); select(i + 1, 0); }), D().parts.length > 1 && btn('Delete part', () => { closePop(); commit(d => d.parts.splice(i, 1)); toast('Part deleted. Undo brings it back.'); }, 'danger')));
}

// ---------- rows ----------
function chip(t, ri, ti, gi) {
  const s = sm.get(t.s), n = t.n === 0 ? (P().mode === 'flat' ? 'across' : 'around') : t.n > 1 ? t.n : '';
  return h('button', { class: 'chip', drag: { kind: 'tok', ri, ti, gi }, 'data-tok': gi ?? ti, title: nameOf(s, D().terms), 'aria-label': `${nameOf(s, D().terms)} ${n}`, onclick: e => { ui.row = ri; tokPop(e.currentTarget, ri, ti, gi); } }, t.c != null && dot(t.c), icon(s), ab(t.s), n !== '' && h('em', {}, n));
}
function tokPop(a, ri, ti, gi = null) {
  const r = P().rows[ri], t = gi == null ? r.seq[ti] : r.seq[ti].g[gi], s = sm.get(t.s), at = q => (gi == null ? q.seq : q.seq[ti].g), k = gi ?? ti, ed = fn => commit(d => fn(at(row(d, ri)), row(d, ri))), len = at(r).length;
  const again = () => { const el = document.querySelectorAll(`[data-row="${ri}"] ${gi == null ? '.lane>[data-tok]' : `[data-group="${ti}"] [data-tok]`}`); const m = [...el].find(x => +x.dataset.tok === k); if (m) tokPop(m, ri, ti, gi); };
  const go = to => { closePop(); ed(q => { const [x] = q.splice(k, 1); q.splice(to, 0, x); }); };
  pop(a, `${nameOf(s, D().terms)} (${ab(t.s)})`, h('p', {}, howOf(s, D().terms)),
    t.n !== 0 && h('div', { class: 'line' }, h('span', {}, 'How many'), stepper('How many', t.n, 1, 999, n => ed(q => { q[k].n = n; }))),
    gi == null && h('label', { class: 'line' }, h('span', {}, P().mode === 'flat' ? 'Fill the row' : 'Fill the round'), h('input', { type: 'checkbox', checked: t.n === 0, onchange: e => { ed(q => { if (e.target.checked) q.forEach(x => { if (x.n === 0) x.n = 1; }); q[k].n = e.target.checked ? 0 : 1; }); again(); } })),
    h('div', { class: 'line' }, h('label', { for: 'tk-s' }, 'Stitch'), h('select', { id: 'tk-s', css: { width: '180px', flex: 'none' }, onchange: e => { ed(q => { q[k].s = e.target.value; }); again(); } }, [...sm.values()].filter(x => studio() || x.level === 1 || x.id === t.s).map(x => h('option', { value: x.id, selected: x.id === t.s }, nameOf(x, D().terms))))),
    h('div', { class: 'line wrap' }, D().colors.map((c, i) => h('button', { class: 'sw', 'aria-label': `Work in ${c.name}`, title: c.name, 'aria-pressed': String((t.c ?? r.c) === i), css: { background: c.hex }, onclick: () => { ed(q => { if (i === r.c) delete q[k].c; else q[k].c = i; }); again(); } }))),
    h('div', { class: 'line wrap' }, btn('Move left', () => go(k - 1), '', { disabled: k === 0 }), btn('Move right', () => go(k + 1), '', { disabled: k === len - 1 }), btn('Remove', () => { closePop(); ed((q, rr) => { q.splice(k, 1); if (gi != null && !q.length) rr.seq.splice(ti, 1); }); }, 'danger')));
}
function grpPop(a, ri, ti) {
  const t = P().rows[ri].seq[ti], ed = fn => commit(d => fn(row(d, ri).seq));
  pop(a, 'Repeat', h('p', {}, 'Everything in the bracket is worked again and again.'), h('label', { class: 'line' }, h('span', {}, `Repeat to the end of the ${roundWord()}`), h('input', { type: 'checkbox', checked: t.n === 0, onchange: e => { ed(q => { if (e.target.checked) q.forEach(x => { if (x.n === 0) x.n = 1; }); q[ti].n = e.target.checked ? 0 : 2; }); closePop(); } })),
    t.n !== 0 && h('div', { class: 'line' }, h('span', {}, 'Times'), stepper('Times', t.n, 1, 999, n => ed(q => { q[ti].n = n; }))),
    h('div', { class: 'line wrap' }, btn('Unwrap', () => { closePop(); ed(q => q.splice(ti, 1, ...t.g)); }), btn('Remove', () => { closePop(); ed(q => q.splice(ti, 1)); }, 'danger')));
}
function rowPop(a, i) {
  const r = P().rows[i], done = fn => () => { closePop(); fn(); }, rows = d => d.parts[ui.part].rows;
  pop(a, r.loop ? 'Repeat' : `This ${roundWord()}`,
    !r.loop && [h('div', { class: 'line wrap' }, D().colors.map((c, k) => h('button', { class: 'sw', title: c.name, 'aria-label': `Use ${c.name}`, 'aria-pressed': String(r.c === k), css: { background: c.hex }, onclick: done(() => setColor(i, k)) }))),
      h('input', { value: r.note, placeholder: 'Note for the maker', 'aria-label': 'Note for the maker', maxlength: 200, onchange: e => commit(d => { row(d, i).note = e.target.value; }) }),
      btn('Type it as shorthand', done(() => { ui.row = i; ui.typing = i; renderRows(); $('.code')?.focus(); })), btn('Spread stitches evenly around', done(() => addGroup(i)), '', { disabled: r.seq.some(t => t.g) || !r.seq.length })],
    btn('Duplicate', done(() => { ui.row = i + 1; commit(d => rows(d).splice(i + 1, 0, structuredClone(rows(d)[i]))); })),
    h('div', { class: 'line' }, btn('Move up', done(() => moveRow(i, i - 1)), '', { disabled: !i }), btn('Move down', done(() => moveRow(i, i + 2)), '', { disabled: i === P().rows.length - 1 })), btn('Delete', done(() => delRow(i)), 'danger'));
}
const delRow = i => { commit(d => d.parts[ui.part].rows.splice(i, 1)); };
function moveRow(from, to) { if (to === from || to === from + 1) return; const at = to > from ? to - 1 : to; ui.row = at; commit(d => { const q = d.parts[ui.part].rows, [x] = q.splice(from, 1); q.splice(at, 0, x); }); }

// Shorthand that couldn't be read stays on its row until it is fixed or cleared
const badAt = i => (ui.bad?.part === ui.part && ui.bad.row === i && ui.bad.seq === JSON.stringify(P().rows[i]?.seq) ? ui.bad : null);
function renderRows() {
  const p = P(), comp = comps[ui.part], R = p.mode === 'flat' ? 'Row' : 'Rnd', box = $('#rows'), keep = box.scrollTop, focus = document.activeElement?.closest?.('[data-row]')?.dataset.row;
  const start = h('div', { class: 'row', css: { '--c': D().colors[p.rows[0]?.c ?? 0]?.hex } }, h('div', { class: 'rh' }, h('span', { class: 'no', css: { 'padding-left': '8px' } }, 'Start'), h('span', {}, p.start.type === 'ring' ? 'Magic ring' : p.start.type === 'tube' ? 'Joined chain' : 'Foundation chain'), h('span', { class: 'ct' }), !(p.start.type === 'ring' && p.rows[0]?.seq?.length && !p.rows[0].seq.some(t => t.n === 0)) && stepper('Starting stitches', p.start.n, 2, 400, n => commit(d => { d.parts[ui.part].start.n = n; }))));
  const cards = p.rows.map((r, i) => {
    const mine = comp.rows.filter(x => x.item === i), a = mine[0], z = mine.at(-1), prev = a ? comp.rows[a.no - 1].count : 0, delta = z && !(a.no === 1 && p.start.type === 'ring') ? tally(z).sts - (tally(comp.rows[a.no - 1]).sts) : 0;
    const iss = comp.issues.find(x => x.item === i), fix = iss && fixes[iss.kind]?.(iss), ruffle = !iss && layouts[ui.part].l.shape.find(x => x.item === i), cornerless = !iss && !r.loop && p.form === 'square' && a?.no > 1 && z.count <= prev, typing = !r.loop && (ui.typing === i || (studio() && ui.row === i) || badAt(i)), n = z && tally(z), said = ui.said, off = said && a && said.part === ui.part && said.row === i && said.seq === JSON.stringify(r.seq) && said.n !== a.count && said.n !== tally(a).sts;
    const bad = badAt(i), err = h('p', { class: 'err', hidden: !bad, role: 'alert' }, bad?.msg);
    return h('div', { class: 'row' + (i === ui.row ? ' sel' : ''), 'data-row': i, css: { '--c': r.loop ? 'var(--line)' : D().colors[r.c].hex }, onclick: e => { if (!e.target.closest('button,input,select') && ui.row !== i) { ui.typing = null; select(ui.part, i); } }, onpointerenter: () => ui.step == null && stage?.highlight(ui.part, mine.map(x => x.no)), onpointerleave: () => mark() },
      h('div', { class: 'rh' }, h('button', { class: 'mini grip', drag: { kind: 'row', i }, 'data-ghost': '.row', 'aria-label': `Select ${roundWord()}, or drag to reorder`, title: 'Drag to reorder', onclick: () => select(ui.part, i) }, svg(I.grip)),
        h('span', { class: 'no' }, a ? `${R} ${a.no}${z.no > a.no ? `–${z.no}` : ''}` : `${R} –`),
        !r.loop && h('button', { class: 'xn', title: `How many times to work this ${roundWord()}`, 'aria-label': `Worked ${r.x} times. Change`, onclick: e => pop(e.currentTarget, 'Work this', h('div', { class: 'line' }, h('span', {}, 'Times'), stepper('Times', r.x, 1, 200, n => setTimes(i, n)))) }, `× ${r.x}`),
        z && h('span', { class: 'ct' }, n.sts || !n.ch ? `${n.sts} ${n.sts === 1 ? 'st' : 'sts'}${n.ch ? `, ${n.ch} ch` : ''}` : `${n.ch} ch`, delta ? h('i', {}, delta > 0 ? `+${delta}` : `−${-delta}`) : null), !z && h('span', { class: 'ct' }),
        ibtn('dots', 'More', e => rowPop(e.currentTarget, i), 'mini')),
      r.loop ? h('div', { class: 'lane' }, 'Work the last', stepper('Rows to repeat', r.loop, 1, 20, n => commit(d => { row(d, i).loop = n; })), 'again,', stepper('Extra times', r.x, 1, 200, n => setTimes(i, n)), r.x === 1 ? 'more time' : 'more times')
        : h('div', { class: 'lane', 'data-lane': i }, r.seq.map((t, ti) => (t.g ? h('div', { class: 'grp', 'data-group': ti, 'data-tok': ti }, t.g.map((c, gi) => chip(c, i, ti, gi)), h('button', { class: 'gn', 'aria-label': 'Change repeat', onclick: e => { ui.row = i; grpPop(e.currentTarget, i, ti); } }, t.n ? `× ${t.n}` : p.mode === 'flat' ? 'across' : 'around')) : chip(t, i, ti))), !r.seq.length && h('span', { css: { color: 'var(--dim)' } }, 'Drop stitches here')),
      typing && h('input', { class: 'code', value: bad?.text ?? formatSeq(r.seq, ab), 'aria-invalid': bad && 'true', 'aria-label': 'Shorthand', spellcheck: 'false', placeholder: '[5 sc, inc] *', onkeydown: e => { if (e.key === 'Enter') { e.target.blur(); document.querySelector(`[data-row="${i}"] .code`)?.focus(); } }, onchange: e => { const text = e.target.value; ui.bad = null; if (!text.trim() && r.seq.length) { e.target.value = formatSeq(r.seq, ab); err.hidden = true; e.target.removeAttribute('aria-invalid'); return; } try { const seq = parseSeq(e.target.value, lookupFor(sm, D().terms)); if (JSON.stringify(seq).includes('"c":') && seq.flatMap(t => t.g || [t]).some(t => t.c >= D().colors.length)) throw new Error('That color letter isn’t in your yarn list.'); err.hidden = true; e.target.removeAttribute('aria-invalid'); const n = statedCount(text); ui.said = n == null ? null : { part: ui.part, row: i, n, seq: JSON.stringify(seq) }; if (!commit(d => { row(d, i).seq = seq; })) { e.target.value = formatSeq(seq, ab); if (n != null) setTimeout(renderRows); } } catch (x) { err.textContent = x.message; err.hidden = false; e.target.setAttribute('aria-invalid', 'true'); ui.bad = { part: ui.part, row: i, text, msg: x.message, seq: JSON.stringify(r.seq) }; } } }), typing && err,
      r.note && h('p', { class: 'note' }, r.note), off && h('div', { class: 'issue' }, h('span', {}, `You typed ${said.n} stitches, but this ${roundWord()} makes ${tally(a).sts}. Check it, or carry on.`), btn('Dismiss', () => { ui.said = null; renderRows(); })), iss && h('div', { class: 'issue' }, h('span', {}, issueText(iss)), fix && btn(fix[0], () => commit(fix[1]))), ruffle && h('div', { class: 'issue' }, h('span', {}, 'This will ruffle: more stitches than it needs to lie flat.')), cornerless && h('div', { class: 'issue' }, h('span', {}, 'No corners in this round, so the edges will curl up.'), squareRow(p.rows[i - 1], prev, mainStitch(r)) && btn('Add corners', () => commit(d => { row(d, i).seq = squareRow(p.rows[i - 1], prev, mainStitch(r)); }))));
  });
  if (!p.rows.length && p.start.type === 'ring') { // nothing here yet: offer the ways to begin
    const go = (label, sub, fn) => h('button', { class: 'block', onclick: () => { ui.row = 0; commit(d => fn(d.parts[ui.part])); } }, h('span', {}, h('b', {}, label), h('small', {}, sub))), one = (s, n) => [{ seq: [{ s, n }], c: 0, x: 1, note: '' }];
    box.replaceChildren(h('div', { class: 'empty' }, h('b', {}, 'Nothing here yet'), h('p', {}, 'Drag a stitch or a shape onto the workspace, or choose how to begin.'),
      go('In the round', 'Toys, hats and circles', p => { p.rows = one('sc', 0); }), go('Back and forth', 'Scarves, blankets and straps', p => { p.mode = 'flat'; p.stuff = 0; p.start = { type: 'chain', n: 20 }; p.rows = one('sc', 0); }), go('As a square', 'Worked from the center out', p => { p.form = 'square'; p.stuff = 0; p.join = 'join'; p.start = { type: 'ring', n: 12 }; p.rows = [{ seq: [{ g: [{ s: 'dc', n: 3 }, { s: 'ch', n: 2 }], n: 4 }], c: 0, x: 1, note: '' }]; })));
    return;
  }
  const z = layouts[ui.part].l.size, squat = p.mode === 'round' && p.form === 'round' && p.start.type === 'ring' && p.stuff > 0.25 && comp.rows.length > 5 && comp.rows.at(-1).count <= 8 && z.h < z.d * 0.72;
  box.replaceChildren(start, ...cards, squat && h('p', { class: 'note', css: { margin: '2px 6px 10px' } }, 'This closes up flatter than a ball. For a rounder one, add even rounds in the middle.') || '', btn(`+ Add a ${roundWord()}`, () => addRow('grow'), 'add')); box.scrollTop = keep;
  if (focus != null && !box.contains(document.activeElement) && document.activeElement === document.body) document.querySelector(`[data-row="${focus}"] .grip`)?.focus({ preventScroll: true });
}

// ---------- guidance ----------
const TIPS = ['Click any stitch in a row to see how it is made, change how many there are, or give it its own color.', 'Drag a stitch onto a round. Watch the model and the stitch count change together.', 'In the Rows list, Wider and Narrower spread their stitches evenly for you.', 'Drop a yarn color straight onto the 3D model to stripe that round.', 'Press play under the model to watch it being made, one stitch at a time.', 'Ready to make it? Get pattern writes out every round, with materials and sizes.'];
function renderCoach() { const c = $('#coach'); if (isBlank(D()) || studio() || store.prefs.tip >= TIPS.length) return c.replaceChildren(); const n = store.prefs.tip; c.replaceChildren(h('p', {}, P().mode === 'flat' ? TIPS[n].replace(/\bround\b/g, 'row') : TIPS[n]), btn(n === TIPS.length - 1 ? 'Got it' : 'Next', () => { store.setPref('tip', n + 1); renderCoach(); })); }

// ---------- stage ----------
function renderBar() {
  const none = !D().parts.some(p => p.rows.length || p.start.type !== 'ring'); $('#dropzone').hidden = !none || ui.view !== '3d'; $('.stage').classList.toggle('blank', none);
  const multi = D().parts.length > 1, tog = (i, l, on, fn) => ibtn(i, l, fn, 'icon', { 'aria-pressed': String(on) });
  $('#stagebar').replaceChildren(...[h('div', { class: 'seg', role: 'group', 'aria-label': 'View' }, [['3d', '3D'], ['chart', 'Chart']].map(([k, n]) => btn(n, () => { ui.view = k; $('#chart').hidden = k !== 'chart'; renderBar(); if (k === 'chart') { renderChart(); const c = $('#chart'); c.scrollTop = (c.scrollHeight - c.clientHeight) / 2; } }, '', { 'aria-pressed': String(ui.view === k) }))),
    none ? [] : ui.view === '3d' ? [ibtn('fit', 'Fit to view', () => { stage.userMoved = false; stage.frame(); }), tog('spin', 'Spin the model', stage?.controls.autoRotate, () => { stage.spin(!stage.controls.autoRotate); renderBar(); }),
      multi && tog('move', 'Move this part', ui.arrange === 'translate', () => { ui.arrange = ui.arrange === 'translate' ? null : 'translate'; stage.arrange(ui.arrange ? ui.part : null, 'translate'); renderBar(); }), multi && ui.arrange && btn(ui.arrange === 'rotate' ? 'Rotating' : 'Rotate', () => { ui.arrange = ui.arrange === 'rotate' ? 'translate' : 'rotate'; stage.arrange(ui.part, ui.arrange); renderBar(); })].filter(Boolean)
      : btn('Save chart', () => download(`${slug(D().title)}-chart.svg`, chartMarkup().replace(/color-mix\(in srgb, (#\w+) 55%, #5a3b20\)/g, '#a58a63'), 'image/svg+xml'))].flat());
  $('#m-guided').setAttribute('aria-pressed', String(!studio())); $('#m-studio').setAttribute('aria-pressed', String(studio()));
}
const chartMarkup = hi => chartSvg(comps[ui.part], P(), D().colors, { hi, gauge: D().gauge });
function renderChart() { const doc = new DOMParser().parseFromString(chartMarkup(rowsOf(ui.row)), 'image/svg+xml'); $('#chart').replaceChildren(document.importNode(doc.documentElement, true)); }
const legsOf = () => layouts[ui.part].l.legs;
function renderPlay() {
  const legs = legsOf(), n = legs.length, s = $('#scrub'); s.max = n; s.value = ui.step ?? n; $('#play').replaceChildren(svg(playing ? I.pause : I.play)); $('#play').setAttribute('aria-label', playing ? 'Pause' : 'Play stitch by stitch');
  const c = comps[ui.part], w = P().mode === 'flat' ? 'Row' : 'Round'; const sum = c.rows.slice(1).reduce((a, r) => a + r.count, 0) + (borderOf(c, P(), D().gauge)?.rounds.reduce((a, b) => a + b, 0) || 0); let t = `${sum.toLocaleString()} ${sum === 1 ? 'stitch' : 'stitches'}`; if (D().parts.length > 1) t = `${P().name.length > 14 ? P().name.slice(0, 13) + '…' : P().name}: ${t}`;
  if (ui.step != null && ui.step < n) { const l = legs[ui.step], r = c.rows[l.row]; t = !r ? `Border ${l.row - c.rows.length + 1}` : l.row ? `${w} ${l.row}, st ${Math.min(r.count, Math.floor(r.legs[ui.step - legs.findIndex(x => x.row === l.row)]?.b ?? 0) + 1)}/${r.count}` : 'Starting chain'; }
  const z = layouts[ui.part].l.size, cm = v => (v < 10 ? v.toFixed(1) : Math.round(v)).toString().replace('.0', ''), a = z.w ?? z.d; $('#playlabel').replaceChildren(h('span', {}, t), n && ui.step == null ? h('small', { title: 'Finished size: width × height' }, `${cm(a)} × ${cm(z.h)} cm`) : '');
}
function setStep(n) { const N = legsOf().length; ui.step = n >= N ? null : n; stage?.progress(ui.part, ui.step); renderPlay(); mark(); }
function play() {
  playing = !playing; if (playing && ui.step == null) ui.step = 0; renderPlay(); let last = performance.now(), acc = ui.step || 0;
  const tick = t => { if (!playing) return; const N = legsOf().length; acc += (t - last) / 1000 * Math.max(14, N / 22); last = t; if (acc >= N) { playing = false; setStep(N); return; } setStep(Math.floor(acc)); requestAnimationFrame(tick); }; if (playing) requestAnimationFrame(tick);
}

// ---------- drag targets ----------
const NOUN = { st: 'add this stitch to', color: 'color', times: 'repeat' };
let tgt = null;
function clearMarks() { document.querySelectorAll('.ins,.gap').forEach(e => e.remove()); document.querySelectorAll('.row.over,.stage.over').forEach(e => e.classList.remove('over')); $('#drophint').hidden = true; if (tgt?.kind === 'stage') mark(); }
function locate(x, y, pl) {
  const el = document.elementFromPoint(x, y); if (!el) return null;
  if (el.closest('.stage')) { const hit = ui.view === '3d' ? stage?.hit(x, y) : null; if (['tok', 'row'].includes(pl.kind)) return null; return { kind: 'stage', part: hit?.part, no: hit?.row }; }
  const box = el.closest('#rows'); if (!box) return null;
  const card = el.closest('[data-row]'), lane = card?.querySelector('[data-lane]');
  if (['st', 'tok', 'group'].includes(pl.kind) && lane) {
    let grp = pl.kind === 'group' ? null : el.closest('.grp'); if (pl.kind === 'tok' && grp) { const q = P().rows[pl.ri].seq[pl.ti]; if (q?.g && pl.gi == null) grp = null; }
    const host = grp || lane, chips = [...host.children].filter(c => c.dataset.tok != null && !c.classList.contains('ghost')); let at = chips.length;
    for (let i = 0; i < chips.length; i++) { const r = chips[i].getBoundingClientRect(); if (y < r.top - 2 || (y <= r.bottom + 2 && x < r.left + r.width / 2)) { at = i; break; } }
    return { kind: 'lane', row: +card.dataset.row, g: grp ? +grp.dataset.group : null, at, host, chips };
  }
  if ((pl.kind === 'color' || pl.kind === 'times') && card) { const c = pl.kind === 'color' && el.closest('.chip'); const q = c && JSON.parse(c.dataset.drag); return { kind: 'card', row: +card.dataset.row, card, tok: q || null }; }
  if (['gauge', 'shape'].includes(pl.kind)) return { kind: 'stage' };
  const cards = [...box.querySelectorAll('[data-row]')]; let at = cards.length; for (let i = 0; i < cards.length; i++) { const r = cards[i].getBoundingClientRect(); if (y < r.top + r.height / 2) { at = i; break; } }
  return { kind: 'gap', at, cards, box };
}
function dragMove(x, y, pl) {
  clearMarks(); tgt = locate(x, y, pl); if (!tgt) return;
  if (tgt.kind === 'lane') { const { host, chips, at } = tgt, L = host.closest('.lane'), b = L.getBoundingClientRect(), r = (chips[at] || chips[at - 1])?.getBoundingClientRect(); const i = h('i', { class: 'ins' }); i.style.left = (r ? (chips[at] ? r.left - 4 : r.right + 1) - b.left : 4) + 'px'; i.style.top = (r ? r.top - b.top : 5) + 'px'; i.style.height = (r?.height || 34) + 'px'; L.append(i); }
  if (tgt.kind === 'card') tgt.card.classList.add('over');
  if (tgt.kind === 'gap') { const { at, cards, box } = tgt, b = box.getBoundingClientRect(), r = (cards[at] || cards.at(-1) || box.firstElementChild).getBoundingClientRect(), g = h('i', { class: 'gap' }); g.style.top = (cards[at] ? r.top - 6 : r.bottom + 2) - b.top + box.scrollTop + 'px'; box.append(g); }
  if (tgt.kind === 'stage') {
    $('.stage').classList.add('over'); const hint = $('#drophint'); hint.hidden = false; const p = D().parts[tgt.part], on = p && tgt.no, w = p && roundWord(p);
    hint.textContent = pl.kind === 'gauge' ? `Set ${YARNS[pl.id].name.toLowerCase()} gauge` : pl.kind === 'shape' ? 'Drop to add this part' : pl.kind === 'new' ? `Drop to add a ${roundWord()}` : pl.kind === 'group' ? `Repeat the selected ${roundWord()}` : on ? `Drop to ${NOUN[pl.kind]} ${p.name} ${w} ${tgt.no}` : pl.kind === 'st' ? `Drop to start a new ${roundWord()} in this stitch` : `Drop on a ${roundWord()} of the model`;
    if (on && NOUN[pl.kind]) stage.highlight(tgt.part, [tgt.no]);
  }
}
function drop(x, y, pl) {
  const t = locate(x, y, pl); if (!t) return;
  let ri = t.row; if (t.kind === 'stage' && t.no) { const r = comps[t.part].rows[t.no]; if (r) { ui.part = t.part; ri = r.src ?? r.item; } }
  switch (pl.kind) {
    case 'st': if (t.kind === 'lane') addStitch(pl.s, t.row, t.at, t.g); else if (t.kind === 'gap') { ui.row = t.at; const c = P().rows.slice(0, t.at).filter(r => r.seq).at(-1)?.c ?? 0; commit(d => d.parts[ui.part].rows.splice(t.at, 0, { seq: [{ s: pl.s, n: 0 }], c, x: 1, note: '' })); } else if (ri != null) addStitch(pl.s, ri); else addStitch(pl.s, -1); break;
    case 'group': if (t.kind === 'lane') { ui.row = t.row; addGroup(t.row, P().rows[t.row].seq.some(q => q.g) ? t.at : null); } else addGroup(ui.row); break;
    case 'tok': if (t.kind === 'lane') { ui.row = t.row; commit(d => {
      const rs = d.parts[ui.part].rows, from = pl.gi != null ? rs[pl.ri].seq[pl.ti].g : rs[pl.ri].seq, k = pl.gi ?? pl.ti, tok = from[k], to = t.g != null ? rs[t.row].seq[t.g].g : rs[t.row].seq; if (t.g != null && tok.n === 0) tok.n = 1;
      const mark = {}; from[k] = mark; to.splice(t.at, 0, tok); from.splice(from.indexOf(mark), 1); if (pl.gi != null && !from.length) rs[pl.ri].seq = rs[pl.ri].seq.filter(q => !q.g || q.g.length);
      const q = rs[t.row].seq; if (q.filter(z => z.n === 0).length > 1 && tok.n === 0) tok.n = 1; }); } break;
    case 'row': if (t.kind === 'gap') moveRow(pl.i, t.at); break;
    case 'new': addRow(pl.k, t.kind === 'gap' ? t.at : ri != null ? ri + 1 : P().rows.length); break;
    case 'times': if (t.kind === 'gap') { const r = makeRow('even', t.at); r.x = pl.n; ui.row = t.at; commit(d => d.parts[ui.part].rows.splice(t.at, 0, r)); } else if (ri != null) { ui.row = ri; setTimes(ri, pl.n); } break;
    case 'color': if (ri != null) { if (t.tok) setColor(ri, pl.c, t.tok.ti, t.tok.gi); else { ui.row = ri; setColor(ri, pl.c); } } break;
    case 'gauge': setGauge(pl.id); break;
    case 'shape': addShape(pl.id); break;
  }
}

// ---------- custom stitch maker ----------
function makerDialog(c) {
  const isNew = !c, x = c ? structuredClone(c) : { id: '~' + Math.random().toString(36).slice(2, 7).padEnd(5, '0'), name: '', abbr: '', parts: [{ s: 'dc', n: 3 }], how: 'same', look: 'auto', text: '' };
  const T = D().terms, rec = h('div', { class: 'recipe' }), info = h('p', {}), prev = h('div', { class: 'prev', css: { '--b': D().bg } }), err = h('p', { class: 'err', role: 'alert', hidden: true }), how = h('p', { css: { color: 'var(--dim)' } }); let mini;
  const upd = () => {
    rec.replaceChildren(...(x.parts.length ? x.parts.map((p, i) => h('button', { class: 'chip', title: 'Click to remove one', 'aria-label': `Remove one ${nameOf(BUILTIN.get(p.s), T)}`, onclick: () => { if (--p.n < 1) x.parts.splice(i, 1); upd(); } }, icon(BUILTIN.get(p.s)), abbrOf(BUILTIN.get(p.s), T), p.n > 1 && h('em', {}, p.n))) : [h('span', { css: { color: 'var(--dim)' } }, 'Add stitches from below')]));
    if (!x.parts.length) return; const s = deriveCustom(x); info.textContent = `Uses ${s.use} ${s.use === 1 ? 'stitch' : 'stitches'}, makes ${s.out.length}.`; how.textContent = x.text ? '' : describeCustom(x, T === 'UK');
    if (mini) { const m = new Map(BUILTIN); m.set(x.id, s); const side = { s: 'sc', n: 1, c: 1 }, p = newPart({ mode: 'flat', start: { type: 'chain', n: Math.max(3, s.use + 2) }, rows: [{ seq: [{ s: 'sc', n: 0 }], c: 1, x: 1 }, { seq: [side, { s: x.id, n: 1 }, side], c: 0, x: 1 }] }); const l = layoutPart(compilePart(p, m, 600), p, { st: 16, rows: 18 }); mini.setParts([{ key: JSON.stringify(x), layout: l, pos: [0, 0, 0], rot: [0, 0, 0], w: 0.625 }], [D().colors[0].hex, D().colors[1]?.hex || '#ffffff']); mini.userMoved = false; mini.frame(true); }
  };
  const inp = (label, k, ph, max, note) => h('label', {}, label, h('input', { value: x[k], placeholder: ph, maxlength: max, oninput: e => { x[k] = e.target.value; err.hidden = true; } }), note && h('small', {}, note)), sel = (label, k, o) => h('label', {}, label, h('select', { onchange: e => { x[k] = e.target.value; upd(); } }, Object.entries(o).map(([v, n]) => h('option', { value: v, selected: x[k] === v }, n))));
  const save = () => {
    const bad = m => { err.textContent = m; err.hidden = false; }; x.name = x.name.trim(); x.abbr = x.abbr.trim();
    if (!x.name) return bad('Give your stitch a name.'); if (!/^[a-z][a-z0-9-]*$/i.test(x.abbr)) return bad('The short name needs to start with a letter and use only letters, numbers and dashes.'); if (!x.parts.length) return bad('Add at least one stitch to the recipe.');
    if ([...sm.values()].some(s => s.id !== x.id && [s.abbr, s.ukAbbr].some(a => a.toLowerCase() === x.abbr.toLowerCase()))) return bad(`"${x.abbr}" is already the short name of ${nameOf([...sm.values()].find(s => s.id !== x.id && [s.abbr, s.ukAbbr].some(a => a.toLowerCase() === x.abbr.toLowerCase())), T)}. Choose another.`); if (isNew && D().custom.length >= 40) return bad('A design can have up to 40 custom stitches.');
    commit(d => { const i = d.custom.findIndex(q => q.id === x.id); if (i < 0) d.custom.push(x); else d.custom[i] = x; }); dlg.close(); ui.tab = 'Stitches'; renderPalette(); toast(isNew ? `${x.name} is in Your stitches` : 'Stitch updated everywhere it is used');
  };
  const used = c && JSON.stringify(D().parts).includes(`"${c.id}"`);
  const dlg = dialog(isNew ? 'New stitch' : 'Edit stitch', h('div', { class: 'maker' }, h('div', { class: 'form' }, h('div', { class: 'two' }, inp('Name', 'name', 'Fan', 40), inp('Short name', 'abbr', 'fan', 12)), h('div', {}, h('b', {}, 'Recipe'), rec), h('div', { class: 'pick' }, STITCHES.filter(s => s.out.length === 1 && s.use <= 1).map(s => h('button', { class: 'chip', title: nameOf(s, T), 'aria-label': `Add ${nameOf(s, T)}`, onclick: () => { const l = x.parts.at(-1); if (l?.s === s.id) l.n = Math.min(12, l.n + 1); else if (x.parts.length < 12) x.parts.push({ s: s.id, n: 1 }); upd(); } }, icon(s), abbrOf(s, T)))),
    h('div', { class: 'two' }, sel('How they are worked', 'how', METHODS), sel('Look in 3D', 'look', LOOKS)),
    h('div', { class: 'two' }, h('label', {}, `Height, in ${T === 'UK' ? 'double' : 'single'} crochet rows`, h('input', { type: 'number', min: 0.4, max: 5, step: 0.1, value: x.h ?? '', placeholder: 'Automatic', oninput: e => { const v = parseFloat(e.target.value); if (v >= 0.4 && v <= 5) x.h = v; else delete x.h; upd(); } })), h('span')),
    h('label', {}, 'Instructions', h('textarea', { rows: 2, maxlength: 400, value: x.text, placeholder: 'Leave empty to have this written for you', oninput: e => { x.text = e.target.value; upd(); } }), how), err), h('div', {}, prev, info)),
    [btn('Save stitch', save, 'primary'), c && btn('Delete', () => { if (used) return toast('Remove it from your rows first.'); commit(d => { d.custom = d.custom.filter(q => q.id !== c.id); }); dlg.close(); }, 'danger')], { w: 820, onclose: () => mini?.dispose() });
  try { mini = new Stage(prev, { mini: true }); } catch { /* preview is optional */ } upd();
}

// ---------- pattern ----------
function docView(doc) {
  const sec = s => [h('h3', {}, s.title), h('ul', {}, s.items.map(i => h('li', {}, i)))];
  return h('article', { class: 'doc' }, h('h2', {}, doc.title), h('p', {}, [doc.by && `Designed by ${doc.by}.`, doc.about, `Level: ${doc.level}.`].filter(Boolean).join(' ')), doc.sections.filter(s => !s.after).map(sec), doc.parts.map(p => [h('h3', {}, p.name + (p.make > 1 ? ` (make ${p.make})` : '')), h('dl', {}, p.lines.map(l => h('div', {}, h('dt', {}, l.label), h('dd', {}, l.text, l.note && h('small', {}, l.note)))))]), doc.sections.filter(s => s.after).map(sec));
}
const issueCount = () => comps.reduce((a, c) => a + c.issues.length, 0);
const makeDoc = () => buildPattern(D(), analyse(D(), comps));
function patternDialog() {
  const body = h('div'), name = () => slug(D().title), n = issueCount(); const show = () => { body.replaceChildren(...[n ? h('div', { class: 'issue', css: { margin: '0 0 14px' } }, h('span', {}, `${n} ${n > 1 ? 'rows need' : 'row needs'} attention before this pattern will work out. Look for the highlighted notes in the row list.`)) : null, docView(makeDoc())].filter(Boolean)); }; show();
  const html = async () => { const code = await encode(D()); return toHtml(makeDoc(), { image: stage?.picture(1200, 750).toDataURL('image/jpeg', 0.86), code, url: shareUrl(code) }); };
  const terms = h('div', { class: 'seg', role: 'group', 'aria-label': 'Stitch terms' }, ['US', 'UK'].map(t => btn(`${t} terms`, () => { commit(d => { d.terms = t; }); show(); terms.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.textContent.startsWith(t)))); }, '', { 'aria-pressed': String(D().terms === t) })));
  dialog('Your pattern', body, [terms, btn('Copy text', async () => toast((await copy(toText(makeDoc()))) ? 'Pattern copied' : 'Copying was blocked by the browser')), btn('Print or save PDF', async () => { const f = h('iframe', { title: 'Print', css: { position: 'fixed', width: '1px', height: '1px', opacity: 0, border: 0 } }); f.srcdoc = await html(); f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }; document.body.append(f); }), btn('Web page', async () => download(`${name()}.html`, await html(), 'text/html')), btn('Text file (Markdown)', () => download(`${name()}.md`, toText(makeDoc(), true), 'text/markdown'))]);
}

// ---------- sharing ----------
const shareUrl = code => `${location.origin}${location.pathname}#d=${code}`;
async function shareCard(code) {
  const d = D(), a = analyse(d, comps), doc = makeDoc(), W = 1200, H = 630, c = h('canvas', { width: W, height: H }), x = c.getContext('2d'); await Promise.all([document.fonts.load('800 60px Gabarito'), document.fonts.load('600 26px Figtree')]);
  paintBackdrop(x, W, H, d.bg, 380, 760); if (stage) { const pic = stage.snapshot(760, H), q = pic.getContext('2d'), fade = q.createLinearGradient(690, 0, 760, 0); fade.addColorStop(0, '#0000'); fade.addColorStop(1, '#000'); q.globalCompositeOperation = 'destination-out'; q.fillStyle = fade; q.fillRect(690, 0, 70, H); x.drawImage(pic, 0, 0); } // the floor shadow fades out behind the card
  x.fillStyle = '#fff'; x.beginPath(); x.roundRect(740, 40, 420, H - 80, 28); x.fill(); x.fillStyle = '#2c1a30'; x.textBaseline = 'top';
  let y = 78; const wrap = (t, font, lh, max) => { x.font = font; let line = '', n = 0; const put = () => { x.fillText(line, 776, y); y += lh; n++; }; for (const w of t.split(' ')) { if (line && x.measureText(line + ' ' + w).width > 348) { if (n === max - 1) { line += '…'; break; } put(); line = w; } else line = line ? line + ' ' + w : w; } while (x.measureText(line).width > 348) line = line.slice(0, -2) + '…'; put(); };
  wrap(d.title, '800 50px Gabarito', 54, 3); if (d.by) { y += 4; wrap(`by ${d.by}`, '600 24px Figtree', 34, 1); } y += 16;
  x.fillStyle = '#6a586f'; for (const t of [doc.level, `${a.stitches.toLocaleString()} stitches`, `About ${Math.ceil(doc.metres)} m of ${YARNS[d.gauge.yarn].name.toLowerCase()} yarn`, `${d.gauge.hook} mm hook`]) wrap(t, '600 25px Figtree', 36, 1);
  Object.keys(a.yarn).filter(k => a.yarn[k] > 0.05).slice(0, 7).forEach((k, i) => { x.beginPath(); x.arc(796 + i * 48, y + 34, 19, 0, 7); x.fillStyle = d.colors[k].hex; x.fill(); x.lineWidth = 2; x.strokeStyle = 'rgb(44 26 48/.25)'; x.stroke(); });
  x.fillStyle = '#d3204f'; x.font = '800 34px Gabarito'; x.fillText('Hookitect', 776, H - 96);
  const png = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer());
  return new Blob([pngWithText(png, { Title: d.title, ...(d.by ? { Author: d.by } : {}), Description: d.about || 'Crochet design', Software: 'Hookitect', Hookitect: code })], { type: 'image/png' });
}
async function shareDialog() {
  const code = await encode(D()), url = shareUrl(code), blob = await shareCard(code), src = URL.createObjectURL(blob), d = D(), doc = makeDoc(), file = new File([blob], `${slug(d.title)}-hookitect.png`, { type: 'image/png' });
  const msg = `${d.title}${d.by ? ` by ${d.by}` : ''}\n${d.about ? d.about + '\n' : ''}${doc.level} crochet pattern, about ${Math.ceil(doc.metres)} m of ${YARNS[d.gauge.yarn].name.toLowerCase()} yarn.${d.tags.length ? '\n' + d.tags.map(t => '#' + t.replace(/[^\p{L}\p{N}]/gu, '')).join(' ') : ''}`, ok = async (t, m) => toast((await copy(t)) ? m : 'Copying was blocked by the browser');
  const full = { files: [file], title: d.title, text: `${msg}\n${url}` }, canFiles = navigator.canShare?.(full);
  dialog('Share this design', h('div', { class: 'sharewrap' }, h('div', {}, h('img', { src, alt: `Share card for ${d.title}` }), h('p', { css: { color: 'var(--dim)' } }, 'The design is stored inside this picture. Anyone can drop the original file onto Hookitect to open it. Apps that recompress photos may strip it, so send the link or code as well.')),
    h('div', { class: 'form' }, btn('Copy link', () => ok(url, 'Link copied'), 'primary'), h('label', {}, 'Design code', h('textarea', { readonly: true, onclick: e => e.target.select(), value: code }), h('small', {}, `${code.length.toLocaleString()} characters. The whole design is in the code, with nothing stored on a server. To open it, press Designs and paste it at the top.`)), btn('Copy code', () => ok(code, 'Code copied')), btn('Copy as a post', () => ok(`${msg}\n${url}`, 'Post copied')), url.length > 8000 && h('p', { class: 'err' }, 'This is a big design, so some chat apps may cut the link short. Send the code or picture instead.'))),
    [btn('Open someone’s code', () => { document.querySelector('dialog[open]').close(); openDialog('code'); }), btn('Download picture', () => download(file.name, blob)), navigator.share && btn('Share to an app', () => navigator.share(canFiles ? full : { title: d.title, text: msg, url }).catch(() => {}))], { onclose: () => URL.revokeObjectURL(src) });
}
const noStitches = () => !D().parts.some(p => p.rows.length) && (toast('Add some stitches first.'), true);
const load = (design, id, saved) => { if (design) store.open(design, id, saved); else store.scratch(); ui.part = 0; ui.row = 0; ui.fresh = true; ui.typing = null; ui.bad = null; ui.said = null; ui.arrange = null; refresh({ frame: true }); };
async function importText(t) {
  if (isBackup(t)) return restoreBackup(t);
  load(await decode(t)); document.querySelectorAll('dialog').forEach(d => d.close()); toast(`Opened ${D().title}`); }
const plural = n => `${n} design${n === 1 ? '' : 's'}`;
async function restoreBackup(t) {
  const { list, bad } = await readBackup(t), { added, same } = store.restore(list); document.querySelectorAll('dialog').forEach(d => d.close()); openDialog('mine');
  toast([added ? `Restored ${plural(added)}` : 'Nothing new to restore', same && `${same} already here`, bad && `${bad} couldn’t be read`].filter(Boolean).join(', '));
}
async function importFile(f) { if (f.size > 25e6) throw new Error('That file is too big to be a design.'); const u = new Uint8Array(await f.arrayBuffer()), code = u[0] === 0x89 ? codeFromPng(u) : new TextDecoder().decode(u); if (!code) throw new Error('There’s no design inside this picture. It may have been recompressed. Ask for the link or code.'); return importText(code); }

// ---------- designs and details ----------
const thumbs = new Map(); let thumbStage;
function thumb(key, make) { // drawn once, off screen
  if (thumbs.has(key)) return thumbs.get(key); try {
    if (!thumbStage) { const el = h('div', { css: { position: 'fixed', left: '-999px', width: '300px', height: '210px' } }); document.body.append(el); thumbStage = new Stage(el); thumbStage.renderer.setAnimationLoop(null); }
    const d = make(), m = stitchMap(d), { w } = unitSize(d.gauge); thumbStage.setBackdrop(d.bg); thumbStage.setParts(d.parts.map((p, i) => ({ key: key + i, layout: layoutPart(compilePart(p, m, 6000), p, d.gauge), pos: p.pos, rot: p.rot, pair: p.pair, w })), d.colors.map(c => c.hex)); const u = thumbStage.picture(300, 210).toDataURL('image/jpeg', 0.85); thumbs.set(key, u); return u;
  } catch { return null; }
}
function openDialog(show) {
  const card = (key, title, sub, bg, make, go, del) => { const art = h('div', { class: 'art' }); jobs.push(() => { const u = thumb(key, make); if (u) art.append(h('img', { src: u, alt: '' })); }); return h('div', { class: 'edit' }, h('button', { class: 'tcard', css: { '--b': bg, width: '100%' }, onclick: () => { dlg.close(); go(); } }, art, h('div', {}, title, h('small', {}, sub))), del); };
  const jobs = [], err = h('p', { class: 'err', role: 'alert', hidden: true }), fail = e => { err.textContent = e.message; err.hidden = false; }, ta = h('textarea', { rows: 2, id: 'code-in', 'aria-label': 'Design code, link or backup code', placeholder: 'Paste a design code, share link or backup code' }), fi = h('input', { type: 'file', accept: '.png,.json,.txt,image/png,application/json,text/plain', hidden: true, onchange: () => fi.files[0] && importFile(fi.files[0]).catch(fail) });
  const mine = store.list(), pick = () => { fi.value = ''; fi.click(); }, n = store.backup().length, day = new Date().toLocaleDateString('en-CA');
  const dlg = dialog('Designs', [h('h3', {}, 'Open a code'), h('div', { class: 'openbox' }, ta, h('div', { class: 'line wrap' }, btn('Open', () => (ta.value.trim() ? importText(ta.value).catch(fail) : (fail(Error('Paste a code or link in the box first.')), ta.focus())), 'primary'), btn('Open a file', pick), fi)), err,
    mine.length > 0 && [h('h3', { id: 'mine' }, 'Your designs'), h('div', { class: 'cards' }, (show === 'mine' ? mine : mine.slice(0, 4)).map(m => card(m.id + m.time, m.title, new Date(m.time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }), m.bg, () => unpack(m.pack), () => { store.openSaved(m.id); load(store.d, m.id, true); }, ibtn('x', `Delete ${m.title}`, e => { const b = e.currentTarget; if (b.dataset.sure) { store.remove(m.id); b.closest('.edit').remove(); } else { b.dataset.sure = 1; b.replaceChildren('Delete?'); b.style.cssText = 'width:auto;padding:0 8px;color:#fff;background:#d3204f'; } }, 'mini', { css: { background: 'var(--card)' } })))), show !== 'mine' && mine.length > 4 && btn(`Show all ${mine.length}`, () => { dlg.close(); openDialog('mine'); }, '', { css: { 'margin-top': '10px' } })],
    h('h3', {}, 'Start something new'), h('div', { class: 'cards' }, h('button', { class: 'tcard', id: 'scratch', onclick: () => { dlg.close(); load(); } }, h('div', { class: 'art' }, svg(I.plus)), h('div', {}, 'Start from scratch', h('small', {}, 'An empty workspace'))), TEMPLATES.map(t => card('t' + t.id, t.name, t.kind, t.bg, t.make, () => load(t.make())))),
    h('h3', {}, 'Back up and restore'), h('p', { class: 'sub' }, `Your designs are kept only in this browser. A backup holds all of them (${plural(n)} right now), including custom stitches. Restoring adds them back and never replaces anything. To restore from a backup code, paste it at the top of this window.`),
    h('div', { class: 'line wrap' }, btn('Save backup file', () => { download(`hookitect-backup-${day}.json`, backupFile(store.backup()), 'application/json'); toast(`Backup of ${plural(n)} saved`); }, '', { disabled: !n }), btn('Copy backup code', async () => { const c = await backupCode(store.backup()); toast((await copy(c)) ? `Backup code copied, ${c.length.toLocaleString()} characters` : 'Copying was blocked by the browser. Save the file instead.'); }, '', { disabled: !n }), btn('Restore from file', pick))]);
  if (show === 'mine') dlg.querySelector('#mine')?.scrollIntoView(); if (show === 'code') ta.focus();
  const run = () => { if (!dlg.open) return; jobs.shift()?.(); if (jobs.length) setTimeout(run, 10); }; setTimeout(run, 30);
}
function detailsDialog() {
  const d = structuredClone(D()), f = (label, k, tag = 'input', extra = {}) => h('label', {}, label, h(tag, { value: d[k], oninput: e => { d[k] = e.target.value; }, ...extra }));
  const a = analyse(D(), comps), doc = makeDoc(); let bg = d.bg;
  const dlg = dialog('Details', h('div', { class: 'form' }, f('Title', 'title', 'input', { maxlength: 80 }), f('Designer', 'by', 'input', { maxlength: 60, placeholder: 'Your name, if you want it on the pattern' }), f('Description', 'about', 'textarea', { rows: 3, maxlength: 600 }), h('label', {}, 'Tags', h('input', { value: d.tags.join(', '), oninput: e => { d.tags = e.target.value.split(',').map(t => t.trim()).filter(Boolean); } }), h('small', {}, 'Up to 8, separated by commas')),
    h('label', {}, 'Backdrop', h('input', { type: 'color', value: bg, oninput: e => { bg = e.target.value; } })), h('div', {}, h('b', {}, 'At a glance'), h('p', { css: { margin: '4px 0' } }, `${doc.level}. ${a.stitches.toLocaleString()} stitches, about ${Math.ceil(doc.metres)} m of yarn. ${D().parts.map((p, i) => `${p.name}: ${doc.sizes[i]}`).join('. ')}.`))),
    [btn('Save details', () => { dlg.close(); commit(x => { x.title = d.title; x.by = d.by; x.about = d.about; x.tags = d.tags; x.bg = bg; }); }, 'primary')], { w: 560 });
}

// ---------- start ----------
$('#undo').append(svg(I.undo)); $('#redo').append(svg(I.redo));
$('#undo').onclick = () => store.step('undo', 'redo') && (hush(), refresh()); $('#redo').onclick = () => store.step('redo', 'undo') && (hush(), refresh());
$('#title').onchange = e => commit(d => { d.title = e.target.value; });
$('#m-guided').onclick = () => { store.setPref('mode', 'guided'); draw(); }; $('#m-studio').onclick = () => { store.setPref('mode', 'studio'); draw(); };
$('#b-open').onclick = () => openDialog(); $('#b-details').onclick = detailsDialog; $('#b-pattern').onclick = () => noStitches() || patternDialog(); $('#b-share').onclick = () => noStitches() || shareDialog().catch(e => { console.error(e); toast('Could not build the share card'); });
$('#play').onclick = play; $('#scrub').oninput = e => { playing = false; setStep(+e.target.value); };
addEventListener('keydown', e => {
  if (e.target.matches('input,textarea,select') || document.querySelector('dialog[open]')) return; const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z') { e.preventDefault(); $(e.shiftKey ? '#redo' : '#undo').click(); } else if (mod && k === 'y') { e.preventDefault(); $('#redo').click(); }
  else if (k === 'delete' && !document.querySelector('.pop') && ui.row >= 0) delRow(ui.row);
  else if (!mod && (k === 'arrowdown' || k === 'arrowup') && e.target.closest('#rows')) { e.preventDefault(); const n = ui.row + (k === 'arrowdown' ? 1 : -1); if (P().rows[n]) { select(ui.part, n, true); document.querySelector(`[data-row="${n}"] .grip`)?.focus(); } }
});
// Paste a code or a copied share picture anywhere
addEventListener('paste', e => { if (e.target.matches?.('input,textarea')) return; const t = e.clipboardData?.getData('text') || '', f = e.clipboardData?.files[0]; if (/HOOKB?1\./.test(t)) { e.preventDefault(); importText(t).catch(x => toast(x.message)); } else if (f?.type === 'image/png') importFile(f).catch(x => toast(x.message)); });
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) importFile(f).catch(x => toast(x.message)); });
// Until someone picks a row, new ones go at the end
$('#rows').addEventListener('pointerdown', () => { ui.fresh = false; }, true);
initDnd({ onMove: dragMove, onDrop: drop, onEnd: clearMarks });

try {
  stage = new Stage($('#canvas'), { onMove: (i, pos, rot) => commit(d => { d.parts[i].pos = pos; d.parts[i].rot = rot; }) });
  let dn; const cv = stage.renderer.domElement; cv.addEventListener('pointerdown', e => { dn = [e.clientX, e.clientY]; });
  cv.addEventListener('click', e => { if (!dn || Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) > 5 || stage.gizmo.axis) return; const t = stage.hit(e.clientX, e.clientY); if (t) { const r = comps[t.part].rows[t.row]; if (r) select(t.part, r.src ?? r.item, true); } });
} catch (e) { console.error(e); ui.view = 'chart'; $('#chart').hidden = false; toast('3D needs WebGL, which is off in this browser. Showing the chart instead.'); }

async function fromHash() { const m = /[#&]d=(.+)/.exec(location.hash); if (!m) return false; try { load(await decode(decodeURIComponent(m[1]))); return true; } catch (e) { toast(e.message.includes('Hookitect') ? e.message : 'This link is incomplete. Ask for it again.'); return false; } }
addEventListener('hashchange', fromHash);
if (!(await fromHash())) { store.boot(); refresh({ frame: true }); }
new ResizeObserver(backdrop).observe($('#canvas')); addEventListener('resize', backdrop);
initPwa();
export { stage, store, shareCard };
