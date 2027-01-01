// Patterns come laid out in every possible way: tables, numbers in a column of their own, one cell to a line, headings in words.
// relay() rewrites all of those as plain "Round 1: 6 sc in ring (6)" lines. The reader tries both and keeps whichever reads better,
// so a wrong guess here never spoils a pattern that was fine as it was. Gives null when there is nothing to rewrite.
const ONES = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const WORD = '(?:rounds?|rnds?|rows?|rds?)', TO = '\\s*(?:-|–|—|to|and|&)\\s*', NUMS = Object.keys(ONES).join('|');
const STITCH = /\b(?:\d*(?:fp|bp)?(?:sc|hdc|dc|tr|htr|dtr|ch|inc|dec|incr|decr)\d*(?:tog)?s?|sts?|stitch(?:es)?|crochet|chains?|mr|magic|ring|sl ?st|bobbles?|popcorns?|shells?|puffs?|clusters?|picots?|repeat|rep|skip)\b/i;
// a cell holding nothing but which round it is: "1", "Rnd 2", "R3", "4-6", "5."
const LAB = new RegExp(`^\\W{0,2}(${WORD}|r)?\\.?\\s*#?\\s*(\\d{1,3})(?:${TO}(?:${WORD}|r)?\\s*(\\d{1,3}))?\\s*[.:)\\]]?$`, 'i');
const TALLY = /^[([]?\s*=?\s*(\d{1,4})\s*(?:sts?|stitch(?:es)?|sc|dc|hdc|tr)?\.?\s*[)\]]?$/i;
const HEADER = { no: new RegExp(`^(?:${WORD}|r|#|no\\.?|nr\\.?|number|step)(?:\\s*(?:#|no\\.?|number))?$`, 'i'), what: /instruction|pattern|direction|description|what to do|^stitches worked|^how\b|^work\b/i, part: /^(?:parts?|section|piece|component|body ?part)$/i, sum: /count|total|^(?:sts?|stitch(?:es)?)\b|^\(?sts?\)?$|^#? ?of st/i, colour: /^(?:colou?rs?|yarn)$/i };
const headed = c => Object.keys(HEADER).find(k => HEADER[k].test(c.trim()));

const say = (lab, word, body, sum) => `${lab[1] && lab[1].length > 1 ? lab[1] : word} ${lab[2]}${lab[3] ? `-${lab[3]}` : ''}: ${body.trim()}${sum && !/[([]\s*=?\s*\d+[^()[\]]*[)\]]\s*\.?\s*$/.test(body) ? ` (${sum})` : ''}`;

// One line of a spreadsheet saved as text, where commas inside quotes belong to the cell
const cut = (l, d) => { const o = ['']; let q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (c === '"') { if (q && l[i + 1] === '"') { o[o.length - 1] += c; i++; } else q = !q; } else if (c === d && !q) o.push(''); else o[o.length - 1] += c; } return o; };

// "1 | 6 sc in ring | 6", with pipes, tabs, wide gaps or commas between cells
function tables(lines) {
  let heads = null, word = 'Round', hits = 0, cur = null; const out = [];
  const flush = () => { if (cur) out.push(say(cur.lab, word, cur.body, cur.sum)); cur = null; };
  const csv = [',', ';'].find(d => lines.some(l => { const c = cut(l, d); return c.length > 1 && c.length < 12 && c.filter(headed).length > 1 && c.some(x => HEADER.no.test(x.trim())); })); let piece = '';
  const split = l => { const c = csv && l.includes(csv) ? cut(l, csv) : /\|/.test(l) ? l.replace(/^\s*\||\|\s*$/g, '').split('|') : /\t/.test(l) ? l.split('\t') : / {3,}/.test(l.trim()) ? l.trim().split(/ {3,}/) : /^\s*"?(?:[a-z]+ ?)?\d{1,3}"?\s*[,;]\s*"/i.test(l) ? [...l.matchAll(/"((?:[^"]|"")*)"|([^,;]+)/g)].map(m => m[1] ?? m[2]) : null; return c && c.map(x => x.replace(/\*\*|__|<br ?\/?>/g, ' ').trim()); };
  for (const l of lines) {
    const cells = split(l);
    if (!cells) { if (cur && l.trim() && !new RegExp(`^\\W*(?:${WORD}|r)\\s*\\d`, 'i').test(l) && STITCH.test(l) && !cur.done) { cur.body += ` ${l.trim()}`; continue; } flush(); out.push(l); continue; }
    if (cells.every(c => /^:?-*:?$/.test(c))) { if (cur) cur.done = true; continue; }
    const kinds = cells.map(headed); if (kinds.filter(Boolean).length > 1 && !cells.some(c => LAB.test(c))) { flush(); heads = kinds; const i = kinds.indexOf('no'); if (i >= 0) word = /^r[ou]*w/i.test(cells[i]) ? 'Row' : 'Round'; continue; }
    if (csv && cells[0] && !cells.slice(1).some(Boolean) && !LAB.test(cells[0]) && !STITCH.test(cells[0])) { flush(); out.push('', `${cells[0].replace(/\s*:$/, '')}:`, ''); continue; }
    const fit = heads && heads.length === cells.length ? heads : null, n = fit ? fit.indexOf('no') : cells.findIndex(c => LAB.test(c)), lab = n >= 0 && LAB.exec(cells[n]);
    let w = fit ? fit.indexOf('what') : -1; if (w < 0) w = cells.reduce((b, c, i) => (i !== n && STITCH.test(c) && !headed(c) && (b < 0 || c.length > cells[b].length) ? i : b), -1);
    const at = fit ? fit.indexOf('sum') : cells.findIndex((c, i) => i !== n && i !== w && TALLY.test(c)), sum = at >= 0 && at !== w ? TALLY.exec(cells[at])?.[1] : null, hue = fit ? cells[fit.indexOf('colour')] : '';
    const own = fit ? cells[fit.indexOf('part')] : ''; if (own && own !== piece) { flush(); piece = own; out.push('', `${own[0].toUpperCase()}${own.slice(1)}:`, ''); }
    if (lab && w >= 0 && cells[w]) { flush(); cur = { lab, body: `${hue && !/^\W*$/.test(hue) ? `With ${hue}, ` : ''}${cells[w]}`, sum }; hits++; continue; }
    // the rest of a cell that runs over several lines
    if (cur && !lab && !cells.slice(0, Math.max(0, n)).some(Boolean) && cells.some(c => c)) { cur.body += ` ${cells.filter((c, i) => c && !(TALLY.test(c) && !cur.sum && (cur.sum = TALLY.exec(c)[1]))).join(' ')}`; continue; }
    flush(); out.push(cells.filter(Boolean).join(' '));
  }
  flush(); return hits > 1 ? out : null;
}

// In a printed table the number sits halfway down a cell that runs over several lines: "2 sc in each", "2 | 12", "st around".
// As many lines belong below the number as above it, which tells whose is whose.
function middled(lines) {
  const cells = l => l.split('\t').map(x => x.trim()).filter(Boolean), lab = l => { const c = cells(l); return c.length > 0 && c.length < 5 && LAB.test(c[0]) && (c.length > 1 || /\t/.test(l) || /^\W*\d{1,3}\W*$/.test(l)) ? c : null; }, bare = c => c.slice(1).every(x => TALLY.test(x));
  const at = lines.map((l, i) => [i, lab(l)]).filter(x => x[1]); if (at.length < 3 || !at.some(x => bare(x[1]))) return null;
  const out = lines.slice(0, at[0][0]), head = out.findLastIndex(l => cells(l).filter(headed).length > 1); let above = out.splice(head + 1).filter(l => l.trim()), hits = 0; if (head < 0 && above.length > 1) { out.push(...above.slice(0, -1)); above = above.slice(-1); }
  at.forEach(([i, c], k) => {
    const end = at[k + 1]?.[0] ?? lines.length, gap = lines.slice(i + 1, end), n = above.length, below = gap.filter(l => l.trim()).slice(0, n), sum = c.slice(1).find(x => TALLY.test(x)), body = [...above, ...c.slice(1).filter(x => x !== sum), ...below].join(' ');
    out.push(`${c[0]}\t${body}\t${sum || ''}`); if (STITCH.test(body)) hits++; const rest = gap.filter(l => l.trim()).slice(n); if (k < at.length - 1) above = rest; else out.push(...rest);
  });
  return hits > at.length * 0.7 ? out : null;
}

// A table copied one cell to a line: "1", "6 sc in ring", "6", "2", "inc around", "12"
function stacked(lines) {
  const full = lines.map((l, i) => [l.trim(), i]).filter(x => x[0]), out = [], worded = full.some(([l]) => LAB.exec(l)?.[1]); let next = 1, hits = 0, word = 'Round';
  const body = i => { const l = full[i]?.[0]; return !!l && !LAB.test(l) && !TALLY.test(l) && STITCH.test(l) && !headed(l); };
  for (let i = 0; i < full.length; i++) {
    const l = full[i][0], m = LAB.exec(l);
    if (!hits && headed(l) === 'no' && /^row/i.test(l)) word = 'Row';
    // each part has a table of its own, which starts again at 1
    if (headed(l) === 'no' || (hits && m && +m[2] === 1 && body(i + 1))) next = 1;
    if (!m || (worded ? !m[1] : +m[2] !== next) || !(body(i + 1) || (TALLY.test(full[i + 1]?.[0] || '') && body(i + 2)))) { if (!headed(l)) out.push(l); if (full[i + 1] && full[i + 1][1] > full[i][1] + 1) out.push(''); continue; }
    let j = i + 1, sum = null, text = ''; if (!body(j)) sum = TALLY.exec(full[j++][0])[1];
    while (j < full.length && body(j) && !(text && full[j][1] > full[j - 1][1] + 2 && /^[A-Z][a-z]+(?: [A-Za-z]+){0,3}$/.test(full[j][0]))) text += ` ${full[j++][0]}`;
    const t = TALLY.exec(full[j]?.[0] || ''); if (sum === null && t && (!body(j + 1) || +t[1] !== +(m[3] || m[2]) + 1)) { sum = t[1]; j++; }
    out.push(say(m, word, text, sum)); hits++; next = +(m[3] || m[2]) + 1; i = j - 1;
  }
  return hits > 1 ? out : null;
}

// "1 6 sc in ring 6" or "1 - 6 sc in ring": numbers that count up at the start of each line, in a pattern with no other round numbers
function counted(lines) {
  if (lines.some(l => new RegExp(`^\\W*(?:${WORD}|r)\\.?\\s*\\d`, 'i').test(l))) return null;
  // a booklet that carries on from another one may start at 31
  const at = lines.map(l => /^\W{0,2}(\d{1,3})(?:\s*[-–]\s*\d{1,3}(?=\s*[:.)]))?\s*[:.)]\s*(.+)$/.exec(l)).filter((m, i) => m && STITCH.test(`${m[2]} ${lines[i + 1] || ''}`)).map(m => +m[1]), from = at.includes(1) && (at.includes(2) || at.length < 4) ? 1 : at.find(n => at.includes(n + 1) && at.includes(n + 2)) || 1;
  const out = [...lines]; let next = from, hits = 0, sums = 0, last = -1; const put = [];
  lines.forEach((l, i) => {
    const m = /^\W{0,2}(\d{1,3})(?:\s*[-–]\s*(\d{1,3})(?=\s*[:.)]))?\s*(?:[-–—:.)\]>]+\s*|\s)(.+)$/.exec(l); if (!m || +m[1] !== next || !STITCH.test(`${m[3]} ${lines[i + 1] || ''}`)) return;
    const t = /^(.*[a-z)\]*].*?)\s+[([]?=?\s*(\d{1,4})\s*(?:sts?)?[)\]]?\.?$/i.exec(m[3]), bare = t && !/\b(?:next|last|first|ch|x|in|rep|repeat|each|rounds?|rows?)$/i.test(t[1].trim()); put.push([i, `Round ${m[1]}${m[2] ? `-${m[2]}` : ''}: ${bare ? `${t[1]} (${t[2]})` : m[3]}`]); if (bare) sums++; hits++; next = +(m[2] || m[1]) + 1; last = i;
  });
  if (hits < 3 || (from === 1 && sums < hits * 0.5 && !lines.some(l => /\bring\b|\bmr\b|\bch(?:ain)? \d/i.test(l)))) return null;
  for (const [i, t] of put) out[i] = t; return out;
}

// "Round One", "Rnd. 2", "Round #3", "First round" and rounds that run on in one paragraph
function words(text) {
  if (/<t[dr]\b/i.test(text)) text = text.replace(/\s*<\/t[dh]>\s*(?=<t[dh])/gi, '\t').replace(/<\/tr>\s*/gi, '\n').replace(/<[^>]{1,300}>/g, '').replace(/&nbsp;/g, ' ');
  // "Round 1 - 6 sc" is round 1, not rounds 1 to 6
  text = text.replace(new RegExp(`\\b(${WORD}|R)(\\s?\\d{1,3})\\s+[-–—]\\s+(?=\\d+\\s*(?:sc|hdc|dc|tr|ch|inc|dec|sts?)\\b)`, 'gi'), '$1$2: ');
  return text.replace(/<br ?\/?>/gi, '\n').replace(new RegExp(`^((?:[#>*_~-]|[^\\S\\n])*)(${WORD})\\.?[^\\S\\n]*(?:#|no\\.?|number)?[^\\S\\n]*(?:(\\d{1,3})|(${NUMS}))\\b(?![^\\S\\n]*\\d+(?![^\\S\\n]*(?:sc|hdc|dc|tr|ch|inc|dec|sts?|x)\\b))[*_]*[^\\S\\n]*([-–—:.)|]*)[*_]*`, 'gim'), (m, a, w, n, o, e) => `${o || /[#*_>.]|no|number/i.test(m.slice(0, m.length - e.length)) ? `${w} ${n || ONES[o.toLowerCase()]}:` : m}`)
    .replace(new RegExp(`^([^\\S\\n]*)(${NUMS})\\s+(${WORD})\\b[^\\S\\n]*[-–—:.]?`, 'gim'), (m, a, o, w) => `${w} ${ONES[o.toLowerCase()]}:`)
    .replace(new RegExp(`(\\S)[^\\S\\n]+(?=(?:${WORD}|R)\\s?\\d{1,3}(?:${TO}\\d{1,3})?\\s*[:.–—-]\\s)`, 'gi'), (m, a, i, all) => (/\b(?:of|from|to|in|as|and|between|over|around|during|at|past|repeat|rep|until|last|through|like|see|after|before|with|for|on|the|next|-|&)\s*$/i.test(all.slice(Math.max(0, i - 12), i + 1)) ? m : `${a}\n`));
}

// Interlocking crochet writes a mesh as "(f)6, (b)2" or "F6, B2": six in front, two behind, every one a dc
const mesh = t => ((t.match(/\([fb]\)\d|\b[FB]\d+, ?[BF]\d/g) || []).length < 20 ? t : t.replace(/^.*\bch ?3\s*[;,].*$/gim, l => { const i = l.search(/\bch ?3\s*[;,]/i), k = l.indexOf(';', i) >= 0 && l.indexOf(';', i) - i < 8 ? l.indexOf(';', i) + 1 : l.indexOf(',', i) + 1; return `${l.slice(0, k)}${l.slice(k).replace(/\(?\b(?:[fb]L|R[fb]|[FB]L|R[FB]|[fbFB])\b\)?\s?(\d+)?/g, (m, n) => `${n || 1} dc`)}`; }));

export function relay(text) {
  const plain = mesh(text.replace(/\r\n?/g, '\n')), t = words(plain), lines0 = t.split(/[\n\f]/), mid = middled(lines0), lines = mid || lines0, a = tables(lines), b = a || stacked(lines) || counted(lines);
  return b ? b.join('\n') : t !== text.replace(/\r\n?/g, '\n') ? t : null;
}
