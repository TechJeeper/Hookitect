// Written pattern generator: one structured document, rendered as text, Markdown or HTML.
import { leaves } from './notation.js';
import { stitchMap, abbrOf as shortOf, nameOf, howOf, YARNS, BASES } from './stitches.js';
import { compilePart, layoutPart, unitSize, tally, turnCh, borderOf, pullOf, isClosed as pulledShut } from './engine.js';

const inch = cm => cm / 2.54;
const f1 = n => (Math.round(n * 10) / 10).toString();
export const dim = cm => `${f1(cm)} cm / ${f1(inch(cm))} in`;
// "60 sts and 4 ch-2 spaces": chains are named separately, so the number matches what a maker counts
const countText = r => { const { sts, ch, gaps } = tally(r); if (!ch || !sts) return `${r.count}`; const same = gaps.every(g => g === gaps[0]); return `${plural(sts, 'st')} and ${same ? plural(gaps.length, `ch-${gaps[0]} space`) : `${ch} chains`}`; };
const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;

export function analyse(design, compiled) {
  const sm = stitchMap(design), comps = compiled || design.parts.map(p => compilePart(p, sm));
  const { w } = unitSize(design.gauge), used = new Map(), yarn = {}, placed = []; let stitches = 0, skill = 0;
  comps.forEach((c, i) => {
    const m = design.parts[i].pair ? 2 : 1;
    for (const [k, v] of Object.entries(c.yarn)) yarn[k] = (yarn[k] || 0) + (v * w * m) / 100;
    for (const r of c.rows) { stitches += r.count * m * (r.no ? 1 : 0); for (const t of r.tokens) if (t.n) for (const s of leaves([t])) { used.set(s.s, sm.get(s.s)); if (s.p) placed.push(s.p); if (s.p?.d > 1 || s.p?.o) skill = 2; } }
  });
  design.parts.forEach((p, i) => { const b = borderOf(comps[i], p, design.gauge); if (!b) return; const n = b.rounds.reduce((x, y) => x + y, 0) * (p.pair ? 2 : 1); stitches += n; yarn[b.c] = (yarn[b.c] || 0) + (n * BASES.sc.yarn * w) / 100; });
  const list = [...used.values()], lv = list.some(s => s.custom) || list.some(s => ['fpdc', 'bpdc', 'pop', 'cl', 'dtr', 'lpst'].includes(s.id)) || skill ? 2 : list.some(s => s.level === 2 || s.id === 'bob' || s.id === 'tr') || design.parts.length > 3 ? 1 : 0;
  return { sm, comps, placed, used: list, yarn, stitches, level: ['Beginner', 'Easy', 'Intermediate'][lv] };
}

// Published patterns write these as two words
const abbrOf = (s, T) => (s.id === 'blsc' || s.id === 'flsc' ? `${s.id === 'blsc' ? 'BLO' : 'FLO'} ${T === 'UK' ? 'dc' : 'sc'}` : shortOf(s, T));

// "in the front loop of the next st 2 rounds below". n is how many, or 0 for every stitch of the row
export function placeText(p, n, def, { flat = false, T = 'US' } = {}) {
  const { d = 1, w, z, o = 0, u = def.use } = p, R = flat ? 'rows' : 'rounds', one = def.out.length > 1 || def.use > 1;
  const deep = d > 1 ? ` ${d} ${R} below` : '', behind = z ? ` (working behind the ${R} between)` : '', free = d > 1 && !u ? ` (don’t ${T === 'UK' ? 'miss' : 'skip'} a stitch for it)` : '';
  const which = o > 1 || o && u ? `the st ${o + (u ? 1 : 0)} back` : !u && d === 1 ? 'the same st' : !n ? 'each st' : n > 1 ? `${one ? 'each of ' : ''}the next ${n * (one ? 1 : def.use)} sts` : def.use > 1 ? `the next ${def.use} sts` : 'the next st';
  const at = w === 'sp' ? (!n ? 'in each chain space' : n > 1 ? `in each of the next ${n} chain spaces` : o > 0 ? 'in the chain space just used' : !u ? 'in the same chain space' : 'in the next chain space') : `${{ fl: 'in the front loop of', bl: 'in the back loop of', fp: 'around the front post of', bp: 'around the back post of' }[w] || 'in'} ${which}`;
  return at + deep + behind + free;
}

function seqText(r, design, sm, { ring, cont }) {
  const T = design.terms, a = id => abbrOf(sm.get(id), T);
  const toks = r.tokens.filter(t => t.n > 0);
  // you can't increase or decrease into a ring, so say what is really worked
  const ringed = t => { const d = sm.get(t.s), b = d.out[0]; return ring && !d.custom && d.use !== d.out.length && ['sc', 'hdc', 'dc'].includes(b) && d.out.every(x => x === b) ? { ...t, s: b, n: t.n * d.out.length } : t; };
  const one = t0 => { const t = ringed(t0);
    const c = t.c != null && t.c !== r.c ? ` in ${design.colors[t.c].name}` : '';
    if (t.s === 'ch') return `ch ${t.n}${c}`;
    if (t.p) { const d = sm.get(t.s), many = d.out.length > 1 || d.use > 1; return `${t.n > 1 && !many ? t.n + ' ' : ''}${a(t.s)}${c} ${placeText(t.p, t.n, d, { flat: cont === 'across', T })}`; }
    return `${t.n > 1 ? t.n + ' ' : ''}${a(t.s)}${c}`;
  };
  if (toks.length === 1 && !toks[0].g) {
    const t = ringed(toks[0]), d = sm.get(t.s), c = t.c != null && t.c !== r.c ? ` in ${design.colors[t.c].name}` : '';
    if (ring) return `${t.n} ${a(t.s)}${c} into the ring`;
    if (t.p && t.n > 1 && t.n * (t.p.u ?? d.use) === r.avail) return `${a(t.s)}${c} ${placeText(t.p, 0, d, { flat: cont === 'across', T })} ${cont}`;
    if (!t.p && d.use === 1 && t.n === r.avail) return `${a(t.s)}${c} in each st ${cont}`;
    return `${one(t)}${d.use > 1 && t.n > 1 && r.used === r.avail ? ` ${cont}` : ''}`;
  }
  // brackets change shape with depth, the way published patterns show a repeat inside a repeat
  const all = (list, deep) => list.map(t => { if (!t.g) return one(t); const s = all(t.g, t.n === 1 ? deep : deep + 1); return t.n === 1 ? s : deep % 2 ? `(${s}) × ${t.n}` : `[${s}] × ${t.n}`; }).join(', '), s = all(toks, 0);
  return ring ? `into the ring: ${s}` : s;
}

// Which part each one is fixed to: starting from the first part, always the nearest piece already in place
export function joins(design, comps) {
  const pts = design.parts.map((p, i) => {
    const [a, b, c] = p.rot.map(x => (x * Math.PI) / 180), all = layoutPart(comps[i], p, design.gauge).strips.flatMap(s => s.b), step = Math.max(1, Math.floor(all.length / 150));
    const turn = ([x, y, z]) => { let t; t = [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z]; t = [t[0] * Math.cos(b) + t[2] * Math.sin(b), t[1], t[2] * Math.cos(b) - t[0] * Math.sin(b)]; t = [t[0], t[1] * Math.cos(a) - t[2] * Math.sin(a), t[1] * Math.sin(a) + t[2] * Math.cos(a)]; return t.map((v, k) => v + p.pos[k]); };
    const out = all.filter((_, k) => k % step === 0).map(turn); return out.length ? out : [p.pos];
  });
  const gap = (i, k) => { let m = Infinity; for (const p of pts[i]) for (const q of pts[k]) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); return m; };
  const tied = (i, k) => { const t = design.parts[i].to; return t == null ? gap(i, k) : t === k ? -1 : 1e6; }; // a part can be told what it goes on
  const placed = [0], left = design.parts.map((_, i) => i).slice(1), out = [];
  while (left.length) { let best = [Infinity]; for (const i of left) for (const k of placed) { const g = tied(i, k); if (g < best[0]) best = [g, i, k]; } const i = best[1] ?? left[0]; out.push([i, best[2] ?? 0]); placed.push(i); left.splice(left.indexOf(i), 1); }
  return out;
}

export function buildPattern(design, analysis) {
  const A = analysis || analyse(design), { sm, comps } = A, T = design.terms, g = design.gauge;
  const doc = { title: design.title, by: design.by, about: design.about, tags: design.tags, level: A.level, stitches: A.stitches, sections: [], parts: [] };
  const totalYarn = Object.values(A.yarn).reduce((a, b) => a + b, 0);
  doc.metres = totalYarn * 1.1;
  const isClosed = (p, c) => p.mode === 'round' && p.form === 'round' && pulledShut(c);
  const sizes = design.parts.map((p, i) => { const s = layoutPart(comps[i], p, g).size; return p.form === 'disc' ? `${dim(s.w)} across` : s.flat ? `${dim(s.w)} wide, ${dim(s.h)} tall` : s.h < s.d * 0.12 ? `${dim(s.d)} across` : `${dim(s.d)} across, ${dim(s.h)} tall${design.parts.length === 1 && p.mode === 'round' && !isClosed(p, comps[i]) && s.h > s.d * 0.3 ? `, ${dim((Math.max(...comps[i].rows.map(r => r.count * pullOf(r))) * 10) / g.st)} around` : ''}`; });
  doc.sizes = sizes;
  // hats, tubes and other single open pieces keep their shape without stuffing
  const stuffs = design.parts.map((p, i) => p.mode === 'round' && p.form === 'round' && p.stuff > 0.25 && comps[i].rows.length > 4 && (isClosed(p, comps[i]) || design.parts.length > 1));
  const stuffed = stuffs.some(Boolean), ring1 = design.parts.some(p => p.mode === 'round' && p.start.type === 'ring' && !p.start.ch), spiral = design.parts.some(p => p.mode === 'round' && p.join === 'spiral');
  const Y = YARNS[g.yarn];
  doc.sections.push({ title: 'Materials', items: [
    ...design.colors.map((c, i) => [c, A.yarn[i]]).filter(x => x[1] > 0.05).map(([c, m]) => `${Y.name} yarn (weight ${Y.id}) in ${c.name}: about ${Math.ceil(m * 1.1)} m / ${Math.ceil(m * 1.1 * 1.0936)} yd`),
    `${g.hook} mm crochet hook`, ...(stuffed ? ['Toy stuffing'] : []), ...(spiral ? ['Stitch marker'] : []), 'Yarn needle and scissors'] });
  doc.sections.push({ title: 'Gauge', items: [`${f1(g.st)} stitches and ${f1(g.rows / BASES[g.in || 'sc'].h)} rows of ${nameOf(sm.get(g.in || 'sc'), T).toLowerCase()} = 10 cm / 4 in`] });
  doc.sections.push({ title: 'Finished size', items: design.parts.map((p, i) => (design.parts.length > 1 ? `${p.name}: ${sizes[i]}` : sizes[i])) });
  const abbr = { title: `Abbreviations (${T} terms)`, items: [] }; doc.sections.push(abbr);
  const how = { title: 'How to make the stitches', items: [] }; doc.sections.push(how);
  const notes = [], joined = design.parts.some(p => p.mode === 'round' && p.start.type === 'ring' && p.join === 'join');
  if (ring1) notes.push(`Magic ring: wrap the yarn around two fingers to make a loop and pull the working yarn through it. ${spiral && joined ? 'Chain 1, or work the starting chains if Round 1 gives them.' : joined ? 'Make the starting chains that Round 1 gives.' : 'Chain 1.'} Work Round 1 into the loop, then pull the short end to close it.`);
  if (design.parts.some(p => p.start.ch)) notes.push('Chain ring: the slip stitch closes the chain into a small loop. Work Round 1 into the hole in the middle, around the chains, not into each chain.');
  if (spiral) notes.push('Work in a continuous spiral. Move a stitch marker to the first stitch of every round.');
  if (design.parts.some(p => p.join === 'join' || p.mode === 'flat')) notes.push('A chain at the start of a round or row only lifts you to the right height. It does not count as a stitch, so work your first stitch into the first stitch below it.');
  notes.push('[]', 'The number in parentheses at the end of a line is how many stitches you should have. The chains that start a round or row are not counted.');
  if (design.parts.some((p, i) => new Set([...comps[i].rows.slice(1).flatMap(r => r.legs.map(l => l.c)), ...(p.border ? [p.border.c] : [])]).size > 1)) notes.push('To change color, stop when the last stitch of the old color still has its final loops on the hook, and pull the new color through them. The next stitch is then all in the new color.'.replace('color,', T === 'UK' ? 'colour,' : 'color,').replace(/color\b/g, T === 'UK' ? 'colour' : 'color'));
  notes.push('To fasten off: cut the yarn about 15 cm (6 in) from the hook, or longer where the pattern asks for a long tail, and pull the end through the last loop. To weave in an end, run it through the backs of a few stitches with the needle, then trim it.');
  if (design.parts.length > 1) notes.push('To sew a piece on: thread its long tail on the needle, then go under a stitch of one piece and a stitch of the other, again and again until you are all the way round.');
  doc.sections.push({ title: 'How to read this pattern', items: notes });

  const fixed = design.parts.length > 1 ? joins(design, comps) : [], sewn = new Set(fixed.filter(([i]) => design.parts[i].attach !== 'crochet').map(([i]) => i));
  design.parts.forEach((p, pi) => {
    const comp = comps[pi], flat = p.mode === 'flat', R = flat ? 'Row' : 'Round', lines = [];
    let colour = null;
    const cname = i => design.colors[i]?.name ?? 'yarn', multi = design.colors.length > 1 && Object.keys(A.yarn).length > 1;
    const cs = c => { if (c === colour) return ''; const first = colour === null; colour = c; return multi ? (first ? `With ${cname(c)}, ` : `Change to ${cname(c)}. `) : ''; };
    const body = [];
    for (const r of comp.rows.slice(1)) {
      const ring = r.no === 1 && p.start.type === 'ring', prevC = colour, lead = r.no === 1 ? '' : cs(r.c); if (r.no === 1) colour = r.c;
      const t = turnCh(r); let core = seqText(r, design, sm, { ring, cont: flat ? 'across' : 'around' }); const bare = core;
      if (flat) core = r.no === 1 ? `Starting in the ${ordinal(t + 1)} ch from the hook, ${core}` : `${t ? `Ch ${t}, turn. ` : 'Turn. '}${core}`;
      else if (p.join === 'join') core = `${t ? `Ch ${t}, ` : ''}${core}. Slst to the first st to join`.replace('Slst', T === 'UK' ? 'Ss' : 'Slst');
      const left = r.avail - r.used, tail = !ring && left > 0 ? `. Leave ${plural(left, 'st')} unworked` : '';
      core = core.charAt(0).toUpperCase() + core.slice(1).replace(/(turn\. )([a-z])/, (m, a, b) => a + b.toUpperCase());
      body.push({ no: r.no, lead, text: `${core}${tail}. (${countText(r)})`.replace(/\.\./g, '.'), sig: (r.no === 1 ? '^' : '') + core + tail + r.count + '|' + r.c, bare: bare + tail + r.count + '|' + r.c, note: r.note && !(body.at(-1)?.item === r.item) ? r.note : '', item: r.item, loop: r.loop, src: r.src, copy: r.copy, count: r.count, say: countText(r), prevC });
    }
    const st = p.start, c0 = comp.rows[1]?.c ?? 0;
    const intro = multi ? `With ${cname(c0)}, ` : '';
    let start;
    if (st.ch) start = `${intro}ch ${st.ch}. ${T === 'UK' ? 'Ss' : 'Slst'} to the first ch to form a ring.`;
    else if (st.type === 'ring') start = `${intro}make a magic ring.`;
    else if (st.type === 'tube') start = `${intro}ch ${st.n}. ${T === 'UK' ? 'Ss' : 'Slst'} to the first ch to form a ring, taking care not to twist it.`;
    else { const t = comp.rows[1] ? turnCh(comp.rows[1]) : 1; start = `${intro}ch ${st.n + t} (${st.n} for the foundation, ${t} to turn).`; }
    lines.push({ label: 'Start', text: start.charAt(0).toUpperCase() + start.slice(1), row: 0 });
    // compress loops and identical neighbours
    for (let i = 0; i < body.length;) {
      const b = body[i];
      if (b.loop != null) {
        let j = i; while (j < body.length && body[j].loop === b.loop) j++;
        const copies = body[j - 1].copy + 1, len = (j - i) / copies, src = body.slice(i - len, i);
        if (Number.isInteger(len) && src.length === len && body.slice(i, j).every((x, k) => x.bare === src[k % len].bare)) {
          lines.push({ label: `${R}s ${b.no}–${body[j - 1].no}`, text: b.lead + `Repeat ${len > 1 ? `${R}s ${src[0].no}–${src.at(-1).no}` : `${R} ${src[0].no}`}${copies > 1 ? `, ${['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][copies] || copies} more times` : ' once more'}${len > 1 && src.some(x => x.lead) ? ', keeping the colour sequence' : ''}.${src[0].no === 1 && flat ? ` Where Row 1 comes round again, begin it like Row 2: ${turnCh(comp.rows[1]) ? `ch ${turnCh(comp.rows[1])}, turn` : 'turn'}, then work into the row below.` : ''} (${body[j - 1].say})`.replace('colour', T === 'UK' ? 'colour' : 'color'), row: b.no, end: body[j - 1].no });
          colour = body[j - 1].prevC; i = j; continue;
        }
      }
      let j = i + 1; while (j < body.length && body[j].sig === b.sig && !body[j].lead && !body[j].note && body[j].loop === b.loop) j++;
      lines.push({ label: j - i > 1 ? `${R}s ${b.no}–${body[j - 1].no}` : `${R} ${b.no}`, text: b.lead + b.text, note: b.note, row: b.no, end: body[j - 1].no }); i = j;
    }
    const bd = borderOf(comp, p, g); if (bd) {
      const S = T === 'UK' ? 'dc' : 'sc', J = T === 'UK' ? 'Ss' : 'Slst', lead = cs(bd.c);
      bd.rounds.forEach((n, k) => lines.push({ label: `Border ${k + 1}`, row: comp.rows.length + k, end: comp.rows.length + k, text: k ? `Ch 1. ${S[0].toUpperCase() + S.slice(1)} in each st around, with 3 ${S} in the middle st of each corner. ${J} to the first st to join. (${n})` : `${lead}Ch 1, turn. Work round the whole piece: 1 ${S} in each st along the top, ${bd.side} ${S} spaced evenly down each side${ends(bd.side, comp.rows.length - 1)}, and 1 ${S} in each st along the starting chain. In each of the 4 corner sts, work 3 ${S} instead of 1. ${J} to the first st to join. (${n})` }));
    }
    const closed = isClosed(p, comp); let early = false;
    if (stuffs[pi] && closed) { // say when to stuff while the opening is still wide enough
      const top = Math.max(...comp.rows.map(r => r.count)); let r = comp.rows.length - 1; while (r > 1 && comp.rows[r].count < Math.min(18, top / 2)) r--;
      const k = lines.findLastIndex(l => l.row > 0 && (l.end ?? l.row) <= r); if (k > 0 && k < lines.length - 1) { early = true; lines.splice(k + 1, 0, { label: 'Stuffing', text: 'Stuff the piece firmly now, while the opening is still wide enough. Add a little more as you close it.', row: lines[k].row, end: lines[k].end }); }
    }
    const fin = (!stuffs[pi] || early ? '' : closed ? 'Stuff before the opening gets too small to work through. ' : 'Stuff the piece, leaving the end open. ') + (closed && sewn.has(pi) ? 'Fasten off, leaving a long tail. Thread it through the last stitches, pull tight to close, then keep the rest for sewing.' : closed ? 'Fasten off, thread the tail through the last stitches and pull tight to close.' : sewn.has(pi) ? 'Fasten off, leaving a long tail for sewing.' : 'Fasten off and weave in the ends.');
    lines.push({ label: 'Finish', text: fin });
    doc.parts.push({ name: p.name, make: p.pair ? 2 : 1, lines });
  });
  // list exactly the stitches the instructions mention
  const said = [...doc.parts.flatMap(p => p.lines.map(l => l.text)), ...A.used.filter(s => s.custom).map(s => howOf(s, T))].join(' '), names = new Set(said.match(/[A-Za-z][\w-]*/g)?.map(x => x.toLowerCase()));
  const plain = [...sm.values()].filter(s => !s.custom && (s.id !== 'corner' || A.used.some(u => u.id === 'corner')) && names.has(abbrOf(s, T).toLowerCase()) && (s.id === 'sk' || abbrOf(s, T) !== nameOf(s, T).toLowerCase()));
  if (/\bBLO\b/i.test(said)) abbr.items.push(`BLO: back loop only`); if (/\bFLO\b/i.test(said)) abbr.items.push('FLO: front loop only');
  abbr.items.push(...A.used.filter(s => s.custom).map(s => `${abbrOf(s, T)}: ${nameOf(s, T).toLowerCase()}, explained below`));
  abbr.items.push('st: stitch', ...plain.map(s => (s.id === 'sk' ? `${abbrOf(s, T)}: leave the next stitch unworked` : `${abbrOf(s, T)}: ${nameOf(s, T).toLowerCase()}`)));
  // and explain each one, including the plain stitches an increase or a corner is made of
  const need = new Set(A.used.filter(s => s.custom || (abbrOf(s, T).includes(' ') ? said.toLowerCase().includes(abbrOf(s, T).toLowerCase()) : names.has(abbrOf(s, T).toLowerCase()))).map(s => s.id)); for (const s of plain) need.add(s.id);
  const basics = ['sc', 'hdc', 'dc', 'tr', 'dtr', 'ch'].map(id => [id, nameOf(sm.get(id), T).toLowerCase()]).sort((a, b) => b[1].length - a[1].length);
  for (const id of need) { let t = howOf(sm.get(id), T).toLowerCase(); for (const [b, name] of basics) if (t.includes(name)) { need.add(b); t = t.replaceAll(name, ''); } } // a bobble is explained with double crochet, so explain that too
  for (const id of [...need]) for (const b of sm.get(id).out) if (['sc', 'hdc', 'dc', 'tr', 'dtr', 'ch'].includes(b)) need.add(b);
  if (/\bch \d/i.test(said)) need.add('ch'); need.delete('sk');
  how.items.push(...[...sm.values()].filter(s => need.has(s.id)).map(s => `${nameOf(s, T)} (${abbrOf(s, T)}): ${howOf(s, T)}`));
  const eg = doc.parts.flatMap(p => p.lines).map(l => /\[[^\][()]+\] × (\d+)/.exec(l.text)).filter(Boolean).sort((x, y) => x[0].length - y[0].length)[0]; // the shortest repeat in this pattern
  notes.splice(notes.indexOf('[]'), 1, ...(eg ? [`Square brackets mean repeat. For example, ${eg[0]} means: work everything inside the brackets, in order, ${eg[1]} times in total.`] : []));
  const put = A.placed; if (/\) × \d/.test(said)) notes.push('A repeat can hold another repeat. Finish the round brackets the number of times shown, then carry on inside the square brackets.');
  if (put.some(p => p.d > 1)) { const any = design.parts.some(p => p.mode === 'flat'), R = any ? 'row' : 'round'; notes.push(`“2 ${R}s below” is the ${R} under the one you would normally work into. Pull up a tall, loose loop so the stitch reaches without puckering.${put.some(p => p.d > 1 && p.u == null) ? ` Unless it says otherwise, work in front of the ${R}s between, and leave the stitch behind it unworked.` : ''}`); }
  if (put.some(p => p.w === 'fp' || p.w === 'bp')) notes.push('The post is the upright part of a stitch. Around the front post: hook in from the front, behind the post, and out to the front. Around the back post: the other way round, from the back.');
  if (put.some(p => p.w === 'fl' || p.w === 'bl')) notes.push('The top of a stitch looks like a V with two loops. The front loop is the one nearer to you, and the back loop is the one further away.');
  if (put.some(p => p.o > 1)) notes.push('“The st 2 back” is counted backwards from the next stitch you would work into: 1 back is the last one used, 2 back is the one before it.');
  if (/\b[BF]LO\b/.test(said)) notes.push(`The top of a stitch looks like a V with two loops. ${/\bBLO\b/.test(said) ? 'Back loop only (BLO) means go under just the loop further from you. ' : ''}${/\bFLO\b/.test(said) ? 'Front loop only (FLO) means go under just the loop nearer to you.' : ''}`.trim());
  if (design.parts.length > 1) {
    const asm = fixed.map(([i, k]) => { const p = design.parts[i], q = design.parts[k], nm = x => (/\d$/.test(x.name) ? x.name : `the ${x.name.toLowerCase()}`), what = p.pair ? `both ${p.name.toLowerCase()} pieces` : nm(p), S = T === 'UK' ? 'dc' : 'sc';
      const yarnIn = Object.keys(A.yarn).length > 1 ? `With ${design.colors[comps[i].rows.at(-1).c]?.name}, join` : 'Join';
      return p.attach === 'crochet' ? (p.mode === 'flat' && q.mode === 'flat' ? `Place ${what} on ${nm(q)} with matching edges together, checking against the 3D view. ${yarnIn} them with ${S} worked through both edges, then fasten off.` : `Hold the edge of ${what} against ${nm(q)}, checking against the 3D view. ${yarnIn} them with ${S}, going through a stitch on the edge and then under a stitch on ${nm(q)} each time, all the way along. Then fasten off.`) : `Pin ${what} to ${nm(q)}, checking against the 3D view, then sew in place with the tail.`; });
    doc.sections.push({ title: 'Assembly', after: true, items: [...asm, 'Weave in all remaining ends.'] });
  }
  if (T === 'UK') { // more than the stitch names differ
    const uk = s => s.replace(/Yarn over/g, 'Yarn round hook').replace(/yarn over/g, 'yarn round hook').replace(/^Gauge$/, 'Tension').replace(/^Worsted yarn/, 'Aran yarn').replace(/^Fingering yarn/, '4 ply yarn').replace(/^Super bulky yarn/i, 'Super chunky yarn').replace(/^Bulky yarn/, 'Chunky yarn');
    for (const s of doc.sections) { s.title = uk(s.title); s.items = s.items.map(uk); }
  }
  return doc;
}
// How a side count works out against the row ends
const ends = (n, rows) => { const r = n / rows; return Math.abs(r - Math.round(r)) < 0.04 && r > 0.9 ? ` (${Math.round(r)} in each row end)` : r > 0.5 && r < 1 ? ` (1 in each row end, skipping about every ${ordinal(Math.round(1 / (1 - r)))})` : ` (over ${rows} rows)`; };
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 10 > 3 || Math.floor((n % 100) / 10) === 1 ? 0 : n % 10]);

export function toText(doc, md = false) {
  const H = (s, l) => (md ? `${'#'.repeat(l)} ${s}` : l === 1 ? `${s}\n${'='.repeat(s.length)}` : `${s}\n${'-'.repeat(s.length)}`);
  const out = [H(doc.title, 1)]; if (doc.by) out.push(`Designed by ${doc.by}`); if (doc.about) out.push(doc.about); out.push(`Level: ${doc.level}`);
  const sec = s => out.push(`${H(s.title, 2)}\n${md ? '\n' : ''}${s.items.map(i => `- ${i}`).join('\n')}`);
  doc.sections.filter(s => !s.after).forEach(sec);
  for (const p of doc.parts) out.push(`${H(p.name + (p.make > 1 ? ` (make ${p.make})` : ''), 2)}\n${md ? '\n' : ''}${p.lines.map(l => (md ? `- **${l.label}:** ${l.text}${l.note ? ` _${l.note}_` : ''}` : `${l.label}: ${l.text}${l.note ? `\n    Note: ${l.note}` : ''}`)).join('\n')}`);
  doc.sections.filter(s => s.after).forEach(sec);
  return out.join('\n\n') + '\n';
}

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// schema.org data so exported pages can be read by search engines and pattern libraries
export function jsonLd(doc, url) {
  return { '@context': 'https://schema.org', '@type': 'HowTo', name: doc.title, description: doc.about || `A crochet pattern: ${doc.title}`, ...(doc.by ? { author: { '@type': 'Person', name: doc.by } } : {}), ...(url ? { url } : {}),
    keywords: ['crochet pattern', ...doc.tags].join(', '), educationalLevel: doc.level,
    supply: doc.sections[0].items.filter(x => !/hook|needle/.test(x)).map(name => ({ '@type': 'HowToSupply', name })), tool: doc.sections[0].items.filter(x => /hook|needle/.test(x)).map(name => ({ '@type': 'HowToTool', name })),
    step: doc.parts.map(p => ({ '@type': 'HowToSection', name: p.name, itemListElement: p.lines.map(l => ({ '@type': 'HowToStep', name: l.label, text: l.text })) })) };
}

export function toHtml(doc, { image, code, url, charts = [] } = {}) {
  const sec = s => `<section><h2>${esc(s.title)}</h2><ul>${s.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></section>`;
  const desc = esc(doc.about || `A crochet pattern: ${doc.title}`);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.title)} crochet pattern</title>
<meta name="description" content="${desc}"><meta name="generator" content="Hookitect">${doc.by ? `<meta name="author" content="${esc(doc.by)}">` : ''}<meta name="keywords" content="${esc(['crochet pattern', ...doc.tags].join(', '))}">
<meta property="og:type" content="article"><meta property="og:title" content="${esc(doc.title)}"><meta property="og:description" content="${desc}">
<script type="application/ld+json">${JSON.stringify(jsonLd(doc, url)).replace(/</g, '\\u003c')}</script>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:24px 16px;color:#2c1a30;background:#fff}h1{font-size:2.2rem;line-height:1.1;margin:.6em 0 .2em}h2{font-size:1.2rem;margin:1.6em 0 .4em;break-after:avoid}li,small{break-inside:avoid}dl div:first-child,dl div:nth-child(2){break-after:avoid}img{width:100%;border-radius:12px}ul{padding-left:1.2em;margin:0}figure{margin:0;break-inside:avoid}figure svg{display:block;width:100%;height:auto;max-height:22cm}figcaption{font-weight:650}dl{margin:0}dl div{display:grid;grid-template-columns:8.5rem 1fr;gap:12px;padding:7px 0;border-top:1px solid #e6dfe8;break-inside:avoid}dt{font-weight:650}dd{margin:0}small{color:#6b5a70}code{overflow-wrap:anywhere;font-size:11px}</style></head><body>
${image ? `<img src="${image}" alt="3D view of ${esc(doc.title)}">` : ''}<h1>${esc(doc.title)}</h1><p>${doc.by ? `Designed by ${esc(doc.by)}. ` : ''}${esc(doc.about)} Level: ${doc.level}.</p>
${doc.sections.filter(s => !s.after).map(sec).join('')}
${doc.parts.map(p => `<section><h2>${esc(p.name)}${p.make > 1 ? ` (make ${p.make})` : ''}</h2><dl>${p.lines.map(l => `<div><dt>${esc(l.label)}</dt><dd>${esc(l.text)}${l.note ? `<br><small>${esc(l.note)}</small>` : ''}</dd></div>`).join('')}</dl></section>`).join('')}
${doc.sections.filter(s => s.after).map(sec).join('')}
${charts.map((c, i) => `<section>${i ? '' : '<h2>Chart</h2>'}<figure>${c.name ? `<figcaption>${esc(c.name)}</figcaption>` : ''}${c.svg}</figure></section>`).join('')}
${code ? `<section><h2>Open this design in Hookitect</h2><p>${url ? `<a href="${esc(url)}">Open the 3D design</a>, or paste this code:` : 'Paste this code:'}</p><code>${esc(code)}</code></section>` : ''}</body></html>`;
}
