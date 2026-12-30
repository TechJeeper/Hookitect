// The photo-studio backdrop: a lit wall that curves into the floor, tinted from one color.
// The page draws it in CSS and pictures draw it on a canvas, from the same recipe.
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
export const tones = hex => ({ top: mix(hex, '#2c1a30', 0.2), wall: hex, floor: mix(hex, '#ffffff', 0.24), front: mix(hex, '#2c1a30', 0.08), glow: mix(hex, '#ffffff', 0.62) });

// box: where the 3D view sits on the page, so the light falls behind the model on any layout
export function cssBackdrop(el, hex, box) {
  const t = tones(hex), y = f => `${Math.round(box.top + box.height * f)}px`, rx = Math.round(box.width > box.height * 1.2 ? box.width * 0.62 : box.width * 0.72), ry = Math.round(Math.min(box.width * 1.1, box.height) * 0.8);
  el.style.backgroundColor = hex;
  el.style.backgroundImage = `radial-gradient(ellipse ${rx}px ${ry}px at ${Math.round(box.left + box.width / 2)}px ${y(0.42)}, ${t.glow}, ${t.glow}00), linear-gradient(to bottom, ${t.top} ${y(0)}, ${t.wall} ${y(0.52)}, ${t.floor} ${y(0.76)}, ${t.front} ${y(1.15)})`;
}
export function paintBackdrop(x, w, h, hex, cx = w / 2, cw = w) {
  const t = tones(hex), g = x.createLinearGradient(0, 0, 0, h * 1.15), r = Math.min(cw, h * 1.2) * 0.72;
  g.addColorStop(0, t.top); g.addColorStop(0.45, t.wall); g.addColorStop(0.66, t.floor); g.addColorStop(1, t.front); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const l = x.createRadialGradient(cx, h * 0.42, 0, cx, h * 0.42, r); l.addColorStop(0, t.glow); l.addColorStop(1, t.glow + '00'); x.fillStyle = l; x.fillRect(0, 0, w, h);
}
