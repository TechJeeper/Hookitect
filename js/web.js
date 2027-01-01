// Reading a pattern from a web page. Browsers don't let one site read another, so unless the
// site allows it, the page comes through Jina Reader, which fetches a public address and hands it back.
import { readPattern } from './reader.js';

const READER = 'https://r.jina.ai/';
const COPY = 'Open the page, copy the rows and paste them below instead.';

// "example.com/hat" and "https://example.com/hat#rows" both become a full address. Anything else is null.
export function pageUrl(t) {
  t = t.trim(); if (!t || /\s/.test(t)) return null;
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(t)) { if (!/^[\w-]+(?:\.[\w-]+)+(?:[/?#:]|$)/.test(t) || /^[\w-]+\.(?:pdf|txt|docx?)$/i.test(t)) return null; t = `https://${t}`; }
  let u; try { u = new URL(t); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || !/\.[a-z][a-z\d-]+$/i.test(u.hostname) || /\.(?:local|localhost|internal|test)$/i.test(u.hostname)) return null;
  u.hash = ''; return u.href;
}
// Pages that a site shows in place of the real one
export const isBlocked = (title, text) => /^(?:just a moment|performing security|attention required|access denied|security check|are you (?:a )?human|verify(?:ing)? you|403\b|robot check)/i.test(title.trim()) || (text.length < 3000 && /verif(?:y|ies|ying) (?:that )?you(?:’|'| a)re (?:not a bot|human)|security verification|enable javascript and cookies|unusual traffic/i.test(text));

const SKIP = new Set('SCRIPT STYLE NOSCRIPT TEMPLATE SVG IFRAME NAV FOOTER ASIDE FORM BUTTON SELECT TEXTAREA VIDEO AUDIO FIGCAPTION'.split(' '));
const BLOCK = new Set('P DIV LI UL OL TR TABLE SECTION ARTICLE MAIN HEADER BLOCKQUOTE PRE DL DT DD FIGURE HR H1 H2 H3 H4 H5 H6'.split(' '));
export function pageText(node) {
  let out = '';
  const walk = n => {
    if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, ' '); return; } if (n.nodeType !== 1) return;
    const tag = n.tagName.toUpperCase(); if (SKIP.has(tag) || /\bcomments?(?:-area|-list|-respond)?\b/i.test(n.id || '')) return;
    if (tag === 'BR') { out += '\n'; return; } const block = BLOCK.has(tag);
    if (tag === 'TD' || tag === 'TH') { const t = n.textContent; if (t.length < 700 && (t.match(/\b(?:rounds?|rnds?|rows?) ?\d+ ?[:.]/gi) || []).length < 2) { const keep = out; out = ''; for (const c of n.childNodes) walk(c); out = `${keep}${out.replace(/\s+/g, ' ').trim()}\t`; return; } }
    if (block) out += '\n'; for (const c of n.childNodes) walk(c); if (block) out += '\n'; else if (tag === 'TD' || tag === 'TH') out += ' ';
  };
  walk(node); return out.replace(/[ \u00a0]+/g, ' ').replace(/[ \t]*\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function get(url, ms, headers) {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), ms);
  try { const r = await fetch(url, { headers, signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); return { ok: r.ok, status: r.status, type: r.headers.get('content-type') || '', body: new Uint8Array(await r.arrayBuffer()) }; }
  finally { clearTimeout(t); }
}

// Gives { text, name }, or { pdf } when the address leads straight to a PDF
export async function readPage(url) {
  let r = null; try { r = await get(url, 8000); if (!r.ok) r = null; } catch { /* the site doesn't allow it */ }
  const isPdf = x => x && String.fromCharCode(...x.body.slice(0, 5)) === '%PDF-'; if (isPdf(r)) return { pdf: r.body, name: decodeURIComponent(new URL(url).pathname.split('/').pop() || '') };
  const file = /\.pdf$/i.test(new URL(url).pathname);
  if (!r) {
    try { r = await get(READER + url, 45000, { 'X-Return-Format': file ? 'text' : 'html' }); }
    catch (e) { throw new Error(e.name === 'AbortError' ? `That page took too long to answer. ${COPY}` : navigator.onLine === false ? 'You’re offline, so web pages can’t be read.' : `The page couldn’t be fetched. ${COPY}`); }
    if (r.status === 429) throw new Error('Too many pages were asked for just now. Wait a minute and try again.');
    if (r.status === 401 || r.status === 403) throw new Error(`The service that reads web pages isn’t accepting requests from your connection right now. ${COPY}`);
    if (!r.ok) throw new Error(`That page couldn’t be read. Check the address. If it opens in your browser, copy the rows and paste them below instead.`);
  }
  const raw = new TextDecoder().decode(r.body);
  if (file || !/<(?:html|body|div|p)\b/i.test(raw.slice(0, 20000))) { if (isBlocked('', raw)) throw new Error(`This site doesn’t let other tools read its pages. ${COPY}`); return { text: raw, name: '' }; }
  const doc = new DOMParser().parseFromString(raw, 'text/html'), all = pageText(doc.body);
  if (isBlocked(doc.title, all)) throw new Error(`This site doesn’t let other tools read its pages. ${COPY}`);
  const name = (doc.querySelector('meta[property="og:title"]')?.content || doc.querySelector('h1')?.textContent || doc.title || '').split(/\s+[|•–—]\s+|\s+-\s+/)[0].replace(/\s+/g, ' ').trim().slice(0, 80);
  // The pattern is often on the page twice, as a post and as a card to print. The best read one is used.
  const spots = [...doc.querySelectorAll('[class*="recipe-card" i],[class*="wprm-recipe-container" i],[class*="pattern-card" i],[itemprop=articleBody],.entry-content,.post-content,.post-body,article,main')].slice(0, 12);
  let best = all, top = -1;
  for (const t of new Set([...spots.map(pageText), all])) { if (t.length < 80 || t.length > 6e5) continue; const c = readPattern(t).counts, s = c.ok * 3 + c.check - c.guess; if (s > top || (s === top && t.length < best.length)) { top = s; best = t; } }
  return { text: best, name };
}
