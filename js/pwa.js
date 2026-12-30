// Installing, updating and keeping saved designs safe.
import { $, h, svg, dialog, toast } from './ui.js';

const DOWN = 'M12 4v11M7 11l5 5 5-5M5 20h14';
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let ask = null;

// Ask the browser not to clear saved designs when space runs low.
export const keepStorage = () => navigator.storage?.persist?.().catch(() => {});

function iosHelp() {
  dialog('Install Hookitect', h('div', {}, h('ol', { css: { margin: 0, 'padding-left': '1.3em', 'line-height': 1.9 } },
    h('li', {}, 'Open this page in Safari, if it isn’t already.'), h('li', {}, 'Tap Share, the square with an arrow pointing up.'), h('li', {}, 'Choose Add to Home Screen, then Add.')),
    h('p', {}, 'It then opens full screen and works offline. The installed app keeps its own list of designs, so bring over anything you’ve started with its share code.')), null, { w: 460 });
}

export function initPwa() {
  const b = $('#b-install'); b.append(svg(DOWN), h('span', {}, 'Install'));
  const show = () => { b.hidden = standalone() || !(ask || isIOS); };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; show(); });
  addEventListener('appinstalled', () => { ask = null; b.hidden = true; keepStorage(); toast('Hookitect is installed'); });
  b.onclick = async () => { if (!ask) return iosHelp(); const p = ask; ask = null; p.prompt(); await p.userChoice; show(); };
  show(); if (standalone()) keepStorage();

  if (!('serviceWorker' in navigator)) return;
  let wanted = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (wanted) location.reload(); });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const offer = () => {
      if (!reg.waiting || !navigator.serviceWorker.controller || $('#update')) return;
      const w = reg.waiting;
      document.body.append(h('div', { id: 'update', role: 'status' }, h('span', {}, 'A new version is ready'),
        h('button', { class: 'primary', onclick: () => { wanted = true; w.postMessage('update'); } }, 'Update'), h('button', { onclick: e => e.target.parentNode.remove() }, 'Later')));
    };
    offer();
    reg.addEventListener('updatefound', () => { const w = reg.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(); }); });
    // An installed app can stay open for days, so look again when it comes back into view.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(e => console.warn('Offline support is off:', e.message));
}
