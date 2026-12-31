// Squares are often written one side at a time: "dc, tr, dc, tr, dc (5 sts per side)", with the corners described once, somewhere in the notes.
// This finds such squares and writes every round out in full. Each round is a corner and a side, four times over.
// A side is worked into the side below it plus the corner stitches at its two ends, so every round can be checked.
import { stitchMap } from './stitches.js';

const COUNT = { two: 2, three: 3, four: 4, five: 5, six: 6 };
const HEAD = /^\W{0,3}(?:rounds?|rnds?|rd)\s*(\d{1,2})(?:\s*(?:-|to|and|&)\s*(\d{1,2}))?(?=\s*$|\s*[:.)-]|\s+(?:Rounds?|Rnds?) \d+\s*$)\s*[:.)-]*\s*/i;
const REPEATED = /(?:x ?3|3 (?:more )?times|three (?:more )?times|x ?4|4 times|four times)/;

// Lines grouped under their round headings, starting afresh whenever the numbers do
function runsOf(lines) {
  const runs = []; let run = null, cur = null, quiet = 0;
  lines.forEach((l, i) => {
    const m = HEAD.exec(l), n = m ? +m[1] : 0;
    if (m && /^\W{0,3}(?:rounds?|rnds?|rd)\s*\d+\s+(?:rounds?|rnds?)/i.test(l)) return; // captions under two photos
    if (m) {
      const last = run?.at(-1); if (last && n === last.n && !last.text.trim()) { last.text = l.slice(m[0].length); cur = last; return; }
      if (last && n === last.n && l.length < 14) return; // a caption under a photo
      if (!run || n <= last.n || n > last.n + 3) { run = []; runs.push(run); }
      cur = { n, to: m[2] ? +m[2] : n, text: l.slice(m[0].length), from: i, end: i }; run.push(cur); quiet = 0; return;
    }
    if (!cur) return; if (!l) { quiet++; return; }
    if (cur.text.length > 1500 || (quiet && cur.text && /^(?:[A-Z][A-Za-z']*(?:,? (?:[A-Z][A-Za-z']*|the|a|of|and|your)){0,6})$/.test(l) && !/\d/.test(l))) { cur = null; return; } // the next heading
    cur.text += (quiet ? ' ¶ ' : ' ') + l; cur.end = i; quiet = 0;
  });
  return runs.filter(r => r[0].n === 1 && r.length > 3);
}

const flat = toks => { const o = [], add = t => { const q = o.at(-1); if (q && q.s === t.s) q.n += t.n; else o.push({ s: t.s, n: t.n }); }; for (const t of toks) if (t.g) { for (let k = 0; k < t.n; k++) t.g.forEach(add); } else add(t); return o; };

// `kit` lends the reader's own tools: canon (tidy wording), parse (wording to stitches), same (several stitches in one place), color (colour of a sentence)
export function readSides(lines, terms, kit) {
  const all = lines.join('\n'), whole = kit.canon(lines.join(' ').replace(/\bcorner (?:ch(?:ain)?[- ]?\d? ?)?(?:sps?|spaces?)\b/gi, 'corner'), terms); let best = null;
  if (!/\bcorners?\b/i.test(all) || !/(?:per|each|every|one|four|other three|the) sides?\b/i.test(all)) return null;
  const cm = [...whole.matchAll(/\b(\d*) ?(sc|hdc|dc|tr) ?, ?(?:ch (\d)|(\d) ch) ?, ?(\d*) ?\2\b/g)].filter(m => /corner/.test(whole.slice(Math.max(0, m.index - 130), m.index + m[0].length + 60)))[0]; if (!cm) return null;
  const each = +cm[1] || 1, tall = cm[2], ch = +(cm[3] || cm[4]); if (ch !== 2 || each > 4 || (+cm[5] || 1) !== each) return null;
  const id = tall === 'sc' && each === 1 ? 'sccorner' : tall === 'dc' && each === 2 ? 'corner' : kit.same([{ s: tall, n: each }, { s: 'ch', n: 2 }, { s: tall, n: each }]); if (!id) return null;
  const corner = id[0] === '~' ? [{ s: 'sk', n: 1 }, { s: id, n: 1 }] : [{ s: id, n: 1 }];
  // rules that are given once and hold for every round
  const ridge = /\ball (?:the )?(?:\w+ ){0,5}?(?:stitches|sts|[a-z]+c)\b[^.•¶]{0,60}\bback (?:half|loops?)/i.test(all.replace(/\n/g, ' ')), drop = /\b(?:two|2) (?:rounds|rows) (?:below|down|before)/i.test(all);
  const swap = (toks, both) => toks.map(t => ({ ...t, s: ridge && !both && t.s === 'sc' ? 'blsc' : drop && t.s === 'dc' && tall === 'sc' ? 'dropdc' : t.s }));

  for (const run of runsOf(lines)) {
    const one = kit.canon(run[0].text, terms), g = /\((\d*) ?(sc|hdc|dc|tr) ?, ?(?:ch 2|2 ch)\)/.exec(one); if (!g || !REPEATED.test(one.slice(g.index))) continue;
    const per = +g[1] || 1, rows = [{ n: 1, seq: [{ g: [{ s: g[2], n: per }, { s: 'ch', n: 2 }], n: 0 }], text: run[0].text, status: 'ok', why: '', sts: per * 4 }]; let below = per, fine = 0, no = 1;
    for (const r of run.slice(1)) {
      if (r.n > no + 1) break; // a round is missing, so the rest can't be placed
      for (let n = r.n; n <= r.to; n++) {
        no = n; const got = side(r.text, below, swap, n < 3); let q = got.toks, status = 'ok', why = '';
        if (!q) { q = swap([{ s: tall === 'sc' ? 'sc' : tall, n: below }]); status = 'guess'; why = 'Couldn’t read the side of this round, so it’s plain between the corners for now.'; }
        const made = q.reduce((a, t) => a + (kit.def(t.s)?.out.length || 0) * t.n, 0), said = got.said;
        if (status === 'ok' && said && said !== made && said !== made + each * 2) { status = 'check'; why = `The pattern says ${said} stitches on each side. Its instructions make ${made}.`; }
        if (status !== 'guess') fine++;
        rows.push({ n, seq: [{ g: [...corner, ...q], n: 0 }], text: r.text, status, why, sts: (made + each * 2) * 4 }); below = made + each * 2;
      }
    }
    if (rows.length < 4 || fine < (rows.length - 1) * 0.6 || rows.some(r => r.seq[0].g.length > 40)) continue;
    run.length = Math.min(run.length, rows.length); (best ||= []).push({ rows, run, fine });
  }
  if (!best) return null;
  // The same square is often given twice, at length and in short. Take each round from whichever adds up.
  const long = [...best].sort((a, b) => b.rows.length - a.rows.length || b.fine - a.fine)[0], twins = best.filter(x => Math.abs(x.rows.length - long.rows.length) < 2), rank = r => (r.status === 'ok' ? 0 : r.status === 'check' ? 1 : 2);
  const rows = long.rows.map((r, i) => { const all = twins.map(x => x.rows[i]).filter(x => x && x.sts === r.sts); return { ...[r, ...all].sort((a, b) => rank(a) - rank(b))[0] }; });
  paint(rows, twins, all.replace(/\n/g, ' '), kit); return { rows, used: twins.flatMap(x => x.run.map(r => [r.from, r.end])) };

  // One side, in whichever words use up exactly the stitches below it
  function side(text, room, swap, early) {
    const both = /\bboth (?:loops|halves)\b/i.test(text), bits = text.split('¶'), said = [...text.matchAll(/\((\d+) ?(?:sts?|stitch(?:es)?)\b[^)]*\)/gi)].map(m => +m[1])[0] ?? null, tries = [];
    for (const b of bits) { const t = b.replace(/\(\d+ ?(?:sts?|stitch)[^)]*\)?/gi, ' ').replace(/^\s*\d+(?:\.\d+)?"\d?\s+/, ''); tries.push(t, ...t.split(/(?<=[a-z\d)])\.\s+|(?<=:)\s/)); }
    let plain = null;
    for (const t0 of tries) {
      if (!t0 || t0.length > 420) continue; let t = kit.canon(t0, terms).replace(/,? *(?:in|through) both (?:loops|halves)[^.,;]*/g, ' ').replace(/\s+/g, ' ').trim();
      // "dc, ((dc, ch 2, dc) in corner, dc) x 3": the side is what follows the corner
      const c = /\([^()]*(?:ch 2|2 ch)[^()]*\) in (?:the )?(?:next )?(?:sp2?|corner)[a-z ]*,? ?([^()]*)\) ?(?:x ?3|3 times)/.exec(t); if (c) t = c[1];
      const f = /^\W*(?:[a-z\d ,]*? )?(sc|hdc|dc|tr) (?:all (?:the way )?(?:around|round)|around|END|in each\b|in (?:all|next) (?:the )?\d+)/.exec(t.replace(/\ball END/, 'all round')); if (f && !plain) plain = [{ s: f[1], n: room }];
      let toks; try { toks = flat(kit.parse(t)); } catch { continue; } if (!toks.length || toks.some(x => !x.n || !kit.def(x.s) || (x.s === 'ch' && x.n > 1) || (x.s !== 'ch' && kit.def(x.s).out.includes('ch')))) continue; // corners belong to the corner
      const q = swap(toks, both); if (q.reduce((a, x) => a + kit.def(x.s).use * x.n, 0) === room && q.some(x => x.s !== 'sk') && (early || q.length > 1 || said || /\bside|round\b/i.test(t0) || t0.trim().length < 24)) return { toks: q, said };
    }
    return { toks: plain && swap(plain, both), said };
  }
}

// Colors come from sentences: a change to a named color, a base color that alternates with the others, and what the last rounds are worked in
function paint(rows, twins, all, kit) {
  const says = i => { for (const x of twins) { const c = kit.color(x.rows[i]?.text || ''); if (c) return c; } return null; };
  const said = rows.map((_, i) => says(i)), base = said[0], turns = base && /\balternat\w*\b/i.test(all) && new RegExp(`alternat\\w* (?:between )?${base}\\b|\\b${base} (?:and|with) [a-z ]*colou?rs?`, 'i').test(all);
  let now = base, other = null; rows.forEach((r, i) => { const c = said[i]; if (c && c !== base) other = c; if (c) now = c; else if (turns) now = i % 2 && other ? other : base; r.color = now; });
  const end = new RegExp(`\\b(?:final|last) (two|three|four|\\d) (?:rounds|rnds)[^.]{0,30}\\b(?:in|with) (?:the )?([a-z]+)`, 'i').exec(all); if (end && [base, other, ...said].includes(end[2].toLowerCase())) rows.slice(-(COUNT[end[1].toLowerCase()] || +end[1])).forEach(r => { r.color = end[2].toLowerCase(); });
}
