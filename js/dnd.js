// Pointer based drag and drop: works the same with mouse, pen and touch.
// Anything with data-drag='{"kind":...}' can be picked up.
export function initDnd({ onMove, onDrop, onEnd }) {
  let d = null, blockClick = false;
  const stop = () => { if (!d) return; d.ghost?.remove(); document.body.classList.remove('dragging'); cancelAnimationFrame(d.raf); if (d.live) onEnd(); d = null; };
  addEventListener('pointerdown', e => {
    blockClick = false;
    if (e.button || !e.isPrimary) return;
    const el = e.target.closest?.('[data-drag]'); if (!el || e.target.closest('[data-nodrag]')) return;
    d = { el, x: e.clientX, y: e.clientY, id: e.pointerId, live: false, touch: e.pointerType === 'touch' };
  });
  addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    if (!d.live) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
      if (d.touch) { // a swipe along the list's own direction is a scroll, not a drag. Strips let slanted drags through, since rows sit below them
        const dx = Math.abs(e.clientX - d.x), dy = Math.abs(e.clientY - d.y), pan = getComputedStyle(d.el).touchAction;
        if ((pan === 'pan-y' && dy > dx) || (pan === 'pan-x' && dx > dy * 1.7)) { d = null; return; }
      }
      d.live = true; d.payload = JSON.parse(d.el.dataset.drag);
      const src = d.el.dataset.ghost ? d.el.closest(d.el.dataset.ghost) : d.el, r = src.getBoundingClientRect(), g = src.cloneNode(true);
      g.classList.add('ghost'); g.removeAttribute('data-drag'); g.style.width = Math.min(r.width, 280) + 'px'; g.style.maxHeight = '90px'; g.style.overflow = 'hidden'; document.body.append(g); d.ghost = g; document.body.classList.add('dragging');
      const scroll = () => { if (!d) return; const box = document.getElementById('rows'), b = box.getBoundingClientRect(), z = Math.min(44, b.height * 0.15); const dir = d.cx > b.left && d.cx < b.right ? (d.cy < b.top + z && d.cy > b.top - 30 ? -7 : d.cy > b.bottom - z ? 7 : 0) : 0;
        // wait a moment, so passing over the edge on the way in doesn't move the list
        if (!dir) d.edge = 0; else if (!d.edge) d.edge = performance.now(); else if (performance.now() - d.edge > 250) box.scrollTop += dir; d.raf = requestAnimationFrame(scroll); }; scroll();
    }
    d.cx = e.clientX; d.cy = e.clientY; d.ghost.style.left = e.clientX + 12 + 'px'; d.ghost.style.top = e.clientY - 24 + 'px'; onMove(e.clientX, e.clientY, d.payload);
  });
  // Once something is picked up the finger is ours: without this the browser may also start a scroll
  // or fling from the same movement, and then swallow the next tap to stop it.
  addEventListener('touchmove', e => { if (d?.live && e.cancelable) e.preventDefault(); }, { passive: false });
  addEventListener('pointerup', e => { if (!d || e.pointerId !== d.id) return; const { live, payload } = d; stop(); if (live) { blockClick = true; onDrop(e.clientX, e.clientY, payload); setTimeout(() => { blockClick = false; }); } });
  addEventListener('pointercancel', stop); addEventListener('keydown', e => { if (e.key === 'Escape' && d?.live) stop(); });
  addEventListener('click', e => { if (blockClick) { e.preventDefault(); e.stopPropagation(); blockClick = false; } }, true);
  addEventListener('dragstart', e => { if (e.target.closest?.('[data-drag]')) e.preventDefault(); });
}
