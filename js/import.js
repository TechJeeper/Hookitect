// Importing written patterns: choose a file, paste or give a web address, check what was understood,
// then make it a design. Files and pasted text are read here, in the browser, and never uploaded.
import { h, svg, I, dialog, toast } from './ui.js';
import { formatSeq } from './notation.js';
import { stitchMap, abbrOf } from './stitches.js';
import { pdfText } from './pdf.js';
import { readPage, pageUrl, pageText } from './web.js';
import { readPattern, toDesign, looksWritten } from './reader.js';
import { MOST } from './codec.js';

const btn = (label, onclick, cls, extra = {}) => h('button', { onclick, class: cls, ...extra }, label);
const some = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const MARK = { ok: 'Read', check: 'Check', guess: 'Approximate' };
const worked = p => { let n = 0; const all = []; for (const r of p.rows) { const more = r.loop ? all.slice(-r.loop).reduce((a, x) => a + x, 0) * r.x : r.x; all.push(r.loop ? 0 : r.x); n += more; } return n; };
const clean = name => name.replace(/\.[a-z]{2,4}$/i, '').replace(/^\d{5,}[_\s-]*/, '').replace(/[_-]+/g, ' ').replace(/\bv?\d{6,}\b/g, '').replace(/\s+/g, ' ').replace(/\s*\(?\b\d\)?\s*$/, '').trim().slice(0, 80);
const nice = t => t && t.length < 50 && /[a-z]{3}/i.test(t) && !/[:.|%()]|gauge|\bsize|\bnote\b|materials?\b|instructions|abbreviat|designed by|skein|version|dimension|contact|^(?:light|medium|(?:super )?bulky|experienced|easy|beginner|intermediate|coral|body|worsted|fine)$|cotton \d/i.test(t);
// People name their files well. Names from shops are often codes, so there the title inside the file is better.
const wordsOf = t => t.toLowerCase().match(/[a-z]{4,}/g) || [];
const titleFor = (title, file) => { const own = clean(file), code = /\d{4,}|^\S*$/.test(own) || !/[ ]/.test(file.trim()) && /-/.test(file); return nice(title) && (code || !wordsOf(own).length || wordsOf(own).some(w => wordsOf(title).includes(w))) ? title : own; };

async function textOf(file) {
  if (file.size > 80e6) throw new Error('That file is over 80 MB, which is too big to read here.');
  const u = new Uint8Array(await file.arrayBuffer()), head = String.fromCharCode(...u.slice(0, 1024));
  if (head.includes('%PDF-')) { const { text, title } = await pdfText(u); return { text, name: titleFor(title, file.name) }; }
  if (head.startsWith('PK')) { const { docxText } = await import('./docx.js'); return { text: await docxText(u), name: clean(file.name) }; }
  if (u[0] === 0xd0) throw new Error('Old Word files (.doc) can’t be read. Save it as .docx or PDF, or copy the text and paste it here.');
  if (u[0] === 0x89 || (u[0] === 0xff && u[1] === 0xd8) || /^(?:GIF8|RIFF)/.test(head)) throw new Error('Pictures of patterns can’t be read. Type or paste the rows instead.');
  const enc = u[0] === 0xff && u[1] === 0xfe ? 'utf-16le' : u[0] === 0xfe && u[1] === 0xff ? 'utf-16be' : 'utf-8', text = new TextDecoder(enc).decode(u);
  if (text.slice(0, 2000).includes('\0')) throw new Error('This kind of file can’t be read. Use a PDF, Word or text file.');
  if (/^\s*(?:<!doctype html|<html|<head|<body|<table)/i.test(text)) { const page = new DOMParser().parseFromString(text, 'text/html'), own = page.title.trim(); return { text: pageText(page.body), name: nice(own) ? own : clean(file.name) }; }
  return { text, name: clean(file.name) };
}

async function webOf(url) { const r = await readPage(url); if (!r.pdf) return { ...r, web: true }; const { text, title } = await pdfText(r.pdf); return { text, name: titleFor(title, r.name || 'pattern') }; }

// `app` gives { open(design), thumb(key, make) }
export function importDialog(app, { file, text = '', url = '' } = {}) {
  const err = h('p', { class: 'err', role: 'alert', hidden: true }), fail = e => { console.error(e); busy.hidden = true; err.textContent = e.friendly === false ? 'Something went wrong reading that.' : e.message; err.hidden = false; err.scrollIntoView({ block: 'center' }); };
  const busy = h('p', { class: 'busy', role: 'status', hidden: true }, 'Reading the pattern…'), ta = h('textarea', { rows: 7, id: 'pattern-in', 'aria-label': 'Pattern text', value: text, placeholder: 'Round 1: 6 sc in magic ring (6)\nRound 2: 2 sc in each st (12)\nRound 3: *1 sc, inc* repeat around (18)' });
  const getting = 'Getting the page. This can take a few seconds…', take = async (job, msg = 'Reading the pattern…') => { if (!busy.hidden) return; err.hidden = true; busy.textContent = msg; busy.hidden = false; await new Promise(r => setTimeout(r, 30)); try { const { text: t, name, web: page } = await job(), read = size => { const r = readPattern(t, { size, name }); if (page && name && r.parts.length === 1) r.parts[0].name = name.slice(0, 40); return r; }; // headings near a lone pattern on a web page are rarely its name
    const first = read(0); if (!first.parts.length) throw new Error(nothing(first)); if (dlg.open) { dlg.close(); review(app, read, first, name); } } catch (e) { fail(e); } };
  const fi = h('input', { type: 'file', accept: '.pdf,.docx,.txt,.md,.csv,.htm,.html,application/pdf,text/plain', hidden: true, onchange: () => fi.files[0] && take(() => textOf(fi.files[0])) });
  const pick = h('button', { class: 'dropbox', onclick: () => { fi.value = ''; fi.click(); }, ondragover: e => { e.preventDefault(); pick.classList.add('over'); }, ondragleave: () => pick.classList.remove('over'), ondrop: e => { e.preventDefault(); e.stopPropagation(); pick.classList.remove('over'); const f = e.dataTransfer?.files[0]; if (f) take(() => textOf(f)); } }, svg(I.plus), h('b', {}, 'Choose a PDF, Word or text file'), matchMedia('(pointer:fine)').matches && h('small', {}, 'or drop it here'));
  const web = h('input', { type: 'url', id: 'pattern-url', 'aria-label': 'Web address of the pattern', placeholder: 'https://', value: url, autocomplete: 'off', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); fetchIt(); } } });
  const fetchIt = () => { const u = pageUrl(web.value); if (!u) { fail(new Error(web.value.trim() ? 'That isn’t a full web address. It should look like https://example.com/pattern.' : 'Put the address of the pattern’s page in the box first.')); web.focus(); return; } take(() => webOf(u), getting); };
  const dlg = dialog('Import a pattern', [h('p', { class: 'sub' }, 'Turn a written pattern into a 3D design you can change. US and UK terms both work.'), pick, fi, busy, err, h('h3', {}, 'Or use a web page'), h('div', { class: 'weburl' }, web, btn('Get page', () => fetchIt())), h('p', { class: 'sub fine' }, 'Some sites have to be fetched by Jina Reader, a free outside service. It sees the address you enter, so only use public pages.'), h('h3', {}, 'Or paste the rows'), ta,
    h('p', { class: 'sub fine' }, 'Files and pasted rows stay on your device. Charts, photos and knitting patterns can’t be read. Please follow the designer’s terms: most patterns you buy or download are for your own use, so don’t share them as your own.')],
  [btn('Read these rows', () => (ta.value.trim() ? take(async () => ({ text: /<t[dr]\b/i.test(ta.value) ? pageText(new DOMParser().parseFromString(ta.value, 'text/html').body) : ta.value, name: '' })) : (fail(new Error('Paste some rows in the box first.')), ta.focus())), 'primary')], { w: 640 });
  if (url) fetchIt(); else if (file) take(() => textOf(file)); else if (text) take(async () => ({ text, name: '' })); return dlg;
}
function nothing(r) {
  if (r.knit) return 'This looks like a knitting pattern. Hookitect only builds crochet.';
  if (r.chart) return 'The rows of this pattern are in a chart, which can’t be read. If it also has written rows, paste them here.';
  return 'No crochet rows were found. Rows need a number, such as “Round 1:” or “Row 2.”, followed by the stitches. Charts can’t be read.';
}

function review(app, read, first, name) {
  let r = first, use = new Set(), title = name || r.title, sm; const key = Math.random().toString(36).slice(2);
  const box = h('div', { class: 'imp' }), go = btn('Open as a new design', () => finish(), 'primary'), chosen = () => [...use].sort((a, b) => a - b);
  const fresh = () => { use = new Set(r.parts.map((_, i) => i).slice(0, MOST.parts)); sm = stitchMap({ custom: r.custom }); };
  const say = seq => formatSeq(seq, id => (sm.get(id) ? abbrOf(sm.get(id), r.terms) : id)) || 'nothing';
  const finish = () => {
    const { design, left, cut } = toDesign(r, chosen()); design.title = (title.trim() || 'Imported pattern').slice(0, 80); dlg.close(); app.open(design);
    toast([`Imported ${some(design.parts.length, 'part')}`, left && `${some(left, 'copy', 'copies')} left out, ${MOST.parts} parts is the most`, cut && `very long parts were cut at ${MOST.rows} rows`].filter(Boolean).join('. '));
  };
  const line = (row, p) => h('div', { class: `irow ${row.status}` }, h('div', { class: 'il' }, h('b', {}, row.label || 'Then'), h('span', { class: 'tag' }, MARK[row.status])),
    h('div', {}, h('p', { class: 'was' }, row.src || 'Same again'), h('p', { class: 'now' }, row.loop ? `Repeat the last ${row.loop} rows ${some(row.x, 'more time')}` : [h('code', {}, say(row.seq)), row.x > 1 && ` for ${row.x} ${p.mode === 'flat' ? 'rows' : 'rounds'}`, row.sts > 0 && h('span', { class: 'cnt' }, `${row.sts} sts`)]), row.status !== 'ok' && row.why && h('p', { class: 'why' }, row.why)));
  const start = p => (p.form === 'square' ? 'Worked as a square from the middle' : p.start.ch ? `Starts with a ring of ${p.start.ch} chains` : p.start.type === 'ring' ? `Starts with ${p.start.n} in a ring` : p.start.type === 'tube' ? `Starts with a loop of ${p.start.n}` : `Starts with a chain for ${some(p.start.n, 'stitch', 'stitches')}`);
  let pic; const preview = h('div', { class: 'ipic', role: 'img' });
  const redraw = () => { clearTimeout(pic); go.disabled = !use.size; preview.classList.add('wait'); pic = setTimeout(() => { if (!dlg.open) return; const now = chosen(); let u; try { u = now.length && app.thumb(`imp${key}${r.size}:${now}`, () => toDesign(r, now).design); } catch (e) { console.error(e); } preview.classList.remove('wait'); preview.replaceChildren(u ? h('img', { src: u, alt: '' }) : h('span', {}, now.length ? 'No preview' : 'Choose a part')); preview.setAttribute('aria-label', u ? 'Preview of the chosen parts' : 'No preview'); }, 60); };
  const draw = () => {
    const c = { ok: 0, check: 0, guess: 0 }; for (const p of r.parts) for (const x of p.rows) c[x.status]++;
    const all = c.ok + c.check + c.guess, off = c.check + c.guess, part = (p, i) => {
      const n = p.rows.filter(x => x.status !== 'ok').length, id = `imp-${i}`, cb = h('input', { type: 'checkbox', id, checked: use.has(i), onchange: () => { if (cb.checked && use.size >= MOST.parts) { cb.checked = false; toast(`A design holds ${MOST.parts} parts at most.`); return; } if (cb.checked) use.add(i); else use.delete(i); redraw(); } });
      const list = h('div', { class: 'irows' }); let only = false;
      const fill = () => list.replaceChildren(h('p', { class: 'sub' }, `${start(p)}, ${p.mode === 'flat' ? 'then back and forth' : p.join ? 'then in joined rounds' : 'then in a spiral'}.`, p.notes.length > 0 && ` ${p.notes.length === 1 ? `Row ${p.notes[0]} wasn’t` : `Rows ${p.notes.slice(0, 12).join(', ')}${p.notes.length > 12 ? ' and more' : ''} weren’t`} found in the text.`), ...(n && n < p.rows.length && p.rows.length > 6 ? [btn(only ? 'Show every row' : `Show only the ${n} to check`, () => { only = !only; fill(); }, 'small')] : []), ...p.rows.filter(x => !only || x.status !== 'ok').map(x => line(x, p)));
      const det = h('details', { ontoggle: () => { if (det.open && !list.childElementCount) fill(); } }, h('summary', {}, h('span', { class: 'pn' }, p.name, p.make > 1 && ` (make ${p.make})`), h('span', { class: `sum${n ? ' some' : ''}` }, `${some(worked(p), p.mode === 'flat' ? 'row' : 'round')}${n ? `, ${n} to check` : ''}`)), list);
      return h('div', { class: 'ipart' }, h('label', { htmlFor: id, class: 'pick1' }, cb, h('span', { class: 'vh' }, `Import ${p.name}`)), det);
    };
    const gone = r.parts.reduce((a, p) => a + p.notes.length, 0), notes = [!r.saidGauge && 'No gauge was found, so a usual one for this yarn is used. Sizes will be rough until you set yours.', r.terms === 'UK' && 'Read as UK terms.', r.twice && 'This file has the pattern twice, in UK and in US terms. The US version is used.', gone > 0 && `${some(gone, 'numbered row')} couldn’t be found in the text. Open a part to see which.`, ...(r.asked || []).map(x => `The pattern asks for ${x.n} of ${x.name}. ${x.make} are placed here, and you can duplicate more.`), r.knit && 'Part of this looks like knitting, which was left out.', r.chart && 'Some of this pattern is in a chart, which can’t be read.', r.skipped.length > 0 && `Couldn’t make sense of: ${r.skipped.slice(0, 6).join(', ')}${r.skipped.length > 6 ? ' and more' : ''}.`, r.parts.length > MOST.parts && `A design holds ${MOST.parts} parts, so the first ${MOST.parts} are ticked.`, r.layers && 'This is interlocking crochet, two layers worked at once. Hookitect draws one layer, so use the original wording in each row’s note as your guide.', r.from > 1 && !r.layers && `This starts at ${r.parts[0]?.mode === 'flat' ? 'row' : 'round'} ${r.from}, so it carries on from another file. A plain loop of stitches stands in for the work you already have.`].filter(Boolean);
    box.replaceChildren(...[h('div', { class: 'itop' }, preview, h('div', { class: 'form' }, h('label', {}, 'Title', h('input', { value: title, maxlength: 80, oninput: e => { title = e.target.value; } })),
      r.sizes > 1 && h('label', {}, 'Size', h('select', { onchange: e => { r = read(+e.target.value); fresh(); draw(); } }, Array.from({ length: r.sizes }, (_, i) => h('option', { value: String(i), selected: i === r.size }, r.sizeNames[i] || `Size ${i + 1} of ${r.sizes}`)))),
      h('div', { class: 'score' }, h('div', { class: 'meter', 'aria-hidden': 'true' }, ['ok', 'check', 'guess'].map(k => c[k] > 0 && h('i', { class: k, css: { 'flex-grow': c[k] } }))), h('p', {}, h('b', {}, off ? `${c.ok.toLocaleString()} of ${some(all, 'row')} read cleanly.` : `All ${some(all, 'row')} read cleanly.`), c.check > 0 && ` ${c.check} to check.`, c.guess > 0 && ` ${c.guess} approximate.`)))),
    off > 0 && h('p', { class: 'sub' }, 'Rows marked Check may have details missing. Approximate rows only keep the stitch count where the pattern gives one. Both keep the original wording in the row’s note, so you can fix them in the design.'),
    notes.map(t => h('p', { class: 'inote' }, t)), h('h3', {}, 'Parts to bring in'), r.parts.map(part), r.parts.length > 1 && h('p', { class: 'sub fine' }, 'Parts are placed apart. Put them together afterwards with Move.')].flat().filter(Boolean)); redraw();
    const d = box.querySelector('details'); if (r.parts.length === 1 && d) d.open = true;
  };
  const dlg = dialog('Check the pattern', box, [go, btn('Back', () => { dlg.close(); importDialog(app); })], { w: 780, onclose: () => clearTimeout(pic) });
  fresh(); draw(); return dlg;
}
export { looksWritten };
