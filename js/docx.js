// Reads the words out of a Word file (.docx), which is a zip of XML. Table cells are kept apart with tabs.
const u16 = (v, i) => v.getUint16(i, true), u32 = (v, i) => v.getUint32(i, true);
async function entry(u, want) {
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength); let e = u.length - 22; while (e >= 0 && u32(v, e) !== 0x06054b50) e--; if (e < 0) return null;
  let at = u32(v, e + 16); for (let n = u16(v, e + 10); n > 0 && at + 46 <= u.length && u32(v, at) === 0x02014b50; n--) {
    const how = u16(v, at + 10), size = u32(v, at + 20), full = u32(v, at + 24), nl = u16(v, at + 28), name = new TextDecoder().decode(u.subarray(at + 46, at + 46 + nl)), off = u32(v, at + 42);
    if (name === want) { if (full > 60e6) throw new Error('This file is too big to read here.'); const s = off + 30 + u16(v, off + 26) + u16(v, off + 28), raw = u.subarray(s, s + size); return how === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
    at += 46 + nl + u16(v, at + 30) + u16(v, at + 32);
  }
  return null;
}
const plain = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
export async function docxText(u) {
  const raw = await entry(u, 'word/document.xml'); if (!raw) throw new Error('This isn’t a Word document this can read. Save it as a PDF, or copy the text and paste it here.');
  const xml = new TextDecoder().decode(raw); let out = '', cell = 0, n = 0;
  // numbered lists don't store their numbers, so a list of rounds gets them back
  for (const m of xml.matchAll(/<w:(t|tab|br|cr|p|tc|tr|tbl|delText|numPr)\b([^>]*?)(\/)?>(?:([^<]*)<\/w:t>)?|<\/w:(p|tc|tr|tbl)>/g)) {
    const [, open, , self, text, close] = m;
    if (open === 't') out += plain(text || ''); else if (open === 'tab') out += '\t'; else if (open === 'br' || open === 'cr') out += cell ? ' ' : '\n';
    else if (open === 'numPr' && !cell) out += `${++n}. `; else if (open === 'tc' && !self) cell++; else if (close === 'tc') { cell--; out = `${out.trimEnd()}\t`; } else if (close === 'p') out += cell ? ' ' : '\n'; else if (close === 'tr') out = `${out.replace(/\t$/, '')}\n`; else if (close === 'tbl') out += '\n';
  }
  return out.replace(/[ \u00a0]+/g, ' ');
}
