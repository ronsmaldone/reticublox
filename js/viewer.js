// Reticublox — three.js viewer: exact printable mesh of one block, or an assembled patch of a net.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { v3 } from './nets.js';
import { alignDirs, apply } from './rot.js';

/** Surface finishes for the preview (and saved images): three.js roughness / metalness. */
/** Display colour of the inside of the magnet pockets (lime: stands out on any block colour). */
export const POCKET_COLOR = 0x8ce01e;
export const FINISHES = {
  matte: { label: 'Matte', roughness: 0.85, metalness: 0 },
  satin: { label: 'Satin', roughness: 0.5, metalness: 0.05 },
  glossy: { label: 'Glossy', roughness: 0.18, metalness: 0.08 },
  metal: { label: 'Metallic', roughness: 0.32, metalness: 0.65 },
};
const material = (color, finish = 'satin') => new THREE.MeshStandardMaterial({ color: color, ...(({ roughness, metalness }) => ({ roughness, metalness }))(FINISHES[finish] || FINISHES.satin) });

export class Viewer {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.localClippingEnabled = true; // atoms cut flat at a magnet face in the sketch view
    // labels: sprites on blocks (in the scene) and captions on a screen-space overlay (hud), both drawn into
    // the canvas so a recorded movie has them
    this.hud = new THREE.Scene(); this.hudCam = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10);
    this.labels = []; this.renderer.autoClear = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    // two cameras, one in use: perspective (default) or orthographic (parallel lines stay parallel)
    this.persp = new THREE.PerspectiveCamera(40, 1, 0.5, 20000);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 20000);
    for (const c of [this.persp, this.ortho]) { c.up.set(0, 0, 1); c.position.set(120, -160, 140); }
    this.orthoH = 200; // height of the orthographic view at zoom 1, mm
    this.camera = this.persp;
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    const d1 = new THREE.DirectionalLight(0xffffff, 1.6); d1.position.set(1, -2, 3); this.scene.add(d1);
    const d2 = new THREE.DirectionalLight(0xffffff, 0.6); d2.position.set(-2, 1, 1); this.scene.add(d2);
    this.content = new THREE.Group();
    this.scene.add(this.content);
    // the model (assembled, or one block) can be turned about its own centre (pivot): Position buttons, movies
    this.modelQ = new THREE.Quaternion(); this.pivot = new THREE.Vector3(); this.isAssembly = false;
    this.ghosts = new THREE.Group(); // add-here markers while editing: not framed, not in saved images
    this.scene.add(this.ghosts);
    this.onPick = null; // (pick) => …  set while editing the assembled model
    this.setupPicking();
    this.grid = null;
    this.setTheme();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.beforeRender = null; // (time ms) → …  a movie moving the camera or building the model
    this.onBlockPick = null; // (block) → …  click a block to label it
    const loop = t => {
      if (this.beforeRender) this.beforeRender(t); else this.controls.update();
      this.drawFrame();
      requestAnimationFrame(loop);
    };
    loop();
  }

  drawFrame() {
    const r = this.renderer;
    if (this.labels.length) this.layoutLabels();
    r.clear(); r.render(this.scene, this.camera);
    if (this.hud.children.length) { r.clearDepth(); r.render(this.hud, this.hudCam); }
  }

  // ---------------- labels (movies) ----------------
  /** A label image: rounded box, text in one or more lines → { tex, w, h } (w, h in CSS pixels). */
  labelTexture(text, { px = 15, caption = false } = {}) {
    const k = 3, pad = caption ? 12 : 7, lines = String(text).split('\n');
    const font = `${caption ? 600 : 600} ${px * k}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = font;
    const tw = Math.max(...lines.map(l => g.measureText(l).width)) / k, lh = px * 1.3;
    const w = Math.ceil(tw + 2 * pad), h = Math.ceil(lines.length * lh + 2 * pad * 0.7);
    c.width = w * k; c.height = h * k;
    g.scale(k, k);
    const r = Math.min(8, h / 2);
    g.fillStyle = caption ? 'rgba(17, 24, 39, 0.78)' : 'rgba(17, 24, 39, 0.82)';
    g.beginPath(); g.roundRect(0.5, 0.5, w - 1, h - 1, r); g.fill();
    if (!caption) { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1; g.stroke(); }
    g.fillStyle = '#ffffff'; g.font = `${caption ? 600 : 600} ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    g.textBaseline = 'middle'; g.textAlign = 'center';
    lines.forEach((l, i) => g.fillText(l, w / 2, pad * 0.7 + lh * (i + 0.5)));
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return { tex, w, h };
  }
  /**
   * labels: [{ target: 'caption' | 'nodes' | 'linkers' | 'block', text, type?, blockId?, pos?, size, from?, to? }];
   * autoText(block) gives a block's own name when a label has no text of its own.
   */
  setLabels(list, autoText = () => '') {
    for (const L of this.labels) { L.obj.parent?.remove(L.obj); L.obj.material.map.dispose(); L.obj.material.dispose(); L.obj.geometry?.dispose?.(); }
    this.labels = [];
    const PX = { S: 13, M: 16, L: 21, XL: 28 };
    for (const lab of list) {
      const px = PX[lab.size] || 16;
      if (lab.target === 'caption') {
        if (!lab.text) continue;
        const { tex, w, h } = this.labelTexture(lab.text, { px: px * 1.25, caption: true });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
        this.hud.add(mesh);
        this.labels.push({ obj: mesh, lab, w, h, caption: true });
        continue;
      }
      const blocks = (this.blocks || []).filter(g => {
        const b = g.userData.block;
        if (lab.target === 'block') return b.id === lab.blockId;
        if (b.layer !== 0) return false; // stacked layers: label the first one only
        if (lab.target === 'nodes') return b.kind === 'node' && (!lab.type || b.type === lab.type);
        if (lab.target === 'linkers') return b.kind === 'edge';
        return false;
      });
      const cache = new Map();
      for (const g of blocks) {
        const text = lab.text || autoText(g.userData.block);
        if (!text) continue;
        if (!cache.has(text)) cache.set(text, this.labelTexture(text, { px }));
        const { tex, w, h } = cache.get(text);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false }));
        sp.center.set(0.5, -0.35); sp.renderOrder = 999; // just above the block's centre, always on top
        sp.position.set(...g.userData.block.centre);
        g.add(sp);
        this.labels.push({ obj: sp, lab, w, h });
      }
    }
    this.layoutLabels();
  }
  /** Sizes and places labels in screen pixels (called every frame: the camera and zoom change in movies). */
  layoutLabels() {
    const W = this.host.clientWidth || 1, H = this.host.clientHeight || 1;
    if (this.hudCam.right !== W || this.hudCam.top !== H) { Object.assign(this.hudCam, { left: 0, right: W, top: H, bottom: 0 }); this.hudCam.updateProjectionMatrix(); }
    const persp = this.camera === this.persp;
    const unit = persp ? 2 * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)) / H : (this.orthoH / (this.ortho.zoom || 1)) / H;
    const m = 16, caps = { top: [], bottom: [], 'top-left': [], 'top-right': [], 'bottom-left': [], 'bottom-right': [], center: [] };
    for (const L of this.labels) {
      if (!L.caption) {
        // the block group may be scaled (building up): undo it so the label stays its size
        const s = L.obj.parent?.scale.x || 1;
        L.obj.scale.set(L.w * unit / s, L.h * unit / s, 1);
        continue;
      }
      (caps[L.lab.pos] || caps.bottom).push(L);
    }
    for (const [pos, list] of Object.entries(caps)) {
      let off = 0;
      for (const L of (pos.startsWith('bottom') ? [...list].reverse() : list)) {
        const x = pos.endsWith('left') ? m + L.w / 2 : pos.endsWith('right') ? W - m - L.w / 2 : W / 2;
        const y = pos.startsWith('top') ? H - m - off - L.h / 2 : pos === 'center' ? H / 2 - off : m + off + L.h / 2;
        L.obj.position.set(x, y, 0); L.obj.scale.set(L.w, L.h, 1);
        off += L.h + 8;
      }
    }
  }
  /** Movie time t (s): each label shows between its from and to times; null shows them all. */
  setLabelTime(t) {
    for (const L of this.labels) {
      const f = L.lab.from === '' || L.lab.from == null ? -Infinity : +L.lab.from, e = L.lab.to === '' || L.lab.to == null ? Infinity : +L.lab.to;
      L.obj.visible = t == null || (t >= f && t <= e);
    }
  }

  /** Click (without dragging) a tagged mesh → onPick(tag); hovering highlights the whole block. */
  setupPicking() {
    const el = this.renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const pickAt = e => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects([this.ghosts, this.content], true).find(h => h.object.userData.pick && h.object.visible);
      if (hit) return hit.object.userData.pick;
      // thin blocks (molecular models) are mostly gaps: take the nearest block centre within ~28 px
      let best = null, bestD = 28;
      for (const c of this.pickCentres || []) {
        const v = new THREE.Vector3(...c.pos).applyMatrix4(this.content.matrixWorld).project(this.camera);
        if (v.z > 1) continue;
        const d = Math.hypot((v.x - ndc.x) * r.width / 2, (v.y - ndc.y) * r.height / 2);
        if (d < bestD) { bestD = d; best = c.pick; }
      }
      return best;
    };
    let down = null;
    el.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    // labelling (movies): a click on any block of the assembled model → onBlockPick(its block info)
    el.addEventListener('pointerup', e => {
      if (!this.onBlockPick || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      for (const h of ray.intersectObject(this.content, true)) {
        let o = h.object;
        while (o && !o.userData.block) o = o.parent;
        if (o && o.visible) { this.onBlockPick(o.userData.block); return; }
      }
    });
    el.addEventListener('pointerup', e => {
      if (!this.onPick || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const pick = pickAt(e);
      if (pick) this.onPick(pick);
    });
    el.addEventListener('pointermove', e => {
      if (!this.onPick || e.buttons) return;
      const pick = pickAt(e);
      this.setHover(pick);
      el.style.cursor = pick ? 'pointer' : '';
    });
    el.addEventListener('pointerleave', () => { this.setHover(null); el.style.cursor = ''; });
  }
  setHover(pick) {
    const same = (a, b) => a && b && a.kind === b.kind && a.key === b.key;
    if (same(pick, this.hover)) return;
    const each = (p, f) => { if (p) for (const g of [this.content, this.ghosts]) g.traverse(o => { if (o.isMesh && same(o.userData.pick, p)) f(o); }); };
    each(this.hover, o => { if (o.userData.baseMat) o.material = o.userData.baseMat; });
    this.hoverMats ??= new Map();
    each(pick, o => {
      o.userData.baseMat = o.material;
      if (!this.hoverMats.has(o.material)) {
        const m = o.material.clone();
        if (pick.kind === 'ghost' || pick.kind === 'ghostLink') m.opacity = 0.75;
        else { m.emissive = new THREE.Color(0xff4d4d); m.emissiveIntensity = 0.45; }
        this.hoverMats.set(o.material, m);
      }
      o.material = this.hoverMats.get(o.material);
    });
    this.hover = pick;
  }

  setTheme() {
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    this.themeBg = new THREE.Color(dark ? 0x1b1f24 : 0xf3f4f6);
    if (!this.transparent) this.scene.background = this.themeBg;
    this.gridColors = dark ? [0x3a4048, 0x2a2f36] : [0xc9ced6, 0xe1e4e8];
  }

  /** Draw with a transparent background (movies recorded for video editing), or the theme's colour again. */
  setTransparent(on) {
    this.transparent = !!on;
    this.scene.background = on ? null : this.themeBg;
    this.renderer.setClearColor(0x000000, 0);
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    Object.assign(this.hudCam, { left: 0, right: w, top: h, bottom: 0 }); this.hudCam.updateProjectionMatrix();
    this.persp.aspect = w / h;
    this.persp.updateProjectionMatrix();
    this.setOrthoFrustum();
  }
  setOrthoFrustum() {
    const a = (this.host.clientWidth / this.host.clientHeight) || 1, h = this.orthoH / 2;
    Object.assign(this.ortho, { left: -h * a, right: h * a, top: h, bottom: -h });
    this.ortho.updateProjectionMatrix();
  }
  get projection() { return this.camera === this.ortho ? 'ortho' : 'persp'; }
  /**
   * Switch between 'persp' and 'ortho', keeping the view direction, the point looked at and the size
   * of the model on screen (at the distance of that point).
   */
  setProjection(mode) {
    const next = mode === 'ortho' ? this.ortho : this.persp;
    if (next === this.camera) return;
    const prev = this.camera, target = this.controls.target, tanHalf = Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2));
    const offset = prev.position.clone().sub(target), dist = offset.length() || 1;
    if (next === this.ortho) {
      this.orthoH = 2 * dist * tanHalf; // what the perspective camera sees at the target
      next.zoom = 1;
      next.position.copy(prev.position);
    } else {
      const visible = this.orthoH / (prev.zoom || 1);
      next.position.copy(target).add(offset.normalize().multiplyScalar(visible / (2 * tanHalf)));
    }
    next.near = prev.near; next.far = prev.far;
    next.up.copy(prev.up);
    next.lookAt(target);
    this.camera = next;
    this.controls.object = next;
    this.setOrthoFrustum();
    this.persp.updateProjectionMatrix();
    this.controls.update();
  }

  clear() {
    for (const g of [this.content, this.ghosts]) { g.quaternion.identity(); g.position.set(0, 0, 0); }
    this.isAssembly = false;
    this.pickCentres = [];
    this.blocks = []; this.buildSeq = null;
    this.labels = this.labels.filter(L => L.caption);
    this.content.traverse(o => { o.geometry?.dispose(); });
    this.content.clear();
    this.ghosts.clear();
    this.hover = null;
    if (this.grid) { this.scene.remove(this.grid); this.grid = null; }
  }

  addGrid(size, z = 0) {
    const n = Math.max(10, Math.round(size / 10));
    this.grid = new THREE.GridHelper(n * 10, n, ...this.gridColors);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.z = z;
    this.scene.add(this.grid);
  }

  frame(box, keepView = false) {
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2 || 50;
    if (!keepView) {
      this.controls.target.copy(c);
      const dir = new THREE.Vector3(0.55, -0.75, 0.65).normalize();
      this.camera.position.copy(c).addScaledVector(dir, r * 3.3);
      // the orthographic view shows what the perspective one would at the target
      this.orthoH = 2 * r * 3.3 * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2));
      this.ortho.zoom = 1;
      this.setOrthoFrustum();
    }
    this.camera.near = r / 100; this.camera.far = r * 50;
    this.camera.updateProjectionMatrix();
  }

  // ---------------- for movies ----------------
  /** The camera as plain numbers: where it is, what it looks at, the orthographic zoom. */
  getView() {
    const c = this.camera, t = this.controls.target;
    return { pos: [c.position.x, c.position.y, c.position.z], target: [t.x, t.y, t.z], zoom: this.ortho.zoom, rot: this.modelQ.toArray() };
  }
  /** Turn the assembled model to quaternion q ([x, y, z, w]; null: as built). */
  setModelRotation(q) {
    if (q) this.modelQ.fromArray(q).normalize(); else this.modelQ.identity();
    this.applyModelRotation();
  }
  applyModelRotation() {
    if (!this.isAssembly) return;
    for (const g of [this.content, this.ghosts]) { // the add-here markers turn with the model
      g.quaternion.copy(this.modelQ);
      g.position.copy(this.pivot).sub(this.pivot.clone().applyQuaternion(this.modelQ));
    }
  }
  /** Turn the model by deg degrees about the x, y or z axis (through its centre); returns the new rotation. */
  turnModel(axis, deg) {
    const k = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis];
    this.modelQ.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...k), deg * Math.PI / 180)).normalize();
    this.applyModelRotation();
    return this.modelQ.toArray();
  }
  /** The model's turn as angles about x, y, z (degrees, applied in that order). */
  modelAngles() {
    const e = new THREE.Euler().setFromQuaternion(this.modelQ, 'XYZ');
    return [e.x, e.y, e.z].map(a => Math.round(a * 180 / Math.PI * 10) / 10 + 0);
  }
  /** Look straight along the x, y or z axis at the model's centre, keeping the distance (the model as built). */
  lookAlong(axis) {
    this.setModelRotation(null);
    const t = this.isAssembly ? this.pivot.clone() : this.controls.target.clone();
    const d = this.camera.position.distanceTo(this.controls.target) || 200;
    const dir = { x: [1, 0, 0], y: [0, -1, 0], z: [0, -1e-4, 1] }[axis];
    this.controls.target.copy(t);
    this.camera.position.copy(t).addScaledVector(new THREE.Vector3(...dir).normalize(), d);
    this.camera.lookAt(t);
    this.controls.update();
  }
  setView(v) {
    if (v.rot) this.setModelRotation(v.rot);
    this.camera.position.set(...v.pos);
    this.controls.target.set(...v.target);
    if (this.camera === this.ortho) { this.ortho.zoom = v.zoom ?? 1; this.ortho.updateProjectionMatrix(); }
    this.camera.lookAt(this.controls.target);
  }
  /**
   * Build the assembled model up to `t` blocks (fractions pop a block in, growing from its centre);
   * null shows everything. Order: layer by layer, each from the block nearest its middle outwards, every
   * linker as soon as both its nodes are there (linker-free nets: nodes only).
   */
  setBuild(t) {
    const blocks = this.blocks || [];
    if (t == null) { for (const g of blocks) { g.visible = true; g.scale.setScalar(1); g.position.set(0, 0, 0); } return; }
    const seq = (this.buildSeq ??= this.buildOrder());
    seq.forEach((g, i) => {
      const f = Math.max(0, Math.min(1, t - i)), s = f * f * (3 - 2 * f);
      g.visible = s > 0.001;
      if (!g.visible) return;
      const c = g.userData.block.centre;
      g.scale.setScalar(s); g.position.set(c[0] * (1 - s), c[1] * (1 - s), c[2] * (1 - s));
    });
  }
  get buildCount() { return (this.buildSeq ??= this.buildOrder()).length; }
  buildOrder() {
    const blocks = this.blocks || [], out = [];
    const layers = [...new Set(blocks.map(g => g.userData.block.layer))].sort((a, b) => a - b);
    for (const k of layers) {
      const nodes = blocks.filter(g => g.userData.block.layer === k && g.userData.block.kind === 'node');
      const links = blocks.filter(g => g.userData.block.layer === k && g.userData.block.kind === 'edge');
      if (!nodes.length) { // fused prints (or linkers only): from the middle outwards
        const rest = blocks.filter(g => g.userData.block.layer === k && g.userData.block.kind !== 'node');
        const mid = rest.reduce((s, g) => s.map((x, i) => x + g.userData.block.centre[i] / rest.length), [0, 0, 0]);
        out.push(...rest.sort((a, b) => Math.hypot(...a.userData.block.centre.map((x, i) => x - mid[i])) - Math.hypot(...b.userData.block.centre.map((x, i) => x - mid[i]))));
        continue;
      }
      const byVi = new Map(nodes.map(g => [g.userData.block.vi, g]));
      const adj = new Map(nodes.map(g => [g.userData.block.vi, []]));
      for (const [a, b] of this.buildEdges || []) if (adj.has(a) && adj.has(b)) { adj.get(a).push(b); adj.get(b).push(a); }
      const mid = nodes.reduce((s, g) => s.map((x, i) => x + g.userData.block.centre[i] / nodes.length), [0, 0, 0]);
      const dist = g => Math.hypot(...g.userData.block.centre.map((x, i) => x - mid[i]));
      const shown = new Set(), usedLink = new Set();
      const show = vi => {
        shown.add(vi); out.push(byVi.get(vi));
        for (const l of links) if (!usedLink.has(l) && l.userData.block.ends.includes(vi) && l.userData.block.ends.every(e => shown.has(e))) { usedLink.add(l); out.push(l); }
      };
      // breadth first from the middle; pieces not joined to it (rare) follow, nearest first
      const rest = [...nodes].sort((a, b) => dist(a) - dist(b)).map(g => g.userData.block.vi);
      for (const start of rest) {
        if (shown.has(start)) continue;
        const q = [start]; show(start);
        for (let i = 0; i < q.length; i++) for (const w of adj.get(q[i]).sort((a, b) => dist(byVi.get(a)) - dist(byVi.get(b)))) if (!shown.has(w)) { show(w); q.push(w); }
      }
      out.push(...links.filter(l => !usedLink.has(l)));
    }
    return out;
  }

  /** Show the exact printable mesh (flat triangle array, mm). */
  showMesh(positions, color = 0x3d4b5c, opts = {}) { this.showMeshes([{ positions, color }], opts); }
  /** Several bodies of one block, each in its own colour (a multicolour print). */
  showMeshes(list, { finish = 'satin', keepView = false } = {}) {
    this.clear();
    for (const { positions, color } of list) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      g.computeVertexNormals();
      this.content.add(new THREE.Mesh(g, material(color, finish)));
    }
    const box = new THREE.Box3().setFromObject(this.content);
    this.addGrid(Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 1.6, 0);
    this.frame(box, keepView);
    box.getCenter(this.pivot); this.isAssembly = true; // turnable too
    this.applyModelRotation();
  }

  /**
   * Assembled patch.
   * patch: { verts:[{pos, dirs, type, color}], edges:[[p,q]] } in net units (edge = 1)
   * look: { edge: mm, nodeLook: {type: {arm, hub, bulges:[t], color, mesh?, dirs?}}, linker: {len, bulges:[t], mesh?, dirs?} | null, P }
   * mesh (exact view): the printable part's triangles in its own frame, arms along `dirs`; each copy is
   * turned onto the net's edges. Without it, or if it can't be posed, the simple ball-and-rod sketch is drawn.
   */
  showAssembly(patch, look) {
    this.clear();
    const P = look.P;
    const seg = 24;
    const mats = {};
    const mat = c => (mats[c] ??= material(c, look.finish));
    let tag = null; // the block being drawn (for picking while editing)
    // every printed block (a node, or a linker) is a group of its own, so a movie can build the model up
    let blockGroup = null;
    const startBlock = (centre, info) => {
      blockGroup = new THREE.Group(); blockGroup.userData.block = { centre, ...info };
      this.content.add(blockGroup); this.blocks.push(blockGroup);
    };
    const put = mesh => { mesh.userData.pick = tag; (blockGroup || this.content).add(mesh); };
    this.buildEdges = patch.edges.map(e => [e[2], e[3]]);
    const unitCyl = new THREE.CylinderGeometry(1, 1, 1, seg, 1, true); // along y
    const sphere = new THREE.SphereGeometry(1, seg, seg / 2);
    const cone = new THREE.CylinderGeometry(1, P.rodRadius / P.flareR, 1, seg, 1, false); // top r=1 (flare), bottom r=rod/flare
    const disc = new THREE.CylinderGeometry(1, 1, 1, seg, 1, false);
    const pocketR = (P.magnetDiameter ?? 6) / 2 + (P.clearance ?? 0.15);
    // where a magnet goes: a lime disc the size of the pocket, just proud of the magnet face at `tip`
    const pocketDisc = (tip, dir) => place(disc, mat(POCKET_COLOR), v3.sub(tip, v3.mul(dir, 0.6)), dir, 0.7, pocketR);
    // an atom sphere cut flat at a magnet face (the face at `tip`, facing `dir` away from the atom)
    const clipped = new Map();
    const ballCut = (m, at, r, tip, dir) => {
      const n = new THREE.Vector3(...dir).negate(), plane = new THREE.Plane(n, -n.dot(new THREE.Vector3(...tip)));
      const cm = m.clone(); cm.clippingPlanes = [plane]; cm.clipShadows = true; cm.side = THREE.DoubleSide;
      clipped.set(cm, true);
      ball(cm, at, r);
    };
    const Y = new THREE.Vector3(0, 1, 0);
    const place = (geom, m, from, dir, len, rScale) => {
      const mesh = new THREE.Mesh(geom, m);
      const d = new THREE.Vector3(...dir);
      mesh.quaternion.setFromUnitVectors(Y, d);
      mesh.scale.set(rScale, len, rScale);
      mesh.position.set(...v3.add(from, v3.mul(dir, len / 2)));
      put(mesh);
    };
    const ball = (m, at, r) => { const s = new THREE.Mesh(sphere, m); s.position.set(...at); s.scale.setScalar(r); put(s); };
    const armMesh = (m, origin, dir, L, bulges, flip = false) => {
      const straight = Math.max(0.5, L - P.flareLength);
      place(unitCyl, m, origin, dir, straight, P.rodRadius);
      // flare
      const fStart = v3.add(origin, v3.mul(dir, straight));
      place(cone, m, fStart, dir, L - straight, P.flareR);
      for (const t of bulges) ball(m, v3.add(origin, v3.mul(dir, t)), P.bulgeRadius);
      pocketDisc(v3.add(origin, v3.mul(dir, L)), dir);
    };
    // molecular model posed at `origin` by rotation R: atoms, bonds, and fittings out to the arm tips
    const drawModel = (m, model, origin, R) => {
      const at = p => v3.add(origin, apply(R, p));
      const A = model.atoms.map(a => at(a.p));
      // an atom of a bond joint whose sphere reaches past the magnet face is cut flat there, as in the print
      const cutAt = new Map();
      for (const arm of model.arms) if (arm.bond) for (const from of arm.from) {
        const k = model.atoms.findIndex(a => a.p === from || v3.len(v3.sub(a.p, from)) < 1e-6);
        if (k >= 0) cutAt.set(k, { tip: at(arm.tip), dir: apply(R, arm.bdir || arm.dir) });
      }
      // space-filling: every atom reaching past a magnet face is cut flat at the nearest one
      if (model.fill) model.atoms.forEach((a, k) => {
        let best = null, bd = a.r;
        for (const arm of model.arms) {
          const dir = arm.bdir || arm.dir, off = v3.sub(arm.tip, a.p), d = v3.dot(off, dir);
          if (d < bd && v3.len(v3.sub(off, v3.mul(dir, d))) < a.r * 1.6 + 2) { bd = d; best = { tip: at(arm.tip), dir: apply(R, dir) }; }
        }
        if (best) cutAt.set(k, best);
      });
      model.atoms.forEach((a, k) => {
        const r = Math.max(a.r, P.rodRadius), c = cutAt.get(k);
        if (c && v3.dot(v3.sub(c.tip, A[k]), c.dir) < r) ballCut(m, A[k], r, c.tip, c.dir); else ball(m, A[k], r);
      });
      for (const [i, j] of model.bonds) {
        const d = v3.sub(A[j], A[i]);
        place(unitCyl, m, A[i], v3.norm(d), v3.len(d), P.rodRadius);
      }
      for (const arm of model.arms) {
        const d = apply(R, arm.dir), tip = at(arm.tip);
        // bond joint: the cut bond from its atom to the magnet face in the middle
        if (arm.bond) { for (const from of arm.from) { const f = at(from), r = v3.sub(tip, f); place(unitCyl, m, f, v3.norm(r), v3.len(r), P.rodRadius); } pocketDisc(tip, apply(R, arm.bdir || arm.dir)); continue; }
        const F = v3.sub(tip, v3.mul(d, P.flareLength));
        for (const from of arm.from) { // several when one carboxylate bridges two metals
          const f = at(from), r = v3.sub(F, f);
          place(unitCyl, m, f, v3.norm(r), v3.len(r), P.rodRadius);
        }
        ball(m, F, P.rodRadius);
        place(cone, m, F, d, P.flareLength, P.flareR);
        pocketDisc(tip, d);
      }
    };
    // lens: the arm lengths a site needs, when a node's arms differ in length (they must land on the right edges)
    const pose = (model, dirs, lens = null) => {
      const A = model.arms.map(a => a.dir), lenA = lens && model.lens;
      let al = lenA ? alignDirs(A, dirs, { up: [0, 0, 1], lenA, lenB: lens }) : null;
      if (!al || al.err >= 0.2) al = alignDirs(A, dirs, { up: [0, 0, 1] });
      return al && al.err < 0.2 ? al.R : null;
    };
    // exact printed parts: one geometry per part, a posed copy per site
    const geoms = new Map();
    const exact = (positions, m, at, R) => {
      if (!geoms.has(positions)) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        g.computeVertexNormals();
        geoms.set(positions, g);
      }
      const det = R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
      const mesh = new THREE.Mesh(geoms.get(positions), det < 0 ? mirrored(m) : m); // a mirror copy turns faces inside out
      mesh.matrixAutoUpdate = false;
      mesh.matrix.set(R[0][0], R[0][1], R[0][2], at[0], R[1][0], R[1][1], R[1][2], at[1], R[2][0], R[2][1], R[2][2], at[2], 0, 0, 0, 1);
      put(mesh);
      if (blockGroup) blockGroup.userData.block.pose ??= { at, R }; // where the printed part sits (for fused prints)
    };
    const mirroredMats = new Map();
    const mirrored = m => { if (!mirroredMats.has(m)) { const c = m.clone(); c.side = THREE.BackSide; mirroredMats.set(m, c); } return mirroredMats.get(m); };
    const E = look.edge;
    // stacked layers (2D): each drawn with its shift and height, blocks as their print variants
    const layers = look.stack?.layers || [{ k: 0, parity: 0, off: [0, 0, 0] }];
    const post = (m, pos, L, top) => { // sketch of a stacking post: strut, flare, facing ±z
      const o = top ? look.stack.parities[L.parity].top : look.stack.parities[L.parity].bot, sg = top ? 1 : -1;
      const face = v3.add(pos, [o[0], o[1], sg * look.stack.h]), F = v3.sub(face, [0, 0, sg * P.flareLength]);
      const r = v3.sub(F, pos);
      if (v3.len(r) > 0.2) place(unitCyl, m, pos, v3.norm(r), v3.len(r), P.rodRadius);
      ball(m, F, P.rodRadius); place(cone, m, F, [0, 0, sg], P.flareLength, P.flareR);
      pocketDisc(face, [0, 0, sg]);
    };
    // fused prints: each one a posed copy of its print's mesh (built in its anchor block's frame)
    if (look.fused) {
      for (const f of look.fused) {
        startBlock(f.centre, { kind: 'fused', layer: f.layer ?? 0, id: f.id, type: f.type });
        exact(f.positions, mat(f.color), f.at, f.R);
        if (f.pocket?.length) exact(f.pocket, mat(POCKET_COLOR), f.at, f.R);
      }
    }
    // antiparallel stacking: a block in an upside-down layer is posed R·F (F turns it over in its own frame)
    const mul3 = (A, B) => A.map(r => [0, 1, 2].map(c => r[0] * B[0][c] + r[1] * B[1][c] + r[2] * B[2][c]));
    const over = (R, lk, L) => (R && L.flip && lk.flipR ? mul3(R, lk.flipR) : R);
    for (const L of look.fused ? [] : layers) {
    for (const v of patch.verts) {
      const nl = look.stack ? look.stack.node(v, L) : look.nodeLook[v.type];
      if (!nl) continue;
      const pos = v3.add(v3.mul(v.pos, E), L.off);
      startBlock(pos, { kind: 'node', layer: L.k, vi: patch.verts.indexOf(v), id: `n|${L.k}|${v.key}`, type: v.type, partId: nl.partId, color: v.color });
      const turn = look.siteRot?.node(v) || look.stack?.nodeRot?.(v);
      const m = mat(look.direct && v.color === 1 ? nl.colorB : nl.color);
      tag = look.edit && L.k === 0 ? { kind: 'node', key: v.key } : null;
      if (tag) this.pickCentres.push({ pick: tag, pos });
      if (nl.mesh) { const Rx = over(turn || pose({ arms: nl.dirs.map(dir => ({ dir })), lens: nl.lens }, v.dirs, v.armLens), nl, L); if (Rx) { if (nl.bodies) for (const b of nl.bodies) exact(b.positions, mat(b.color), pos, Rx); else exact(nl.mesh, m, pos, Rx); if (nl.pocket?.length) exact(nl.pocket, mat(POCKET_COLOR), pos, Rx); continue; } }
      if (nl.stacked) { post(m, pos, L, true); post(m, pos, L, false); }
      const R = nl.model && over(turn || pose({ ...nl.model, lens: nl.lens }, v.dirs, v.armLens), nl, L);
      if (R) { drawModel(m, nl.model, pos, R); continue; }
      if (nl.sphere) { // sphere node: one ball, flat at each magnet facet
        const tips = v.dirs.map((d, k) => [v3.add(pos, v3.mul(d, v.armLens?.[k] ?? nl.arm)), d]);
        const cm = m.clone(); cm.side = THREE.DoubleSide;
        cm.clippingPlanes = tips.map(([t, d]) => { const n = new THREE.Vector3(...d).negate(); return new THREE.Plane(n, -n.dot(new THREE.Vector3(...t))); });
        ball(cm, pos, nl.sphere);
        for (const [t, d] of tips) pocketDisc(t, d);
        continue;
      }
      ball(m, pos, Math.max(nl.hub, P.rodRadius));
      v.dirs.forEach((d, k) => armMesh(m, pos, d, v.armLens?.[k] ?? nl.arm, nl.bulges));
    }
    if (look.linker) {
      const m = mat(look.linker.color);
      for (const [n, [p, q]] of patch.edges.entries()) {
        tag = look.edit && L.k === 0 ? { kind: 'link', key: patch.edgeKeys?.[n] } : null;
        if (tag) this.pickCentres.push({ pick: tag, pos: v3.mul(v3.add(p, q), E / 2) });
        const a = v3.add(v3.mul(p, E), L.off), b = v3.add(v3.mul(q, E), L.off);
        const mid = v3.mul(v3.add(a, b), 0.5);
        const d = v3.norm(v3.sub(b, a));
        const lk = look.linkOf ? look.linkOf(n, d, L) : look.linker;
        startBlock(mid, { kind: 'edge', layer: L.k, ends: this.buildEdges[n], id: `e|${L.k}|${patch.edgeKeys?.[n] ?? n}`, partId: lk.partId, dir: d });
        const lturn = look.siteRot?.link(n) || look.stack?.linkRot?.(d);
        if (lk.stacked && !lk.mesh) { post(m, mid, L, true); post(m, mid, L, false); }
        const half = lk.len / 2;
        if (lk.mesh) { const Rx = over(lturn || pose({ arms: lk.dirs.map(dir => ({ dir })) }, [d, v3.mul(d, -1)]), lk, L); if (Rx) { if (lk.bodies) for (const b of lk.bodies) exact(b.positions, mat(b.color), mid, Rx); else exact(lk.mesh, m, mid, Rx); if (lk.pocket?.length) exact(lk.pocket, mat(POCKET_COLOR), mid, Rx); continue; } }
        const R = lk.model && over(lturn || pose(lk.model, [d, v3.mul(d, -1)]), lk, L);
        if (R) { drawModel(m, lk.model, mid, R); continue; }
        if (lk.rod) { place(unitCyl, m, v3.sub(mid, v3.mul(d, half)), d, 2 * half, lk.rod); pocketDisc(v3.add(mid, v3.mul(d, half)), d); pocketDisc(v3.sub(mid, v3.mul(d, half)), v3.mul(d, -1)); continue; } // straight rod
        if (lk.hub) ball(m, mid, lk.hub);
        else ball(m, mid, P.rodRadius);
        armMesh(m, mid, d, half, lk.bulges);
        armMesh(m, mid, v3.mul(d, -1), half, lk.bulges);
      }
    }
    }
    tag = null; blockGroup = null;
    // while editing: faint markers where a node can be added (with the links it brings) or a removed linker put back
    if (look.edit) {
      const gm = new THREE.MeshStandardMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.22, depthWrite: false, roughness: 0.6 });
      const ghost = (geom, at, scale, quat, pick) => {
        const m = new THREE.Mesh(geom, gm); m.position.set(...at); m.scale.set(...scale); if (quat) m.quaternion.copy(quat);
        m.userData.pick = pick; this.ghosts.add(m);
      };
      const rod = (a, b, r, pick) => {
        const d = v3.sub(b, a), L = v3.len(d);
        ghost(unitCyl, v3.add(a, v3.mul(d, 0.5)), [r, L, r], new THREE.Quaternion().setFromUnitVectors(Y, new THREE.Vector3(...v3.norm(d))), pick);
      };
      const gr = Math.max(P.rodRadius * 2.2, 5);
      for (const g of patch.ghosts || []) {
        const pick = { kind: 'ghost', key: g.key }, at = v3.mul(g.pos, E);
        this.pickCentres.push({ pick, pos: at });
        ghost(sphere, at, [gr, gr, gr], null, pick);
        for (const l of g.links) rod(at, v3.mul(l, E), P.rodRadius * 0.7, pick);
      }
      for (const g of patch.ghostLinks || []) {
        const pick = { kind: 'ghostLink', key: g.key };
        rod(v3.mul(g.a, E), v3.mul(g.b, E), P.rodRadius * 1.2, pick);
        this.pickCentres.push({ pick, pos: v3.mul(v3.add(g.a, g.b), E / 2) });
      }
    }
    const box = new THREE.Box3().setFromObject(this.content);
    if (look.dim === 2) this.addGrid(Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 1.3, box.min.z);
    this.frame(box, look.keepView);
    box.getCenter(this.pivot); this.isAssembly = true;
    this.applyModelRotation();
  }

  /**
   * The current view rendered at `scale` × the on-screen size with a transparent background (no grid):
   * { width, height, data } in straight RGBA, ready for imageExport.js.
   */
  capture(scale = 2) {
    const r = this.renderer, canvas = r.domElement;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    const k = Math.min(scale, (r.capabilities.maxTextureSize || 8192) / Math.max(w, h), 8192 / Math.max(w, h));
    const bg = this.scene.background, pr = r.getPixelRatio();
    if (this.grid) this.grid.visible = false;
    this.ghosts.visible = false;
    this.scene.background = null;
    r.setClearColor(0x000000, 0);
    r.setPixelRatio(k);
    r.setSize(w, h, false);
    this.drawFrame();
    const c = document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    this.scene.background = bg;
    if (this.grid) this.grid.visible = true;
    this.ghosts.visible = true;
    r.setPixelRatio(pr);
    r.setSize(w, h);
    this.drawFrame();
    return { width: img.width, height: img.height, data: img.data };
  }
}
