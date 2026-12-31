// three.js stage: every stitch is an instance of a small yarn model.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/addons/OrbitControls.js';
import { TransformControls } from '../vendor/addons/TransformControls.js';
import { BASES } from './stitches.js';
import { paintBackdrop } from './backdrop.js';

const RATIO = 0.89; // row height over stitch width at a typical gauge
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Yarn models. x spans one stitch, y runs from the stitch below to the top, z faces the viewer.
function strands(base) {
  const H = (BASES[base].len || BASES[base].h) * RATIO, R = 0.15, s = [];
  const add = (pts, r = R, n = 9) => s.push({ pts: pts.map(p => V(...p)), r, n });
  const vee = (y0, y1, z = 0) => { for (const m of [-1, 1]) add([[0.05 * m, y0 - 0.12, 0], [0.13 * m, y0 + (y1 - y0) * 0.35, 0.17 + z], [0.33 * m, y0 + (y1 - y0) * 0.75, 0.15 + z], [0.4 * m, y1 + 0.02, 0]], R * 1.15); };
  const top = (y, z = 0) => add([[-0.52, y, z], [0, y - 0.06, 0.13 + z], [0.52, y, z]], R, 6);
  const post = (y1, wraps, z = 0) => {
    for (const p of [0, Math.PI]) add(Array.from({ length: 7 }, (_, i) => { const t = i / 6; return [0.25 * Math.sin(p + t * 5), -0.08 + (y1 + 0.08) * t, z + 0.13 * Math.cos(p + t * 5)]; }), R * 1.6, 12);
    for (let i = 1; i <= wraps; i++) { const y = (y1 * i) / (wraps + 1); add([[-0.34, y - 0.14, z], [0, y, z + 0.38], [0.34, y + 0.14, z]], R, 5); }
  };
  const bulb = (n, z, spread) => { for (let i = 0; i < n; i++) { const x = n > 1 ? (i / (n - 1) - 0.5) * spread : 0; add([[x * 0.3, 0, 0], [x, H * 0.28, z * (1 - x * x * 0.7)], [x, H * 0.66, z * (1 - x * x * 0.7)], [x * 0.3, H * 0.95, 0.05]], R * 1.1, 8); } };
  switch (base) {
    case 'ch': case 'slst': add([[-0.55, H - 0.08, 0], [-0.1, H + 0.06, 0.12], [0.5, H - 0.05, 0]], R, 7); add([[-0.55, H - 0.1, 0], [0, H - 0.26, 0.1], [0.5, H - 0.12, 0]], R, 7); break;
    case 'sc': vee(0, H); top(H); break;
    case 'blo': vee(0, H); top(H); add([[-0.52, 0.02, 0.2], [0, 0, 0.32], [0.52, 0.02, 0.2]], R, 6); break;
    case 'flo': vee(0, H, 0.1); top(H, 0.06); break;
    case 'hdc': vee(H * 0.28, H); add([[-0.03, -0.1, 0], [-0.12, H * 0.2, 0.12], [0.05, H * 0.45, 0.08]]); add([[-0.4, H * 0.5, 0], [0, H * 0.42, 0.24], [0.4, H * 0.55, 0]], R * 0.85, 6); top(H); break;
    case 'dc': post(H * 0.86, 1); top(H); break;
    case 'tr': post(H * 0.9, 2); top(H); break;
    case 'dtr': post(H * 0.92, 3); top(H); break;
    case 'fp': post(H * 0.9, 2, 0.2); top(H); break;
    case 'bp': post(H * 0.88, 1, -0.1); top(H); break;
    case 'drop': // as wide as the stitch it hides, and in front of it
      for (const m of [-1, 1]) add([[0.1 * m, H * 0.02, 0], [0.27 * m, H * 0.2, 0.3], [0.3 * m, H * 0.55, 0.34], [0.32 * m, H * 0.82, 0.22], [0.36 * m, H * 0.98, 0.04]], R * 1.75, 10);
      add([[-0.42, H * 0.42, 0.2], [0, H * 0.52, 0.6], [0.42, H * 0.62, 0.2]], R, 6); top(H); break;
    case 'bobble': bulb(5, 0.78, 1.05); top(H); break;
    case 'puff': bulb(4, 0.55, 0.9); top(H); break;
    case 'popcorn': bulb(5, 1, 0.9); add([[-0.4, H * 0.85, 0.2], [0, H * 0.92, 0.5], [0.4, H * 0.85, 0.2]], R, 6); top(H); break;
    case 'loop': vee(0, H); top(H); add([[0.06, 0.45, 0.1], [0.34, 0.1, 0.55], [0.2, -0.9, 0.62], [-0.2, -0.95, 0.66], [-0.34, 0.1, 0.5], [-0.06, 0.45, 0.1]], R * 0.75, 14); break;
    case 'picot': add([[-0.12, H * 0.95, 0], [-0.32, H * 1.35, 0.06], [0, H * 1.65, 0.1], [0.32, H * 1.35, 0.06], [0.12, H * 0.95, 0]], R, 12); break;
  }
  return s;
}
const geoCache = new Map();
function stitchGeometry(base, low) {
  const key = base + (low ? 'L' : ''); if (geoCache.has(key)) return geoCache.get(key);
  const H = (BASES[base].len || BASES[base].h) * RATIO, pos = [], nor = [], uv = [], idx = []; let o = 0;
  for (const s of strands(base)) {
    const curve = new THREE.CatmullRomCurve3(s.pts), g = new THREE.TubeGeometry(curve, low ? Math.ceil(s.n * 0.5) : s.n, s.r, low ? 4 : 6, false), len = curve.getLength();
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
    const u = g.attributes.uv.array; for (let i = 0; i < u.length; i += 2) uv.push(u[i] * len * 2.2, u[i + 1]);
    for (const i of g.index.array) idx.push(i + o); o += g.attributes.position.count; g.dispose();
  }
  for (let i = 1; i < pos.length; i += 3) { pos[i] /= H; nor[i] *= H; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  geoCache.set(key, g); return g;
}

let yarnTex;
function yarnTexture() {
  if (yarnTex) return yarnTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), im = x.createImageData(64, 64);
  for (let v = 0; v < 64; v++) for (let u = 0; u < 64; u++) { // three plies running diagonally, with a little fuzz
    const p = ((u + v * 1) / 64 * 2) % 1, g = 150 + 105 * Math.pow(Math.sin(p * Math.PI), 0.6) - Math.random() * 22, i = (v * 64 + u) * 4;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = g; im.data[i + 3] = 255;
  }
  x.putImageData(im, 0, 0); yarnTex = new THREE.CanvasTexture(c); yarnTex.wrapS = yarnTex.wrapT = THREE.RepeatWrapping; yarnTex.colorSpace = THREE.SRGBColorSpace; yarnTex.anisotropy = 4; return yarnTex;
}

function glowDisc(rgb, strength) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, `rgba(${rgb},${(strength * Math.pow(Math.cos((i / 10) * Math.PI / 2), 2)).toFixed(3)})`);
  x.fillStyle = g; x.fillRect(0, 0, 256, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.renderOrder = -1; return m;
}

export class Stage {
  constructor(el, { mini = false, onMove } = {}) {
    this.el = el; this.mini = mini; this.onMove = onMove; this.parts = []; this.keys = [];
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.shadowMap.enabled = !mini; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    el.append(this.renderer.domElement); this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(32, 1, 0.5, 3000); this.camera.position.set(4, 8, 30);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xeed9d2, 2));
    const key = this.key = new THREE.DirectionalLight(0xfff4e6, 2.5); key.castShadow = !mini; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.intensity = 0.75; this.scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xffffff, 0.8); rim.position.set(-3, 2, -4); this.scene.add(rim);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.2 })); this.floor.rotation.x = -Math.PI / 2; this.floor.receiveShadow = true; if (!mini) { this.scene.add(this.floor); this.pool = glowDisc('255,255,255', 0.5); this.contact = glowDisc('44,26,48', 0.42); this.scene.add(this.pool, this.contact); }
    this.controls = new OrbitControls(this.camera, this.renderer.domElement); this.controls.enableDamping = true; this.controls.dampingFactor = 0.09; this.controls.addEventListener('change', () => this.dirty = true);
    this.controls.addEventListener('start', () => { this.controls.autoRotate = false; this.userMoved = true; });
    this.mat = new THREE.MeshStandardMaterial({ map: yarnTexture(), bumpMap: yarnTexture(), bumpScale: 1.2, roughness: 0.95 });
    this.backMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    if (!mini) {
      this.gizmo = new TransformControls(this.camera, this.renderer.domElement); this.scene.add(this.gizmo.getHelper());
      this.gizmo.addEventListener('dragging-changed', e => { this.controls.enabled = !e.value; if (!e.value && this.gizmo.object) { const o = this.gizmo.object; onMove?.(o.userData.i, o.position.toArray(), [o.rotation.x, o.rotation.y, o.rotation.z].map(a => a * 180 / Math.PI)); } });
      this.gizmo.addEventListener('change', () => this.dirty = true);
      this.gizmo.addEventListener('objectChange', () => { const o = this.gizmo.object, m = this.parts[o.userData.i]?.twin; if (m) { m.children[0].position.copy(o.position); m.children[0].rotation.copy(o.rotation); } });
    }
    if (!mini) el.addEventListener('pointerdown', e => this.grab(e), true);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el); this.resize();
    this.renderer.setAnimationLoop(() => { this.controls.update(); if (this.flashAt) { const t = (performance.now() - this.flashAt) / 1200; if (t >= 1) this.flashAt = 0; this.tint(this.glow = Math.max(0, Math.min(1, (1 - t) * 1.8))); } if (this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.camera); } });
  }
  resize() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h); this.gizmo?.setSize(Math.max(0.8, Math.min(2.8, (matchMedia('(pointer:coarse)').matches ? 520 : 380) / h))); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true; if (!this.userMoved && this.parts.length) this.frame(); }
  setBackdrop(hex) { this.bg = hex; }

  // items: [{key, layout, pos, rot, pair}], colors: hex list
  setParts(items, colors) {
    const total = items.reduce((a, p) => a + p.layout.legs.length, 0), low = total > 5000, tag = colors.join() + low;
    items.forEach((it, i) => {
      const key = it.key + tag, old = this.parts[i];
      if (!old || old.key !== key || old.pair !== it.pair) { if (old) this.drop(old); this.parts[i] = this.build(it, i, colors, low); this.parts[i].key = key; }
      const p = this.parts[i];
      for (const g of [p.group, p.twin?.children[0]]) if (g) { g.position.set(...it.pos); g.rotation.set(...it.rot.map(a => a * Math.PI / 180)); }
    });
    while (this.parts.length > items.length) this.drop(this.parts.pop());
    const was = this.box, box = new THREE.Box3().setFromObject(this.root); this.box = box; this.grew = !!was && !was.isEmpty() && !box.isEmpty() && !was.equals(box) ? was : null;
    if (this.pool) this.pool.visible = this.contact.visible = !box.isEmpty();
    if (!box.isEmpty()) {
      const c = box.getCenter(V(0, 0, 0)), r = this.radius = Math.max(2, box.getSize(V(0, 0, 0)).length() / 2);
      this.floor.position.y = box.min.y - 0.02;
      if (this.pool) { // light on the floor around the piece, and a soft dark patch where it touches
        const s = box.getSize(V(0, 0, 0)), a = Math.max(s.x, s.z);
        this.pool.position.set(c.x, box.min.y - 0.05, c.z); this.pool.scale.set(a * 2.3 + r * 0.4, a * 2.3 + r * 0.4, 1);
        this.contact.position.set(c.x, box.min.y - 0.035, c.z); this.contact.scale.set(s.x * 1.25, Math.max(s.z * 1.25, s.x * 0.12), 1);
      }
      this.key.position.set(c.x + r * 1.3, c.y + r * 2.4, c.z + r * 1.9); this.key.target.position.copy(c);
      const s = this.key.shadow.camera; s.left = s.bottom = -r * 1.5; s.right = s.top = r * 1.5; s.near = 0.1; s.far = r * 7; s.updateProjectionMatrix(); this.key.shadow.normalBias = 0.04;
    }
    this.key.castShadow = !this.mini && total < 14000; this.dirty = true;
  }
  build(it, i, colors, low) {
    const { legs, strips } = it.layout, group = new THREE.Group(); group.userData.i = i;
    const by = new Map(); legs.forEach((l, k) => { if (!by.has(l.base)) by.set(l.base, []); by.get(l.base).push(k); });
    const m = new THREE.Matrix4(), X = V(0, 0, 0), Y = V(0, 0, 0), Z = V(0, 0, 0), A = V(0, 0, 0), col = new THREE.Color(), cols = colors.map(c => new THREE.Color(c)), meshes = [];
    for (const [base, ks] of by) {
      const mesh = new THREE.InstancedMesh(stitchGeometry(base, low), this.mat, ks.length);
      ks.forEach((k, j) => {
        const l = legs[k]; A.set(...l.a); Y.set(...l.b).sub(A); if (Y.length() < 1e-3) Y.set(0, 1e-3, 0);
        Z.set(...l.n); X.crossVectors(Y, Z); if (X.lengthSq() < 1e-8) X.set(1, 0, 0); X.normalize(); Z.crossVectors(X, Y).normalize();
        X.multiplyScalar(l.w * 1.04); Z.multiplyScalar(it.w); m.makeBasis(X, Y, Z).setPosition(A); mesh.setMatrixAt(j, m);
        const f = 1 + (((k * 7919) % 17) / 17 - 0.5) * 0.09; col.copy(cols[l.c] || cols[0]).multiplyScalar(f); mesh.setColorAt(j, col);
      });
      mesh.castShadow = mesh.receiveShadow = !this.mini; mesh.frustumCulled = false; mesh.userData.ks = ks; mesh.userData.plain = mesh.instanceColor.array.slice(); meshes.push(mesh); group.add(mesh);
    }
    // inner surface: closes the gaps between solid stitches and is what the pointer hits
    const pos = [], vc = [], idx = [], solidIdx = [], faceRow = [], rowEnd = [];
    const open = {}; for (const l of legs) { const o = open[l.row] ||= [0, 0]; o[0]++; if (l.base === 'ch') o[1]++; } // a few chains, as at the corners of a square, don't make a row see-through
    const airy = new Set(legs.filter(l => BASES[l.base].h > 1.5 && !(l.pl?.d > 1) && l.base !== 'bobble' && l.base !== 'popcorn' || l.base === 'ch' && open[l.row][1] > open[l.row][0] * 0.3).map(l => l.row));
    const mainC = new Map(), tally = {}; legs.forEach(l => { const k = l.row + ':' + l.c, n = tally[k] = (tally[k] || 0) + 1; if (!mainC.has(l.row) || n > tally[l.row + ':' + mainC.get(l.row)]) mainC.set(l.row, l.c); });
    for (const s of strips) {
      const o = pos.length / 3, n = s.a.length; for (const p of s.a) pos.push(...p); for (const p of s.b) pos.push(...p);
      col.copy(cols[mainC.get(s.row)] || cols[0]).multiplyScalar(0.55); for (let k = 0; k < n * 2; k++) vc.push(col.r, col.g, col.b);
      for (let k = 0; k < n - 1; k++) { const q = [o + k, o + k + 1, o + n + k, o + k + 1, o + n + k + 1, o + n + k]; idx.push(...q); faceRow.push(s.row, s.row); if (!airy.has(s.row)) solidIdx.push(...q); }
      rowEnd[s.row] = solidIdx.length;
    }
    let back, pick;
    if (pos.length) {
      const P = new THREE.Float32BufferAttribute(pos, 3), g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('color', new THREE.Float32BufferAttribute(vc, 3)); g.setIndex(solidIdx); g.computeVertexNormals();
      back = new THREE.Mesh(g, this.backMat); back.receiveShadow = !this.mini; back.castShadow = !this.mini; group.add(back);
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', P); pg.setIndex(idx); pick = new THREE.Mesh(pg, this.backMat); pick.visible = false; pick.userData = { part: i, faceRow }; group.add(pick);
    }
    this.root.add(group);
    const rec = { group, meshes, back, pick, legs, strips, rowEnd, pair: it.pair };
    if (it.pair) { const t = new THREE.Group(), g = group.clone(); t.scale.x = -1; g.children.forEach((c, k) => { if (c.isInstancedMesh) c.instanceColor = group.children[k].instanceColor; }); t.add(g); this.root.add(t); rec.twin = t; } // both of a pair light up together
    return rec;
  }
  drop(p) {
    if (this.gizmo?.object === p.group) this.gizmo.detach();
    this.root.remove(p.group); if (p.twin) this.root.remove(p.twin);
    p.meshes.forEach(m => m.dispose()); p.twin?.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); p.back?.geometry.dispose(); p.pick?.geometry.dispose();
  }
  // Show only the first n stitches of a part (n = null shows everything)
  progress(i, n) {
    this.parts.forEach((p, j) => {
      const lim = n == null || j !== i ? Infinity : n;
      const set = m => { const ks = m.userData.ks; if (lim === Infinity) { m.count = ks.length; return; } let lo = 0, hi = ks.length; while (lo < hi) { const c = (lo + hi) >> 1; if (ks[c] < lim) lo = c + 1; else hi = c; } m.count = lo; };
      p.meshes.forEach(set); p.twin?.traverse(o => { if (o.isInstancedMesh) set(o); });
      const row = lim === Infinity || lim >= p.legs.length ? Infinity : (p.legs[lim]?.row ?? 1) - 1, end = row === Infinity ? Infinity : p.rowEnd[row] ?? 0;
      p.back?.geometry.setDrawRange(0, end);
    }); this.dirty = true;
  }
  // Show which stitches a row is, then go back to the real yarn colors: 'flash' fades away, 'hold' stays until the next call
  highlight(i, rows, how) { this.lit = [i, rows]; this.glow = how === 'flash' ? 1 : how === 'hold' ? 0.6 : 0; this.flashAt = how === 'flash' ? performance.now() : 0; this.tint(this.glow); }
  tint(g) {
    const [i, rows] = this.lit || [], want = new Set(g > 0 && rows || []);
    this.parts.forEach((p, j) => p.meshes.forEach(m => {
      const from = m.userData.plain, to = m.instanceColor.array, ks = m.userData.ks; let hit = false;
      if (j === i && want.size) for (let k = 0; k < ks.length; k++) { const o = k * 3, sel = want.has(p.legs[ks[k]].row), dark = from[o] * 0.3 + from[o + 1] * 0.59 + from[o + 2] * 0.11 < 0.45; hit ||= sel; for (let c = 0; c < 3; c++) to[o + c] = sel ? (dark ? from[o + c] + (1 - from[o + c]) * 0.5 * g : from[o + c] * (1 - 0.5 * g)) : from[o + c]; }
      if (!hit && m.userData.lit) to.set(from); if (hit || m.userData.lit) m.instanceColor.needsUpdate = true; m.userData.lit = hit;
    })); this.dirty = true;
  }
  // Keep the whole piece in view as it changes size. If the person has turned or zoomed the view, keep their angle and closeness.
  follow() {
    const was = this.grew; this.grew = null; if (!was) return; if (!this.userMoved) return this.frame();
    const size = b => Math.max(1, b.getSize(V(0, 0, 0)).length()), k = size(this.box) / size(was), c = this.controls, off = this.camera.position.clone().sub(c.target);
    c.target.add(this.box.getCenter(V(0, 0, 0)).sub(was.getCenter(V(0, 0, 0)))); this.camera.position.copy(c.target).addScaledVector(off, k); c.update(); this.dirty = true;
  }
  frame(front = false) {
    if (!this.box || this.box.isEmpty()) return;
    const c = this.box.getCenter(V(0, 0, 0)), s = this.box.getSize(V(0, 0, 0)), a = this.camera.aspect, t = Math.tan(this.camera.fov * Math.PI / 360);
    const w = Math.hypot(s.x, s.z * 0.5), flat = s.y < Math.max(s.x, s.z) * 0.35;
    const d = Math.max((flat ? s.z * 0.9 + s.y : s.y) / 2 / t, w / 2 / t / a) * 1.22 + s.z / 2, near = this.mini || this.closeUp ? 0 : 8;
    const dir = flat ? V(0.18, 0.95, 0.75) : front ? V(0, 0.05, 1) : s.z < s.y * 0.15 ? V(0.22, 0.1, 1) : V(0.28, 0.3, 1);
    this.controls.target.copy(c); this.camera.position.copy(c).addScaledVector(dir.normalize(), Math.max(d, near)); this.camera.near = d / 100; this.camera.far = d * 20; this.camera.updateProjectionMatrix(); this.controls.update(); this.dirty = true;
  }
  hit(x, y) {
    const r = this.renderer.domElement.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), this.camera);
    this.root.updateMatrixWorld(); const h = ray.intersectObjects(this.parts.flatMap(p => [p.pick, p.twin?.children[0].children.at(-1)]).filter(o => o?.userData.faceRow))[0];
    return h ? { part: h.object.userData.part, row: h.object.userData.faceRow[h.faceIndex], at: h.point, twin: h.object !== this.parts[h.object.userData.part]?.pick } : null;
  }
  // While Move is on, the piece itself can be dragged as well as its arrows
  grab(e) {
    const g = this.gizmo, o = g?.object; if (!o || g.mode !== 'translate' || e.button || !e.isPrimary) return; g.pointerHover(g._getPointer(e)); if (g.axis) return;
    const t = this.hit(e.clientX, e.clientY), i = o.userData.i; if (t?.part !== i) return; e.stopPropagation();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(V(0, 0, 0)), t.at), from = o.position.clone(), ray = new THREE.Raycaster(), p = V(0, 0, 0); let moved = false;
    const move = q => { if (q.pointerId !== e.pointerId) return; const r = this.renderer.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((q.clientX - r.left) / r.width) * 2 - 1, 1 - ((q.clientY - r.top) / r.height) * 2), this.camera); if (!ray.ray.intersectPlane(plane, p)) return; if (!moved && Math.hypot(q.clientX - e.clientX, q.clientY - e.clientY) < 4) return; moved = true; p.sub(t.at); if (t.twin) p.x = -p.x; o.position.copy(from).add(p); this.parts[i].twin?.children[0].position.copy(o.position); this.dirty = true; };
    const up = q => { if (q.pointerId !== e.pointerId) return; removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (moved) this.onMove?.(i, o.position.toArray(), [o.rotation.x, o.rotation.y, o.rotation.z].map(a => a * 180 / Math.PI)); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  boxOf(i) { this.root.updateMatrixWorld(); return new THREE.Box3().setFromObject(this.parts[i].group); }
  arrange(i, mode) { if (!this.gizmo) return; if (i == null || !this.parts[i]) this.gizmo.detach(); else { this.gizmo.setMode(mode); this.gizmo.attach(this.parts[i].group); } this.dirty = true; }
  spin(on) { this.controls.autoRotate = on; this.controls.autoRotateSpeed = 2.2; this.dirty = true; }
  // Clean render at any size, without the selection tint or gizmo
  snapshot(w, h) {
    const helper = this.gizmo?.getHelper(), vis = helper?.visible, size = this.renderer.getSize(new THREE.Vector2()), pr = this.renderer.getPixelRatio(), pos = this.camera.position.clone(), tgt = this.controls.target.clone(), asp = this.camera.aspect;
    this.tint(0); if (helper) helper.visible = false;
    this.renderer.setPixelRatio(1); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    const dir = pos.clone().sub(tgt).normalize(), keep = this.userMoved; this.closeUp = true; this.frame(); this.closeUp = false; if (keep) { const d = this.camera.position.distanceTo(this.controls.target); this.camera.position.copy(this.controls.target).addScaledVector(dir, d); this.camera.lookAt(this.controls.target); }
    this.renderer.render(this.scene, this.camera);
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(this.renderer.domElement, 0, 0);
    this.tint(this.glow); if (helper) helper.visible = vis;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(size.x, size.y); this.camera.aspect = asp; this.camera.position.copy(pos); this.controls.target.copy(tgt); this.camera.updateProjectionMatrix(); this.controls.update(); this.renderer.render(this.scene, this.camera);
    return c;
  }
  // The same view as a finished picture, backdrop included
  picture(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); paintBackdrop(x, w, h, this.bg || '#d3dae2'); x.drawImage(this.snapshot(w, h), 0, 0); return c; }
  dispose() { this.ro.disconnect(); this.renderer.setAnimationLoop(null); this.parts.forEach(p => this.drop(p)); this.controls.dispose(); this.renderer.dispose(); this.renderer.forceContextLoss(); this.renderer.domElement.remove(); }
}
