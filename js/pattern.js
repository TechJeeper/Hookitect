// Written pattern generator: one structured document, rendered as text, Markdown or HTML.
import { stitchMap, abbrOf, nameOf, howOf, YARNS, BASES } from './stitches.js';
import { compilePart, layoutPart, unitSize } from './engine.js';

const inch = cm => cm / 2.54;
const f1 = n => (Math.round(n * 10) / 10).toString();
export const dim = cm => `${f1(cm)} cm / ${f1(inch(cm))} in`;
const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;

export function analyse(design, compiled) {
  const sm = stitchMap(design), comps = compiled || design.parts.map(p => compilePart(p, sm));
  const { w } = unitSize(design.gauge), used = new Map(), yarn = {}; let stitches = 0;
  comps.forEach((c, i) => {
    const m = design.parts[i].pair ? 2 : 1;
    for (const [k, v] of Object.entries(c.yarn)) yarn[k] = (yarn[k] || 0) + (v * w * m) / 100;
    for (const r of c.rows) { stitches += r.count * m * (r.no ? 1 : 0); for (const t of r.tokens) for (const s of t.g || [t]) if (t.n) used.set(s.s, sm.get(s.s)); }
  });
  const list = [...used.values()], lv = list.some(s => s.custom) || list.some(s => ['fpdc', 'bpdc', 'pop', 'cl', 'dtr', 'lpst'].includes(s.id)) ? 2 : list.some(s => s.level === 2 || s.id === 'bob' || s.id === 'tr') || design.parts.length > 3 ? 1 : 0;
  return { sm, comps, used: list, yarn, stitches, level: ['Beginner', 'Easy', 'Intermediate'][lv] };
}

const turnCh = r => { const h = r.h; return h <= 0.5 ? 0 : h <= 1 ? 1 : h <= 1.6 ? 2 : h <= 2 ? 3 : h <= 3 ? 4 : 5; };

function seqText(r, design, sm, { ring, cont }) {
  const T = design.terms, a = id => abbrOf(sm.get(id), T);
  const toks = r.tokens.filter(t => t.n > 0);
  const one = t => {
    const c = t.c != null && t.c !== r.c ? ` in ${design.colors[t.c].name}` : '';
    return `${t.n > 1 ? t.n + ' ' : ''}${a(t.s)}${c}`;
  };
  if (toks.length === 1 && !toks[0].g) {
    const t = toks[0], d = sm.get(t.s), c = t.c != null && t.c !== r.c ? ` in ${design.colors[t.c].name}` : '';
    if (ring) return `${t.n} ${a(t.s)}${c} into the ring`;
    if (d.use === 1 && t.n === r.avail) return `${a(t.s)}${c} in each st ${cont}`;
    return `${one(t)}${d.use > 1 && t.n > 1 && r.used === r.avail ? ` ${cont}` : ''}`;
  }
  const s = toks.map(t => (t.g ? (t.n === 1 ? t.g.map(one).join(', ') : `[${t.g.map(one).join(', ')}] × ${t.n}`) : one(t))).join(', ');
  return ring ? `into the ring: ${s}` : s;
}

export function buildPattern(design, analysis) {
  const A = analysis || analyse(design), { sm, comps } = A, T = design.terms, g = design.gauge;
  const doc = { title: design.title, by: design.by, about: design.about, tags: design.tags, level: A.level, stitches: A.stitches, sections: [], parts: [] };
  const totalYarn = Object.values(A.yarn).reduce((a, b) => a + b, 0);
  doc.metres = totalYarn * 1.1;
  const sizes = design.parts.map((p, i) => { const s = layoutPart(comps[i], p, g).size; return s.flat ? `${dim(s.w)} wide, ${dim(s.h)} tall` : s.h < s.d * 0.12 ? `${dim(s.d)} across` : `${dim(s.d)} across, ${dim(s.h)} tall`; });
  doc.sizes = sizes;
  const stuffed = design.parts.some(p => p.stuff > 0.25), spiral = design.parts.some(p => p.mode === 'round' && p.join === 'spiral');
  const Y = YARNS[g.yarn];
  doc.sections.push({ title: 'Materials', items: [
    ...design.colors.map((c, i) => [c, A.yarn[i]]).filter(x => x[1] > 0.05).map(([c, m]) => `${Y.name} yarn (weight ${Y.id}) in ${c.name}: about ${Math.ceil(m * 1.1)} m / ${Math.ceil(m * 1.1 * 1.0936)} yd`),
    `${g.hook} mm crochet hook`, ...(stuffed ? ['Toy stuffing'] : []), ...(spiral ? ['Stitch marker'] : []), 'Yarn needle and scissors'] });
  doc.sections.push({ title: 'Gauge', items: [`${f1(g.st)} stitches and ${f1(g.rows)} rows of ${T === 'UK' ? 'double' : 'single'} crochet = 10 cm / 4 in`] });
  doc.sections.push({ title: 'Finished size', items: design.parts.map((p, i) => (design.parts.length > 1 ? `${p.name}: ${sizes[i]}` : sizes[i])) });
  const base = new Set(A.used.map(s => s.id));
  doc.sections.push({ title: `Abbreviations (${T} terms)`, items: ['st: stitch', ...A.used.filter(s => !s.custom).map(s => `${abbrOf(s, T)}: ${nameOf(s, T).toLowerCase()}`), ...(base.has('slst') || !design.parts.some(p => p.join === 'join' && p.mode === 'round') ? [] : [`${T === 'UK' ? 'ss' : 'slst'}: slip stitch`]), ...(base.has('ch') ? [] : ['ch: chain'])] });
  const special = A.used.filter(s => s.custom || !['ch', 'slst', 'sc', 'hdc', 'dc', 'tr', 'sk'].includes(s.id));
  if (special.length) doc.sections.push({ title: 'Special stitches', items: special.map(s => `${nameOf(s, T)} (${abbrOf(s, T)}): ${howOf(s, T)}`) });
  const notes = [];
  if (spiral) notes.push('Work in a continuous spiral. Move a stitch marker to the first stitch of every round.');
  if (design.parts.some(p => p.join === 'join' || p.mode === 'flat')) notes.push('Starting chains do not count as a stitch. Work the first stitch at the base of the chain.');
  notes.push('Numbers in brackets at the end of a line are the stitch count.');
  doc.sections.push({ title: 'Notes', items: notes });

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
      else if (p.join === 'join') core = `${t ? `Ch ${t}. ` : ''}${core}. Slst to the first st to join`.replace('Slst', T === 'UK' ? 'Ss' : 'Slst');
      const left = r.avail - r.used, tail = !ring && left > 0 ? `. Leave ${plural(left, 'st')} unworked` : '';
      core = core.charAt(0).toUpperCase() + core.slice(1);
      body.push({ no: r.no, lead, text: `${core}${tail}. (${r.count})`.replace(/\.\./g, '.'), sig: (r.no === 1 ? '^' : '') + core + tail + r.count + '|' + r.c, bare: bare + tail + r.count + '|' + r.c, note: r.note && !(body.at(-1)?.item === r.item) ? r.note : '', item: r.item, loop: r.loop, src: r.src, copy: r.copy, count: r.count, prevC });
    }
    const st = p.start, c0 = comp.rows[1]?.c ?? 0;
    const intro = multi ? `With ${cname(c0)}, ` : '';
    let start;
    if (st.type === 'ring') start = `${intro}make a magic ring.`;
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
          lines.push({ label: `${R}s ${b.no}–${body[j - 1].no}`, text: `Repeat ${len > 1 ? `${R}s ${src[0].no}–${src.at(-1).no}` : `${R} ${src[0].no}`} ${copies > 1 ? `${copies} more times` : 'once more'}${len > 1 && src.some(x => x.lead) ? ', keeping the colour sequence' : ''}. (${body[j - 1].count})`.replace('colour', T === 'UK' ? 'colour' : 'color'), row: b.no, end: body[j - 1].no });
          colour = body[j - 1].prevC; i = j; continue;
        }
      }
      let j = i + 1; while (j < body.length && body[j].sig === b.sig && !body[j].lead && !body[j].note && body[j].loop === b.loop) j++;
      lines.push({ label: j - i > 1 ? `${R}s ${b.no}–${body[j - 1].no}` : `${R} ${b.no}`, text: b.lead + b.text, note: b.note, row: b.no, end: body[j - 1].no }); i = j;
    }
    const last = comp.rows.at(-1), closed = !flat && p.stuff > 0.25 && last.count <= 8 && comp.rows.length > 4;
    const fin = (p.stuff > 0.25 ? 'Stuff before the opening gets too small to work through. ' : '') + (closed ? 'Fasten off, thread the tail through the last stitches and pull tight to close.' : design.parts.length > 1 ? 'Fasten off, leaving a long tail for sewing.' : 'Fasten off and weave in the ends.');
    lines.push({ label: 'Finish', text: fin });
    doc.parts.push({ name: p.name, make: p.pair ? 2 : 1, lines });
  });
  if (design.parts.length > 1) {
    const asm = design.parts.map((p, i) => ({ p, i })).slice(1).map(({ p }) => `Pin ${p.pair ? `both ${p.name.toLowerCase()} pieces` : `the ${p.name.toLowerCase()}`} in place, checking against the 3D view, then sew with the tail.`);
    doc.sections.push({ title: 'Assembly', after: true, items: [...asm, 'Weave in all remaining ends.'] });
  }
  return doc;
}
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

export function toHtml(doc, { image, code, url } = {}) {
  const sec = s => `<section><h2>${esc(s.title)}</h2><ul>${s.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></section>`;
  const desc = esc(doc.about || `A crochet pattern: ${doc.title}`);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.title)} crochet pattern</title>
<meta name="description" content="${desc}"><meta name="generator" content="Hookitect">${doc.by ? `<meta name="author" content="${esc(doc.by)}">` : ''}<meta name="keywords" content="${esc(['crochet pattern', ...doc.tags].join(', '))}">
<meta property="og:type" content="article"><meta property="og:title" content="${esc(doc.title)}"><meta property="og:description" content="${desc}">
<script type="application/ld+json">${JSON.stringify(jsonLd(doc, url)).replace(/</g, '\\u003c')}</script>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:24px 16px;color:#2c1a30;background:#fff}h1{font-size:2.2rem;line-height:1.1;margin:.6em 0 .2em}h2{font-size:1.2rem;margin:1.6em 0 .4em}img{width:100%;border-radius:12px}ul{padding-left:1.2em;margin:0}dl{margin:0}dl div{display:grid;grid-template-columns:8.5rem 1fr;gap:12px;padding:7px 0;border-top:1px solid #e6dfe8;break-inside:avoid}dt{font-weight:650}dd{margin:0}small{color:#6b5a70}code{overflow-wrap:anywhere;font-size:11px}</style></head><body>
${image ? `<img src="${image}" alt="3D view of ${esc(doc.title)}">` : ''}<h1>${esc(doc.title)}</h1><p>${doc.by ? `Designed by ${esc(doc.by)}. ` : ''}${esc(doc.about)} Level: ${doc.level}.</p>
${doc.sections.filter(s => !s.after).map(sec).join('')}
${doc.parts.map(p => `<section><h2>${esc(p.name)}${p.make > 1 ? ` (make ${p.make})` : ''}</h2><dl>${p.lines.map(l => `<div><dt>${esc(l.label)}</dt><dd>${esc(l.text)}${l.note ? `<br><small>${esc(l.note)}</small>` : ''}</dd></div>`).join('')}</dl></section>`).join('')}
${doc.sections.filter(s => s.after).map(sec).join('')}
${code ? `<section><h2>Open this design in Hookitect</h2><p>${url ? `<a href="${esc(url)}">Open the 3D design</a>, or paste this code:` : 'Paste this code:'}</p><code>${esc(code)}</code></section>` : ''}</body></html>`;
}
