import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { STITCHES, stitchMap, deriveCustom, cleanPlace } from '../js/stitches.js';
import { parseSeq, statedCount, formatSeq, lookupFor } from '../js/notation.js';
import { compilePart, layoutPart, unitSize, shapeRow, squareRow, resolveSeq, mainStitch, tally, borderOf } from '../js/engine.js';
import { backupFile, backupCode, readBackup, isBackup, sanitize, encode, decode, pack, unpack, newPart, pngWithText, codeFromPng } from '../js/codec.js';
import { readRow, readPattern, toDesign, looksWritten } from '../js/reader.js'; import { pdfText } from '../js/pdf.js';
import { pageUrl, pageText, isBlocked, readPage } from '../js/web.js';
import { isBlank, TEMPLATES, SHAPES, ballRows, sizedShape, measure } from '../js/templates.js';
import { buildPattern, toText, toHtml, analyse } from '../js/pattern.js';
import { chartSvg } from '../js/chart.js';
import { colorName, autoNamed } from '../js/colors.js';

const sm = stitchMap({ custom: [] }), G = { st: 16, rows: 18 };
const P = t => parseSeq(t, lookupFor(sm, 'US'));
const counts = p => compilePart(p, sm).rows.map(r => r.count);

test('ball counts go up by six and back down', () => {
  assert.deepEqual(counts(newPart({ rows: ballRows(4, 2) })), [6, 6, 12, 18, 24, 24, 24, 18, 12, 6]);
});
test('every template and shape is error-free and lays out finitely', () => {
  const parts = [...TEMPLATES.flatMap(t => t.make().parts), ...SHAPES.map(s => s.make())];
  for (const p of parts) {
    const c = compilePart(p, sm); assert.deepEqual(c.issues, [], p.name);
    const L = layoutPart(c, p, G);
    for (const l of L.legs) for (const v of [...l.a, ...l.b, ...l.n, l.w]) assert.ok(Number.isFinite(v), p.name);
    for (const s of L.strips) for (const v of [...s.a, ...s.b].flat()) assert.ok(Number.isFinite(v), p.name);
  }
});
test('solid square gains sixteen stitches a round', () => {
  const p = TEMPLATES.find(t => t.id === 'square').make().parts[0];
  assert.deepEqual(counts(p).slice(1), [20, 36, 52, 68, 84, 100]);
});
test('shapeRow hits its target for any count', () => {
  for (let n = 1; n <= 90; n++) for (const d of [-9, -6, -4, -1, 1, 4, 6, 9]) for (const s of ['sc', 'hdc', 'dc']) {
    const seq = shapeRow(n, d, s), c = compilePart(newPart({ start: { type: 'tube', n }, rows: [{ seq, c: 0, x: 1 }] }), sm);
    if ((d > 0 && d < n) || (d < 0 && -d * 2 < n)) { assert.equal(c.rows[1].count, n + d, `${n} ${d}`); assert.equal(c.issues.length, 0); }
  }
});
test('notation round-trips and accepts common spellings', () => {
  for (const t of ['2 sc, [5 sc, inc] x6, sc *', '[sc, bob@B, 2 dc] *', 'sc@C *']) assert.deepEqual(P(formatSeq(P(t), s => s)), P(t));
  assert.deepEqual(P('sc 5'), P('5 sc')); assert.deepEqual(P('(sc 5, inc) * 6'), P('[5 sc, inc] x6')); assert.deepEqual(P('sc around'), P('sc *'));
  for (const bad of ['[sc', 'sc]', 'zzz', '[sc *] x2', '[[[[sc] x2] x2] x2] x3', '[[sc] *] x2', 'sc{wiggle}', '0 sc', '&']) assert.throws(() => P(bad), bad);
});
test('fill leaves a remainder that is reported', () => {
  const c = compilePart(newPart({ start: { type: 'tube', n: 20 }, rows: [{ seq: P('[2 sc, inc] *'), c: 0, x: 1 }] }), sm);
  assert.equal(c.issues[0].kind, 'left'); assert.equal(c.issues[0].n, 2);
  const o = compilePart(newPart({ start: { type: 'tube', n: 5 }, rows: [{ seq: P('9 sc'), c: 0, x: 1 }] }), sm);
  assert.equal(o.issues[0].kind, 'over'); assert.equal(o.issues[0].n, 4);
  assert.equal(resolveSeq(P('ch *'), 10, sm).tokens[0].n, 1);
});
test('row repeats expand and compress in the text', () => {
  const d = TEMPLATES.find(t => t.id === 'ripple').make(), c = compilePart(d.parts[0], sm);
  assert.equal(c.rows.length - 1, 24); assert.ok(c.rows.every(r => r.count === 64));
  assert.match(toText(buildPattern(d)), /Rows 9–24: Change to Coral\. Repeat Rows 1–8, two more times/);
});
test('custom stitches derive their counts', () => {
  const parts = [{ s: 'dc', n: 3 }];
  assert.deepEqual([deriveCustom({ parts, how: 'same' }).use, deriveCustom({ parts, how: 'same' }).out.length], [1, 3]);
  assert.deepEqual([deriveCustom({ parts, how: 'tog' }).use, deriveCustom({ parts, how: 'tog' }).out.length], [3, 1]);
  assert.deepEqual([deriveCustom({ parts, how: 'row' }).use, deriveCustom({ parts, how: 'row' }).out.length], [3, 3]);
});
test('share codes reproduce every template exactly, with customs', async () => {
  for (const t of TEMPLATES) {
    const d = t.make(); const code = await encode(d);
    assert.deepEqual(await decode(code), d); assert.deepEqual(await decode(`look! https://x.github.io/h/#d=${code} thanks`), d);
    assert.ok(code.length < 1600, `${t.id} ${code.length}`);
  }
  const d = TEMPLATES[0].make();
  d.custom = [{ id: '~a1', name: 'Fan “é”', abbr: 'fan', parts: [{ s: 'dc', n: 3 }], how: 'same', look: 'auto', text: '', h: 2.5 }];
  d.parts[0].rows.push({ seq: [{ s: '~a1', n: 0, c: 1 }], c: 0, x: 1, note: '' }); d.terms = 'UK';
  const s = sanitize(d); assert.deepEqual(await decode(await encode(s)), s); assert.deepEqual(unpack(pack(s)), s);
});
test('hostile or broken codes are refused or cleaned', async () => {
  await assert.rejects(decode('hello')); await assert.rejects(decode('HOOK1.abcd'));
  const code = await encode(TEMPLATES[0].make()); await assert.rejects(decode(code.slice(0, -30)));
  const d = sanitize({ title: '<img src=x onerror=alert(1)>', colors: [{ name: 'x', hex: 'red;}' }], custom: [{ id: '~a', abbr: 'sc', name: 'x', parts: [{ s: 'sc', n: 1 }] }], parts: [{ start: { n: 1e9 }, rows: [{ seq: [{ s: '__proto__', n: 5 }, { s: 'sc', n: 1e12 }], x: 1e9, c: -4 }] }] });
  assert.equal(d.custom[0].abbr, 'sc-2'); assert.equal(d.parts[0].rows[0].seq[0].n, 999); assert.equal(d.parts[0].rows[0].x, 200); assert.match(d.colors[0].hex, /^#/);
  assert.ok(!toHtml(buildPattern(d)).includes('<img src=x')); assert.ok(compilePart(d.parts[0], sm).total <= 24000);
  for (const x of [null, 5, 'a', [], { parts: 'x' }, { parts: [null, { rows: [null, { loop: 'x' }] }] }]) analyse(sanitize(x));
});
test('PNG metadata carries the code', () => {
  const sig = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], ihdr = [0, 0, 0, 13, ...Buffer.from('IHDR'), ...Array(17).fill(0)], end = [0, 0, 0, 0, ...Buffer.from('IEND'), 0xae, 0x42, 0x60, 0x82];
  const out = pngWithText(Uint8Array.from([...sig, ...ihdr, ...end]), { Title: 'Tëst', Hookitect: 'HOOK1.abc' });
  assert.equal(codeFromPng(out), 'HOOK1.abc');
});
test('treble and double treble are basics with the right height, turning chain and names', () => {
  for (const [id, ch, uk] of [['tr', 4, 'dtr'], ['dtr', 5, 'ttr']]) {
    assert.equal(STITCHES.find(s => s.id === id).level, 1); assert.equal(mainStitch({ seq: P(`${id} *`) }), id);
    const d = sanitize({ parts: [newPart({ mode: 'flat', start: { type: 'chain', n: 10 }, rows: [{ seq: P(`${id} *`), c: 0, x: 2, note: '' }] })] });
    assert.match(toText(buildPattern(d)), new RegExp(`Row 2: Ch ${ch}, turn\\. ${id} in each st across\\. \\(10\\)`, 'i'));
    d.terms = 'UK'; assert.match(toText(buildPattern(d)), new RegExp(`${uk} in each st across`, 'i'));
  }
});
test('offline list holds every file the app needs, and the manifest points at real files', () => {
  const root = new URL('../', import.meta.url), sw = readFileSync(new URL('sw.js', root), 'utf8');
  const list = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  for (const f of list) assert.ok(existsSync(new URL(f, root)), f + ' is listed but missing');
  const walk = d => readdirSync(new URL(d, root), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(d + e.name + '/') : [d + e.name]));
  for (const f of ['js/', 'css/', 'vendor/', 'fonts/'].flatMap(walk)) if (!f.endsWith('.txt')) assert.ok(list.includes(f), f + ' is missing from sw.js');
  const man = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
  for (const i of [...man.icons, ...man.screenshots]) {
    const file = new URL(i.src, root); assert.ok(existsSync(file), i.src);
    if (i.src.endsWith('.png')) { const b = readFileSync(file); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes, i.src); }
  }
});
test('backups restore every design by file and code, without replacing anything', async () => {
  const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const { store } = await import('../js/store.js'), titles = () => store.list().map(x => x.title).sort();
  for (const t of TEMPLATES.slice(0, 3)) { store.open(t.make()); store.save(); }
  const before = titles(), list = store.backup(), id = store.id; assert.equal(list.length, 3);
  for (const text of [backupFile(list), await backupCode(list), 'my backup\n' + (await backupCode(list)).replace(/(.{76})/g, '$1\n')]) {
    assert.ok(isBackup(text)); mem.clear(); store.open(TEMPLATES[7].make());
    const r = await readBackup(text); assert.equal(r.bad, 0); assert.deepEqual(store.restore(r.list), { added: 3, same: 0 }); assert.deepEqual(titles(), before);
    assert.deepEqual(store.restore(r.list), { added: 0, same: 3 });
  }
  store.openSaved(id); store.commit(d => { d.title = 'Changed since'; });
  assert.deepEqual(store.restore(list), { added: 1, same: 2 }); assert.ok(titles().includes('Changed since') && titles().includes(before.find(t => t === 'Weekend beanie')));
  const odd = await readBackup(JSON.stringify({ app: 'Hookitect', designs: [null, { id: '__proto__', p: list[0].p, t: 1e99 }, { p: 'x' }] })); assert.equal(odd.bad, 2); assert.equal(odd.list[0].id, null);
  const code = await backupCode(list); await assert.rejects(readBackup(code.slice(0, -40))); await assert.rejects(readBackup('{"app":"Hookitect"}'));
  assert.ok(!isBackup(await encode(TEMPLATES[0].make())));
});
test('starting from scratch is empty, and never loses the design that was open', async () => {
  const mem = new Map(); globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const { store } = await import('../js/store.js'); store.saved = true; // forget what earlier tests left open
  const shared = TEMPLATES[1].make(); shared.title = 'From a friend'; store.open(shared); assert.equal(store.list().length, 0);
  store.scratch(); assert.ok(isBlank(store.d)); assert.deepEqual(store.list().map(x => x.title), ['From a friend']); assert.equal(store.backup().length, 1);
  store.boot(); assert.ok(isBlank(store.d)); // still empty after a reload
  store.open(TEMPLATES[0].make()); store.scratch(); assert.equal(store.list().length, 1); // untouched templates aren't kept
  const c = compilePart(store.d.parts[0], stitchMap(store.d)); assert.equal(c.total, 0); assert.equal(c.issues.length, 0);
});
test('UK terms rename stitches consistently', () => {
  const d = TEMPLATES[0].make(); d.terms = 'UK'; const t = toText(buildPattern(d));
  assert.match(t, /6 dc into the ring/); assert.doesNotMatch(t, /\bsc\b|single crochet/);
  const names = STITCHES.map(s => s.ukAbbr); assert.equal(new Set(names).size, names.length);
});
test('rows can be typed the way published patterns write them', () => {
  const look = lookupFor(sm, 'US'), t = s => formatSeq(parseSeq(s, look), id => sm.get(id).abbr);
  for (const [a, b] of [
    ['sc2tog', 'dec'], ['[sc 3, inc] 4 times', '[3 sc, inc] x4'], ['sc in each st across', 'sc *'], ['2 sc in each st around (12)', 'inc *'], ['1 sc in each st around', 'sc *'],
    ['Rnd 3: *Sc in next st, 2 sc in next st; rep from * around. (18)', '[sc, inc] *'], ['(sc in next 4 sts, 2 sc in next st) 6 times (36)', '[4 sc, inc] x6'], ['sc in next 5 sts, sc2tog, sc in each st across', '5 sc, dec, sc *'],
    ['Row 2: Ch 1, turn. Sc in each st across. (25 sts)', 'sc *'], ['Make 6 sc into the magic loop.', '6 sc'], ['(3 sc, dec) x 6. (24 sts)', '[3 sc, dec] x6'], ['Dec around x 6.', 'dec x6'], ['(sc, sc inc, sc) repeat around', '[sc, inc, sc] *'],
    ['1 sc, 1 increase, [2 sc, 1 increase] x5, 1 sc', 'sc, inc, [2 sc, inc] x5, sc'], ['[2 dc in next st, dc in next 4 sts] around', '[dcinc, 4 dc] *'], ['3 dc in same st, dc in next 2 sts', 'dcinc3, 2 dc'], ['2 inc, 4 sc', '2 inc, 4 sc'], ['30 sc', '30 sc'], ['sl st 3', '3 slst'], ['sl st in next 3 sts', '3 slst'], ['sl st around', 'slst *'], ['*sc 2, sc2tog* repeat 6 times', '[2 sc, dec] x6'], ['*sc, inc* x 6', '[sc, inc] x6'], ['*sc, inc* around', '[sc, inc] *'], ['BLO sc around', 'blsc *'], ['sc in BLO around', 'blsc *'], ['sc blo around', 'blsc *'], ['[3 dc, (2 dc, ch 2, 2 dc) in ch-2 sp] x4', '[3 dc, corner] x4'], ['[sc, inc] 3x', '[sc, inc] x3'], ['(sc 1, inc)3', '[sc, inc] x3'], ['sc12', '12 sc'], ['sc around, join with sl st', 'sc *'], ['inc3, 2 sc', 'inc3, 2 sc'], ['[dcdec, slst] x3', '[dc2tog, slst] x3'], ['sc 3@B', '3 sc@B'],
  ]) assert.equal(t(a).replace(/^6 dec$/, 'dec x6'), b, a);
  for (const bad of ['foo', '[sc, inc', 'sc foo']) assert.throws(() => t(bad));
});
test('squares grow correctly from any starting round', () => {
  for (const [first, s, up] of [['[3 dc, 2 ch] x4', 'dc', 16], ['12 sc', 'sc', 8]]) {
    const rows = [{ seq: parseSeq(first, lookupFor(sm, 'US')), c: 0, x: 1 }], part = () => newPart({ form: 'square', join: 'join', start: { type: 'ring', n: 12 }, rows });
    for (let i = 0; i < 6; i++) { const n = counts(part()).at(-1); rows.push({ seq: squareRow(rows.at(-1), n, s), c: 0, x: 1 }); const c = compilePart(part(), sm); assert.equal(c.rows.at(-1).count, n + up); assert.equal(c.issues.length, 0); }
  }
});
test('patterns only ask for stuffing, stitches and colors that make sense', () => {
  const text = id => toText(buildPattern(TEMPLATES.find(t => t.id === id).make()));
  assert.ok(!/stuff/i.test(text('beanie'))); assert.match(text('toadstool'), /Toy stuffing/); assert.match(text('ripple'), /begin it like Row 2/); assert.match(text('coaster'), /Round 5: [^\n]*\[slst, sk/); assert.ok(!/Round 5: [^\n]*Ch \d, \[slst/.test(text('coaster')));
  assert.match(colorName('#1f4fd0') + colorName('#0000ff'), /blue.*blue/i); assert.equal(colorName('#ec4b3c', ['Tomato']), 'Tomato 2'); assert.ok(autoNamed('Tomato') && !autoNamed('Grandma’s wool'));
});
test('a swatch gives its own size back in every stitch', () => {
  for (const [s, tall] of [['sc', 1], ['hdc', 1.5], ['dc', 2]]) {
    const p = newPart({ mode: 'flat', start: { type: 'chain', n: 13 }, rows: [{ seq: P(s + ' *'), c: 0, x: 7, note: '' }] }), z = layoutPart(compilePart(p, sm), p, { st: 13, rows: 7 * tall }).size;
    assert.ok(Math.abs(z.w - 10) < 0.3 && Math.abs(z.h - 10) < 0.6, s + JSON.stringify(z));
  }
  const d = sanitize({ gauge: { yarn: 4, st: 13, rows: 14, hook: 5, in: 'dc' }, parts: [newPart({ rows: [{ seq: P('6 sc'), c: 0, x: 1 }] })] });
  assert.match(toText(buildPattern(d)), /13 stitches and 7 rows of double crochet/); assert.deepEqual(unpack(pack(d)), d);
});
test('patterns count the way makers do, and explain every stitch', () => {
  const sq = toText(buildPattern(TEMPLATES.find(t => t.id === 'square').make()));
  assert.match(sq, /12 sts and 4 ch-2 spaces/); assert.match(sq, /28 sts and 4 ch-2 spaces/); for (const w of [/Double crochet \(dc\): /, /Slip stitch \(slst\): /, /Chain \(ch\): /, /To change color/]) assert.match(sq, w); assert.doesNotMatch(sq, /Chain 1\./);
  const ring = toText(buildPattern(sanitize({ parts: [newPart({ rows: [{ seq: P('inc *'), c: 0, x: 1 }] })] }))); assert.match(ring, /Round 1: 12 sc into the ring\. \(12\)/); assert.match(ring, /Single crochet \(sc\): /);
  assert.equal(statedCount('[sc, inc] x 6 (30)'), 30); assert.equal(statedCount('(3 sc, dec) x 6. (24 sts)'), 24); assert.equal(statedCount('[sc, inc] x6'), null);
});
test('charts join decreases at the top and increases at the base', () => {
  const at = q => compilePart(newPart({ rows: [{ seq: P('12 sc'), c: 0, x: 1 }, { seq: P(q), c: 0, x: 1 }] }), sm).rows[2].legs;
  const d = at('dec *'), i = at('inc *'); assert.equal(d[0].cb, d[1].cb); assert.notEqual(d[1].cb, d[2].cb); assert.equal(i[0].ca, i[1].ca); assert.notEqual(i[1].ca, i[2].ca);
});
test('a row left with no stitches still draws', () => {
  const p = newPart({ mode: 'flat', start: { type: 'chain', n: 12 }, rows: ['sc *', 'sk *'].map(q => ({ seq: P(q), c: 0, x: 1 })) }), l = layoutPart(compilePart(p, sm), p, G);
  assert.ok(l.strips.every(s => [...s.a, ...s.b].flat().every(Number.isFinite)));
});
test('a custom stitch is never lost to a name we use', () => {
  const mk = (id, abbr) => ({ id, name: 'Mine', abbr, parts: [{ s: 'dc', n: 3 }], how: 'same', look: 'auto', text: '' });
  const d = sanitize({ custom: [mk('~sc123', 'invdec'), mk('~dc999', 'fan'), mk('~abcde', 'fan')], parts: [newPart({ rows: [{ seq: [{ s: '~sc123', n: 4 }, { s: '~dc999', n: 2 }, { s: '~abcde', n: 1 }], c: 0, x: 1 }] })] });
  assert.equal(new Set(d.custom.map(c => c.abbr)).size, 3); assert.equal(d.parts[0].rows[0].seq.length, 3); assert.deepEqual(unpack(pack(d)), d);
});
test('borders go round a flat piece and lie flat', () => {
  const p = newPart({ mode: 'flat', start: { type: 'chain', n: 20 }, rows: [{ seq: P('sc *'), c: 0, x: 18, note: '' }], border: { n: 2, c: 1 } }), d = sanitize({ gauge: { yarn: 4, st: 16, rows: 18, hook: 5 }, parts: [p] }), c = compilePart(d.parts[0], sm), b = borderOf(c, d.parts[0], d.gauge), l = layoutPart(c, d.parts[0], d.gauge);
  assert.deepEqual(b.rounds, [80, 88]); assert.equal(l.legs.length - c.total, 168); assert.ok(l.legs.every(x => [...x.a, ...x.b, x.w].every(Number.isFinite)));
  assert.ok(Math.abs(l.size.w - (12.5 + 4 * 10 / 18)) < 0.05); assert.deepEqual(unpack(pack(d)), d); assert.match(toText(buildPattern(d)), /Border 1: Change to Cream\. Ch 1, turn\. [^\n]*\(80\)/); assert.match(chartSvg(c, d.parts[0], d.colors, { gauge: d.gauge }), /<svg/);
});
test('assembly says what each part is fixed to', () => {
  const t = toText(buildPattern(TEMPLATES.find(x => x.id === 'bear').make())); assert.match(t, /both ear pieces to the head/); assert.match(t, /both arm pieces to the body/); assert.match(t, /nose to the (muzzle|head)/); assert.match(t, /both eye pieces to the head/);
});
test('even rows follow the main stitch', () => { assert.equal(mainStitch({ seq: P('10 sc, hdc, dc') }), 'sc'); assert.equal(mainStitch({ seq: P('[dc, dcinc] *') }), 'dc'); });

const flat = (n, rows, over = {}) => sanitize({ gauge: { yarn: 4, st: 16, rows: 18, hook: 5 }, parts: [newPart({ mode: 'flat', start: { type: 'chain', n }, rows: rows.map(([s, x = 1]) => ({ seq: P(s), c: 0, x, note: '' })), ...over })] });
test('patterns explain only the stitches they use, and every one of those', () => {
  const t = toText(buildPattern(flat(20, [['sc *', 8]], { border: { n: 1, c: 0 } }))); assert.doesNotMatch(t, /square corner|double crochet/i); assert.match(t, /in each row end|skipping about every/);
  assert.match(toText(buildPattern(TEMPLATES.find(x => x.id === 'toadstool' || /toad/i.test(x.name)).make())), /Double crochet \(dc\): /);
});
test('a border on slanted sides follows their length', () => {
  const d = flat(6, [['inc, sc *, inc', 12]], { border: { n: 1, c: 0 } }), b = borderOf(compilePart(d.parts[0], sm), d.parts[0], d.gauge); assert.ok(b.side >= 15 && b.side <= 18, String(b.side));
  const l = layoutPart(compilePart(d.parts[0], sm), d.parts[0], d.gauge); assert.ok(l.legs.every(x => [...x.a, ...x.b, x.w].every(Number.isFinite)));
});
test('evenly spaced shaping stays flat, and ripples still ripple', () => {
  const tops = d => { const l = layoutPart(compilePart(d.parts[0], sm), d.parts[0], d.gauge), last = Math.max(...l.legs.map(x => x.row)), y = l.legs.filter(x => x.row === last).map(x => x.b[1]); return Math.max(...y) - Math.min(...y); };
  assert.ok(tops(flat(20, [['sc *', 5], ['[9 sc, inc] *'], ['[10 sc, inc] *'], ['[11 sc, inc] *']])) < 0.3); assert.ok(tops(TEMPLATES.find(x => x.id === 'ripple').make()) > 0.8);
});
test('stuffing comes before the last rounds, and small open tubes stay open', () => {
  const t = toText(buildPattern(SHAPES.find(x => x.id === 'ball') && sanitize({ parts: [SHAPES.find(x => x.id === 'ball').make()] }))), at = t.indexOf('Stuffing:'); assert.ok(at > 0 && at < t.lastIndexOf('Round '));
  assert.doesNotMatch(toText(buildPattern(sanitize({ parts: [newPart({ stuff: 0.5, rows: [{ seq: P('sc *'), c: 0, x: 6 }] })] }))), /pull tight/);
});
test('parts can be told what they go on', () => {
  const d = sanitize({ parts: [0, 1, 2].map(i => newPart({ name: 'ABC'[i], rows: [{ seq: P('sc *'), c: 0, x: 3 }], pos: [i * 5, 0, 0], ...(i === 2 ? { to: 0, attach: 'crochet' } : {}) })) });
  assert.deepEqual(unpack(pack(d)), d); const t = toText(buildPattern(d)); assert.match(t, /edge of the c against the a/); assert.equal((t.match(/long tail for sewing/g) || []).length, 1);
});
test('codes survive line wrapping, and more published shorthand is read', async () => {
  const d = sanitize(TEMPLATES[1].make()), c = await encode(d), broken = c.replace(/(.{60})/g, '$1 '); assert.deepEqual(await decode('Look: ' + broken + '\n\nbye!'), d);
  const f = x => formatSeq(parseSeq(x, lookupFor(sm, 'US')), id => sm.get(id).abbr); assert.equal(f('inc, sc across to last st, inc'), 'inc, sc *, inc'); assert.equal(f('2 sc, inc; repeat around'), '[2 sc, inc] *'); assert.equal(f('[2 sc, inc]; rep around'), '[2 sc, inc] *');
  assert.throws(() => parseSeq('5 sc', lookupFor(sm, 'UK')), /US name/);
});
test('big blankets are written out in full', () => {
  const d = flat(168, [['sc *', 200]]), c = [compilePart(d.parts[0], sm, 4e5)]; assert.ok(compilePart(d.parts[0], sm).truncated); assert.match(toText(buildPattern(d, analyse(d, c))), /Rows 2–200/);
});
test('charts number their rounds evenly', () => {
  const d = TEMPLATES.find(x => x.id === 'toadstool').make(), n = [...chartSvg(compilePart(d.parts[0], sm), d.parts[0], d.colors).matchAll(/<text[^>]*>(\d+)</g)].map(m => +m[1]);
  assert.ok(n.includes(1) && n.includes(17)); const steps = n.slice(1).map((x, i) => x - n[i]).slice(1, -1); assert.ok(new Set(steps).size <= 1, n.join());
});
test('border rounds start at the last corner, close, and put 3 stitches in each corner', () => {
  for (const x of [8, 9]) { // the last row ends on the left or the right
    const d = flat(12, [['sc *', x]], { border: { n: 2, c: 0 } }), c = compilePart(d.parts[0], sm), l = layoutPart(c, d.parts[0], d.gauge), B = l.legs.filter(q => q.row > x), b = borderOf(c, d.parts[0], d.gauge);
    assert.equal(B.length, b.rounds[0] + b.rounds[1]); const top = Math.max(...B.map(q => q.b[1])), side = x % 2 ? -1 : 1, one = B.filter(q => q.row === x + 1);
    assert.ok(Math.sign(one[1].b[0]) === side && one[1].b[1] > 0.9 * Math.max(...one.map(q => q.b[1])), 'second stitch is the corner'); assert.ok(one[4].b[1] > one.at(-1).b[1], 'goes along the top first'); assert.ok(top > 0);
    const svg = chartSvg(c, d.parts[0], d.colors, { gauge: d.gauge }); assert.ok(svg.includes('>B1<') && svg.includes('>B2<') && !svg.includes('NaN'));
  }
});
test('ribbing draws in, plain stitches do not', () => {
  const across = s => { const d = flat(40, [['dc *'], [s, 6]]); return layoutPart(compilePart(d.parts[0], sm), d.parts[0], d.gauge); };
  const top = l => { const m = Math.max(...l.legs.map(x => x.row)), v = l.legs.filter(x => x.row === m).map(x => x.b[0]); return Math.max(...v) - Math.min(...v); };
  assert.ok(Math.abs(top(across('[fpdc, bpdc] *')) / top(across('dc *')) - 0.82) < 0.02); assert.ok(Math.abs(top(across('fpdc *')) / top(across('dc *')) - 1) < 0.01);
  const hat = TEMPLATES.find(t => t.id === 'beanie').make(), l = layoutPart(compilePart(hat.parts[0], sm), hat.parts[0], hat.gauge), wide = i => Math.max(...l.legs.filter(x => x.row === i && x.base === (i > 13 ? 'bp' : 'dc')).map(x => Math.hypot(x.b[0], x.b[2]))), last = Math.max(...l.legs.map(x => x.row));
  assert.ok(wide(last) < wide(12) * 0.93); assert.equal(l.shape.length, 0);
});
test('shapes come out close to the size asked for', () => {
  for (const g of [G, { st: 32, rows: 36 }]) for (const [id, want, slack] of [['ball', [12], 0.6], ['tube', [5, 30], 0.6], ['cone', [10, 14], 0.8], ['disc', [15], 0.6], ['square', [20], 1.3], ['panel', [18, 60], 0.4]]) {
    const p = sizedShape(id, want, g); assert.equal(compilePart(p, sm).issues.length, 0, id); measure(p, g).size.slice(0, want.length).forEach((v, k) => assert.ok(Math.abs(v - want[k]) <= slack, `${id} ${want} came out ${v}`));
  }
});

// ---------- importing written patterns (all of these texts were written for these tests) ----------
const seqOf = (r, x) => formatSeq(x.seq, id => sm.get(id)?.abbr || r.custom.find(c => c.id === id)?.abbr || id);
const rowsOf = (r, i = 0) => r.parts[i].rows.map(x => (x.loop ? `loop ${x.loop} x${x.x}` : `${seqOf(r, x)} = ${x.sts} x${x.x} ${x.status}`));
test('a written pattern becomes parts and rows', () => {
  const r = readPattern(`Little test bear
Gauge: 20 sc and 22 rows = 4 inches
Head
Rnd 1: 6 sc in magic ring. (6)
Rnd 2: 2 sc in each st around. (12)
Rnd 3: *1 sc in next st, 2 sc in next st; repeat from * around. (18)
Rnds 4-6: Sc in each st around. (18)
Rnd 7: (sc in next st, sc2tog) 6 times. (12)
Stuff firmly.
Ear (make 2)
Rnd 1: 5 sc in magic ring (5)
Rnd 2: [inc] x5 (10)`);
  assert.deepEqual(r.parts.map(p => [p.name, p.make]), [['Head', 1], ['Ear', 2]]); assert.deepEqual(r.counts, { ok: 7, check: 0, guess: 0 }); assert.equal(r.terms, 'US'); assert.ok(r.saidGauge);
  assert.deepEqual(r.parts[0].start, { type: 'ring', n: 6 }); assert.deepEqual(rowsOf(r), ['sc * = 6 x1 ok', 'inc * = 12 x1 ok', '[sc, inc] * = 18 x1 ok', 'sc * = 18 x3 ok', '[sc, dec] x6 = 12 x1 ok']);
  const { design } = toDesign(r); assert.deepEqual(sanitize(design), design); assert.equal(design.parts.length, 2); assert.equal(design.parts[1].pair, true); for (const p of design.parts) assert.deepEqual(compilePart(p, sm).issues, []);
});
test('rows that can’t be read are kept, flagged and explained', () => {
  const r = readPattern('Hat\nRound 1: 6 sc in magic ring. (6)\nRound 2: 2 sc in each st around. (12)\nRound 3: Do the special wiggle twice. (12)\nRound 4: sc around (14)');
  assert.deepEqual(r.parts[0].rows.map(x => x.status !== 'ok'), [false, false, true, true]); assert.ok(r.parts[0].rows.slice(2).every(x => x.why));
  const d = toDesign(r).design; assert.match(d.parts[0].rows[2].note, /^Approximate: .*\nOriginal Round 3: .*special wiggle/); assert.equal(readPattern('Dear diary, today I had 6 cups of tea.').parts.length, 0);
});
test('sizes, UK terms, chains and repeated rows are read', () => {
  const text = 'Scarf\nSizes: Small (Medium, Large)\nCh 21 (25, 29).\nRow 1: Sc in 2nd ch from hook and in each ch across. 20 (24, 28) sc.\nRow 2: Ch 1, turn, sc in each st across. 20 (24, 28) sc.\nRows 3-10: Rep row 2.';
  const a = readPattern(text), c = readPattern(text, { size: 2 }); assert.deepEqual(a.sizeNames, ['Small', 'Medium', 'Large']); assert.deepEqual([a.parts[0].start.n, c.parts[0].start.n, c.parts[0].mode], [20, 28, 'flat']); assert.equal(a.counts.check + a.counts.guess, 0);
  assert.equal(toDesign(c).design.parts[0].rows.reduce((n, x) => n + x.x, 0), 10);
  const uk = readPattern('Ball\nTension: 20 dc\n1. mr with 6 dc (6)\n2. *2 dc in next st* (12)\n3. *1 dc, 2 dc in next st* (18)\n4. *1 dc, dc 2 tog* (12)'); assert.equal(uk.terms, 'UK'); assert.deepEqual(rowsOf(uk), ['sc * = 6 x1 ok', 'inc * = 12 x1 ok', '[sc, inc] * = 18 x1 ok', '[sc, dec] * = 12 x1 ok']);
  assert.ok(looksWritten(text)); assert.ok(!looksWritten('HOOK1.abcdef')); assert.ok(!looksWritten('Meet me at 5'));
});
const tinyPdf = (body, extra = '') => new TextEncoder().encode(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length ${body.length}>>stream\n${body}\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R${extra}>>`);
test('text comes out of a PDF in reading order, and unreadable files say why', async () => {
  const say = ['Test ball', 'Round 1: 6 sc in magic ring. \\(6\\)', 'Round 2: 2 sc in each st around. \\(12\\)', 'Round 3: *1 sc, inc* repeat around. \\(18\\)'], body = say.map((t, i) => `BT /F1 12 Tf 1 0 0 1 60 ${700 - i * 16} Tm (${t}) Tj ET`).reverse().join('\n');
  const { text } = await pdfText(tinyPdf(body)); const r = readPattern(text); assert.deepEqual(r.counts, { ok: 3, check: 0, guess: 0 }); assert.equal(r.parts[0].rows.at(-1).sts, 18);
  await assert.rejects(pdfText(tinyPdf(body, '/Encrypt 9 0 R')), /locked/); await assert.rejects(pdfText(tinyPdf('0 0 10 10 re f')), /pictures/); await assert.rejects(pdfText(new TextEncoder().encode('hello there, not a pdf')));
});

test('import: a body that divides starts a new part instead of shrinking', () => {
  const r = readPattern(['Test Pal', '', 'Body', 'Rnd 1: 6 sc in magic ring (6)', 'Rnd 2: inc x 6 (12)', 'Rnd 3: (sc, inc) x 6 (18)', 'Rnd 4: sc in all 7 st (7)', 'Rnd 5: 7 sc (7)', 'Rnd 6: 7 sc (7)'].join('\n'));
  assert.equal(r.parts.length, 2);
  assert.match(r.parts[1].name, /part 2/);
  assert.equal(r.parts[1].start.n, 7);
  assert.match(r.parts[1].rows[0].why, /goes from 18 to 7/);
  assert.ok(r.parts.every(p => p.rows.every(q => q.sts > 0)));
});

test('import: a square with corners and counts for one side', () => {
  const r = readPattern(['Tiny Square', '', 'Square', 'Ch 4, sl st to join in a ring.', 'Rnd 1: Ch1. *Sc, ch2.* Repeat *to* 3 more times. [4sc]', 'Rnd 2: Ch1. *Sc, ch2, sc into the ch2 corner sp. Sc in the next st.* Repeat *to* 3 more times. [3sc]', 'Rnd 3: Ch1. *Sc, ch2, sc into the ch2 corner sp. Sc in the next 3 sts.* Repeat *to* 3 more times. [5sc]'].join('\n'));
  const rows = r.parts[0].rows;
  assert.deepEqual(rows.slice(-2).map(q => [q.status, q.sts]), [['ok', 12], ['ok', 20]]);
});

test('import: chain spaces are found on the row before', () => {
  const r = readPattern(`Granny
Rnd 1: Ch 4, sl st to form ring. Ch 3, 2 dc in ring, ch 2, *3 dc in ring, ch 2; rep from * 2 more times. (12 dc)
Rnd 2: Sl st to next ch-2 sp, ch 3, (2 dc, ch 2, 3 dc) in same sp, ch 1, *(3 dc, ch 2, 3 dc) in next ch-2 sp, ch 1; rep from * around. (24 dc)
Rnd 3: Sl st to next ch-2 sp, ch 3, (2 dc, ch 2, 3 dc) in same sp, ch 1, 3 dc in next ch-1 sp, ch 1, *(3 dc, ch 2, 3 dc) in next ch-2 sp, ch 1, 3 dc in next ch-1 sp, ch 1; rep from * around. (36 dc)`);
  assert.deepEqual(r.parts[0].rows.map(q => [q.status, q.sts]), [['ok', 12], ['ok', 24], ['ok', 36]]);
});

test('import: a repeated row is as sure as the row it repeats, and is counted once', () => {
  const r = readPattern('Scarf\nCh 11\nRow 1: sc in 2nd ch from hook and in next 9 ch. 10 sc.\nRow 2: ch 1, wibble the wobble, turn.\nRow 3: ch 1, sc in each st across, turn. 10 sc.\nRows 4-7: Repeat rows 2-3.');
  const rows = r.parts[0].rows, copies = rows.filter(q => q.copy); assert.equal(rows[0].sts, 10); assert.equal(rows[0].status, 'ok');
  assert.ok(copies.length > 0 && copies.every(q => q.status !== 'ok'), JSON.stringify(rows.map(q => [q.label, q.status, q.copy])));
  assert.equal(r.counts.ok + r.counts.check + r.counts.guess, rows.length - copies.length);
});

test('import: a file that starts midway says so', () => {
  const r = readPattern('Mystery blanket, week 4\nRound 21: sc in each st around. (80 sc)\nRound 22: sc in each st around. (80 sc)\nRound 23: dc in each st around. (80 dc)');
  assert.equal(r.from, 21); assert.equal(r.parts.length, 1); assert.deepEqual(r.parts[0].start, { type: 'tube', n: 80 }); assert.deepEqual(r.parts[0].rows.map(x => x.sts), [80, 80, 80]);
});

test('import: web addresses and pages shown instead of the real one', () => {
  assert.equal(pageUrl(' example.com/hat#rows '), 'https://example.com/hat'); assert.equal(pageUrl('http://a.example.org/?p=4'), 'http://a.example.org/?p=4');
  for (const bad of ['', 'Round 1', 'hat.pdf', 'javascript:alert(1)', 'file:///c:/x', 'http://localhost:3000/', 'http://192.168.1.1/', 'https://me:secret@example.com/']) assert.equal(pageUrl(bad), null, bad);
  assert.ok(isBlocked('Just a moment...', '')); assert.ok(isBlocked('', 'Verify you are human')); assert.ok(!isBlocked('Easy hat', 'Round 1: 6 sc in magic ring'));
});

test('import: page text keeps its lines and leaves menus out', () => {
  const t = s => ({ nodeType: 3, nodeValue: s }), e = (tagName, ...c) => ({ nodeType: 1, tagName, id: '', childNodes: c });
  assert.equal(pageText(e('BODY', e('NAV', t('Shop')), e('P', t('Round 1:  6 '), e('B', t('sc')), e('BR'), t('Round 2: inc')), e('SCRIPT', t('x()')), e('LI', t('Round 3')))), 'Round 1: 6 sc\nRound 2: inc\n\nRound 3');
});

test('every theme keeps text and controls readable, light and dark', async () => {
  const { THEMES, SHARED, DEFAULT, cssOf, stageOf, themeOf } = await import('../js/themes.js'), { readFileSync } = await import('node:fs');
  const lum = h => { const f = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  assert.equal(THEMES.length, 10); assert.equal(new Set(THEMES.map(t => t.id)).size, 10);
  for (const t of THEMES) for (const mode of ['light', 'dark']) {
    const c = { ...t[mode], ...SHARED[mode], white: '#ffffff' }, need = (a, b, min) => assert.ok(cr(c[a], c[b]) >= min, `${t.name} ${mode}: ${a} on ${b} is ${cr(c[a], c[b]).toFixed(2)}, needs ${min}`);
    for (const [a, b] of [['ink', 'card'], ['ink', 'soft'], ['dim', 'card'], ['dim', 'soft'], ['hot', 'card'], ['hot', 'soft'], ['white', 'btn'], ['bad', 'card'], ['bad', 'soft'], ['warn', 'warnbg'], ['warn', 'card'], ['tipink', 'tip']]) need(a, b, 4.5);
    need('edge', 'card', 3); need('hot', 'stage', 3); if (t.id === 'clear') { need('ink', 'card', 7); need('dim', 'soft', 7); need('white', 'btn', 7); }
  }
  // the style sheet shows the default theme until the script runs, so the two must agree
  const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8'), d = THEMES.find(t => t.id === DEFAULT); for (const m of ['light', 'dark']) assert.ok(css.includes(cssOf(d, m)), `css/app.css and js/themes.js differ: ${m}`);
  assert.equal(themeOf({ theme: 'gone' }).id, 'nordic'); assert.equal(stageOf('', { theme: 'sage', look: 'dark' }), '#34523c'); assert.equal(stageOf('#ff0000', { look: 'light' }), '#ff0000'); assert.notEqual(stageOf('#ff0000', { look: 'dark' }), '#ff0000');
});

test('a design follows the theme unless it has a backdrop of its own', async () => {
  assert.equal(sanitize({}).bg, ''); assert.equal(sanitize({ bg: '#FFC933' }).bg, ''); assert.equal(sanitize({ bg: '#8FD3E8' }).bg, '#8fd3e8');
  for (const bg of ['', '#8fd3e8']) assert.equal((await decode(await encode(sanitize({ bg })))).bg, bg);
});

// One side at a time, in UK terms, with the corners and the long stitches explained in the notes
const SIDES = `Lantern Tile
This pattern uses British crochet terms.
Notes
In each corner space make dc, 2ch, dc.
All side dc stitches go in the back loop only.
A tr goes in the front loop, two rounds below.
Alternate navy with bright colours. The last two rounds are in navy.

Round 1
Using navy, start with a magic ring.
3 ch (counts as dc, 2ch), (dc, 2ch) x 3, ss to join.

Round 2
Change to yellow with a slip stitch. dc all round (1 st per side).

Round 3
dc all round (3 sts per side).

Round 4
dc, tr, dc, tr, dc (5 sts per side).

Round 5
Take your time here.

3dc, tr, 3dc (7 sts per side).

Round 6
Miss 1 stitch, 8dc in both loops (10 sts per side).

The Border

Round 1
Work 10 dc across each square.
Round 2
Work another round of dc.
`;
test('a square written one side at a time is read whole, with its corners, long stitches and colors', () => {
  const r = readPattern(SIDES, { name: 'x' }), p = r.parts[0], c = r.colors.map(x => x.name);
  assert.equal(r.terms, 'UK'); assert.equal(p.form, 'square'); assert.deepEqual(p.rows.map(x => x.status), Array(6).fill('ok'));
  assert.equal(formatSeq(p.rows[3].seq, i => i, true), '[sccorner,blsc,dropdc,blsc,dropdc,blsc]*'); assert.equal(formatSeq(p.rows[5].seq, i => i, true), '[sccorner,sk,8 sc]*');
  assert.deepEqual(p.rows.map(x => c[x.c]), ['Navy', 'Yellow', 'Navy', 'Yellow', 'Navy', 'Navy']);
  const { design } = toDesign(r, [0]), comp = compilePart(design.parts[0], stitchMap(design)); assert.equal(comp.issues.length, 0);
  // every stitch sits over the one it is worked into, corner over corner
  const l = layoutPart(comp, design.parts[0], design.gauge), far = l.legs.filter(x => x.row > 1).map(x => Math.hypot(x.a[0] - x.b[0], x.a[1] - x.b[1])); assert.ok(l.size.flat); assert.ok(Math.max(...far) < 3.2 * unitSize(design.gauge).h, String(Math.max(...far)));
});
test('flat circles stay flat and survive sharing, and a drop stitch reaches down two rounds', async () => {
  const rows = [6, 12, 18, 24].map((n, i) => ({ seq: i ? [{ g: [...(i > 1 ? [{ s: 'sc', n: i - 1 }] : []), { s: 'inc', n: 1 }], n: 0 }] : [{ s: 'sc', n: 0 }], c: 0, x: 1, note: '' })), d = sanitize({ parts: [newPart({ form: 'disc', rows: [...rows, { seq: [{ s: 'sc', n: 1 }, { s: 'dropdc', n: 0 }] }] })] });
  const back = await decode(await encode(d)); assert.equal(back.parts[0].form, 'disc'); assert.equal(back.parts[0].rows[4].seq[1].s, 'dropdc');
  const l = layoutPart(compilePart(d.parts[0], stitchMap(d)), d.parts[0], d.gauge); assert.ok(l.size.flat); assert.ok(l.legs.every(x => Math.abs(x.b[2]) < 1e-9));
  const len = b => { const q = l.legs.filter(x => x.row === 5 && x.base === b)[0]; return Math.hypot(q.a[0] - q.b[0], q.a[1] - q.b[1]); }; assert.ok(len('drop') > 1.7 * len('sc'));
});
test('a motif in a blanket lies flat, a hat does not, and a border comes in too', () => {
  const rounds = 'Round 1: 6 sc in magic ring (6)\nRound 2: 2 sc in each st around (12)\nRound 3: (sc, inc) x 6 (18)\nRound 4: (2 sc, inc) x 6 (24)\n';
  assert.equal(readPattern(`Garden Blanket\nCircle Motif\n${rounds}`).parts[0].form, 'disc'); assert.equal(readPattern(`Garden Hat\nHat\n${rounds}Round 5: sc in each st around (24)\nRound 6: sc in each st around (24)\n`).parts[0].form, 'round');
  const r = readPattern(`Garden Blanket\nCircle Motif\n${rounds}\nBorder\nRound 1: 6 sc in ring (6)\nRound 2: inc in each st around (12)\n`); assert.deepEqual(r.parts.map(p => p.name), ['Circle Motif', 'Border']); assert.equal(r.parts[1].rows.length, 2);
});

const L = t => P(t), disc = rows => sanitize({ parts: [newPart({ form: 'disc', start: { type: 'ring', n: 8 }, rows: rows.map(s => ({ seq: L(s), c: 0, x: 1, note: '' })) })] });
const PLACED = ['sc *', 'inc *', '[sc, inc] *', '[2 sc, dc{fp 2down}] *', '[sc, sk, dc, dc{back2 uses0}] *', '[[sc, dc{fl 2down}] x2, 2 sc] *', 'tr{bp 3down behind} *'];
test('where a stitch goes, and repeats inside repeats, survive shorthand, codes and backups', async () => {
  const d = disc(PLACED); assert.deepEqual(d.parts[0].rows.map(r => formatSeq(r.seq, s => s)), PLACED);
  assert.deepEqual((await decode(await encode(d))).parts[0].rows, d.parts[0].rows);
  assert.deepEqual(L('dc{fp 2 down}'), [{ s: 'dc', n: 1, p: { d: 2, w: 'fp' } }]);
  assert.equal(cleanPlace({ d: 1, o: 0, u: 1, w: 'nope', z: 1 }, sm.get('dc')), null, 'the usual place is not stored');
});
test('placed stitches count properly and start where they say', () => {
  const d = disc(PLACED), c = compilePart(d.parts[0], sm); assert.deepEqual(c.issues, []); assert.deepEqual(c.rows.slice(1).map(r => r.count), [8, 16, 24, 24, 24, 24, 24]);
  const post = c.rows[4].legs.filter(l => l.pl); assert.equal(post.length, 8); assert.ok(post.every(l => l.row === 2), 'two rounds below round 4 is round 2');
  const cross = c.rows[5].legs.filter(l => l.pl); assert.ok(cross.every(l => l.row === 4)); assert.deepEqual(cross.map(l => Math.floor(l.q)), [1, 4, 7, 10, 13, 16, 19, 22], 'into the stitch that was skipped');
  assert.ok(compilePart(disc(['sc *', 'dc{4down} *']).parts[0], sm).issues.some(i => i.kind === 'deep'));
  for (const mode of ['round', 'flat']) { const p = newPart({ mode, start: { type: 'chain', n: 24 }, rows: ['sc *', 'sc *', '[2 sc, dc{fl 2down}] *', '[sc, tr{bp 3down behind}, sc] *'].map(s => ({ seq: L(s), c: 0, x: 1, note: '' })) }), k = compilePart(p, sm); assert.deepEqual(k.issues.filter(i => i.kind !== 'ruffle'), []); for (const l of layoutPart(k, p, G).legs) assert.ok([...l.a, ...l.b].every(Number.isFinite)); assert.ok(!/NaN|undefined/.test(chartSvg(k, p, d.colors))); }
});
test('the written pattern says where stitches go in US and UK terms', () => {
  const d = disc(PLACED), t = toText(buildPattern(d)); assert.match(t, /\[2 sc, dc around the front post of the next st 2 rounds below\] × 8/); assert.match(t, /\[sc, sk, dc, dc in the st 2 back\] × 8/); assert.match(t, /\[\(sc, dc in the front loop of the next st 2 rounds below\) × 2, 2 sc\] × 4/); assert.match(t, /working behind the rounds between/); assert.match(t, /leave the stitch behind it unworked/);
  const uk = toText(buildPattern({ ...d, terms: 'UK' })); assert.match(uk, /tr around the front post of the next st 2 rounds below/); assert.doesNotMatch(uk, /\bsc\b/);
});
test('imports stitches worked below, around posts, into skipped stitches, and nested repeats', () => {
  const r = readPattern(`Test Mat\nMat\nRound 1: 8 sc in magic ring. (8)\nRound 2: 2 sc in each st around. (16)\nRound 3: *Sc in next st, 2 sc in next st; repeat from * around. (24)\nRound 4: *Sc in next 2 sts, dc in the front loop of the next st 2 rounds below; repeat from * around. (24)\nRound 5: *Sc in next st, skip next st, dc in next st, dc in the skipped st; repeat from * around. (24)\nRound 6: Fptr around each st around. (24)\nRound 7: [(Sc in next st, hdc in next st) 3 times, 2 sc in next st, sc in next st] 3 times. (27)`);
  assert.deepEqual(r.parts[0].rows.map(x => x.status), Array(7).fill('ok')); const got = r.parts[0].rows.map(x => formatSeq(x.seq, s => s));
  assert.match(got[3], /dc\{fl 2down\}/); assert.match(got[4], /dc\{back2 uses0\}/); assert.match(got[5], /tr\{fp\}/); assert.match(got[6], /\[\[sc, hdc\] x3, inc, sc\]/);
});
test('a refusal by the page-reading service is not blamed on the address', async () => {
  const real = globalThis.fetch; globalThis.fetch = async () => new Response('{}', { status: 401 });
  try { await assert.rejects(readPage('https://example.com/hat'), /isn’t accepting requests/); } finally { globalThis.fetch = real; }
});

// ---------- layouts ----------
const BALL = [['6 sc in magic ring', 6], ['2 sc in each st around', 12], ['[sc in next st, 2 sc in next st] x 6', 18], ['[sc in next 2 sts, 2 sc in next st] x 6', 24], ['sc in each st around', 24]], lay = (f, s = '\n') => BALL.map(([t, n], i) => f(t, n, i + 1)).join(s);
test('import: the same rounds read the same in any layout', () => {
  const ways = {
    plain: lay((t, n, i) => `Round ${i}: ${t} (${n})`), 'heading on its own line': lay((t, n, i) => `Round ${i}:\n${t} (${n})`), markdown: '| Round | Instructions | Stitches |\n|---|---|---|\n' + lay((t, n, i) => `| ${i} | ${t} | ${n} |`),
    tabs: 'Rnd\tSts\tInstructions\n' + lay((t, n, i) => `${i}\t${n}\t${t}`), 'color column': 'Rnd\tColor\tInstructions\tSts\n' + lay((t, n, i) => `${i}\t${i % 2 ? 'Blue' : 'White'}\t${t}\t${n}`), csv: 'Round,Instructions,Count\n' + lay((t, n, i) => `${i},"${t}",${n}`),
    'one cell to a line': 'Round\nInstructions\nStitches\n' + lay((t, n, i) => `${i}\n${t}\n${n}`), 'numbers only': lay((t, n, i) => `${i}. ${t} (${n})`), 'in words': lay((t, n, i) => `Round ${['', 'One', 'Two', 'Three', 'Four', 'Five'][i]}: ${t} (${n})`), 'one paragraph': lay((t, n, i) => `Round ${i}: ${t} (${n})`, ' '),
    html: `<table>${lay((t, n, i) => `<tr><td>${i}</td><td>${t}</td><td>${n}</td></tr>`)}</table>`, 'number halfway down the cell': 'Round\tInstructions\tSts\n' + lay((t, n, i) => { const w = t.split(' '); return `${w.slice(0, 3).join(' ')}\n${i}\t${n}\n${w.slice(3).join(' ')}`; }),
  };
  for (const [k, t] of Object.entries(ways)) for (const pre of ['', 'Little Ball\n\nMaterials: worsted yarn, 4 mm hook\n\n']) { const r = readPattern(pre + t); assert.deepEqual(r.parts[0]?.rows.map(x => x.sts), [6, 12, 18, 24, 24], k); assert.equal(r.counts.ok, 5, k); assert.ok(looksWritten(pre + t), k); }
});
test('import: corners without brackets, totals worked out as 4 x 2, and a booklet that starts at round 31', () => {
  const r = readPattern('Tiny Square\nRound 1:\nCh 1, 2 puff into the ring, ch 2, 2 puff into the ring, ch 2, 2 puff into the ring, ch 2, 2 puff into the ring, ch 2, join with a slst to first puff. (4 x 2 puff groups, 4 ch 2 sp)\nRound 2:\nSlst into next puff and into ch 2 corner sp, ch 3, 1 dc, ch 2, 2 dc into ch 2 corner sp, *2 puff between the next 2 puff sts, 2 dc, ch 2, 2 dc into ch 2 corner sp*, repeat 2 more times, 2 puff between the next 2 puff sts, join with a slst. (4 x 2 puff groups, 16 dc, 4 ch 2 sp)');
  assert.deepEqual(r.parts[0].rows.map(x => [x.status, x.sts]), [['ok', 8], ['ok', 24]]); assert.equal(r.parts[0].form, 'square');
  const m = readPattern('Part two\n31. Sc in each st around. (80)\n32. Dc in each st around. (80)\n33. Sc in each st around. (80)'); assert.equal(m.parts[0].rows.length, 3); assert.equal(m.from, 31);
});
test('import: a first row without a chain, and long wording kept whole', () => {
  const r = readPattern('Cloth\nRow 1: Fsc 20, turn.\nRow 2: Ch 1, sc in each st across, turn. (20 sc)'); assert.equal(r.parts[0].mode, 'flat'); assert.equal(r.parts[0].start.n, 20); assert.equal(r.parts[0].rows[1].status, 'ok');
  const long = `Round 1: 6 sc in magic ring (6)\nRound 2: Zorble every flimp ${'and wander over the hill '.repeat(30)}then sc in next st (12)`, d = toDesign(readPattern(long)).design; assert.ok(d.parts[0].rows[1].note.length > 600);
});
test('a ring of chains: codes, pattern, chart and import', async () => {
  const d = sanitize({ parts: [newPart({ start: { type: 'ring', n: 12, ch: 5 }, rows: [{ seq: [{ s: 'dc', n: 0 }] }] })] }), back = await decode(await encode(d)); assert.deepEqual(back.parts[0].start, { type: 'ring', n: 12, ch: 5 });
  const text = toText(buildPattern(d, analyse(d))); assert.match(text, /[Cc]h 5\. Slst to the first ch to form a ring/); assert.ok(!/magic ring/i.test(text));
  const c = compilePart(d.parts[0], stitchMap(d)); assert.equal(c.issues.length, 0); assert.equal(c.rows[1].count, 12);
  const old = sanitize({ parts: [newPart({ start: { type: 'ring', n: 6 }, rows: [{ seq: [{ s: 'sc', n: 0 }] }] })] }); assert.equal((await decode(await encode(old))).parts[0].start.ch, undefined);
  for (const t of ['Ch 4, join with a slst to form a ring.\nRound 1: Ch 1, 8 sc in ring. (8)', 'Round 1: Ch 4, slst in first ch to form a ring, ch 1, 8 sc in ring. (8)']) { const r = readPattern(`Ring\n${t}\nRound 2: 2 sc in each st around. (16)`); assert.deepEqual(r.parts[0].start, { type: 'ring', n: 8, ch: 4 }, t); assert.deepEqual(r.counts, { ok: 2, check: 0, guess: 0 }, t); }
  assert.equal(readPattern('Ball\nRound 1: 6 sc in magic ring (6)\nRound 2: 2 sc in each st (12)').parts[0].start.ch, undefined);
});

test('a row typed in a designer’s own words is read onto the row that is there', () => {
  const at = (t, n, x = {}) => { const r = readRow(t, { n, ...x }); return r && [formatSeq(r.seq, i => i), r.sts]; };
  assert.deepEqual(at('Rnd 7: sc in next 2 sts, inc; repeat from * to end (16)', 12), ['[2 sc, inc] *', 16]);
  assert.deepEqual(at('(shell of 5 dc in next st, skip 2 sts) 4 times', 12), ['[shell, 2 sk] x4', 20]);
  assert.equal(readRow('something nobody can crochet', { n: 12 }), null);
  const r = readRow('(3 dc, ch 2, 3 dc) in next st, skip next 2 sts; repeat around', { n: 12 }); assert.equal(r.custom.length, 1);
  const again = readRow('(4 dc, ch 1, 4 dc) in next st, skip next 2 sts; repeat around', { n: 12, custom: r.custom }); assert.equal(new Set(again.custom.map(c => c.id)).size, 2); // the design's own stitch keeps its place
});

test('an import says what is missing and keeps what was asked for', () => {
  const r = readPattern('Pebble\nBody\nRound 1: 6 sc in a magic ring. (6)\nRound 2: inc around. (12)\nRound 5: sc around. (12)\nButton (make 50)\nRound 1: 6 sc in a magic ring. (6)\nRound 2: inc around. (12)');
  assert.deepEqual(r.parts[0].notes, [3, 4]); assert.deepEqual(r.parts.map(p => p.rows.length), [3, 2]);
  assert.deepEqual(r.asked.map(x => x.n), [50]); assert.equal(r.parts[1].make, 12);
});

test('repeats can end early at a second star, and blocks can be worked again', () => {
  const r = readPattern('Scarf\nChain 14.\nRow 1: sc in 2nd ch from hook and in each ch across, turn. (13 sc)\nRow 2: ch 1, sc in first st, *ch 1, skip 1, sc in next st**, sc in next st; repeat from * 3 times ending at **, turn.\nRow 3: ch 1, sc in each st across, turn.\nRepeat Rows 2-3 5 more times.');
  const p = r.parts[0]; assert.equal(p.rows.length, 4); assert.equal(p.rows[3].loop, 2); assert.equal(p.rows[3].x, 5);
});

test('a pattern’s own shell is used, with points and valleys kept by markers', () => {
  const r = readPattern('Daisy Mandala\nShell: (2 dc, ch 2, 2 dc) in indicated space.\nRnd 1: 8 dc in a magic ring; join. (8 dc)\nRnd 2: Ch 4 (counts as dc, ch 1), dc in next st, *ch 1, dc in next st; rep from * around, ch 1; join. (8 dc)\nRnd 3: Sl st in first ch-1 sp, beg-Shell in same ch-1 sp, Shell in each rem ch-1 sp around; join. (32 dc)\nRnd 4: Sl st in next dc, ch 3 (counts as dc), dc in each st to ch-2 sp of first Shell, Shell in ch-2 sp, dc in each st to first marked dc, *sk marked dc and next dc, dc in each st to ch-2 sp of next Shell, Shell in ch-2 sp, dc in each st to next marked dc; rep from * around; join.');
  const rows = r.parts[0].rows; assert.deepEqual(rows.map(x => x.status), ['ok', 'ok', 'ok', 'ok']); assert.deepEqual(rows.map(x => x.sts), [8, 8, 32, 48]);
});

test('granny clusters can go between two groups, and the first chain is half of an increase', () => {
  const a = readPattern('Square\nCh 4, join with sl st to form ring.\nRnd 1: Ch 3, 2 dc in ring, (ch 2, 3 dc in ring) 3 times, ch 2, join. (12 dc)\nRnd 2: *(3 dc, ch 2, 3 dc) in next ch-2 sp; repeat from * around, join. (24 dc)\nRnd 3: *(3 dc, ch 2, 3 dc) in next ch-2 sp, skip next 3 dc, 3 dc in next sp; repeat from * around, join. (36 dc)').parts[0].rows;
  assert.deepEqual(a.map(x => [x.status, x.sts]), [['ok', 12], ['ok', 24], ['ok', 36]]);
  const b = readPattern('Coaster\nRnd 1: 12 dc in a magic ring; join. (12)\nRnd 2: Ch 3 (counts as dc), dc in same st, 2 dc in each st around; join.').parts[0].rows; assert.equal(b[1].sts, 24);
});

test('a yarn named under a heading is not the name of the part, and hdc means US terms', () => {
  const r = readPattern('Penguin\nWings\nLight Grey, make 2\n\nRnd 1: 6 sc in a magic ring\nRnd 2: inc around (12)\n\nHood\nWhite.\n\nRnd 1: 6 sc in a magic ring\nRnd 2: inc around (12)');
  assert.deepEqual(r.parts.map(p => [p.name, p.make]), [['Wings', 2], ['Hood', 1]]);
  assert.equal(readPattern('Wrap\nCh 20.\nRow 1: dc in 4th ch from hook, dc in each ch across.\nRow 2: hdc in each st across, dc2tog at the end.').terms, 'US');
});

test('shaping written “in pattern” narrows by the right number', () => {
  const r = readPattern('Front\nCh 21.\nRow 1: sc in 2nd ch from hook and in each ch across, turn. (20 sc)\nRow 2: Pat across 14 sts. Sc2tog. Turn. Leave rem sts unworked.\nRow 3: Pat to last 2 sts. Sc2tog. Turn.');
  assert.deepEqual(r.parts[0].rows.map(x => x.sts), [20, 15, 14]);
});

test('tables copied one cell to a line keep every part', () => {
  const t = (name, rows) => [name, 'Rnd', 'Instructions', 'Stitches', ...rows.flat(), ''].join('\n');
  const r = readPattern(['Little Bear', '', t('Head', [['1', '6 sc in magic ring', '6'], ['2', 'inc around', '12'], ['3-4', 'sc around', '12']]), t('Body', [['1', '6 sc in magic ring', '6'], ['2', 'inc around', '12']]), t('Ear (make 2)', [['1', '5 sc in magic ring', '5'], ['2', 'inc around', '10']])].join('\n'));
  assert.deepEqual(r.parts.map(p => [p.name, p.make, p.rows.at(-1).sts]), [['Head', 1, 12], ['Body', 1, 12], ['Ear', 2, 10]]);
});

test('a row that would explode in width is flagged, and US patterns that say 6 dc stay US', () => {
  const r = readPattern('Throw\nCh 103.\nRow 1: Sc in 2nd ch from hook and in each ch across, turn. (102 sc)\nRow 2: Ch 3 (counts as dc), *5 dc in next st; rep from * across, turn.');
  assert.notEqual(r.parts[0].rows[1].status, 'ok'); assert.ok(r.parts[0].rows[1].sts < 200);
  assert.equal(readPattern('Star\nCh 4, join to form ring.\n1st rnd: Ch 3 (counts as 1 dc). 11 dc in ring. Join. 12 dc.\n2nd rnd: Ch 3. 1 dc in each of next 6 dc. 1 dc in each dc to end. Join.').terms, 'US');
});

test('chains at a corner join the stitches beside them, even in a round with taller stitches', () => {
  const d = { gauge: { st: 20, rows: 20 }, colors: [], custom: [] }, sm = stitchMap(d);
  const c = compilePart({ form: 'square', mode: 'round', start: { type: 'ring', n: 12 }, rows: [{ x: 1, c: 0, seq: parseSeq('[3 dc, 2 ch] x4', lookupFor(sm)) }, { x: 1, c: 0, seq: parseSeq('[corner, 3 dc] *', lookupFor(sm)) }, { x: 1, c: 0, seq: parseSeq('[sc-corner, 2 sc, dc, 4 sc] *', lookupFor(sm)) }] }, sm), legs = c.rows[3].legs;
  const ch = legs.findIndex(l => l.base === 'ch'); assert.ok(ch > 0); assert.equal(legs[ch].t, legs[ch - 1].t); assert.ok(legs[ch].t < 1); assert.equal(c.rows[2].legs.find(l => l.base === 'ch').t, 1);
});

test('a puff square with a stitch in the gap between puffs, and a color on the line under its round', () => {
  const r = readPattern('Sunny Square\n\nMaterials needed:\nDK yarn\n\nPuff Stitch:\nYarn over and pull up a loop 4 times, chain 1 to close the puff.\n\nTo start: With Color 1 ch 4, join with a slst to form a ring\n\nRound 1:\nCh 1, 2 puff st into the ring, ch 3, 2 puff st into the ring, ch 3, 2 puff st into the ring, ch 3, 2 puff st into the ring, ch 3, join\n\nRound 2:\nJoin Color 2 to any corner\n*2 hdc, ch 2, 2 hdc in ch 3 corner sp, 1 hdc in next puff st, 1 hdc between the 2 puff sts, 1 hdc in next puff st* repeat *to* to end, join\n(28 hdc, 4 ch 2 sp)');
  const p = r.parts[0]; assert.equal(p.name, 'Sunny Square'); assert.deepEqual(p.rows.map(x => [x.status, x.sts]), [['ok', 8], ['ok', 28]]);
  assert.deepEqual(r.colors.map(c => c.name), ['Color 1', 'Color 2']); assert.notEqual(p.rows[0].c, p.rows[1].c); assert.notEqual(r.colors[0].hex, r.colors[1].hex);
});
