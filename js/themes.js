// Color themes. Each one has a light and a dark set, and every pair of colors that carries text or meaning
// is checked for contrast in tests/engine.test.mjs, so run the tests after changing any of them.
const KEYS = ['card', 'ink', 'dim', 'line', 'edge', 'soft', 'hot', 'btn', 'stage'];
const set = s => Object.fromEntries(s.split(' ').map((c, i) => [KEYS[i], '#' + c]));
const T = (id, name, light, dark) => ({ id, name, light: set(light), dark: set(dark) });
// card panels, ink text, dim quieter text, line dividers, edge outlines of fields, soft buttons, hot accent, btn main button, stage backdrop
export const THEMES = [
  T('blueprint', 'Blueprint', 'ffffff 14233f 4c5d7d d5e0f0 7387a8 edf3fc 1d4ed8 1d4ed8 a9cdf5', '121c30 eaf1fd a9b8d2 2b3a57 6c82a8 1f2c47 86b8ff 2457dc 24406a'),
  T('plum', 'Plum and sky', 'ffffff 2c1a30 66566b e5dde8 8a798f f4eff6 1f5fb5 3b2145 8cc4f7', '241a29 f6eef8 bcadc2 413348 87768d 33273a 7dc0ff 2566bd 2b4a72'),
  T('lagoon', 'Lagoon', 'ffffff 0f2d31 48666a d2e4e4 6b8b8e e9f5f4 0b6e75 0b6e75 8fd8d2', '0f2427 e6f5f4 a2bfc0 26454a 648a8e 1b373b 5fd6d0 0d747b 1e5359'),
  T('sage', 'Sage garden', 'ffffff 1f2e22 536457 dbe5d9 768a78 eff5ed 2c6a43 2c6a43 b9d2b0', '18231b ebf4ea adbfae 33453a 6f8a75 26352a 86d49d 2f7349 34523c'),
  T('lavender', 'Lavender', 'ffffff 271a45 62567f e2dcf2 8779a8 f3f0fb 6438c0 6438c0 cfc0f4', '1d1633 f1edfc b8add2 3a3058 8072a6 2b2247 bfa3ff 6f43cf 41336f'),
  T('nordic', 'Nordic grey', 'ffffff 1d2530 56616f dde2e8 7b8795 f1f4f7 2b5f93 2f3b4a d3dae2', '1a1f26 eef2f6 aeb8c4 363f4a 747f8d 2a313a 8fc1f2 3d6f9f 3b4551'),
  T('terracotta', 'Terracotta', 'ffffff 3a2119 735a50 ecdfd9 987b6f f9f1ed a23d1a a23d1a efbfa4', '291a15 faefea cab1a7 4c352c 957a6e 3a2720 ff9f78 ad441f 6a3a28'),
  T('bubblegum', 'Bubblegum', 'ffffff 3b1530 785068 f0dbe7 a07890 fcf0f7 ad1f74 ad1f74 f9c1dc', '2a1424 fdeef7 d0aec3 4d2c42 997188 3c2034 ff8ccb b8277e 6a2f54'),
  T('pine', 'Pine and lilac', 'ffffff 132a25 4d6660 d9e4e1 718a84 eef4f2 17614c 17614c d8caf0', '13231f e9f5f1 a8c0b9 2b433c 698a80 1f3530 7ed9bb 1b6e57 473a66'),
  T('clear', 'Clear contrast', 'ffffff 0b0f16 363f4d b9c2cf 5a6473 eef1f6 0a3fa8 0a3fa8 e3e9f2', '0b0e13 ffffff cdd5e0 4a5462 929dac 1d232c 9ccaff 0d47ba 2a3340'),
];
export const DEFAULT = 'nordic', MODES = [['auto', 'Match my device'], ['light', 'Light'], ['dark', 'Dark']];
// The same for every theme: warnings are amber and problems are red, whatever the accent is
export const SHARED = { light: { warn: '#8a4b00', warnbg: '#fff0d1', bad: '#b3261e', tip: '#1d2530', tipink: '#ffffff' }, dark: { warn: '#ffc46b', warnbg: '#493412', bad: '#ffb4ab', tip: '#eef2f6', tipink: '#1d2530' } };

const LOOK = 'hookitect:look', device = matchMediaSafe();
function matchMediaSafe() { return globalThis.matchMedia?.('(prefers-color-scheme: dark)') ?? { matches: false, addEventListener() {} }; }
export const themeOf = prefs => THEMES.find(t => t.id === prefs.theme) || THEMES.find(t => t.id === DEFAULT);
export const modeOf = prefs => (prefs.look === 'light' || prefs.look === 'dark' ? prefs.look : device.matches ? 'dark' : 'light');
export const cssOf = (t, mode) => { const c = { ...t[mode], ...SHARED[mode] }; return `color-scheme:${mode};` + Object.entries(c).map(([k, v]) => `--${k === 'btn' ? 'hotbg' : k}:${v}`).join(';'); };

const hex = (a, b, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
// The backdrop behind a design: the theme's own unless the design has one. Dark mode dims a design's own color, so the screen stays dark.
export const stageOf = (bg, prefs, mode = modeOf(prefs)) => (!bg ? themeOf(prefs)[mode].stage : mode === 'dark' ? hex(bg, '#12161c', 0.6) : bg);

export function applyTheme(prefs) {
  const t = themeOf(prefs), mode = modeOf(prefs), root = document.documentElement;
  root.style.cssText = cssOf(t, mode); root.dataset.theme = t.id; root.dataset.mode = mode; for (const m of document.querySelectorAll('meta[name=theme-color]')) m.content = t[mode].card;
  // read by the script at the top of index.html, so a chosen theme is there before the first paint
  try { localStorage.setItem(LOOK, JSON.stringify({ m: prefs.look || 'auto', light: cssOf(t, 'light'), dark: cssOf(t, 'dark') })); } catch { /* storage is off: the theme lasts until the page closes */ }
}
export const onDevice = fn => device.addEventListener('change', fn);
