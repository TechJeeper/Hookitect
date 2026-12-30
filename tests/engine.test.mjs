import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { STITCHES, stitchMap, deriveCustom } from '../js/stitches.js';
import { parseSeq, formatSeq, lookupFor } from '../js/notation.js';
import { compilePart, layoutPart, shapeRow, resolveSeq, mainStitch } from '../js/engine.js';
import { sanitize, encode, decode, pack, unpack, newPart, pngWithText, codeFromPng } from '../js/codec.js';
import { TEMPLATES, SHAPES, ballRows } from '../js/templates.js';
import { buildPattern, toText, toHtml, analyse } from '../js/pattern.js';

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
test('solid square gains eight stitches a round', () => {
  const p = TEMPLATES.find(t => t.id === 'square').make().parts[0];
  assert.deepEqual(counts(p).slice(1), [12, 20, 28, 36, 44, 52]);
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
  for (const bad of ['[sc', 'sc]', 'zzz', '[sc *] x2', '[[sc] x2] x3', '0 sc', '&']) assert.throws(() => P(bad), bad);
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
  assert.match(toText(buildPattern(d)), /Rows 9–24: Repeat Rows 1–8 2 more times/);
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
  assert.equal(d.custom.length, 0); assert.equal(d.parts[0].rows[0].seq[0].n, 999); assert.equal(d.parts[0].rows[0].x, 200); assert.match(d.colors[0].hex, /^#/);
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
test('UK terms rename stitches consistently', () => {
  const d = TEMPLATES[0].make(); d.terms = 'UK'; const t = toText(buildPattern(d));
  assert.match(t, /6 dc into the ring/); assert.doesNotMatch(t, /\bsc\b|single crochet/);
  const names = STITCHES.map(s => s.ukAbbr); assert.equal(new Set(names).size, names.length);
});
