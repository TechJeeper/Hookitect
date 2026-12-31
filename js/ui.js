// Small DOM helpers. Text always goes in as text, never as markup.
export const $ = s => document.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'drag') el.dataset.drag = JSON.stringify(v);
    else if (k === 'css') { for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b); }
    else if (k === 'value' || k === 'checked' || k === 'htmlFor') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(k => k != null && k !== false)); return el;
}
export function svg(d, size = 24) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', `0 0 ${size} ${size}`); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); s.append(p); return s;
}
export const I = {
  cog: 'M10.1 5.3L10.4 2.5L13.6 2.5L13.9 5.3L15.5 5.9L17.5 4.2L19.8 6.5L18.1 8.5L18.7 10.1L21.5 10.4L21.5 13.6L18.7 13.9L18.1 15.5L19.8 17.5L17.5 19.8L15.5 18.1L13.9 18.7L13.6 21.5L10.4 21.5L10.1 18.7L8.5 18.1L6.5 19.8L4.2 17.5L5.9 15.5L5.3 13.9L2.5 13.6L2.5 10.4L5.3 10.1L5.9 8.5L4.2 6.5L6.5 4.2L8.5 5.9ZM15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0Z', check: 'M5 12.5l4.5 4.500L19 7.5',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', play: 'M7 4l12 8-12 8z', pause: 'M8 5v14M16 5v14', dots: 'M5 12h.01M12 12h.01M19 12h.01',
  page: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', x: 'M6 6l12 12M18 6L6 18', pen: 'M4 20l1-4L16 5l3 3L8 19z', spin: 'M20 12a8 8 0 1 1-3-6.2M20 3v4h-4', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', move: 'M12 3v18M3 12h18M12 3l-2 2M12 3l2 2M12 21l-2-2M12 21l2-2M3 12l2-2M3 12l2 2M21 12l-2-2M21 12l-2 2', cam: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
};
let popEl, popAnchor;
export function closePop() { if (!popEl) return; popEl.remove(); popEl = null; popAnchor?.isConnected && popAnchor.focus({ preventScroll: true }); popAnchor = null; }
export function pop(anchor, title, ...kids) {
  popEl?.remove(); popAnchor = anchor;
  popEl = h('div', { class: 'pop', role: 'dialog', 'aria-label': title }, h('h3', {}, title), kids); document.body.append(popEl);
  fitPop(); popEl.querySelector('button,input,select')?.focus({ preventScroll: true }); return popEl;
}
// Beside what opened it, and always wholly on screen. Called again when its contents change size
export function fitPop() {
  if (!popEl) return; const b = popEl.getBoundingClientRect(), m = 10;
  if (!popAnchor?.isConnected) { popEl.style.top = Math.max(m, Math.min(b.top, innerHeight - b.height - m)) + 'px'; return; }
  const a = popAnchor.getBoundingClientRect();
  popEl.style.left = Math.max(m, Math.min(innerWidth - b.width - m, a.left)) + 'px';
  popEl.style.top = Math.max(m, a.bottom + 8 + b.height <= innerHeight - m ? a.bottom + 8 : a.top - b.height - 8 >= m ? Math.min(a.top - 8, innerHeight - m) - b.height : innerHeight - b.height - m) + 'px';
}
addEventListener('pointerdown', e => { if (popEl && !popEl.contains(e.target)) { popAnchor = null; closePop(); } }, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && popEl) { e.stopPropagation(); closePop(); } });

let wide = innerWidth; addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; closePop(); } }); // turned the phone: its place no longer makes sense
export function dialog(title, body, foot, { w = 860, onclose } = {}) {
  closePop(); const id = 'dlg' + Math.random().toString(36).slice(2);
  const d = h('dialog', { 'aria-labelledby': id, css: { '--w': w + 'px' } }, h('div', { class: 'dh' }, h('h2', { id }, title), h('button', { class: 'icon', 'aria-label': 'Close', onclick: () => d.close() }, svg(I.x))), h('div', { class: 'db' }, body), foot && h('div', { class: 'df' }, foot));
  d.addEventListener('click', e => { if (e.target === d) d.close(); }); d.addEventListener('close', () => { onclose?.(); const t = d.querySelector('#toast'); if (t) $('.stage').append(t); d.remove(); });
  document.body.append(d); d.showModal(); return d;
}
// Fingers tap, mice click
export const tap = s => (matchMedia('(pointer:coarse)').matches ? s.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap') : s);
let tt; export function toast(msg) { const t = $('#toast'); t.textContent = tap(msg); t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2800); (document.querySelector('dialog[open]') || $('.stage')).append(t); }
// `grain` is the smallest part of a whole that can be typed: 0.5 allows halves
export function stepper(label, value, lo, hi, set, grain = 1) {
  const inp = h('input', { type: 'number', min: lo, max: hi, step: grain === 1 ? 1 : 'any', value, 'aria-label': label, onchange: () => go(+inp.value) });
  const go = v => { const n = Math.min(hi, Math.max(lo, Math.round(v / grain) * grain || lo)); inp.value = n; set(n); if (v > hi) toast(`${hi} is the most here.`); else if (v < lo) toast(`${lo} is the least here.`); };
  return h('div', { class: 'step' }, h('button', { 'aria-label': `Less: ${label}`, onclick: () => go(+inp.value - 1) }, '−'), inp, h('button', { 'aria-label': `More: ${label}`, onclick: () => go(+inp.value + 1) }, '+'));
}
export function download(name, data, type) { const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); h('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
export async function copy(text) { try { await navigator.clipboard.writeText(text); return true; } catch { const t = h('textarea', { value: text }); (document.querySelector('dialog[open]') || document.body).append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); return ok; } }
export const hush = () => $('#toast').classList.remove('on');
export const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pattern';
