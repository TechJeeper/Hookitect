// Everyday names for yarn colors, so a recolored yarn is called what it looks like
const NAMES = { White: '#ffffff', Cream: '#fff4e0', Oat: '#f6e3c5', Sand: '#d9c2a0', Honey: '#c98a4b', Brown: '#8a5a3b', Cocoa: '#4a2f27', Black: '#1c1a1e', Charcoal: '#4a4750', Gray: '#8d8a92', Silver: '#cfccd4', Maroon: '#7a1f2e', Red: '#cf2027', Tomato: '#ec4b3c', Coral: '#ff7a59', Orange: '#f58220', Marigold: '#ffb11b', Butter: '#ffd98a', Yellow: '#ffe135', Lime: '#b8d04a', Green: '#3b9c45', Forest: '#1f5c3a', Mint: '#a8e0c0', Teal: '#167c80', Turquoise: '#35c2c4', 'Sky blue': '#87c5ee', Blue: '#2f78d0', 'Royal blue': '#2142c7', 'Bright green': '#2fe02f', Denim: '#2f5d8c', Navy: '#1d2b55', Lavender: '#c3b1e8', Purple: '#7d45a8', Plum: '#a23c7a', Magenta: '#d42a8c', Rose: '#e8517f', Pink: '#f59bbd', Blush: '#f8d3d6' };
const OURS = new Set([...Object.keys(NAMES), 'Sky', 'Leaf', 'Moss', 'Chalk', 'Yarn']);
const lab = h => { const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; }), f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
export function colorName(hex, taken = []) {
  const a = lab(hex), best = Object.entries(NAMES).map(([n, h]) => [n, Math.hypot(...lab(h).map((v, i) => v - a[i]))]).sort((p, q) => p[1] - q[1])[0][0];
  let n = best, k = 2; while (taken.includes(n)) n = `${best} ${k++}`; return n;
}
// A name the app gave, not one the person typed
export const autoNamed = n => OURS.has(n.replace(/ \d+$/, '')) || /^Color \d+$/.test(n);
