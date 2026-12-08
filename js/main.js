// Reticublox — application: a four-step builder
//   1. MOF or COF   2. 2D or 3D   3. topology (by net or space group)   4. building blocks
// Step 4 has one card per node type (+ the linker). Each card is Generic (shape from the
// topology), Molecule (preset / SMILES / drawn) or SBU (metal cluster, MOFs only).
import { NETS, analyseNet, buildPatch, describeGeometry, GEOMETRIES, v3 } from './nets.js';
import {
  initManifold, DEFAULT_PRINT, buildSolid, solidToMesh, solidToSTL, meshToSTL, checkSpec, armTip, sphereRadius, straightRadius,
  makeNodeSpec, makeLinkerSpec, effectiveFlareRadius, atomRadii, MODEL_STYLES, modelStyle, buildColorBodies, elementColor, FITTING_COLOR, stackPosts,
  buildFused, buildFusedColorBodies, colorTrianglesByAtom, fusedArms, fusedPairs, freeFuseCache,
} from './geometry.js';
import { write3MF } from './threemf.js';
import { writeGLB } from './glb.js';
import { writeXLSX, ST } from './xlsx.js';
import {
  initRDKit, GROUPS, PRESET_LIST, SBUS, sbuCN, jointExt, sbuJointExt, parseMolecule, findConnections, autoDetectGroup,
  moleculeToBlock, chemBlockToSpec, sbuToSpec, sbuModelSpec, moleculeModelSpec, prepare3D, moleculeFromGraph,
} from './chem.js';
import { importStructure, importFramework, IMPORT_ACCEPT } from './import3d.js';
import { encodeImage, trimImage } from './imageExport.js';
import { parseRcsr, rcsrNet } from './rcsr.js';
import { Viewer, FINISHES, POCKET_COLOR } from './viewer.js';
import { alignDirs } from './rot.js';
import { STEP_TYPES, movieLength, play as playMovie, record as recordMovie, recordFormat, renderFrames } from './movie.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
// Color presets: node colors by vertex type (nodesB: the S-out copies when nodes bond directly), linker.
const PALETTES = {
  default: { label: 'Default', nodes: ['#5a6a80', '#7a4fb5', '#2f7d5b', '#b5612f'], nodesB: ['#8b97a8', '#b79be0', '#86c7a8', '#e0a47a'], linker: '#4f86d6' },
  vivid: { label: 'Vivid', nodes: ['#d7263d', '#1b998b', '#f46036', '#2e294e'], nodesB: ['#f28a97', '#7fd6cc', '#f9a98a', '#7d76a8'], linker: '#f4c430' },
  pastel: { label: 'Pastel', nodes: ['#8fb0d3', '#bf9fd6', '#9fd1b3', '#f0bf94'], nodesB: ['#cfdeed', '#e0d0ec', '#d2eadc', '#f7dec8'], linker: '#f2df8f' },
  earth: { label: 'Earth', nodes: ['#6b4f3a', '#7d8c4e', '#b5651d', '#4a5d6e'], nodesB: ['#a88b73', '#b6c28f', '#d9a36b', '#8a9cad'], linker: '#d8c3a5' },
  mono: { label: 'Greyscale', nodes: ['#34373c', '#5e636b', '#24262a', '#7f848b'], nodesB: ['#9ea3aa', '#c3c7cc', '#7d8188', '#d6d9dd'], linker: '#e3e5e8' },
};
const GEOM_NOTE_NETS = ['tbo', 'ctn', 'bor', 'pts', 'pts_t', 'stp'];
const GEOM_LABELS = {
  linear: 'Linear', bent120: 'Bent 120°', trigonal: 'Trigonal planar', square: 'Square planar', tetrahedral: 'Tetrahedral',
  hexagonal: 'Hexagonal planar', octahedral: 'Octahedral', trigonalPrism: 'Trigonal prism', cubic: 'Cubic (8-c)', cuboctahedral: 'Cuboctahedral (12-c)',
};

// ---------------- state ----------------
const store = {
  get(k, d) { try { const v = localStorage.getItem('reticublox:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('reticublox:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const freshWiz = () => ({ cls: null, dim: null, net: null, browse: 'net', step: 1, mode: 'linker', scale: 6, joint: 'bond', slots: {}, open: null });
const state = {
  P: { ...DEFAULT_PRINT, ...store.get('print', {}) },
  parts: store.get('parts', []),
  selected: null,
  preview: null,
  view: 'block',
  asm: store.get('asm', null),
  wiz: { ...freshWiz(), ...store.get('wiz', {}) },
  built: false,
  section: store.get('section', 'builder'), // 'builder' (Simple / Advanced) | 'movies'
  movie: store.get('movie', null) || { start: null, steps: [{ type: 'turn', angle: 360, dur: 8 }], scale: 1, fps: 30, grid: true },
  ui: store.get('ui', 'simple'), // interface tab: 'simple' (step-by-step builder, view, parts) | 'advanced' (everything)
  builder: store.get('builder', 'scratch'), // 'scratch' (steps 1–4) | 'cif' (from a crystal structure)
  cif: store.get('cif', null),               // { name, fw, scale, sel }
  cifError: '',
  asmLook: store.get('asmLook', 'exact'),
  // layer stacking of 2D frameworks: magnets on posts above and below nodes and/or linkers
  turn: store.get('turn', null), // the model's turn in the Model builder (Position panel); movies keep their own
  stack: { on: false, where: 'nodes', register: 'AA', slip: 8, angle: 0, spacing: 0, layers: 3, ...store.get('stack', {}) },
  style: (({ colours, ...st }) => ({ palette: 'default', colors: colours || {}, finish: 'satin', byElement: true, elementColors: {}, ...st }))(store.get('style', {})), // colors: slot key → '#rrggbb' (older saves used 'colours')     // assembly preview: 'exact' printed parts | 'simple' sketch
};
const W = state.wiz;
state.movie.labels ??= [];
let nextId = Math.max(0, ...state.parts.map(p => p.id)) + 1;
const meshCache = new Map();
const netCache = new Map();
const molCache = new Map();
let viewer, rdkitReady = false;

const save = () => { store.set('parts', state.parts); store.set('print', state.P); store.set('asm', state.asm); store.set('wiz', W); store.set('builder', state.builder); store.set('ui', state.ui); store.set('section', state.section); store.set('movie', state.movie); store.set('cif', state.cif); store.set('asmLook', state.asmLook); store.set('stack', state.stack); store.set('style', state.style); store.set('turn', state.turn); autosaveSoon(); };
const status = t => ($('#status').textContent = t);
const fmt = (x, d = 1) => Number(x).toFixed(d);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const net = k => { if (!netCache.has(k)) netCache.set(k, analyseNet(k)); return netCache.get(k); };

// ---------------- printable-ness ----------------
function ensurePrintable(spec) {
  if (spec.model) return spec; // molecular models size their fittings themselves
  const P = state.P;
  const notes = [];
  const minLen = spec.shape === 'sphere' ? P.magnetThickness + P.clearance + 4 // pocket + floor inside the ball
    : spec.shape === 'straight' && !spec.flanged ? P.magnetThickness + P.clearance + 2
    : Math.max(spec.hubRadius || 0, P.rodRadius) + P.flareLength + 2;
  for (const a of spec.arms) {
    if (a.length < minLen) { notes.push(`Arm lengthened from ${fmt(a.length)} to ${fmt(minLen)} mm (printable minimum).`); a.length = minLen; }
    a.bulges = a.bulges.filter(b => b.t + b.r * 0.5 < a.length - P.flareLength * 0.5);
  }
  spec.notes = [...new Set([...(spec.notes || []), ...notes])];
  return spec;
}
function restyle(spec) {
  const P = state.P;
  if (spec.kind === 'node' && spec.hubRadius) spec.hubRadius = P.hubRadius;
  if (spec.kind === 'linker' && spec.hubRadius) spec.hubRadius = P.bulgeRadius;
  for (const a of spec.arms) for (const b of a.bulges) b.r = P.bulgeRadius;
}
const MSTYLE_HINT = {
  stick: 'Stick: bonds as rods, atoms only rounded joints. The lightest, most open model.',
  ballstick: 'Ball & stick: atom balls (the atom radius in Print settings) joined by bond rods.',
  spacefill: 'Space-filling: each atom at its van der Waals radius, scaled like the model. Solid and heavy; atoms are cut flat where blocks meet.',
};
/** Stick / ball & stick / space-filling buttons for molecular models (attr: data-act in the builder, data-sa in the Style panel). */
const modelStyleSeg = (attr = 'act') => `${attr === 'act' ? '<div class="lbl">Atoms</div>' : ''}<div class="seg small mstyle">${Object.entries(MODEL_STYLES).map(([v, l]) =>
  `<button data-${attr}="mstyle" data-v="${v}" class="${modelStyle(state.P) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
/** Change how every molecular model is drawn and printed; parts are rebuilt from the same specs. */
function setModelStyle(v) {
  if (!MODEL_STYLES[v] || modelStyle(state.P) === v) return;
  state.P.modelStyle = v;
  save(); renderWizard();
  keepView = true; try { refreshView(); } finally { keepView = false; }
}
function meshFor(spec, key, inPlace = false) {
  const k = key + (inPlace ? '@' : '') + JSON.stringify(state.P);
  if (key && meshCache.has(k)) return meshCache.get(k);
  const solid = buildSolid(spec, state.P, { inPlace });
  const m = solidToMesh(solid);
  solid.delete();
  if (key) meshCache.set(k, m);
  return m;
}
const allAngles = dirs => {
  const out = [];
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++)
    out.push(Math.acos(Math.max(-1, Math.min(1, v3.dot(dirs[i], dirs[j])))) * 180 / Math.PI);
  return out.sort((a, b) => a - b).map(a => Math.round(a));
};

// =====================================================================
//  STEP 4 — slots (one per vertex type, plus the edge / linker)
// =====================================================================
const slotKeys = () => {
  if (!W.net) return [];
  const keys = Object.keys(net(W.net).types).map(l => 'v:' + l);
  if (W.mode === 'linker') keys.push('edge');
  return keys;
};
function slotInfo(key) {
  if (key === 'edge') return { cn: 2, dirs: [[1, 0, 0], [-1, 0, 0]], geometry: { name: 'linear', planar: true }, count: net(W.net).edgesPerCell, kind: 'linker' };
  const t = net(W.net).types[key.slice(2)];
  return { ...t, kind: 'node' };
}
function slotTitle(key) {
  if (key === 'edge') return 'Linker';
  const n = Object.keys(net(W.net).types).length;
  return n > 1 ? `Node ${key.slice(2)}` : 'Node';
}
function slot(key) {
  W.slots[key] ??= key === 'edge'
    ? { source: 'generic', generic: { length: 54, rings: 1 } }
    : { source: 'generic', generic: { arm: null, bulges: 0 }, sbuGeom: 'net' };
  return W.slots[key];
}
const defaultArm = (shape = 'hub') => (shape === 'sphere' ? 16 : W.mode === 'direct' ? 45 : 28);

function getMol(key) {
  const s = slot(key);
  if (!s.mol?.smiles || !rdkitReady) return null;
  const src = s.mol.molblock || s.mol.smiles;
  const c = molCache.get(key);
  if (c && c.src === src) return c.mm;
  const mm = parseMolecule(s.mol.smiles, s.mol.molblock || null);
  molCache.set(key, { src, mm });
  return mm;
}

/** Build the (unsaved) spec for a slot and judge how well it fits the net. */
function slotSpec(key) {
  const s = slot(key), t = slotInfo(key), P = state.P;
  const label = key === 'edge' ? '' : key.slice(2);
  const multi = Object.keys(net(W.net).types).length > 1;
  let spec = null, cb = null;
  try {
    if (s.source === 'generic') {
      spec = key === 'edge'
        ? makeLinkerSpec({ name: s.generic.shape === 'straight' ? `${W.net} linker (straight rod${s.generic.flanged ? ', flanged' : ''})` : `${W.net} linker (${s.generic.rings} ring${s.generic.rings === 1 ? '' : 's'})`, length: +s.generic.length, rings: +s.generic.rings, bulgeRadius: P.bulgeRadius, shape: s.generic.shape || 'rings', flanged: !!s.generic.flanged })
        : makeNodeSpec({ name: `${W.net} node${multi ? ' ' + label : ''} (${t.cn}-c${s.generic.shape === 'sphere' ? ', sphere' : ''})`, dirs: t.dirs, armLength: +(s.generic.arm ?? defaultArm(s.generic.shape)), hubRadius: P.hubRadius, bulgesPerArm: +s.generic.bulges, bulgeRadius: P.bulgeRadius, flareLength: P.flareLength, shape: s.generic.shape || 'hub' });
    } else if (s.source === 'sbu') {
      if (!s.sbu) return { error: 'Choose a metal cluster.' };
      const fits = sbuCN(s.sbu) === t.cn;
      const dirs = s.sbuGeom === 'net' && fits ? t.dirs : null;
      spec = s.sbuStyle === 'model' ? sbuModelSpec(s.sbu, { scale: W.scale, P, dirs }) : sbuToSpec(s.sbu, { scale: W.scale, P, dirs, ext: sbuJointExt(s.sbu, W.joint) });
    } else {
      if (!s.mol?.smiles) return { error: 'Choose, type or draw a molecule.' };
      if (!rdkitReady) return { error: 'Chemistry toolkit still loading…' };
      const mm = getMol(key);
      if (s.mol.conns.length < 2) return { error: 'Mark at least two connection points (click atoms in the drawing).' };
      const g = s.mol.geom;
      const override = g === 'net' ? (s.mol.conns.length === t.cn ? t.dirs : '') : g;
      cb = moleculeToBlock(mm, s.mol.conns, { ext: +s.mol.ext, geometryOverride: override });
      spec = s.mol.style === 'model'
        ? moleculeModelSpec(mm, s.mol.conns, cb, { group: s.mol.group, ext: +s.mol.ext, scale: W.scale, P, targets: cb.imposed ? cb.dirs : null, name: shortName(s.mol.name) + ' (model)', kind: t.kind })
        : chemBlockToSpec(cb, { name: shortName(s.mol.name), kind: t.kind, scale: W.scale, P });
    }
  } catch (e) { return { error: e.message }; }
  spec.kind = t.kind;
  ensurePrintable(spec);
  return { spec, fit: judgeFit(spec, t, key === 'edge'), cb };
}
/** How well a block's arms match a net site (t: { cn, dirs }). */
function judgeFit(spec, t, isEdge, hint = ' — use “Match the net”') {
  if (spec.arms.length !== t.cn) return { ok: false, msg: `has ${spec.arms.length} connections, needs ${t.cn}` };
  const radial = spec.arms.map(a => v3.norm(armTip(a)));
  const A = allAngles(radial), B = allAngles(t.dirs);
  // pairwise angles miss "flat vs pyramidal", so also compare how far arms tilt out of plane
  const dev = Math.max(...A.map((x, i) => Math.abs(x - B[i])), Math.round(Math.abs(tilt(radial) - tilt(t.dirs))));
  if (spec.model?.bend > 20) return { ok: false, msg: `molecule shape is far from the net — magnet fittings bend by ${spec.model.bend}°` };
  if (dev > 8) return { ok: false, msg: isEdge ? 'bent — the net needs a straight linker' : `angles off by up to ${dev}°${hint}` };
  if (dev > 2) return { ok: true, msg: `fits (angles within ${dev}°)` };
  if (spec.model?.bend > 3) return { ok: true, msg: `fits — molecule kept flat, fittings bend ${spec.model.bend}° to meet the net` };
  return { ok: true, msg: 'fits the net' };
}
/** Mean out-of-plane tilt (degrees) of arms relative to the plane normal to their resultant. */
function tilt(dirs) {
  const sum = dirs.reduce((s, d) => v3.add(s, d), [0, 0, 0]);
  const meanTilt = n => dirs.reduce((s, d) => s + Math.asin(Math.min(1, Math.abs(v3.dot(d, n)))), 0) / dirs.length * 180 / Math.PI;
  if (v3.len(sum) >= 0.3) return meanTilt(v3.norm(sum)); // clearly pyramidal / 3D
  // (nearly) flat: tilt out of the best plane through the arms (a slightly buckled node from a crystal)
  let best = 0;
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
    const c = v3.cross(dirs[i], dirs[j]);
    if (v3.len(c) < 0.2) continue;
    const t = meanTilt(v3.norm(c));
    if (best === 0 || t < best) best = t;
  }
  return best;
}
const shortName = s => { const m = String(s).match(/\(([^)]+)\)\s*$/); return (m ? m[1] : String(s)).slice(0, 40); };

// =====================================================================
//  Wizard rendering
// =====================================================================
const CLS = { mof: 'MOF', cof: 'COF' };
const reachable = n => n === 1 || (n === 2 && W.cls) || (n === 3 && W.cls && W.dim) || (n === 4 && W.cls && W.dim && W.net);

function stepShell(n, title, summary, body) {
  const open = W.step === n, can = reachable(n);
  return `<section class="step ${open ? 'open' : ''} ${can ? '' : 'locked'}" data-step="${n}">
    <header data-act="goto" data-step="${n}"><span class="num">${n}</span><span class="stitle">${title}</span>
      <span class="ssum">${open ? '' : (summary || '')}</span>${!open && can ? '<span class="chg">Change</span>' : ''}</header>
    ${open ? `<div class="sbody">${body}</div>` : ''}</section>`;
}

function step1() {
  const card = (v, t, d) => `<button class="card ${W.cls === v ? 'on' : ''}" data-act="cls" data-v="${v}"><b>${t}</b><span>${d}</span></button>`;
  return stepShell(1, 'Framework type', W.cls ? CLS[W.cls] : '', `<div class="cards">
    ${card('mof', 'MOF', 'Metal–organic framework. Metal clusters (SBUs) joined by organic linkers through coordination bonds.')}
    ${card('cof', 'COF', 'Covalent organic framework. Organic nodes and linkers joined by covalent bonds (imine, boronate ester, boroxine…).')}
  </div>`);
}
function step2() {
  const card = (v, t, d) => `<button class="card ${W.dim === v ? 'on' : ''}" data-act="dim" data-v="${v}"><b>${t}</b><span>${d}</span></button>`;
  const ex = W.cls === 'mof' ? ['Cu₃(HHTP)₂', 'MOF-5, HKUST-1, UiO-66'] : ['COF-1, COF-5, TAPB–PDA', 'COF-300, COF-102, COF-105'];
  return stepShell(2, 'Dimensionality', W.dim ? `${W.dim}D` : '', `<div class="cards">
    ${card(2, '2D', `Layers and sheets, e.g. ${ex[0]}. Blocks print lying flat.`)}
    ${card(3, '3D', `Extended frameworks, e.g. ${ex[1]}. Non-planar nodes print with supports.`)}
  </div>`);
}
function cnLabel(k) { return [...new Set(Object.values(net(k).types).map(t => t.cn))].sort((a, b) => a - b).join(',') + '-c'; }
function netRow(k) {
  const n = NETS[k], ex = n[W.cls];
  if (n.rcsr) {
    const spread = n.edgeSpread > 0.05 ? ` · edges differ by up to ${Math.round(n.edgeSpread * 100)}%` : '';
    const about = [...(n.names || []).filter(x => x !== n.title).slice(0, 2), ...(n.keywords || []).slice(0, 2)].join(', ');
    return `<button class="netrow rcsr ${W.net === k ? 'on' : ''}" data-act="net" data-v="${k}">
      <span class="nk">${esc(n.rcsr)}</span><span class="nt">${esc(n.title)}</span><span class="nsg">${esc(n.sg)} · ${cnLabel(k)} <span class="rmnet" data-act="rcsrdel" data-v="${k}" title="Remove from the list">✕</span></span>
      <small>From RCSR${about ? ' · ' + esc(about) : ''}${spread}</small></button>`;
  }
  return `<button class="netrow ${W.net === k ? 'on' : ''} ${ex ? '' : 'dim'}" data-act="net" data-v="${k}">
    <span class="nk">${k.replace('_t', '')}</span><span class="nt">${n.title}</span><span class="nsg">${n.sg} · ${cnLabel(k)}</span>
    <small>${ex ? esc(ex) : `No common ${CLS[W.cls]} examples — still buildable`}</small></button>`;
}

// ---------------- nets from the RCSR (rcsr.net) ----------------
// A net is added from text copied off its rcsr.net page, or picked by name from RCSR's data file
// (3dall.txt / 2dall.txt). Added nets join NETS under the key 'rcsr-<name>' and are remembered.
// RCSR's data files: 3dall.txt (3D nets) and 2dall.txt (2D layers). Kept per dimension as
// { name, recs: Map name → record }. Where they come from, in order: this session; the browser's own
// storage (a file loaded once is remembered); the desktop app (downloads from rcsr.net, keeps a copy).
const rcsrData = { 2: null, 3: null };
let rcsrMsg = '';
const desktop = window.reticubloxDesktop || null;
// --- the browser's storage for the (large) data files: IndexedDB, not localStorage ---
const idb = (() => {
  let db = null;
  const open = () => (db ??= new Promise((res, rej) => {
    const r = indexedDB.open('reticublox', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = async (mode, f) => { const d = await open(); return new Promise((res, rej) => { const t = d.transaction('files', mode), q = f(t.objectStore('files')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
  return { get: k => tx('readonly', s => s.get(k)).catch(() => null), set: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => null) };
})();
function useRcsrText(text, name) {
  const recs = parseRcsr(text);
  if (!recs.length) return null;
  const dim = recs.filter(r => r.dim === 2).length > recs.length / 2 ? 2 : 3;
  rcsrData[dim] = { name, recs: new Map(recs.map(r => [r.name, r])) };
  return dim;
}
/** RCSR's records for one dimension, or null if the data isn't available here. */
async function rcsrRecords(dim, { download = true } = {}) {
  if (rcsrData[dim]) return rcsrData[dim].recs;
  const saved = await idb.get(`rcsr${dim}`);
  if (saved && useRcsrText(saved, `${dim}dall.txt`) === dim) return rcsrData[dim].recs;
  if (desktop && download) {
    status(`Getting RCSR's ${dim === 2 ? '2D layers' : '3D nets'} from rcsr.net…`);
    try { const text = await desktop.rcsrData(dim); if (useRcsrText(text, `${dim}dall.txt (rcsr.net)`) === dim) return rcsrData[dim].recs; }
    finally { status('Ready'); }
  }
  return null;
}
/** A link to a net's page (rcsr.net/nets/pto, rcsr.net/layers/kgm) or a bare net name → { name, dim }. */
function rcsrRef(text) {
  const t = text.trim();
  const m = t.match(/rcsr\.net\/(nets|layers)\/([^\s/?#]+)/i);
  if (m && t.split(/\s+/).length === 1) return { name: decodeURIComponent(m[2]), dim: m[1].toLowerCase() === 'layers' ? 2 : 3 };
  if (/^[A-Za-z0-9][\w*+.\-]*$/.test(t) && !/^https?:/i.test(t)) return { name: t, dim: null };
  return null;
}
async function findRcsr({ name, dim }) {
  const dims = dim ? [dim] : [W.dim === 2 ? 2 : 3, W.dim === 2 ? 3 : 2];
  const missing = [], searched = [];
  for (const d of dims) {
    const recs = await rcsrRecords(d);
    if (!recs) { missing.push(d); continue; }
    searched.push(d);
    const rec = recs.get(name) || [...recs.values()].find(r => r.name.toLowerCase() === name.toLowerCase());
    if (rec) return { rec };
  }
  return { missing, searched };
}
async function rcsrAdd(text) {
  const ref = rcsrRef(text || '');
  if (ref) {
    let found;
    try { found = await findRcsr(ref); }
    catch (e) { rcsrMsg = `⚠ Could not get RCSR's data: ${e.message}. Check the internet connection, or load the data file below.`; renderWizard(); return; }
    if (found.rec) { status(`Building ${found.rec.name}…`); addRcsrNet(found.rec); status('Ready'); }
    else if (found.missing.length && found.searched.length) rcsrMsg = `⚠ ${ref.name} isn't one of RCSR's ${found.searched[0] === 2 ? '2D layers' : '3D nets'}. To search the ${found.missing[0] === 2 ? '2D layers' : '3D nets'} too, load ${found.missing[0] === 2 ? '2dall.txt' : '3dall.txt'} once with ⤓ Load RCSR data file… below.`;
    else if (found.missing.length) rcsrMsg = `⚠ To look nets up by link or name, load RCSR's ${found.missing.map(d => (d === 2 ? '2dall.txt (2D layers)' : '3dall.txt (3D nets)')).join(' and ')} once with ⤓ Load RCSR data file… below. The app remembers it after that.`;
    else rcsrMsg = `⚠ ${ref.name} isn't one of RCSR's ${ref.dim === 2 ? '2D layers' : ref.dim === 3 ? '3D nets' : 'nets'}.`;
  } else {
    const recs = parseRcsr(text || '');
    if (!recs.length) rcsrMsg = '⚠ Nothing to add: paste a link to a net\'s page on rcsr.net, its name, or the whole page (it needs the space group, the cell and the vertex table).';
    else addRcsrNet(recs[0]);
  }
  save(); renderWizard();
}
const rcsrKey = name => 'rcsr-' + name;
function registerRcsrNets() {
  for (const [k, n] of Object.entries(store.get('rcsrNets', {}))) { NETS[k] = n; netCache.delete(k); }
}
function addRcsrNet(rec) {
  let res;
  try { res = rcsrNet(rec); } catch (e) { rcsrMsg = `⚠ ${e.message}`; return; }
  const { net: n, report } = res;
  if (!report.ok) { rcsrMsg = `⚠ ${rec.name} could not be built from RCSR's data: ${report.problems[0]}.`; return; }
  const k = rcsrKey(rec.name);
  NETS[k] = n; netCache.delete(k);
  const saved = store.get('rcsrNets', {}); saved[k] = n; store.set('rcsrNets', saved);
  rcsrMsg = `Added ${rec.name}: ${report.vertsPerCell} vertices and ${report.edgesPerCell} edges per cell${report.csMatch ? ', coordination sequences match RCSR' : ''}.` +
    (report.edgeSpread > 0.05 ? ` Its edges differ in length by up to ${Math.round(report.edgeSpread * 100)}%, so the model gets a linker print for each edge length (or node arms fitted edge by edge), keeping every magnet face flush.` : '');
  if (W.dim !== n.dim) { W.dim = n.dim; }
  selectNet(k);
}
const rcsrWarming = {};
function rcsrBox() {
  const have = rcsrData[W.dim === 2 ? 2 : 3];
  // a data file this browser remembers: read it in the background, then show the name picker
  const d0 = W.dim === 2 ? 2 : 3;
  if (!have && !rcsrWarming[d0]) { rcsrWarming[d0] = true; setTimeout(() => rcsrRecords(d0, { download: false }).then(r => { if (r) renderWizard(); }), 50); }
  const names = have ? [...have.recs.keys()] : [];
  const ex = W.dim === 2 ? 'layers/kgm' : 'nets/pto';
  return `<div class="rcsrbox adv">
    <div class="sghead">Any net from the RCSR</div>
    <p class="hint">Paste the link to a net's page on <a href="http://rcsr.net/${W.dim === 2 ? 'layers' : 'nets'}" target="_blank" rel="noopener">rcsr.net</a> (e.g. <code>http://rcsr.net/${ex}</code>), or type its name. The app builds the net from RCSR's coordinates and checks it against RCSR's coordination sequences.</p>
    <textarea id="rcsrPaste" rows="2" placeholder="http://rcsr.net/${ex}   or   ${ex.split('/')[1]}"></textarea>
    <div class="row"><button data-act="rcsradd">Add net</button>${desktop ? '' : '<button class="ghost" data-act="rcsrfile">⤓ Load RCSR data file…</button>'}</div>
    ${have ? `<div class="row"><input id="rcsrName" list="rcsrNames" placeholder="Pick by name: ${names.length} ${W.dim === 2 ? '2D layers' : '3D nets'}" autocomplete="off"><button data-act="rcsrpick">Add</button></div>
      <datalist id="rcsrNames">${names.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}
    <p class="hint">${desktop
      ? `The app downloads RCSR's list of nets from rcsr.net the first time (about 5 MB) and keeps it, so later nets load instantly, also offline.${have ? '' : ' <button class="ghost small" data-act="rcsrget">⤓ Get it now</button>'}`
      : have ? `Using ${esc(have.name)}, kept in this browser.`
      : `A web page can't read rcsr.net directly, so links and names need RCSR's data file, loaded once: save <a href="http://rcsr.net/data/3dall.txt" target="_blank" rel="noopener">3dall.txt</a> (3D nets) and/or <a href="http://rcsr.net/data/2dall.txt" target="_blank" rel="noopener">2dall.txt</a> (2D layers) from rcsr.net, then ⤓ Load it. This browser remembers it. You can also paste a whole page instead of a link.`}</p>
    ${rcsrMsg ? `<p class="hint ${rcsrMsg.startsWith('⚠') ? 'warn' : ''}">${esc(rcsrMsg)}</p>` : ''}
  </div>`;
}
const rcsrIn = Object.assign(document.createElement('input'), { type: 'file', accept: '.txt,text/plain', hidden: true });
document.body.append(rcsrIn);
rcsrIn.addEventListener('change', async () => {
  const f = rcsrIn.files[0]; if (!f) return;
  status('Reading RCSR data…');
  const text = await f.text(), dim = useRcsrText(text, f.name);
  status('Ready');
  if (!dim) { rcsrMsg = `⚠ ${f.name} doesn't look like an RCSR data file (3dall.txt or 2dall.txt).`; renderWizard(); return; }
  await idb.set(`rcsr${dim}`, text); // remembered by this browser: no need to load it again
  rcsrMsg = `${f.name}: ${rcsrData[dim].recs.size} ${dim === 2 ? '2D layers' : '3D nets'}, remembered by this browser. Paste a link or a name above.`;
  if (W.dim !== dim) W.dim = dim;
  renderWizard();
});
function step3() {
  const keys = Object.keys(NETS).filter(k => NETS[k].dim === W.dim);
  let list;
  if (W.browse === 'sg') {
    const groups = {};
    for (const k of keys) (groups[NETS[k].sg] ??= []).push(k);
    list = Object.entries(groups).sort().map(([sg, ks]) => `<div class="sghead">${W.dim === 2 ? 'Plane group' : 'Space group'} ${sg}</div>${ks.map(netRow).join('')}`).join('');
  } else {
    const sorted = [...keys].sort((a, b) => (!!NETS[b][W.cls]) - (!!NETS[a][W.cls]));
    list = sorted.map(netRow).join('');
  }
  return stepShell(3, 'Topology', W.net ? `${W.net.replace('_t', '')} · ${NETS[W.net].title}` : '', `
    <div class="seg" id="browse"><button data-act="browse" data-v="net" class="${W.browse === 'net' ? 'on' : ''}">By net</button><button data-act="browse" data-v="sg" class="${W.browse === 'sg' ? 'on' : ''}">By space group</button></div>
    <div class="netlist">${list}</div>${rcsrBox()}`);
}

function step4() {
  if (!W.net) return stepShell(4, 'Building blocks', '', '');
  const an = net(W.net);
  const bip = buildPatch(an, 2).bipartite;
  const note = GEOM_NOTE_NETS.includes(W.net) ? `<p class="hint note">${esc(NETS[W.net].note)}</p>` : '';
  const anyChem = slotKeys().some(k => ['molecule', 'sbu'].includes(slot(k).source));
  const body = `${note}
    <div class="lbl">How do nodes connect?</div>
    <div class="seg"><button data-act="mode" data-v="linker" class="${W.mode === 'linker' ? 'on' : ''}">Through a linker</button><button data-act="mode" data-v="direct" class="${W.mode === 'direct' ? 'on' : ''}" ${bip ? '' : 'disabled title="This net is not bipartite, so direct magnet bonds would repel somewhere"'}>Directly node–node</button></div>
    <p class="hint">${W.mode === 'linker'
      ? (W.cls === 'mof' ? 'SBU ⟷ linker ⟷ SBU, e.g. MOF-5 (Zn₄O + BDC), UiO-66.' : 'Node ⟷ linker ⟷ node, e.g. [3+2] imine COFs such as TAPB–PDA.')
      : (W.cls === 'mof' ? 'Node ⟷ node, e.g. HKUST-1 (paddlewheel ⟷ BTC), PCN-600.' : 'Node ⟷ node, e.g. [3+3] COFs, COF-102 (tetrahedral ⟷ boroxine).')}</p>
    ${anyChem ? `<div class="scale-row">Model scale <input type="number" data-act="scale" value="${W.scale}" min="1" step="0.5"> mm per Å</div>
    <div class="lbl">Magnets meet at</div>
    <div class="seg small"><button data-act="joint" data-v="bond" class="${(W.joint || 'bond') === 'bond' ? 'on' : ''}" title="The middle of a single bond beside each linkage: a carboxylate's C–C bond, the B–C bond beside a boron ring, an imine C=N, a metal–N bond">Middle of a single bond</button><button data-act="joint" data-v="synthesis" class="${W.joint === 'synthesis' ? 'on' : ''}" title="The bonds made when the framework forms: carboxylate O–metal, the B–O bonds of a boronate ester (imine C=N and metal–N are the same either way)">Bond made in synthesis</button></div>
    <p class="hint">Sets how long each block's arms are, so the magnets sit where that bond's middle would be in the real framework. Arms shorter than the printable minimum are lengthened.</p>` : ''}
    ${slotKeys().map(slotCard).join('')}
    ${stackBox(an.dim)}
    <button class="primary" data-act="build">${state.built ? 'Rebuild model & parts' : 'Build model & parts'}</button>`;
  return stepShell(4, 'Building blocks', '', body);
}

function slotCard(key) {
  const s = slot(key), t = slotInfo(key), open = W.open === key;
  const r = slotSpec(key);
  const fitHtml = r.error ? `<span class="fit bad">${esc(r.error)}</span>` : `<span class="fit ${r.fit.ok ? 'ok' : 'bad'}">${r.fit.ok ? '✓' : '⚠'} ${esc(r.fit.msg)}</span>`;
  const sources = key === 'edge' ? [['generic', 'Generic'], ['molecule', 'Molecule']]
    : [['generic', 'Generic'], ['molecule', 'Molecule'], ...(W.cls === 'mof' ? [['sbu', 'Metal cluster (SBU)']] : [])];
  let summary = '';
  if (r.spec) {
    const L = r.spec.arms.map(a => a.length);
    summary = key === 'edge' ? `${esc(r.spec.name)} · ${fmt(L[0] + L[1])} mm` : `${esc(r.spec.name)} · arms ${fmt(Math.min(...L))}${Math.max(...L) - Math.min(...L) > 0.5 ? '–' + fmt(Math.max(...L)) : ''} mm`;
    if (r.spec.model) summary += ` · ${r.spec.model.atoms.length} atoms`;
  }
  const sub = key === 'edge' ? `straight, 2-c · ${t.count} per cell` : `${t.cn}-c ${t.geometry.name} · ${t.count} per cell`;
  return `<div class="slot ${open ? 'open' : ''}" data-slot="${key}">
    <div class="slot-head" data-act="openslot"><div><b>${slotTitle(key)}</b><small>${sub}</small></div><span class="caret">${open ? '▾' : '▸'}</span></div>
    <div class="seg small">${sources.map(([v, l]) => `<button data-act="src" data-v="${v}" class="${s.source === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="slot-sum">${summary}</div>${fitHtml}
    ${open ? `<div class="editor">${editor(key, r)}</div>` : ''}
  </div>`;
}

/** The chosen connection points as removable chips (a sure way to undo a mis-click). */
function connChips(key, m) {
  let mm = null;
  try { mm = getMol(key); } catch { /* drawing shows the error */ }
  const conns = m.conns || [];
  if (!conns.length) return '<div class="conns"><span class="hint">No connection points yet: click atoms in the drawing.</span></div>';
  const lab = c => `${mm?.atoms[c.atom]?.el ?? ''}${c.atom + 1}`;
  return `<div class="conns"><span class="lbl">Connection points (${conns.length})</span>
    ${conns.map(c => `<span class="chip">${esc(lab(c))}<button data-act="rmconn" data-v="${c.atom}" title="Remove this connection point">×</button></span>`).join('')}
    <button class="ghost small" data-act="clearconns">Clear all</button></div>`;
}

function numField(label, path, value, attrs = '') {
  return `<label>${label}<input type="number" data-field="${path}" value="${value}" ${attrs}></label>`;
}

function editor(key, r) {
  const s = slot(key), t = slotInfo(key);
  if (s.source === 'generic') {
    const shape = s.generic.shape || (key === 'edge' ? 'rings' : 'hub');
    const styles = key === 'edge' ? [['rings', 'Ring bulges'], ['straight', 'Straight rod']] : [['hub', 'Hub & arms'], ['sphere', 'Sphere']];
    const styleSeg = `<div class="lbl">Style</div><div class="seg small">${styles.map(([v, l]) => `<button data-act="gshape" data-v="${v}" class="${shape === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (key === 'edge' && shape === 'straight') {
      const fl = !!s.generic.flanged;
      return `${styleSeg}<div class="lbl">Ends</div><div class="seg small">${[['plain', 'Plain', false], ['flanged', 'Flanged', true]].map(([v, l, f]) => `<button data-act="gflange" data-v="${v}" class="${fl === f ? 'on' : ''}">${l}</button>`).join('')}</div>
         <div class="grid2">${numField('Length, magnet face to face <span class="unit">mm</span>', 'generic.length', s.generic.length, 'min="20" step="2"')}</div>
         <p class="hint">${fl
           ? `A ${fmt(2 * state.P.rodRadius, 1)} mm rod that flares out to ${fmt(2 * effectiveFlareRadius(state.P), 1)} mm round the magnet at each end, like the node arms.`
           : `A plain round rod, ${fmt(2 * straightRadius(state.P), 1)} mm thick, with a magnet flush in each end.`} Prints standing on one end: round all over, no supports.</p>`;
    }
    if (key !== 'edge' && shape === 'sphere') return `${styleSeg}<div class="grid2">${numField('Centre → magnet face <span class="unit">mm</span>', 'generic.arm', s.generic.arm ?? defaultArm('sphere'), 'min="8" step="1"')}</div>
         <p class="hint">One ball, ${r?.spec ? fmt(2 * sphereRadius(r.spec, state.P), 0) : '–'} mm across, with a small flat facet and magnet at each connection, pointing exactly along the ${W.net} edges.</p>`;
    return key === 'edge'
      ? `${styleSeg}<div class="grid2">${numField('Length, magnet face to face <span class="unit">mm</span>', 'generic.length', s.generic.length, 'min="30" step="2"')}
         ${numField('Rings (bulges)', 'generic.rings', s.generic.rings, 'min="0" max="6"')}</div>
         <p class="hint">A stand-in for any straight ditopic linker: one bulge per aromatic ring.</p>`
      : `${styleSeg}<div class="grid2">${numField('Arm length, centre → magnet <span class="unit">mm</span>', 'generic.arm', s.generic.arm ?? defaultArm(), 'min="15" step="1"')}
         ${numField('Bulges per arm', 'generic.bulges', s.generic.bulges, 'min="0" max="3"')}</div>
         <p class="hint">Arms point exactly along the ${W.net} edges, so the model closes without strain.</p>`;
  }
  if (s.source === 'sbu') {
    const opts = Object.keys(SBUS).map(k => `<option value="${esc(k)}" ${s.sbu === k ? 'selected' : ''} ${sbuCN(k) === t.cn ? '' : 'disabled'}>${esc(k)}${sbuCN(k) === t.cn ? '' : ` (${sbuCN(k)}-c)`}</option>`).join('');
    return `<label>Metal cluster<select data-field="sbu"><option value="">— choose a ${t.cn}-c cluster —</option>${opts}</select></label>
      <label>Arm directions<select data-field="sbuGeom"><option value="net" ${s.sbuGeom === 'net' ? 'selected' : ''}>Match the net (recommended)</option><option value="ideal" ${s.sbuGeom === 'ideal' ? 'selected' : ''}>Ideal cluster shape</option></select></label>
      ${s.sbu ? `<div class="lbl">Print as</div>
      <div class="seg small"><button data-act="style" data-v="block" class="${s.sbuStyle === 'model' ? '' : 'on'}">Reticular block</button><button data-act="style" data-v="model" class="${s.sbuStyle === 'model' ? 'on' : ''}">Molecular model</button></div>${s.sbuStyle === 'model' ? modelStyleSeg() : ''}` : ''}
      <p class="hint">${s.sbuStyle === 'model'
        ? 'The metal core (e.g. the Cu–Cu pair of a paddlewheel, Zn₄O, Zr₆) as atoms and bonds. Each magnet fitting stands for one carboxylate and forks from the metals it bridges; the carboxylate C and O atoms come with the linker. Best at 9–12 mm per Å.'
        : 'Arm length = cluster centre → carboxylate C, × scale. Short arms are lengthened to the printable minimum.'}</p>
      ${s.sbuStyle === 'model' && r?.spec?.model ? `<div class="info"><table>
        <tr><th>Printed</th><td>${r.spec.model.atoms.length} atoms, ${r.spec.model.bonds.length} bonds</td></tr>
        <tr><th>Fittings</th><td>${r.spec.arms.length}, each from ${[...new Set(r.spec.model.fittings.map(f => f.length))].join('/')} metal atom${r.spec.model.fittings[0].length > 1 ? 's' : ''}</td></tr>
        <tr><th>Centre → magnet</th><td>${fmt(r.spec.arms[0].length, 0)} mm</td></tr></table></div>` : ''}`;
  }
  // molecule
  const m = s.mol || {};
  const suggested = PRESET_LIST.filter(p => p.cn === t.cn && p.cls === W.cls);
  const other = PRESET_LIST.filter(p => p.cn === t.cn && p.cls !== W.cls);
  const opt = p => `<option value="${esc(p.smiles)}" ${m.smiles === p.smiles ? 'selected' : ''}>${esc(p.name)}</option>`;
  const groupOpts = Object.entries(GROUPS).map(([k, g]) => `<option value="${k}" ${m.group === k ? 'selected' : ''}>${g.label}</option>`).join('');
  const geomOpts = [['net', 'Match the net (recommended)'], ['', 'From the 2D structure'], ...Object.entries(GEOM_LABELS)]
    .map(([v, l]) => `<option value="${v}" ${(m.geom ?? 'net') === v ? 'selected' : ''}>${l}</option>`).join('');
  const cb = r?.cb;
  const isModel = m.style === 'model';
  const styleSeg = `<div class="lbl">Print as</div>
    <div class="seg small"><button data-act="style" data-v="block" class="${isModel ? '' : 'on'}">Reticular block</button><button data-act="style" data-v="model" class="${isModel ? 'on' : ''}">Molecular model</button></div>
    <p class="hint">${isModel
      ? `The atoms and bonds as drawn (H left out), with a magnet fitting at each connection point standing in for the ${W.cls === 'mof' ? 'metal–carboxylate coordination bond' : 'new covalent (dynamic) bond'}. ${GROUPS[m.group]?.drop ? 'Atoms lost on bond formation are greyed out and not printed.' : ''} Best at 9–12 mm per Å.`
      : 'Hub, arms and ring bulges: the shape of the molecule reduced to its topology.'}</p>${isModel ? modelStyleSeg() : ''}`;
  const info = cb && isModel && r.spec?.model ? `<table>
      <tr><th>Connections</th><td>${cb.n} magnet fittings${cb.autoGeometry ? ` · sp³ centre → ${cb.autoGeometry}` : ''}</td></tr>
      <tr><th>Printed</th><td>${r.spec.model.atoms.length} atoms, ${r.spec.model.bonds.length} bonds</td></tr>
      <tr><th>Fitting bend</th><td>${r.spec.model.bend > 1 ? `${r.spec.model.bend}° (the bond, not the molecule, bends to meet the net)` : 'none (straight)'}</td></tr>
      <tr><th>Centre → magnet</th><td>${[...new Set(r.spec.arms.map(a => fmt(a.length, 0)))].join(', ')} mm</td></tr></table>`
    : cb ? `<table>
      <tr><th>Connections</th><td>${cb.n}${cb.autoGeometry ? ` · sp³ centre → ${cb.autoGeometry}` : ''}</td></tr>
      <tr><th>Arms</th><td>${cb.lengths.map(l => fmt(l, 1)).join(', ')} Å → ${r.spec.arms.map(a => fmt(a.length, 0)).join(', ')} mm</td></tr>
      <tr><th>Ring bulges</th><td>${cb.bulges.reduce((a, b) => a + b.length, 0) + (cb.hubRing ? 1 : 0)}${cb.hubRing ? ' (one at the centre)' : ''}${cb.unusedRings ? ` · ${cb.unusedRings} off-axis ring(s) not shown` : ''}</td></tr></table>` : '';
  return `<label>Example ${t.cn}-connected molecules<select data-act="preset"><option value="">— choose —</option>
      ${suggested.length ? `<optgroup label="Typical for ${CLS[W.cls]}s">${suggested.map(opt).join('')}</optgroup>` : ''}
      ${other.length ? `<optgroup label="Other ${t.cn}-c molecules">${other.map(opt).join('')}</optgroup>` : ''}</select></label>
    <label>SMILES<div class="row"><input type="text" data-act="smiles" value="${esc(m.smiles || '')}" placeholder="e.g. O=Cc1ccc(C=O)cc1" spellcheck="false"><button data-act="loadsmiles">Load</button></div></label>
    <div class="row"><button class="ghost" data-act="draw">✎ Draw a structure…</button><button class="ghost" data-act="import" title="${IMPORT_ACCEPT}">⤓ Import 3D structure…</button></div>
    ${m.molblock ? `<p class="hint">3D structure imported from a file: its real shape (twisted rings, bond angles) is kept. The drawing below is a projection; click atoms to change connection points. Typing a SMILES or drawing replaces it with a flat 2D structure.</p>` : ''}
    <div class="molview" id="molView">${m.smiles ? '' : '<p class="hint">Pick, type or draw a molecule. Click atoms to toggle connection points.</p>'}</div>
    <div class="legend">${isModel ? '<span class="dot conn"></span>connection point → magnet fitting' : '<span class="dot conn"></span>connection point <span class="dot ring"></span>ring → bulge <span class="dot hub"></span>ring → hub'} · click an atom to add, click again to remove</div>
    ${m.smiles ? connChips(key, m) : ''}
    ${m.smiles ? `${styleSeg}<div class="grid2">
      <label>Linking group<select data-field="mol.group" data-act="group">${groupOpts}</select></label>
      ${numField('Extension past atom <span class="unit">Å</span>', 'mol.ext', m.ext ?? 0, 'step="0.05" min="-2"')}</div>
      <label>Arm directions<select data-field="mol.geom">${geomOpts}</select></label>
      <div class="info">${info}</div>` : ''}`;
}

function renderWizard() {
  if (state.section === 'movies') { $('#wizard').innerHTML = moviePanel(); return; }
  if (W.step > 1 && !reachable(W.step)) W.step = [4, 3, 2, 1].find(reachable);
  if (state.builder === 'cif') { $('#wizard').innerHTML = builderSwitch() + renderCif(); return; }
  $('#wizard').innerHTML = builderSwitch() + `<div class="wtitle">Build a framework model</div>` + step1() + step2() + step3() + step4();
  if (W.open && slot(W.open).source === 'molecule') drawMolecule(W.open);
}

function previewSlot(key) {
  const r = slotSpec(key);
  state.preview = r.spec || null;
  state.view = 'block';
  refreshView();
}

// =====================================================================
//  Layer stacking (2D frameworks): magnets on posts above and below the blocks
// =====================================================================
// Each stacked block gets a post up and a post down, ending in a magnet facing ±z. A layer's top
// magnets meet the next layer's bottom magnets, so the post offsets set the register:
//   eclipsed (AA): posts on the block's axis;  slipped (AA′): top at +s/2, bottom at −s/2, so every
//   layer moves by s;  serrated: layers alternate between both posts at +s/2 and both at −s/2;
//   antiparallel: eclipsed, every other layer turned over (each block 180° about an axis in the layer).
// Blocks sit in the net at different turns, and the offsets must be the same in the net, so each
// turn of a block (and, when serrated, each layer parity) is its own print variant.
const rotZ = th => { const c = Math.cos(th), s = Math.sin(th); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
const angOf = v => Math.atan2(v[1], v[0]);
const wrapPi = a => Math.atan2(Math.sin(a), Math.cos(a));
/** Edge-direction class (undirected, in the plane), in whole degrees. */
const dirKey = d => { let a = angOf(d); if (a < -Math.PI / 2 - 1e-6) a += Math.PI; if (a >= Math.PI / 2 - 1e-6) a -= Math.PI; return Math.round(a * 180 / Math.PI); };
/** In-plane turn θ taking a block's arm directions D onto a site's directions S, or null. */
function planarTurn(D, S) {
  if ([...D, ...S].some(d => Math.abs(d[2]) > 0.3)) return null;
  const cands = S.map(s => wrapPi(angOf(s) - angOf(D[0]))).sort((x, y) => Math.abs(x) - Math.abs(y));
  for (const th of cands) {
    const used = new Set();
    const ok = D.every(d => {
      const a = angOf(d) + th;
      const j = S.findIndex((s, k) => !used.has(k) && Math.abs(wrapPi(angOf(s) - a)) < 0.2);
      if (j < 0) return false; used.add(j); return true;
    });
    if (ok) return th;
  }
  return null;
}
/**
 * Antiparallel stacking: the turn that sets a block upside down in its own place — 180° about an axis u
 * in the layer that takes every arm tip onto an arm tip (so the magnets still meet). Prefers an axis that
 * swaps arms (a linker's two ends: its bond directions reverse). Returns a 3×3 matrix (rows), or null
 * when the block's arms aren't symmetric enough to turn it over.
 */
function flipMatrix(spec) {
  const tips = spec.arms.map(a => armTip(a)), D = spec.arms.map(a => a.netDir || a.dir);
  if (D.some(d => Math.abs(d[2]) > 0.3)) return null;
  const reachMax = Math.max(...tips.map(t => Math.hypot(t[0], t[1])));
  const tol = Math.max(1.5, reachMax * 0.04);
  const ang = D.map(d => Math.atan2(d[1], d[0])), cands = [];
  for (let i = 0; i < ang.length; i++) for (let j = i; j < ang.length; j++) { const m = (ang[i] + ang[j]) / 2; cands.push(m, m + Math.PI / 2); }
  let keep = null;
  for (const phi of cands) {
    const u = [Math.cos(phi), Math.sin(phi), 0];
    const F = [0, 1, 2].map(r => [0, 1, 2].map(c => 2 * u[r] * u[c] - (r === c ? 1 : 0)));
    const ap = v => F.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
    const used = new Set(); let moved = false;
    const ok = tips.every((t, k) => {
      const ft = ap(t), j = tips.findIndex((q, n) => !used.has(n) && Math.hypot(ft[0] - q[0], ft[1] - q[1]) < tol);
      if (j < 0) return false; used.add(j); if (j !== k) moved = true; return true;
    });
    if (!ok) continue;
    if (moved) return F;
    keep ??= F;
  }
  return keep;
}
/** Global post offsets (mm) for each layer parity, and the shift from one layer to the next. */
function stackVectors(an) {
  const S = state.stack, phi = angOf(an.cell[0]) + S.angle * Math.PI / 180;
  const slip = S.register === 'AA' || S.register === 'anti' ? 0 : Math.max(0, +S.slip || 0);
  const s = [slip * Math.cos(phi), slip * Math.sin(phi)], half = [s[0] / 2, s[1] / 2], neg = [-s[0] / 2, -s[1] / 2];
  const parities = S.register === 'slip' ? [{ top: half, bot: neg }] : S.register === 'zigzag' ? [{ top: half, bot: half }, { top: neg, bot: neg }]
    : S.register === 'anti' ? [{ top: [0, 0], bot: [0, 0] }, { top: [0, 0], bot: [0, 0], flip: true }] : [{ top: [0, 0], bot: [0, 0] }];
  return { parities, shift: s };
}
/** Make the stacked print variants for an assembly's parts; returns { plan, extraParts, slotOf }. */
function planStacking(an, nodes, linker, fit = null) {
  const S = state.stack, notes = [];
  const { parities, shift } = stackVectors(an);
  const part = id => state.parts.find(p => p.id === id);
  const onNodes = S.where !== 'linkers' || !linker, onLinks = !!linker && S.where !== 'nodes';
  // layer spacing: at least enough for the magnets to clear every block
  const linkIds = fit && linker ? [...new Set(fit.classes.map(c => c.id ?? linker))] : linker ? [linker] : [];
  const stacked = [...(onNodes ? Object.values(nodes) : []), ...(onLinks ? linkIds : [])].map(part).filter(Boolean);
  let half = 0;
  for (const p of stacked) { const b = meshFor(p.spec, null, true).bbox; half = Math.max(half, -b.min[2], b.max[2]); } // uncached: posts come later
  const minSpacing = 2 * (half + 1.5);
  let spacing = +S.spacing || 0;
  if (spacing < minSpacing) { if (spacing) notes.push(`Layer spacing raised to ${fmt(minSpacing, 1)} mm so the blocks clear each other.`); spacing = minSpacing; }
  const h = spacing / 2;
  const rot = (th, v) => [v[0] * Math.cos(-th) - v[1] * Math.sin(-th), v[0] * Math.sin(-th) + v[1] * Math.cos(-th)];
  const r2 = v => v.map(x => (Math.abs(x) < 0.05 ? 0 : Math.round(x * 20) / 20));
  const extraParts = [], slotOf = {};
  // antiparallel: which blocks can be turned over in place
  const flipOK = new Map();
  if (S.register === 'anti') for (const p of [...Object.values(nodes), ...(linker ? linkIds : [])].map(part).filter(Boolean)) {
    const ok = !!flipMatrix(p.spec);
    flipOK.set(p.id, ok);
    if (!ok) notes.push(`${p.spec.name}: its arms aren't symmetric, so it can't be turned over in place; it stays the same way up in every layer.`);
  }
  const variantsFor = (baseId, slotKey, sites) => {
    // sites: [{ key, th }] → id per `${key}|${parity}`
    const base = part(baseId), byKey = new Map(), out = {};
    sites.forEach(({ key, th }) => parities.forEach((pp, pi) => {
      const t = r2(rot(th, pp.top)), b = r2(rot(th, pp.bot)), flip = !!pp.flip && !!flipOK.get(baseId), vk = `${t}|${b}|${flip ? 'F' : ''}`;
      if (!byKey.has(vk)) byKey.set(vk, { t, b, flip });
      out[`${key}|${pi}`] = vk;
    }));
    const keys = [...byKey.keys()], ids = {};
    keys.forEach((vk, n) => {
      const { t, b, flip } = byKey.get(vk);
      const posts = [{ at: t, z: h }, { at: b, z: -h }];
      const flips = keys.filter(k => byKey.get(k).flip).length, plain = keys.length - flips;
      if (n === 0) { base.spec.stack = { posts }; ids[vk] = baseId; if (plain > 1) base.spec.name += ' · stack a'; return; }
      const spec = structuredClone(base.spec);
      // a turned-over print is the same shape; only its stacking magnets go in the other way round
      spec.stack = flip ? { posts, flip: true } : { posts };
      spec.name = spec.name.replace(/ · stack a$/, '') + (flip ? ' · turned over' : ` · stack ${String.fromCharCode(97 + n)}`);
      const p = addPart(spec);
      ids[vk] = p.id; extraParts.push(p.id); slotOf[p.id] = slotKey;
    });
    for (const k of Object.keys(out)) out[k] = ids[out[k]];
    return out;
  };
  const nodeVar = {}, nodeTurn = {}, linkVar = {}, linkTurn = {};
  if (onNodes) for (const [label, id] of Object.entries(nodes)) {
    const D = part(id).spec.arms.map(x => x.netDir || x.dir), sites = [];
    an.net.verts.forEach((v, i) => {
      if (v.t !== label) return;
      const th = planarTurn(D, an.nbrs[i].map(n => v3.norm(n.vec)));
      if (th == null) return;
      nodeTurn[i] = th; sites.push({ key: i, th });
    });
    if (!sites.length) { notes.push(`${part(id).spec.name}: not flat in the layer, so it gets no stacking posts.`); continue; }
    Object.assign(nodeVar, variantsFor(id, 'v:' + label, sites));
  }
  if (onLinks) for (const lid of linkIds) {
    // the directions this linker print sits along (keyed by print and direction)
    const D = part(lid).spec.arms.map(x => x.netDir || x.dir), sites = [], seen = new Set();
    an.nbrs.forEach((list, i) => list.forEach(n => {
      if (fit && (fitClass(fit, an.net.verts[i].t, an.net.verts[n.j].t, v3.len(n.vec))?.id ?? linker) !== lid) return;
      const d = v3.norm(n.vec), k = dirKey(d);
      if (seen.has(k)) return; seen.add(k);
      const th = planarTurn(D, [d, v3.mul(d, -1)]);
      if (th != null) { linkTurn[k] = th; sites.push({ key: `${lid}@${k}`, th }); }
    }));
    if (sites.length) Object.assign(linkVar, variantsFor(lid, 'edge', sites));
    else notes.push(`${part(lid).spec.name}: not flat in the layer, so it gets no stacking posts.`);
  }
  return {
    plan: { register: S.register, layers: Math.max(1, Math.min(8, +S.layers || 3)), spacing, shift, parities, nodeVar, nodeTurn, linkVar, linkTurn, notes, variants: new Set([...Object.values(nodeVar), ...Object.values(linkVar)]).size },
    extraParts, slotOf,
  };
}
function stackBox(dim) {
  if (dim !== 2) return '';
  const S = state.stack, st = state.asm?.stack, direct = state.builder === 'scratch' && W.mode === 'direct';
  const seg = (act, cur, opts) => `<div class="seg small">${opts.map(([v, l, dis]) => `<button data-act="${act}" data-v="${v}" class="${cur === v ? 'on' : ''}" ${dis ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
  const num = (k, label, attrs) => `<label>${label}<input type="number" data-act="stackset" data-k="${k}" value="${S[k] || ''}" ${attrs}></label>`;
  const k = state.builder === 'cif' ? (state.asm?.k || state.cif?.scale) : null; // mm per Å
  return `<div class="stackbox">
    <label class="crow"><input type="checkbox" data-act="stackon" ${S.on ? 'checked' : ''}><b>Layer stacking magnets</b></label>
    <p class="hint">Adds a post with a magnet above and below the blocks, so printed layers stack like the π-stacked sheets of a 2D COF or MOF.</p>
    ${S.on ? `<div class="lbl">Magnets on</div>${seg('stackwhere', direct ? 'nodes' : S.where, [['nodes', 'Nodes'], ['linkers', 'Linkers', direct], ['both', 'Both', direct]])}
      <div class="lbl">Stacking register</div>${seg('stackreg', S.register, [['AA', 'Eclipsed (AA)'], ['slip', 'Slipped (AA′)'], ['zigzag', 'Serrated'], ['anti', 'Antiparallel']])}
      <p class="hint">${S.register === 'AA' ? 'Each layer sits straight on the one below.' : S.register === 'anti' ? 'Eclipsed, but every other layer is turned over (each block turned 180° about an axis in the layer), so polar groups and bond directions point opposite ways in neighbouring layers. The turned-over blocks are prints of their own: the same shape, with the stacking magnets put in the other way round.' : S.register === 'slip' ? 'Each layer is offset from the one below by the same slip, so the stack leans (inclined).' : 'Layers are offset back and forth by the slip (zig-zag).'}</p>
      <div class="grid2">
        ${S.register !== 'AA' && S.register !== 'anti' ? num('slip', 'Slip <span class="unit">mm</span>', 'min="0" step="0.5"') + num('angle', 'Slip direction <span class="unit">° from a</span>', 'step="15"') : ''}
        ${num('spacing', 'Layer spacing <span class="unit">mm</span>', `min="0" step="1" placeholder="${st ? fmt(st.spacing, 1) : 'auto'}"`)}
        ${num('layers', 'Layers in the model', 'min="1" max="8" step="1"')}
      </div>
      ${st ? `<p class="hint">${k ? `${S.register === 'AA' || S.register === 'anti' ? '' : `Slip ${fmt(S.slip / k, 2)} Å, `}spacing ${fmt(st.spacing / k, 2)} Å at this scale. ` : ''}${st.register === 'anti' ? 'Every other layer uses the “turned over” prints.' : st.variants > 1 ? `${st.variants} print variants: blocks that sit at different turns in the net need their posts in different places.` : 'One print variant per block.'}${st.notes.length ? ' ' + st.notes.join(' ') : ''}</p>` : ''}` : ''}
  </div>`;
}
/** Apply a stacking change: rebuild the parts if the model is built, keeping the view. */
function stackChanged() {
  save();
  if (!state.asm) return renderWizard();
  const view = state.view;
  keepView = true;
  try {
    if (state.builder === 'cif') buildCif(); else if (state.built || state.asm.net === W.net) buildModel(); // (state.built isn't kept across reloads)
    state.view = view;
    save(); renderParts(); renderWizard(); refreshView();
  } finally { keepView = false; }
}

// ---------------- wizard events ----------------
function selectNet(k) {
  if (W.net !== k) {
    W.net = k; W.slots = {}; W.open = null; molCache.clear();
    const an = net(k);
    W.mode = Object.keys(an.types).length > 1 && buildPatch(an, 2).bipartite ? 'direct' : 'linker';
    state.built = false;
  }
  W.step = 4;
}

$('#wizard').addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act, v = el.dataset.v;
  const key = el.closest('[data-slot]')?.dataset.slot;
  switch (act) {
    case 'goto': { const n = +el.dataset.step; if (reachable(n)) W.step = n; break; }
    case 'cls': W.cls = v; W.step = W.dim ? (W.net ? 4 : 3) : 2; break;
    case 'dim': if (W.dim !== +v) { W.dim = +v; W.net = null; W.slots = {}; } W.step = 3; break;
    case 'browse': W.browse = v; break;
    case 'net': selectNet(v); break;
    case 'rcsrdel': {
      const saved = store.get('rcsrNets', {}); delete saved[v]; store.set('rcsrNets', saved);
      delete NETS[v]; netCache.delete(v);
      if (W.net === v) { W.net = null; W.slots = {}; W.step = 3; }
      break;
    }
    case 'rcsrfile': rcsrIn.value = ''; rcsrIn.click(); return;
    case 'rcsradd': rcsrAdd($('#rcsrPaste').value); return;
    case 'rcsrpick': { const name = ($('#rcsrName')?.value || '').trim(); if (!name) { rcsrMsg = '⚠ Type a net name first.'; break; } rcsrAdd(name); return; }
    case 'rcsrget': rcsrRecords(W.dim === 2 ? 2 : 3).then(() => { rcsrMsg = ''; renderWizard(); }).catch(e => { rcsrMsg = `⚠ Could not get RCSR's data: ${e.message}.`; renderWizard(); }); return;
    case 'mode': W.mode = v; W.open = null; state.built = false; break;
    case 'openslot': W.open = W.open === key ? null : key; if (W.open) previewSlot(key); break;
    case 'src': slot(key).source = v; W.open = key; previewSlot(key); break;
    case 'loadsmiles': loadSlotMolecule(key, el.closest('.row').querySelector('input').value, 'Custom molecule'); break;
    case 'draw': openDraw(key); return;
    case 'rmconn': toggleConn(key, +v); return;
    case 'gflange': slot(key).generic.flanged = v === 'flanged'; previewSlot(key); break;
    case 'gshape': { const g = slot(key).generic; if (g.shape !== v && key !== 'edge') g.arm = null; g.shape = v; previewSlot(key); break; } // each node style has its own default size
    case 'clearconns': { const s = slot(key); if (s.mol) { s.mol.conns = []; s.mol.group = 'manual'; } previewSlot(key); break; }
    case 'import': importFor = key; fileIn.value = ''; fileIn.click(); return;
    case 'sessopen': sessIn.value = ''; sessIn.click(); return;
    case 'pkgsave': {
      askText('Name for this build package:', `${W.net} model`).then(name => {
        if (name) downloadBlob(new Blob([JSON.stringify(makePackage(name), null, 2)], { type: 'application/json' }), `${safeName(name)}.reticublox.json`);
      });
      return;
    }
    case 'builder': state.builder = v; state.preview = null; if (v === 'cif' && state.cif?.sel != null) previewCif(state.cif.sel); else refreshView(); break;
    case 'cifopen': fwIn.value = ''; fwIn.click(); return;
    case 'cifblock': state.cif.sel = +v; previewCif(+v); break;
    case 'cifbuild': buildCif(); break;
    case 'cifjoint': if (state.cif && v !== (state.cif.joint || 'bond')) recutCif(v); break;
    case 'cifguests': if (state.cif && v !== (state.cif.guests || 'drop')) recutCif(undefined, v); break;
    case 'mstyle': setModelStyle(v); return;
    case 'style': {
      const s = slot(key);
      if (s.source === 'sbu') s.sbuStyle = v;
      else if (!s.mol) return;
      else s.mol.style = v;
      if (v === 'model' && W.scale < 8) W.scale = 10; // rings stay open; the scale row shows the change
      previewSlot(key);
      break;
    }
    case 'build': buildModel(); break;
    case 'joint': {
      W.joint = v;
      for (const k of slotKeys()) { const sl = slot(k); if (sl.source === 'molecule' && sl.mol?.group) sl.mol.ext = jointExt(sl.mol.group, v); }
      if (W.open) previewSlot(W.open);
      break;
    }
    case 'stackon': state.stack.on = el.checked; stackChanged(); return;
    case 'stackwhere': state.stack.where = v; stackChanged(); return;
    case 'stackreg': state.stack.register = v; if (v !== 'AA' && v !== 'anti' && !state.stack.slip) state.stack.slip = 8; stackChanged(); return;
    default: return;
  }
  save(); renderWizard();
});

$('#wizard').addEventListener('change', e => {
  const el = e.target;
  const key = el.closest('[data-slot]')?.dataset.slot;
  if (el.dataset.act === 'cifscale') { state.cif.scale = +el.value || 10; if (state.cif.sel != null) previewCif(state.cif.sel); }
  else if (el.dataset.act === 'scale') { W.scale = +el.value || 6; }
  else if (el.dataset.act === 'demo') {
    if (!el.value) return;
    const file = el.value;
    status('Loading demo…');
    fetch('examples/' + file).then(r => r.json()).then(pkg => loadPackage(pkg, 'examples/'))
      .catch(e => { status('Ready'); setWarnings([`Could not load the demo: ${e.message}`]); });
    return;
  }
  else if (el.dataset.act === 'stackset') { state.stack[el.dataset.k] = +el.value || 0; return stackChanged(); }
  else if (el.dataset.act === 'preset') { if (el.value) loadSlotMolecule(key, el.value, el.selectedOptions[0].textContent); }
  else if (el.dataset.act === 'smiles') { loadSlotMolecule(key, el.value, 'Custom molecule'); }
  else if (el.dataset.field && key) {
    const s = slot(key);
    const [a, b] = el.dataset.field.split('.');
    const val = el.type === 'number' ? +el.value : el.value;
    if (b) s[a][b] = val; else s[a] = val;
    if (el.dataset.act === 'group' && s.mol && getMol(key)) {
      s.mol.conns = s.mol.group === 'manual' ? s.mol.conns : findConnections(getMol(key), s.mol.group);
      s.mol.ext = jointExt(s.mol.group, W.joint);
    }
  } else return;
  if (key) previewSlot(key);
  save(); renderWizard();
});

function loadSlotMolecule(key, smiles, name, molblock = null, notes = []) {
  smiles = (smiles || '').trim();
  if (!smiles || !key) return;
  if (!rdkitReady) { setWarnings(['The chemistry toolkit is still loading — try again in a moment.']); return; }
  const s = slot(key);
  try {
    molCache.delete(key);
    s.mol = { smiles, name, geom: s.mol?.geom ?? (key === 'edge' ? '' : 'net'), style: s.mol?.style ?? 'block' };
    if (molblock) s.mol.molblock = molblock; // imported 3D structure: real coordinates kept
    const mm = getMol(key);
    s.mol.group = autoDetectGroup(mm);
    s.mol.conns = findConnections(mm, s.mol.group);
    s.mol.ext = jointExt(s.mol.group, W.joint);
    s.source = 'molecule';
    W.open = key;
    previewSlot(key);
    if (notes.length) setWarnings(notes);
  } catch (err) {
    s.mol = null;
    setWarnings([err.message]);
  }
  save(); renderWizard();
}

// ---------------- molecule drawing (SVG, clickable atoms) ----------------
function drawMolecule(key) {
  const host = $('#molView');
  const mm = host && getMol(key);
  if (!mm) return;
  const s = slot(key);
  const r = slotSpec(key);
  const cb = r.cb;
  const W2 = 320, pad = 22;
  // 3D structures are drawn projected onto their best-fit plane; 2D ones as laid out
  const pr = projector(mm);
  const A2 = mm.atoms.map(a => pr([a.x, a.y, a.z]));
  const xs = A2.map(q => q[0]), ys = A2.map(q => q[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((W2 - 2 * pad) / Math.max(x1 - x0, 1), 26);
  const H = Math.max(120, (y1 - y0) * k + 2 * pad);
  const ox = (W2 - (x1 - x0) * k) / 2;
  const X = x => ox + (x - x0) * k, Y = y => H - pad - (y - y0) * k;
  const conn = new Set(s.mol.conns.map(c => c.atom));
  const isModel = !!r.spec?.model;
  const kept = isModel ? new Set(r.spec.model.atoms.map(a => a.src)) : null;
  const faded = i => kept && !kept.has(i);
  let svg = `<svg viewBox="0 0 ${W2} ${H}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui" font-size="11">`;
  const C2 = cb && pr(cb.centre);
  if (cb) for (const p3 of cb.pts) { const p = pr(p3); svg += `<line x1="${X(C2[0])}" y1="${Y(C2[1])}" x2="${X(p[0])}" y2="${Y(p[1])}" style="stroke:var(--conn)" stroke-width="6" stroke-opacity=".13" stroke-linecap="round"/>`; }
  for (const ring of isModel ? [] : mm.rings) {
    const st = !cb ? 'off' : v3.len(v3.sub(ring.centre, cb.centre)) < 1.0 ? 'hub' : isBulge(ring, cb) ? 'ring' : 'off';
    const col = st === 'hub' ? 'var(--hub)' : st === 'ring' ? 'var(--ring)' : 'var(--muted)';
    const rc = pr(ring.centre);
    svg += `<circle cx="${X(rc[0])}" cy="${Y(rc[1])}" r="${k * 0.62}" fill="none" style="stroke:${col}" stroke-width="${st === 'off' ? 1 : 2}" ${st === 'off' ? 'stroke-dasharray="3 3" opacity=".5"' : 'opacity=".8"'}/>`;
  }
  for (const b of mm.bonds) {
    const a = A2[b.a], c = A2[b.b];
    const [xa, ya, xc, yc] = [X(a[0]), Y(a[1]), X(c[0]), Y(c[1])];
    const L = Math.hypot(xc - xa, yc - ya) || 1, nx = -(yc - ya) / L * 3, ny = (xc - xa) / L * 3;
    const op = faded(b.a) || faded(b.b) ? ' opacity=".3"' : '';
    const line = o => `<line x1="${xa + nx * o}" y1="${ya + ny * o}" x2="${xc + nx * o}" y2="${yc + ny * o}" style="stroke:var(--ink)" stroke-width="1.4"${op}/>`;
    svg += b.order === 2 ? line(-0.5) + line(0.5) : b.order === 3 ? line(-1) + line(0) + line(1) : line(0);
  }
  // connection points drawn last so they sit on top of crowded neighbours
  for (const a of [...mm.atoms].sort((p, q) => conn.has(p.i) - conn.has(q.i))) {
    const [ax, ay] = A2[a.i];
    const lab = a.el === 'C' ? '' : (['R#', 'R', 'A', 'Q', '*'].includes(a.el) ? '*' : a.el);
    svg += `<g class="atom${conn.has(a.i) ? ' on' : ''}" data-i="${a.i}" data-x="${X(ax).toFixed(1)}" data-y="${Y(ay).toFixed(1)}"${faded(a.i) ? ' opacity=".35"' : ''}><title>${conn.has(a.i) ? 'Connection point: click to remove' : 'Click to make a connection point'}</title><circle class="hit" cx="${X(ax)}" cy="${Y(ay)}" r="${Math.min(9, Math.max(5, k * 0.45)).toFixed(1)}" fill="transparent"/>`;
    if (lab) svg += `<circle cx="${X(ax)}" cy="${Y(ay)}" r="7" style="fill:var(--bg)"/><text x="${X(ax)}" y="${Y(ay) + 4}" text-anchor="middle" style="fill:var(--ink)">${lab}</text>`;
    if (conn.has(a.i)) svg += `<circle cx="${X(ax)}" cy="${Y(ay)}" r="5.5" style="fill:var(--conn)" opacity=".85"/>`;
    svg += '</g>';
  }
  if (cb) svg += `<circle cx="${X(C2[0])}" cy="${Y(C2[1])}" r="3" style="fill:var(--hub)"/>`;
  host.innerHTML = svg + '</svg>';
}
/** 2D view of a molecule: identity for 2D drawings; best-fit plane (PCA) for 3D structures. */
function projector(mm) {
  if (!mm.is3D) return p => [p[0], p[1]];
  const P3 = mm.atoms.map(a => [a.x, a.y, a.z]);
  const c = v3.mul(P3.reduce((s, p) => v3.add(s, p), [0, 0, 0]), 1 / P3.length);
  const C = [0, 1, 2].map(i => [0, 1, 2].map(j => P3.reduce((s, p) => s + (p[i] - c[i]) * (p[j] - c[j]), 0)));
  const mul = v => [0, 1, 2].map(i => C[i][0] * v[0] + C[i][1] * v[1] + C[i][2] * v[2]);
  const top = (start, not) => {
    let v = start;
    for (let k = 0; k < 60; k++) {
      v = mul(v);
      if (not) v = v3.sub(v, v3.mul(not, v3.dot(v, not)));
      v = v3.len(v) > 1e-12 ? v3.norm(v) : start;
    }
    return v;
  };
  const e1 = top([1, 0.3, 0.2]);
  const e2 = top(v3.norm(v3.cross(e1, Math.abs(e1[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), e1);
  return p => { const d = v3.sub(p, c); return [v3.dot(d, e1), v3.dot(d, e2)]; };
}
function isBulge(r, cb) {
  return cb.pts.some(p => {
    const axis = v3.sub(p, cb.centre), L = v3.len(axis), d = v3.norm(axis);
    const rc = v3.sub(r.centre, cb.centre), t = v3.dot(rc, d);
    return t > 0.5 && t < L && v3.len(v3.sub(rc, v3.mul(d, t))) < 1.0;
  });
}
/** Toggle atom i as a connection point: first click adds it, second click removes it. */
function toggleConn(key, i) {
  const s = slot(key);
  if (!s.mol) return;
  s.mol.group = 'manual';
  const at = s.mol.conns.findIndex(c => c.atom === i);
  if (at >= 0) s.mol.conns.splice(at, 1); else s.mol.conns.push({ atom: i });
  previewSlot(key);
  save(); renderWizard();
}
$('#wizard').addEventListener('click', e => {
  const svg = e.target.closest('#molView svg');
  if (!svg || !W.open) return;
  // pick the atom nearest the click, not whichever hit-circle happens to be on top; a marked
  // connection point wins a near-tie so clicking its red dot always removes it
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  let best = null, bestD = 14;
  for (const g of svg.querySelectorAll('.atom')) {
    const d = Math.hypot(+g.dataset.x - pt.x, +g.dataset.y - pt.y) - (g.classList.contains('on') ? 3 : 0);
    if (d < bestD) { bestD = d; best = g; }
  }
  if (best) toggleConn(W.open, +best.dataset.i);
});

// ---------------- JSME drawing dialog ----------------
let jsme = null, drawFor = null;
function loadJSME() {
  return new Promise((resolve, reject) => {
    if (jsme) return resolve(jsme);
    window.jsmeOnLoad = () => { jsme = new window.JSApplet.JSME('jsmeHost', '100%', '420px', { options: 'oldlook,star,nocanonize,noquery' }); resolve(jsme); };
    const sc = document.createElement('script');
    sc.src = 'vendor/jsme/jsme.nocache.js';
    sc.onerror = () => reject(new Error('Could not load the JSME editor.'));
    document.head.appendChild(sc);
  });
}
// ---------------- 3D structure import (.mol/.sdf/.mol2/.xyz/.pdb/.cif) ----------------
let importFor = null;
// no accept filter on the structure inputs: on macOS another app (ChemDraw, Mercury…) can claim .cif/.mol
// as its own file type, and the browser's picker then greys those files out. The extension is checked here.
const fileIn = Object.assign(document.createElement('input'), { type: 'file', hidden: true });
const hasExt = (f, list) => list.split(',').some(e => f.name.toLowerCase().endsWith(e));
document.body.append(fileIn);
fileIn.addEventListener('change', async () => {
  const f = fileIn.files[0];
  if (!f || !importFor) return;
  if (!hasExt(f, IMPORT_ACCEPT)) { setWarnings([`${f.name} is not a structure file Reticublox reads (${IMPORT_ACCEPT.replaceAll(',', ' ')}).`]); return; }
  if (!rdkitReady) { setWarnings(['The chemistry toolkit is still loading — try again in a moment.']); return; }
  try {
    const imp = importStructure(await f.text(), f.name);
    const { molblock, smiles, flat } = prepare3D(imp.molblock);
    const name = imp.name && imp.name !== 'Imported structure' ? imp.name : f.name.replace(/\.[^.]+$/, '');
    if (flat) imp.notes.push('The file is flat (all z = 0), so it was read as a 2D structure.');
    loadSlotMolecule(importFor, smiles, flat ? name : `${name} · 3D`, molblock, imp.notes);
  } catch (e) { setWarnings([`Could not import ${f.name}: ${e.message}`]); }
});

// ---------------- whole-framework import (COF CIF → net + node and linker blocks) ----------------
const fwIn = Object.assign(document.createElement('input'), { type: 'file', hidden: true });
document.body.append(fwIn);
fwIn.addEventListener('change', () => { if (fwIn.files[0]) openCifFile(fwIn.files[0]); });
// a CIF picked in any of the Open… choices (build package, session) comes here too
async function openCifFile(f) {
  if (state.builder !== 'cif') { state.builder = 'cif'; state.preview = null; }
  if (!hasExt(f, '.cif')) { state.cifError = `${f.name} is not a CIF: choose a .cif file.`; setWarnings([state.cifError]); renderWizard(); return; }
  status(`Reading ${f.name}…`);
  try {
    const text = await f.text(), joint = state.cif?.joint || 'bond', guests = state.cif?.guests || 'drop';
    const fw = importFramework(text, f.name, { joint, guests });
    state.cif = { name: fw.name, fw, scale: state.cif?.scale ?? 10, sel: 0, joint: fw.joint, guests, file: f.name, ...keepText(text) };
    state.cifError = '';
    cifCache.clear(); cifK = { key: '', k: 0 };
    registerCifNet();
    previewCif(0);
  } catch (e) { state.cifError = `Could not read ${f.name}: ${e.message}`; }
  status(rdkitReady ? 'Ready' : 'Loading chemistry toolkit…');
  setWarnings(state.cifError ? [state.cifError] : []); // (the CIF panel's own copy is hidden in simple view once a CIF is loaded)
  save(); renderWizard();
}

const parseJsonFile = (text, what) => { try { return JSON.parse(text); } catch { throw new Error(`this isn't a Reticublox ${what} (.json). To read a crystal structure, use 📂 Open CIF…, or Import 3D structure for a single molecule.`); } };

function builderSwitch() {
  const b = (v, l) => `<button data-act="builder" data-v="${v}" class="${state.builder === v ? 'on' : ''}">${l}</button>`;
  return `<div class="seg builder adv">${b('scratch', 'Build from scratch')}${b('cif', 'Start from a CIF')}</div>
    <div class="demobar"><label>Demo model <select data-act="demo"><option value="">Choose…</option>${demoList.map(d => `<optgroup label="${esc(d.name)}"><option value="${esc(d.file)}">Generic net blocks</option>${d.cif ? `<option value="${esc(d.cif)}">Molecular model from the crystal structure</option>` : ''}${(d.more || []).map(m => `<option value="${esc(m.file)}">${esc(m.label)}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <button class="ghost small" data-act="cifopen" title="Model a framework from its crystal structure (.cif)">📂 Open CIF…</button>
      <button class="ghost small" data-act="sessopen" title="Open a saved Reticublox session (.reticublox-session.json) or build package (.json)">📂 Open Reticublox session…</button>
      <button class="ghost small adv" data-act="pkgsave" title="Save this build as a package (.json) to share or load later" ${state.builder === 'scratch' && W.net ? '' : 'disabled'}>Save…</button></div>
    ${state.builder === 'cif' ? `<div class="simplecif simple-only">This model was built from a crystal structure (CIF). Its settings are below.<br><button class="ghost small" data-act="builder" data-v="scratch">← Back to the step-by-step builder</button></div>` : ''}`;
}

// =====================================================================
//  Build packages: a model's recipe (net, blocks, the unit to show) in a small JSON file
// =====================================================================
// Ready-made demos live in examples/ (listed in examples/index.json). A package names its blocks
// (preset molecules, SBUs, generic settings) rather than storing app internals, so the app rebuilds
// everything when it is loaded.
let demoList = [];
fetch('examples/index.json').then(r => (r.ok ? r.json() : [])).then(list => { demoList = list; renderWizard(); }).catch(() => {});
const presetSmiles = name => PRESET_LIST.find(p => p.name === name)?.smiles;
async function loadPackage(pkg, base = '') {
  if (pkg?.format !== 'reticublox-package') throw new Error('This is not a Reticublox build package.');
  if (pkg.builder === 'cif') return loadCifPackage(pkg, base);
  if (pkg.netDef && !NETS[pkg.net]) { NETS[pkg.net] = pkg.netDef; netCache.delete(pkg.net); }
  if (!NETS[pkg.net]) throw new Error(`The package needs the net “${pkg.net}”, which isn't loaded.`);
  const needsChem = Object.values(pkg.slots || {}).some(d => d.source === 'molecule');
  if (needsChem && !rdkitReady) {
    status('Waiting for the chemistry toolkit…');
    for (let t = 0; t < 600 && !rdkitReady; t++) await new Promise(r => setTimeout(r, 100));
    if (!rdkitReady) throw new Error('The chemistry toolkit did not load, so the molecules in this package cannot be built.');
  }
  state.builder = 'scratch';
  Object.assign(W, freshWiz(), { cls: pkg.cls, dim: pkg.dim, net: pkg.net, mode: pkg.mode || 'linker', scale: pkg.scale || 6, joint: pkg.joint || 'bond', step: 4 });
  molCache.clear();
  state.stack = { ...state.stack, ...(pkg.stack || {}), on: !!pkg.stack?.on };
  for (const [key, d] of Object.entries(pkg.slots || {})) {
    const s = slot(key);
    if (d.source === 'sbu') { s.source = 'sbu'; s.sbu = d.sbu; s.sbuStyle = d.style || 'block'; }
    else if (d.source === 'molecule') {
      const smiles = d.smiles || presetSmiles(d.preset);
      if (!smiles) throw new Error(`Unknown molecule “${d.preset}”.`);
      loadSlotMolecule(key, smiles, d.name || d.preset);
      if (!s.mol) throw new Error(`Could not read ${d.name || d.preset}.`);
      s.mol.style = d.style || 'block';
      if (d.group && d.group !== s.mol.group) { s.mol.group = d.group; s.mol.conns = findConnections(getMol(key), d.group); s.mol.ext = jointExt(d.group, W.joint); }
    } else { s.source = 'generic'; Object.assign(s.generic, d.generic || {}); }
  }
  W.open = null;
  state.asm = null; // a fresh model
  buildModel();
  finishPackage(pkg);
}
/** A package built from a crystal structure: its molecular-model blocks, cut from the CIF. */
/** The CIF itself, kept so the structure can be cut again (another joint choice); saved only if it is small. */
let cifTextMem = null;
const keepText = text => { cifTextMem = text; return text.length < 400000 ? { text } : {}; };
/** Cut the crystal structure again (another joint choice, or bound guests kept or left out), keeping the scale and the unit shown. */
function recutCif(joint = state.cif?.joint || 'bond', guests = state.cif?.guests || 'drop') {
  const C = state.cif, text = C?.text || cifTextMem;
  if (!text) { setWarnings(['Choose the CIF again to change how it is cut into blocks.']); return; }
  try {
    const fw = importFramework(text, C.file || `${C.name}.cif`, { joint, guests });
    Object.assign(C, { fw, joint: fw.joint, guests, sel: 0 });
    cifCache.clear(); cifK = { key: '', k: 0 };
    registerCifNet();
    if (state.asm && state.asm.net === fw.net) buildCif(); else previewCif(0);
  } catch (e) { setWarnings([`Could not cut the structure that way: ${e.message}`]); }
}
async function loadCifPackage(pkg, base) {
  let text = pkg.cifText;
  if (!text && pkg.cif) {
    const r = await fetch(base + pkg.cif);
    if (!r.ok) throw new Error(`could not fetch ${pkg.cif}`);
    text = await r.text();
  }
  if (!text) throw new Error('The package has no crystal structure.');
  status(`Reading ${pkg.cif || 'the crystal structure'}…`);
  await new Promise(r => setTimeout(r, 20));
  const file = (pkg.cif || 'structure.cif').split('/').pop(), joint = pkg.joint || 'bond', guests = pkg.guests || 'drop';
  const fw = importFramework(text, file, { joint, guests });
  state.builder = 'cif';
  state.cif = { name: (pkg.name || fw.name).split(' — ')[0], fw, scale: pkg.scale || 10, sel: 0, joint: fw.joint, guests, file, ...keepText(text) }; // parts named after the framework
  state.cifError = '';
  cifCache.clear(); cifK = { key: '', k: 0 };
  registerCifNet();
  state.stack = { ...state.stack, ...(pkg.stack || {}), on: !!pkg.stack?.on };
  state.asm = null; // a fresh model
  status('Building the molecular models…');
  await new Promise(r => setTimeout(r, 20));
  buildCif();
  finishPackage(pkg);
}
function finishPackage(pkg) {
  if (!state.asm) throw new Error('The model could not be built: see the messages under the 3D view.');
  if (pkg.unit) { state.asm.unit = pkg.unit; state.asm.reps = 0; } else if (pkg.reps) state.asm.reps = pkg.reps;
  state.asm.edits = pkg.edits || null;
  if (pkg.fuse) state.asm.fuse = pkg.fuse;
  if (pkg.name) state.asm.title = pkg.name.split(' — ')[0]; // shown in Session ▸ history
  syncRepsSelect();
  state.view = 'assembly'; state.selected = null;
  status('Ready');
  save(); renderWizard(); renderParts(); refreshView();
  if (pkg.about) setWarnings([pkg.about]);
}
/** The current build as a package. */
function makePackage(name) {
  const slots = {};
  for (const key of slotKeys()) {
    const s = slot(key);
    slots[key] = s.source === 'sbu' ? { source: 'sbu', sbu: s.sbu, style: s.sbuStyle || 'block' }
      : s.source === 'molecule' && s.mol ? { source: 'molecule', name: s.mol.name, smiles: s.mol.smiles, group: s.mol.group, style: s.mol.style || 'block' }
      : { source: 'generic', generic: { ...s.generic } };
  }
  const a = state.asm;
  return {
    format: 'reticublox-package', version: 1, name, cls: W.cls, dim: W.dim, net: W.net, mode: W.mode, scale: W.scale, joint: W.joint || 'bond', slots,
    ...(NETS[W.net]?.rcsr ? { netDef: NETS[W.net] } : {}),
    ...(a?.reps === 0 && a.unit ? { unit: a.unit } : a ? { reps: a.reps } : {}),
    ...(a?.edits && editCount() ? { edits: a.edits } : {}),
    ...(state.stack.on && W.dim === 2 ? { stack: { ...state.stack } } : {}),
    ...(a?.fuse ? { fuse: a.fuse } : {}),
  };
}
/** The Size menu offers the demo unit when the model has one. */
function syncRepsSelect() {
  const sel = $('#asmReps'), has = !!state.asm?.unit;
  let opt = sel.querySelector('option[value="0"]');
  if (has && !opt) { opt = document.createElement('option'); opt.value = '0'; sel.prepend(opt); }
  if (opt) { opt.textContent = has ? (state.asm.unit.label || 'Demo unit') : ''; opt.hidden = !has; }
  if (state.asm) sel.value = String(state.asm.reps);
}

// Each block of an imported framework: its molecule exactly as computed, connection points at the
// cut linkage bonds (the * atoms), fittings along the crystal's own bond directions.
const cifCache = new Map();
function cifBlock(i, k = null) {
  const C = state.cif, t = C.fw.types[i];
  if (!t.graph) return { error: 'Saved from an older version: choose the CIF again.' };
  try {
    let m = cifCache.get(i);
    if (!m) {
      const mm = moleculeFromGraph(t.graph);
      m = { mm, conns: findConnections(mm, 'dummy') };
      cifCache.set(i, m);
    }
    // SMILES for organic pieces (RDKit); metal clusters are shown by formula
    if (m.smiles === undefined && rdkitReady) { try { m.smiles = t.molblock ? prepare3D(t.molblock).smiles : ''; } catch { m.smiles = ''; } }
    const kind = t.role === 'linker' ? 'linker' : 'node';
    const multi = C.fw.types.filter(x => x.role === 'node').length > 1;
    const name = `${C.name} ${t.metal ? 'SBU' : kind}${multi && kind === 'node' ? ' ' + t.label : ''}`;
    if (t.fixed) {
      // the block sits exactly as in the crystal. Each cut bond is a bond joint: the bond itself, split at
      // its midpoint where the magnets meet, so assembled every atom is where the crystal has it. (A link
      // of several bonds keeps a magnet fitting on the line to its neighbour.) One scale for everything.
      const kk = k ?? cifArmScale();
      const cb = moleculeToBlock(m.mm, m.conns, { ext: 0, geometryOverride: '' });
      const spec = moleculeModelSpec(m.mm, m.conns, cb, { group: 'dummy', ext: 0, scale: C.scale, P: state.P, kind, maxBend: 35, name, bondJoints: true,
        fixed: { centre: t.fixed.centre, dirs: t.fixed.dirs, lengths: t.fixed.t.map(x => x * kk) } });
      spec.kind = kind;
      const joints = spec.arms.filter(a => a.bond).length, b = spec.model.bend;
      return { spec, smiles: m.smiles, fit: { ok: true, msg: joints === spec.arms.length ? `exactly as in the crystal; the magnets meet in the middle of each link${spec.model.fittings.some(f => Array.isArray(f)) ? ' (a forked rod where one link has several bonds)' : 'ing bond'}`
        : `placed as in the crystal${b > 3 ? `; fittings bend up to ${b}°` : ''}` } };
    }
    // the molecule stays exactly as in the crystal (rigid); its magnet fittings point along the edges of
    // the ideal net with equal arms, so every copy fits every site and the model closes
    const site = kind === 'linker' ? { cn: 2, dirs: [[1, 0, 0], [-1, 0, 0]] } : net(C.fw.net).types[t.label];
    const cb = moleculeToBlock(m.mm, m.conns, { ext: 0, geometryOverride: site.dirs });
    const spec = moleculeModelSpec(m.mm, m.conns, cb, { group: 'dummy', ext: 0, scale: C.scale, P: state.P, targets: cb.dirs, kind, maxBend: 20, name });
    spec.kind = kind;
    const b = spec.model.bend;
    return { spec, smiles: m.smiles, fit: { ok: true, msg: b > 3 ? `molecule as in the crystal; fittings bend up to ${b}° to meet the net` : 'molecule as in the crystal; fittings straight' } };
  } catch (e) { return { error: e.message }; }
}
/**
 * Crystal nets: the one scale (mm per Å) for every arm, at least the model scale and large enough that
 * every magnet fitting clears its atoms (a short metal–O link may need it raised).
 */
let cifK = { key: '', k: 0 };
function cifArmScale() {
  const C = state.cif, key = JSON.stringify([C.name, C.scale, state.P]);
  if (cifK.key === key) return cifK.k;
  let k = C.scale;
  C.fw.types.forEach((t, i) => {
    if (!t.fixed) return;
    const r = cifBlock(i, C.scale);
    // bond joints fit at any scale; only a magnet fitting on a multi-bond link may need it raised
    if (r.spec) t.fixed.t.forEach((x, a) => { if (!r.spec.arms[a].bond) k = Math.max(k, r.spec.model.minLen[a] / x); });
  });
  cifK = { key, k: Math.ceil(k * 10) / 10 };
  return cifK.k;
}
/** Make the crystal's own net (when the library has none that fits) available to the assembly. */
function registerCifNet() {
  if (state.cif?.fw?.crystalNet) netCache.set('cif', state.cif.fw.crystalNet);
}
const netTitle = k => (k === 'cif' ? 'net taken from the crystal' : `${k.replace('_t', '')} · ${NETS[k].title}`);
function previewCif(i) {
  const r = cifBlock(i);
  state.preview = r.spec || null;
  state.view = 'block';
  refreshView();
}
const cifKey = t => (t.role === 'linker' ? 'edge' : 'v:' + t.label);

function renderCif() {
  const C = state.cif;
  const section = (n, title, body, cls = '') => `<section class="step open ${cls}"><header><span class="num">${n}</span><span class="stitle">${title}</span></header><div class="sbody">${body}</div></section>`;
  const pick = `<div class="row"><button class="${C ? 'ghost' : 'primary'}" data-act="cifopen">⤓ ${C ? 'Choose another CIF…' : 'Choose a CIF…'}</button>${C ? `<span class="cifname">${esc(C.name)}.cif</span>` : ''}</div>`;
  let html = `<div class="wtitle">Model a framework from its crystal structure</div>` + section(1, 'Crystal structure', `
    <p class="hint">A COF or MOF unit cell (.cif) from Materials Studio, Mercury, VESTA, CrystalMaker or similar. The framework is cut into its building blocks at the bonds that link them, and the magnet connections go exactly where those bonds were:</p>
    <ul class="hint"><li><b>COFs:</b> imine, hydrazone, azine and β-ketoenamine bonds, and the B–C bond of boronate ester and boroxine rings.</li><li><b>MOFs:</b> each carboxylate's C–C bond (the carboxylate stays with the metal cluster, the SBU) and metal–N bonds of pyridyl and azolate linkers.</li></ul>
    <p class="hint">The net is worked out from how the blocks connect. Every block prints as a molecular model in the exact conformation from the file.</p>
    ${pick}${state.cifError ? `<p class="fit bad">${esc(state.cifError)}</p>` : ''}`, C ? 'adv' : '');
  if (!C) return html;
  const fw = C.fw;
  const blocks = fw.types.map((t, i) => [t, cifBlock(i), i]);
  const card = ([t, r, i]) => {
    const L = r.spec?.arms.map(reach) || [];
    const size = !r.spec ? '' : t.role === 'linker' ? `${fmt(L[0] + L[1], 0)} mm magnet to magnet` : `arms ${fmt(Math.min(...L), 0)}${Math.max(...L) - Math.min(...L) > 0.5 ? '–' + fmt(Math.max(...L), 0) : ''} mm`;
    return `<div class="slot cifblock ${C.sel === i ? 'open' : ''}" data-act="cifblock" data-v="${i}">
      <div class="slot-head"><div><b>${t.role === 'linker' ? 'Linker' : (t.metal ? 'Metal cluster (SBU)' : 'Node') + (fw.types.filter(x => x.role === 'node').length > 1 ? ` ${t.label}` : '')}</b><small>${t.formula} · ${t.cn}-c · ${t.perCell} per cell</small></div></div>
      <div class="slot-sum">${r.spec ? `${r.spec.model.atoms.length} atoms printed · ${size}` : ''}</div>
      ${r.error ? `<span class="fit bad">${esc(r.error)}</span>` : `<span class="fit ${r.fit.ok ? 'ok' : 'bad'}">${r.fit.ok ? '✓' : '⚠'} ${esc(r.fit.msg)}</span>`}
      ${r.smiles ? `<div class="smiles" title="SMILES (* = the partner across each cut linkage)">${esc(r.smiles)}</div>` : ''}
      ${t.spread > 0.05 ? `<p class="hint">The ${t.perCell} copies in the cell differ by up to ${fmt(t.spread, 2)} Å; the most typical one is used.</p>` : ''}
    </div>`;
  };
  html += section(2, 'What was found', `
    <div class="info"><table>
      <tr><th>Net</th><td>${fw.libNet && NETS[fw.libNet] ? `${esc(fw.libNet.replace('_t', ''))} · ${esc(NETS[fw.libNet].title)}` : 'not in the library'} (${fw.dim}D), ${fw.net === 'cif' ? 'blocks placed as in the crystal' : 'blocks fitted to the ideal net'}</td></tr>
      <tr><th>Type</th><td>${fw.cls === 'mof' ? 'MOF' : 'COF'} · ${fw.mode === 'linker' ? 'node ⟷ linker ⟷ node' : 'node ⟷ node, directly'}</td></tr></table></div>
    ${blocks.map(card).join('')}
    ${fw.notes.length ? `<div class="hint">${fw.notes.map(esc).join('<br>')}</div>` : ''}
    <p class="hint">Click a block to see it. ${fw.net === 'cif'
      ? (fw.types.some(x => x.graph?.atoms.some(a => a.multi)) ? 'Every block sits exactly as in the crystal. The magnets meet in the middle of each link; where a link has two bonds (a bridging carboxylate, a boronate ester, a K⁺ held by two O’s) they share one magnet, so those two bonds bend a little where they meet.'
        : 'Every block sits exactly as in the crystal: the magnets meet in the middle of each bond that links two blocks, so all bond lengths and angles are the crystal’s.')
      : `Magnet fittings start at the atoms of the cut bonds (forking when one link has several) and run to ${fw.crystalNet ? 'the line between neighbouring blocks, as they sit in the crystal' : 'the edges of the ideal net'}.`}</p>`);
  // size: node centre → node centre at this scale
  const node = blocks.find(([t]) => t.role === 'node')?.[1].spec, link = blocks.find(([t]) => t.role === 'linker')?.[1].spec;
  const E = node ? 2 * meanArm(node) + (link ? reach(link.arms[0]) + reach(link.arms[1]) : 0) : 0;
  html += section(3, 'Size and build', `
    ${fw.boundGuests ? `<div class="lbl">Bound guests (${esc(fw.guestNames)})</div>
      <div class="seg small"><button data-act="cifguests" data-v="drop" class="${(C.guests || 'drop') === 'drop' ? 'on' : ''}" title="The empty framework">Leave out</button><button data-act="cifguests" data-v="keep" class="${C.guests === 'keep' ? 'on' : ''}" title="Each guest molecule is printed as part of the block it is bound to">Keep on the model</button></div>
      <p class="hint">${C.guests === 'keep' ? `Each ${esc(fw.guestNames)} is printed on the block it is bound to (an open metal site), placed as in the crystal. Where the crystal has a site only partly filled, the model fills every one.` : `The crystal has ${esc(fw.guestNames)} bound to the framework (on open metal sites); the model leaves it out. Keep it to print each one on its block.`}</p>` : ''}
    ${fw.twoWays && !fw.rod ? `<div class="lbl">Magnets meet at</div>
      <div class="seg small"><button data-act="cifjoint" data-v="bond" class="${(C.joint || 'bond') === 'bond' ? 'on' : ''}" title="Each link is cut at one single bond (a carboxylate's C–C, the B–C bond beside a boronate ester), so every bond length and angle in the model is the crystal's">Middle of a single bond</button><button data-act="cifjoint" data-v="synthesis" class="${C.joint === 'synthesis' ? 'on' : ''}" title="Each link is cut at the bonds made when the framework forms (carboxylate O–metal, the B–O bonds of a boronate ester); where a link has two such bonds they share one magnet">Bond made in synthesis</button></div>
      <p class="hint">${C.joint === 'synthesis' ? 'Cut at the bonds made when the framework forms: the linker keeps its whole carboxylate (or the boronate ester stays split between its catechol and boron). Two bonds in one link share a magnet, so they bend a little where they meet.' : 'Cut at one single bond beside each linkage, so the model is exact: every bond length and angle is the crystal’s.'}</p>` : ''}
    ${modelStyleSeg()}
    <p class="hint">${MSTYLE_HINT[modelStyle(state.P)]}</p>
    <div class="scale-row">Model scale <input type="number" data-act="cifscale" value="${C.scale}" min="1" step="0.5"> mm per Å</div>
    ${fw.crystalNet ? `<p class="hint">Molecules at ${C.scale} mm per Å; the framework itself (block positions and arms) is the crystal scaled by ${fmt(cifArmScale(), 1)} mm per Å${cifArmScale() > C.scale ? ', a little more so every magnet fitting clears its atoms' : ''}.</p>`
      : E ? `<p class="hint">Node centre to node centre: ${fmt(E, 0)} mm. Molecular models print best at 9–12 mm per Å; lower it for smaller pieces.</p>` : ''}
    ${stackBox(fw.dim)}
    <button class="primary" data-act="cifbuild">Build model & parts</button>`);
  return html;
}
function buildCif() {
  const C = state.cif;
  if (!C) return;
  const results = C.fw.types.map((t, i) => [cifKey(t), cifBlock(i)]);
  const errors = results.filter(([, r]) => r.error).map(([k, r]) => `${k === 'edge' ? 'Linker' : 'Node'}: ${r.error}`);
  if (errors.length) { setWarnings(errors); return; }
  assemble(C.fw.net, C.fw.mode, results.map(([k, r]) => [k, r.spec]), C.fw.crystalNet ? cifArmScale() : null);
}

async function openDraw(key) {
  drawFor = key;
  $('#drawDlg').showModal();
  try {
    const j = await loadJSME();
    const cur = slot(key).mol?.smiles;
    if (cur) j.readGenericMolecularInput(cur); else j.reset();
  } catch (e) { $('#jsmeHost').textContent = e.message; }
}
$('#drawCancel').addEventListener('click', () => $('#drawDlg').close());
$('#drawUse').addEventListener('click', () => {
  const smi = jsme?.smiles();
  $('#drawDlg').close();
  if (smi && drawFor) loadSlotMolecule(drawFor, smi, 'Drawn molecule');
});

// =====================================================================
//  Build the model: turn every slot into a part, set up the assembly
// =====================================================================
function buildModel() {
  const keys = slotKeys();
  const results = keys.map(k => [k, slotSpec(k)]);
  const errors = results.filter(([, r]) => r.error).map(([k, r]) => `${slotTitle(k)}: ${r.error}`);
  if (errors.length) { setWarnings(errors); return; }
  assemble(W.net, W.mode, results.map(([k, r]) => [k, r.spec]));
  state.built = true;
  save(); renderWizard();
}
/**
 * Edge classes of a net (each distinct pair of vertex types and edge length; nets from RCSR often have
 * edges of several lengths) and the scale E (mm per net unit) that makes every magnet face flush:
 * E·L = arm(a) + arm(b) + linker, with no linker (or, without linkers, no arm) shorter than designed.
 * Each class gets `len`: the linker it needs, or without linkers the length its two arms add between them.
 */
function netFit(an, armOf, linkLen) {
  const classes = [];
  for (const e of an.edges) {
    const ta = an.net.verts[e.i].t, tb = an.net.verts[e.j].t, L = edgeLenOf(an, e.i, e.j, e.off);
    if (!fitClass({ classes }, ta, tb, L)) classes.push({ ta, tb, L });
  }
  const arm = {};
  for (const t of Object.keys(an.types)) arm[t] = armOf(t);
  const E = Math.max(...classes.map(c => (arm[c.ta] + arm[c.tb] + linkLen) / c.L));
  for (const c of classes) c.len = E * c.L - arm[c.ta] - arm[c.tb];
  return { E, arm, classes };
}
const edgeLenOf = (an, i, j, off) => v3.len(v3.sub(v3.add(an.cart[j], [0, 1, 2].map(k => off[0] * an.cell[0][k] + off[1] * an.cell[1][k] + off[2] * an.cell[2][k])), an.cart[i]));
/** The class of an edge between vertex types ta, tb of length L (net units). */
const fitClass = (fit, ta, tb, L) => fit.classes.find(c => ((c.ta === ta && c.tb === tb) || (c.ta === tb && c.tb === ta)) && Math.abs(c.L - L) < 5e-4);
/** Without linkers: lengthen each arm of a node by half of what its edge needs beyond the designed arms. */
function stretchNodeArms(an, fit, label, spec) {
  const i0 = an.net.verts.findIndex(v => v.t === label);
  if (i0 < 0) return;
  const nb = an.nbrs[i0], dirs = an.types[label].dirs;
  const extra = nb.map(n => (fitClass(fit, label, an.net.verts[n.j].t, v3.len(n.vec))?.len || 0) / 2);
  if (extra.every(x => x < 0.05)) return;
  // which arm of the block is which edge: its arms follow the net's canonical directions (dirs, in nbrs order)
  const A = spec.arms.map(a => v3.norm(armTip(a)));
  const same = A.length === dirs.length && A.every((d, k) => v3.dot(d, dirs[k]) > 0.999);
  const al = same ? { perm: A.map((_, k) => k), err: 0 } : alignDirs(A, dirs, { up: [0, 0, 1] });
  if (!al || al.err > 0.2) return;
  spec.arms.forEach((a, k) => { a.length += extra[al.perm[k]]; });
  spec.name += ' · arms fitted to the net';
}
/** Turn block specs (keyed 'v:<label>' / 'edge') into parts and set up the assembled model. */
function assemble(netKey, mode, specs, crystalScale = null) {
  // which slot the selected part was (its id changes when the parts are rebuilt)
  const oldAsm = state.asm, selSlot = oldAsm && state.selected != null
    ? (oldAsm.linker === state.selected ? 'edge' : Object.entries(oldAsm.nodes || {}).find(([, id]) => id === state.selected)?.[0]) : null;
  state.parts = state.parts.filter(p => p.source !== 'wizard');
  const an = net(netKey);
  const patch = buildPatch(an, 2);
  const nodes = {};
  let linker = null;
  // flush magnet faces on every edge: one linker length per edge class (or, without linkers, node arms
  // lengthened edge by edge). A crystal net is placed as in the crystal and needs none of this.
  const specOf = Object.fromEntries(specs);
  const fit = an.crystal || crystalScale ? null
    : netFit(an, l => (specOf['v:' + l] ? meanArm(specOf['v:' + l]) : 0), specOf.edge ? reach(specOf.edge.arms[0]) + reach(specOf.edge.arms[1]) : 0);
  for (const [k, s] of specs) {
    const spec = structuredClone(s);
    if (k === 'edge') { spec.polarity = 'S'; linker = addPart(spec).id; continue; }
    const label = k.slice(2);
    if (fit && mode !== 'linker') stretchNodeArms(an, fit, label, spec);
    if (mode === 'linker') spec.polarity = 'N';
    else {
      const cols = new Set(patch.verts.filter(v => v.type === label).map(v => v.color));
      spec.polarity = cols.size > 1 ? 'N+S' : cols.has(0) ? 'N' : 'S';
    }
    nodes[label] = addPart(spec).id;
  }
  // linker lengths: the designed linker on the edges that need the least, a longer print on the others
  const partSlot = {};
  if (fit && linker) {
    const base = state.parts.find(p => p.id === linker).spec, L0 = reach(base.arms[0]) + reach(base.arms[1]);
    const lens = [...new Set(fit.classes.map(c => c.len.toFixed(1)))];
    if (lens.length > 1) base.name += ` · ${fmt(L0, 1)} mm`;
    for (const c of fit.classes) {
      if (Math.abs(c.len - L0) < 0.05) { c.id = linker; continue; }
      const same = fit.classes.find(o => o.id && o.id !== linker && Math.abs(o.len - c.len) < 0.05);
      if (same) { c.id = same.id; continue; }
      const spec = structuredClone(base), extra = (c.len - L0) / 2;
      for (const a of spec.arms) a.length += extra;
      spec.name = spec.name.replace(/ · [\d.]+ mm$/, '') + ` · ${fmt(c.len, 1)} mm`;
      c.id = addPart(spec).id; partSlot[c.id] = 'edge';
    }
  }
  // layer stacking (2D): posts with magnets, one print variant per way a block sits in the net
  for (const [l, id] of Object.entries(nodes)) partSlot[id] = 'v:' + l;
  if (linker) partSlot[linker] = 'edge';
  let stack = null;
  if (an.dim === 2 && state.stack.on) {
    stack = planStacking(an, nodes, linker, fit);
    for (const id of stack.extraParts) partSlot[id] = stack.slotOf[id];
  }
  const prev = state.asm;
  if (selSlot) state.selected = selSlot === 'edge' ? linker : nodes[selSlot] ?? null;
  if (!state.parts.some(p => p.id === state.selected)) state.selected = null;
  state.asm = { net: netKey, nodes, linker, partSlot, ...(fit ? { fit } : {}), ...(stack ? { stack: stack.plan } : {}), reps: 1 /* 1 cell to start, which builds fastest; Size shows more */, ...(crystalScale ? { k: crystalScale } : {}), ...(netKey === 'cif' ? { cifFile: state.cif?.file } : {}) };
  // every CIF builds on the net 'cif', so a rebuild is the same model only if it is the same CIF
  const same = prev && prev.net === netKey && (netKey !== 'cif' || prev.cifFile === state.asm.cifFile);
  if (prev?.fuse) state.asm.fuse = prev.fuse; // the Simplify prints choice stays
  if (same && prev.unit) { state.asm.unit = prev.unit; if (prev.reps === 0) state.asm.reps = 0; } // same net rebuilt: keep the demo unit
  if (same && !!prev.linker === !!linker && prev.edits) { state.asm.edits = prev.edits; state.asm.reps = prev.reps; } // same model rebuilt: keep the user's edits
  else undoStack = [];
  syncRepsSelect();
  state.preview = null;
  state.view = 'assembly';
  save(); renderParts(); refreshView();
}
function addPart(spec) {
  const part = { id: nextId++, spec, source: 'wizard' };
  state.parts.push(part);
  return part;
}

// =====================================================================
//  Viewer, parts list, assembly, export
// =====================================================================
function setWarnings(list) { $('#warnings').innerHTML = list.map(w => `<div>${esc(w)}</div>`).join(''); }

function showBlock(spec, key) {
  if (!spec) { viewer.clear(); $('#viewInfo').textContent = ''; setWarnings([]); return; }
  try {
    const m = meshFor(spec, key);
    const bodies = spec.model && state.style.byElement ? colorBodiesFor(spec, key) : null;
    // the inside of every magnet pocket in a colour of its own, so it is easy to see where the magnets go
    const list = bodies ? bodies.map(b => ({ positions: b.rest, color: hexNum(b.color) })) : [{ positions: m.rest, color: hexNum(colorOf(colorKeyFor(spec, key))) }];
    list.push({ positions: bodies ? joinPositions(bodies.map(b => b.pocket)) : m.pocket, color: POCKET_COLOR });
    viewer.showMeshes(list, { finish: state.style.finish, keepView });
    const b = m.bbox; const sz = [0, 1, 2].map(i => b.max[i] - b.min[i]);
    $('#viewInfo').textContent = `${spec.name} — ${fmt(sz[0], 0)} × ${fmt(sz[1], 0)} × ${fmt(sz[2], 0)} mm · ${spec.arms.length + (spec.stack?.posts.length || 0)} magnets · ≈${fmt(m.volume / 1000 * 1.24, 0)} g PLA`;
    setWarnings([...(spec.notes || []), ...checkSpec(spec, state.P)]);
  } catch (e) { console.error(e); setWarnings([`Could not build this block: ${e.message}`]); }
}

function refreshView() { drawView(); renderStylePanel(); renderPrintList(); renderFuseBox(); }
function drawView() {
  $$('#viewMode button').forEach(b => b.classList.toggle('on', b.dataset.v === state.view));
  $('#repsWrap').style.display = state.view === 'assembly' ? '' : 'none';
  $('#asmLook').style.display = state.view === 'assembly' ? '' : 'none';
  $$('#asmLook button').forEach(b => b.classList.toggle('on', b.dataset.l === state.asmLook));
  $('#editBtn').style.display = state.view === 'assembly' && state.asm ? '' : 'none';
  if (state.view !== 'assembly') { state.editing = false; viewer.onPick = null; $('#editBar').hidden = true; }
  if (state.view === 'assembly') return showAssembly();
  if (state.preview) return showBlock(state.preview, null);
  let p = state.parts.find(p => p.id === state.selected);
  if (!p && state.parts.length) { p = state.parts[0]; state.selected = p.id; renderParts(); } // the selected part was rebuilt or removed
  showBlock(p?.spec, p ? 'part' + p.id : null);
}

function describeArms(spec) {
  const L = spec.arms.map(reach);
  if (spec.kind === 'linker') return `${fmt(L[0] + L[1])} mm long`;
  return Math.max(...L) - Math.min(...L) < 0.5 ? `arms ${fmt(L[0])} mm` : `arms ${fmt(Math.min(...L))}–${fmt(Math.max(...L))} mm`;
}
const polTag = pol => pol === 'N+S' ? '<span class="tag NS" title="Print some with N-out and some with S-out magnets — see the bill of materials">N &amp; S out</span>' : `<span class="tag ${pol}" title="Magnet pole facing outwards">${pol} out</span>`;

function renderParts() {
  const ul = $('#partsList');
  if (!state.parts.length) { ul.innerHTML = '<p class="hint">Parts appear here after step 4 → “Build model & parts”.</p>'; return; }
  ul.innerHTML = state.parts.map(p => {
    const s = p.spec;
    const g = (s.kind === 'linker' ? 'linker' : `${s.arms.length}-c ${describeGeometry(s.arms.map(a => a.dir)).name}`) + (s.model ? ' · molecular model' : '');
    return `<li data-id="${p.id}" class="${p.id === state.selected && state.view === 'block' && !state.preview ? 'sel' : ''}">
      <span class="pname" title="${esc(s.name)}">${esc(s.name)}</span>
      <span class="pmeta">${g} · ${describeArms(s)} · ${polTag(s.polarity)}<span class="pcount" data-count-for="${p.id}"></span></span>
      <span class="pact">${s.model ? '<button data-act="3mf" title="Multicolor print: one part per color (3MF for PrusaSlicer, Bambu Studio, OrcaSlicer)">3MF</button>' : ''}<button data-act="stl" title="Download STL">STL</button><button data-act="del" title="Remove">✕</button></span>
    </li>`;
  }).join('');
  fillPartCounts(printList());
}
$('#partsList').addEventListener('click', e => {
  if (e.target.closest('.pcount')) return;
  const li = e.target.closest('li'); if (!li) return;
  const id = +li.dataset.id, part = state.parts.find(p => p.id === id), act = e.target.dataset.act;
  if (act === 'del') {
    state.parts = state.parts.filter(p => p.id !== id);
    if (state.selected === id) state.selected = null;
    save(); renderParts(); refreshView(); return;
  }
  if (act === 'stl') return downloadSTL(part);
  if (act === '3mf') return download3MF(part);
  state.selected = id; state.preview = null; state.view = 'block';
  renderParts(); refreshView();
});

const safeName = s => s.replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(0, 60);
const fileName = p => `${safeName(p.spec.name)}_${p.spec.polarity.replace('+', '')}out.stl`;
const stlBuffer = part => meshToSTL(meshFor(part.spec, 'part' + part.id).positions, part.spec.name);
function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
// picture of the 3D view: transparent background, cropped to the model
$('#imgFmt').value = store.get('imgFmt', 'png');
$('#imgScale').value = store.get('imgScale', '2');
$('#imgFmt').addEventListener('change', e => store.set('imgFmt', e.target.value));
$('#imgScale').addEventListener('change', e => store.set('imgScale', e.target.value));
$('#saveImg').addEventListener('click', async () => {
  const fmt = $('#imgFmt').value, scale = +$('#imgScale').value;
  const sel = state.parts.find(p => p.id === state.selected);
  const base = state.view === 'assembly' && state.asm
    ? `${state.asm.net === 'cif' && state.cif ? state.cif.name : state.asm.net.replace('_t', '')}_assembly`
    : sel && !state.preview ? sel.spec.name : 'reticublox_block';
  status('Saving image…');
  try {
    const img = trimImage(viewer.capture(scale));
    downloadBlob(await encodeImage(img, fmt), `${safeName(base)}.${fmt}`);
    status(`Saved ${img.width} × ${img.height} ${fmt.toUpperCase()}`);
  } catch (e) { status('Image failed: ' + e.message); }
});
// ---------------- multicolour printing (blocks made of atoms) ----------------
const elColorOf = key => state.style.elementColors[key] || (key === 'fittings' ? FITTING_COLOR : elementColor(key));
const bodyName = b => b.keys.map(k => (k === 'fittings' ? 'magnet fittings' : k)).join(', ');
const colorBodyCache = new Map();
/** A molecular-model block split into one body per print colour: [{ color, keys, positions, mesh }]. */
const joinPositions = arrs => { const out = new Float32Array(arrs.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out; };
function colorBodiesFor(spec, key, inPlace = false) {
  if (!spec.model) return null;
  const els = [...new Set(spec.model.atoms.map(a => a.el)), 'fittings'];
  const ck = `${key}|${inPlace}|${JSON.stringify(state.P)}|${els.map(elColorOf).join()}`;
  if (key && colorBodyCache.has(ck)) return colorBodyCache.get(ck);
  const out = buildColorBodies(spec, state.P, elColorOf, { inPlace }).map(b => {
    const sm = solidToMesh(b.solid);
    const r = { color: b.color, keys: b.keys, positions: sm.positions, rest: sm.rest, pocket: sm.pocket, mesh: b.solid.getMesh() };
    b.solid.delete();
    return r;
  });
  if (key) colorBodyCache.set(ck, out);
  return out;
}
async function multicolor3MF(part) {
  const bodies = colorBodiesFor(part.spec, 'part' + part.id);
  return write3MF(part.spec.name, bodies.map(b => ({ name: bodyName(b), color: b.color, mesh: b.mesh })));
}
async function download3MF(part) {
  status('Splitting by element…');
  await new Promise(r => setTimeout(r, 30));
  try { downloadBlob(await multicolor3MF(part), fileName(part).replace(/\.stl$/, '_multicolor.3mf')); status('Ready'); }
  catch (e) { console.error(e); status('3MF failed: ' + e.message); }
}
const downloadSTL = part => downloadBlob(new Blob([stlBuffer(part)], { type: 'model/stl' }), fileName(part));
$('#dlAll').addEventListener('click', async () => {
  if (!state.parts.length) return;
  status('Building STL files…');
  const zip = new JSZip();
  const F = fusePlanNow, inFused = new Set(F ? F.types.filter(T => !T.single).flatMap(T => T.members.map(m => m.key)) : []);
  const singles = new Set(F ? F.types.filter(T => T.single).map(T => T.part.id) : []);
  if (F) for (const T of F.types.filter(T => !T.single)) {
    zip.file(`fused/${fusedFile(T)}`, fusedSTL(T));
    if (T.model) zip.file(`fused/${fusedFile(T).replace(/\.stl$/, '_multicolor.3mf')}`, await fused3MF(T));
  }
  for (const p of state.parts) {
    if (F && inFused.has(p.id) && !singles.has(p.id)) continue; // only printed as part of a fused print
    zip.file(fileName(p), stlBuffer(p));
    if (p.spec.model) { // multicolour print: a 3MF, and one STL per colour (they line up) for other slicers
      const base = fileName(p).replace(/\.stl$/, '');
      zip.file(`${base}_multicolor.3mf`, await multicolor3MF(p));
      for (const b of colorBodiesFor(p.spec, 'part' + p.id)) zip.file(`${base}_colors/${safeName(bodyName(b))}.stl`, meshToSTL(b.positions, `${p.spec.name} ${bodyName(b)}`));
    }
  }
  zip.file('ASSEMBLY_GUIDE.xlsx', await assemblyWorkbook());
  // the session: Session ▾ → Open a session file… brings back this exact model, for reference while building
  save(); // the session is read from what is saved
  const name = modelName();
  zip.file(`${safeName(name).replace(/^_+|_+$/g, '')}.reticublox-session.json`, JSON.stringify(makeSession(name)));
  downloadBlob(await zip.generateAsync({ type: 'blob' }), 'reticublox_parts.zip');
  status('Ready');
});
$('#clearParts').addEventListener('click', () => {
  if (!state.parts.length || !confirm('Remove all parts?')) return;
  state.parts = []; state.selected = null; state.asm = null; state.built = false;
  lastBomHint = '';
  save(); renderParts(); renderWizard(); refreshView();
});

// =====================================================================
//  Print list: how many of each part, and magnets, to build the model on screen
// =====================================================================
let lastBomHint = '';
/** Counts for the assembled model as it is now (cells, edits, stacked layers and print variants). */
/** The linker print for edge n of a patch: its edge class's length (see netFit), else the one linker. */
function edgeLinker(a, an, patch, n) {
  if (!a.fit) return a.linker;
  const [pa, pb, ia, ib] = patch.edges[n];
  return fitClass(a.fit, patch.verts[ia].type, patch.verts[ib].type, v3.len(v3.sub(pb, pa)))?.id ?? a.linker;
}
function printList(separate = false) {
  const a = state.asm;
  if (!a) return null;
  if (!separate && fusePlanNow) return fusePlanNow.list;
  const an = net(a.net);
  const patch = buildPatch(an, a.reps || 1, a.edits, a.reps === 0 ? a.unit : null);
  const st = an.dim === 2 && a.stack ? a.stack : null;
  const layers = st ? st.layers : 1, nP = st ? st.parities.length : 1;
  const part = id => state.parts.find(p => p.id === id);
  const rows = new Map();
  const add = (id, pol, mirror = false) => {
    const p = part(id); if (!p) return;
    const k = `${id}|${pol}|${mirror}`;
    if (!rows.has(k)) rows.set(k, { part: p, pol, mirror, count: 0, magnets: p.spec.arms.length + (p.spec.stack?.posts.length || 0) });
    rows.get(k).count++;
  };
  for (let k = 0; k < layers; k++) {
    const par = k % nP;
    // a crystal's sites can hold mirror images of the printed piece (MOF-74's Mg²⁺): counted apart
    for (const v of patch.verts) add((st && st.nodeVar[`${v.i}|${par}`]) || a.nodes?.[v.type], !a.linker && v.color === 1 ? 'S' : 'N', !!an.nodePose?.[v.i]?.mirror);
    if (a.linker) patch.edges.forEach(([pa, pb], n) => { const id = edgeLinker(a, an, patch, n); add((st && st.linkVar[`${id}@${dirKey(v3.norm(v3.sub(pb, pa)))}|${par}`]) || id, 'S'); });
  }
  const list = [...rows.values()].sort((x, y) => (x.part.spec.kind === 'linker') - (y.part.spec.kind === 'linker') || x.part.spec.name.localeCompare(y.part.spec.name) || x.pol.localeCompare(y.pol) || x.mirror - y.mirror);
  const reps = a.reps || 1;
  return {
    rows: list,
    prints: list.reduce((n, r) => n + r.count, 0),
    magnets: list.reduce((n, r) => n + r.count * r.magnets, 0),
    scope: `${a.reps === 0 && a.unit ? (a.unit.label || 'demo unit') : an.dim === 3 ? `${reps}×${reps}×${reps} cells` : `${reps}×${reps} cells`}${st ? `, ${layers} layer${layers === 1 ? '' : 's'}` : ''}${editCount() ? ', with your edits' : ''}`,
  };
}
/** A print-list row's name: the part, and whether this many are its mirror image. */
const rowName = r => r.part.spec.name + (r.mirror ? ' — mirror image (mirror the part in the slicer)' : '');
function renderPrintList() {
  const el = $('#bom'), L = printList();
  if (!L || !L.rows.length) { el.innerHTML = ''; fillPartCounts(null); return; }
  el.innerHTML = `<div class="bomhead"><b>To build the model on screen</b><span><button class="ghost small" id="copyList" title="Copy this list, to paste into a spreadsheet">Copy</button> <button class="ghost small" id="dlGuide" title="Download the assembly guide as a spreadsheet (.xlsx): print list with tick boxes, magnets and polarity, parts, printing tips">⤓ Spreadsheet</button></span></div>
    <span class="hint">${L.scope}</span>
    <table><tr><th>Print</th><th>Pole</th><th class="num">Magnets each</th><th class="num">Number</th></tr>
    ${L.rows.map(r => `<tr><td>${esc(rowName(r))}</td><td>${r.poles ? poleTags(r.poles) : polTag(r.pol)}</td><td class="num">${r.magnets}</td><td class="num">× ${r.count}</td></tr>`).join('')}
    <tr class="tot"><td>Prints in all</td><td></td><td></td><td class="num">${L.prints}</td></tr>
    <tr class="tot"><td>Magnets in all</td><td></td><td></td><td class="num">${L.magnets}</td></tr></table>
    ${lastBomHint ? `<div class="hint">${lastBomHint}</div>` : ''}`;
  fillPartCounts(L);
  // the totals stay in sight above the model, whatever the window layout
  if (state.view === 'assembly') $('#viewInfo').textContent += ` · ${L.prints} prints, ${L.magnets} magnets`;
}
/** "× n" on each part in the parts list. */
function fillPartCounts(L) {
  const n = {};
  for (const r of L?.rows || []) n[r.part.id] = (n[r.part.id] || 0) + r.count;
  $$('#partsList .pcount').forEach(s => { const c = n[s.dataset.countFor]; s.textContent = c ? ` · print × ${c}` : ''; });
}
function printListText() {
  const L = printList(); if (!L) return '';
  // tab-separated: pastes into a spreadsheet as columns, and reads as a table in a text editor
  return [`Reticublox print list (${L.scope})`, '', ['Print', 'Pole', 'Magnets each', 'Number'].join('\t'),
    ...L.rows.map(r => [rowName(r), r.poles ? `${r.poles.N} N-out + ${r.poles.S} S-out` : `${r.pol}-out`, r.magnets, r.count].join('\t')),
    '', `Prints in all\t\t\t${L.prints}`, `Magnets in all\t\t\t${L.magnets}`].join('\n');
}
$('#bom').addEventListener('click', async e => {
  if (e.target.id === 'dlGuide') {
    downloadBlob(await assemblyWorkbook(), `${safeName(modelName()).replace(/^_+|_+$/g, '')}_assembly_guide.xlsx`);
    return;
  }
  if (e.target.id !== 'copyList') return;
  try { await navigator.clipboard.writeText(printListText()); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1500); }
  catch { e.target.textContent = 'Copy failed'; }
});

/** What the assembly preview needs to draw a molecular model: atoms, bonds, and each arm's atom + tip. */
const modelLook = spec => spec.model ? {
  atoms: (r => spec.model.atoms.map((a, i) => ({ p: a.p, r: r[i] })))(atomRadii(spec.model, state.P)),
  bonds: spec.model.bonds, fill: modelStyle(state.P) === 'spacefill',
  arms: spec.arms.map((a, k) => ({ dir: a.netDir || a.dir, bdir: a.dir, bond: !!a.bond, from: [].concat(spec.model.fittings[k]).map(i => spec.model.atoms[i].p), tip: armTip(a) })),
} : null;
/** Centre → magnet face distance of an arm (arms of crystal pieces start at their atom, not the centre). */
const reach = a => v3.len(armTip(a));
const meanArm = spec => spec.arms.reduce((s, a) => s + reach(a), 0) / spec.arms.length;
function showAssembly() {
  const a = state.asm;
  if (!a) { viewer.clear(); setWarnings(['Finish step 4 and press “Build model & parts” to see the assembled framework.']); $('#viewInfo').textContent = ''; return; }
  const an = net(a.net);
  const part = id => state.parts.find(p => p.id === id);
  const nodeLook = {};
  let i = 0;
  for (const t of Object.values(an.types)) {
    const p = part(a.nodes?.[t.label]);
    if (!p) continue;
    const lens = p.spec.arms.map(reach);
    nodeLook[t.label] = { arm: meanArm(p.spec), lens: Math.max(...lens) - Math.min(...lens) > 0.5 ? lens : null, hub: p.spec.hubRadius, sphere: p.spec.shape === 'sphere' ? sphereRadius(p.spec, state.P) : 0, bulges: p.spec.arms[0].bulges.map(b => b.t), color: hexNum(colorOf('v:' + t.label)), colorB: hexNum(colorOf('v:' + t.label + ':S')), partId: p.id, model: modelLook(p.spec) };
    i++;
  }
  const lp = part(a.linker);
  // exact view: the real printed parts (flares, facets, pockets), posed onto the net
  const fusing = fuseMode() !== 'none';
  // antiparallel stacking: how each block turns over in the layers that are upside down
  const anti = an.dim === 2 && a.stack?.register === 'anti';
  const exactLook = p => ({ ...(anti ? { flipR: flipMatrix(p.spec) } : {}), ...(state.asmLook === 'exact' || fusing || forceExact ? {
    mesh: meshFor(p.spec, 'part' + p.id, true).rest, pocket: meshFor(p.spec, 'part' + p.id, true).pocket, dirs: p.spec.arms.map(x => x.netDir || x.dir),
    bodies: p.spec.model && state.style.byElement ? colorBodiesFor(p.spec, 'part' + p.id, true)?.map(b => ({ positions: b.rest, color: hexNum(b.color) })) : null,
  } : {}) });
  for (const t of Object.values(an.types)) { const p = part(a.nodes?.[t.label]); if (p && nodeLook[t.label]) Object.assign(nodeLook[t.label], exactLook(p)); }
  // stacked layers: each site's print variant, turned in the plane by the site's turn
  const st = an.dim === 2 && a.stack ? a.stack : null;
  const variantLook = {};
  const nodeVariant = (label, id) => {
    const p = part(id); if (!p) return nodeLook[label];
    return (variantLook[id] ??= { ...nodeLook[label], partId: id, stacked: !!p.spec.stack, model: modelLook(p.spec), ...exactLook(p) });
  };
  const patch = buildPatch(an, a.reps || 1, a.edits, a.reps === 0 ? a.unit : null);
  if (!Object.keys(nodeLook).length) { viewer.clear(); setWarnings(['Nothing to show — rebuild the model.']); return; }
  const linkLen = lp ? reach(lp.spec.arms[0]) + reach(lp.spec.arms[1]) : 0;
  // a crystal net is in Å, scaled as a whole; a library net has unit edges, scaled by the arm lengths
  const t0 = an.net.verts[0].t, t1 = an.net.verts[an.nbrs[0][0].j].t;
  // (a model built with edge classes keeps every magnet face flush: see netFit)
  const E = an.crystal ? (a.k || 10) : a.fit ? a.fit.E : (nodeLook[t0]?.arm ?? 0) + (nodeLook[t1]?.arm ?? 0) + linkLen;
  // without linkers: each node arm as long as its own edge needs
  if (a.fit && !lp) for (const v of patch.verts) v.armLens = an.nbrs[v.i].map(n => (a.fit.arm[v.type] ?? 0) + (fitClass(a.fit, v.type, an.net.verts[n.j].t, v3.len(n.vec))?.len || 0) / 2);
  viewer.onPick = state.editing ? editPick : null;
  const linkLookOf = p => ({ len: reach(p.spec.arms[0]) + reach(p.spec.arms[1]), rod: p.spec.shape === 'straight' && !p.spec.flanged ? straightRadius(state.P) : 0, hub: p.spec.hubRadius, bulges: p.spec.arms[0].bulges.map(b => b.t), color: hexNum(colorOf('edge')), partId: p.id, stacked: !!p.spec.stack, model: modelLook(p.spec), ...exactLook(p) });
  const linkerLook = lp ? linkLookOf(lp) : null;
  const linkVariant = id => { const p = part(id); return p ? (variantLook[id] ??= linkLookOf(p)) : linkerLook; };
  const stackLook = st ? {
    layers: Array.from({ length: Math.max(1, st.layers) }, (_, k) => ({ k, parity: k % st.parities.length, flip: !!st.parities[k % st.parities.length].flip, off: [st.shift[0] * (st.register === 'zigzag' ? k % 2 : k), st.shift[1] * (st.register === 'zigzag' ? k % 2 : k), k * st.spacing] })),
    h: st.spacing / 2, parities: st.parities,
    node: (v, L) => { const id = st.nodeVar[`${v.i}|${L.parity}`]; return id ? nodeVariant(v.type, id) : nodeLook[v.type]; },
    nodeRot: v => (st.nodeTurn[v.i] != null && st.nodeVar[`${v.i}|0`] ? rotZ(st.nodeTurn[v.i]) : null),
    linkRot: d => (st.linkTurn[dirKey(d)] != null ? rotZ(st.linkTurn[dirKey(d)]) : null),
  } : null;
  // a crystal net: every copy turned exactly as it sits in the crystal
  const siteRot = an.nodePose ? {
    node: v => an.nodePose[v.i]?.R || null,
    link: n => {
      const [, , ia, ib] = patch.edges[n], ka = patch.verts[ia].key.split(',').map(Number), kb = patch.verts[ib].key.split(',').map(Number);
      const k = an.nbrs[ka[3]].findIndex(x => x.j === kb[3] && [0, 1, 2].every(c => x.off[c] === kb[c] - ka[c]));
      return an.linkPose?.[ka[3]]?.[k]?.R || null;
    },
  } : null;
  const look = { stack: stackLook, siteRot,
    edge: E, nodeLook, dim: an.dim, direct: !lp, edit: state.editing,
    P: { ...state.P, flareR: effectiveFlareRadius(state.P) },
    linker: linkerLook,
    // each linker: the print its edge class needs, as its stacking variant in a stacked layer
    linkOf: lp ? (n, d, L) => { const id = edgeLinker(a, an, patch, n); return linkVariant((st && st.linkVar[`${id}@${dirKey(d)}|${L.parity}`]) || id); } : null,
    finish: state.style.finish, keepView,
  };
  viewer.showAssembly(patch, look);
  // where every block sits (exact parts only): for fused and single prints
  const placed = (viewer.blocks || []).map(g => g.userData.block).filter(b => b.kind === 'node' || b.kind === 'edge');
  lastPoses = placed.some(b => b.pose) ? placed : null;
  setWarnings([]);
  // Simplify prints: group the blocks just placed into fused prints; the builder shows them (each print
  // type a color of its own), Movies and editing show the blocks
  fusePlanNow = null;
  if (fusing) {
    try {
      fusePlanNow = makeFusePlan(patch, !lp);
      if (!state.editing && state.section !== 'movies') viewer.showAssembly(patch, { ...look, fused: fusePlanNow.copies });
      else if (state.asmLook !== 'exact') { for (const l of Object.values(nodeLook)) delete l.mesh; for (const l of Object.values(variantLook)) delete l.mesh; if (linkerLook) delete linkerLook.mesh; viewer.showAssembly(patch, look); }
    } catch (e) { console.error(e); fusePlanNow = null; setWarnings([`Could not fuse the prints: ${e.message}`]); }
  }
  // notes for the print list (the list itself is computed from the model: see printList)
  const spans = a.fit && !an.crystal ? a.fit.classes.map(c => c.L * E) : null;
  const edgeNote = spans && Math.max(...spans) - Math.min(...spans) > 0.5
    ? `Edges (centre–centre) ${fmt(Math.min(...spans), 0)}–${fmt(Math.max(...spans), 0)} mm: ${lp ? 'a linker length for each' : 'node arms fitted to each'}, so every pair of magnets meets flush.`
    : `Edge (centre–centre) ${fmt(E, 0)} mm.`;
  lastBomHint = `${an.crystal ? `Placed as in the crystal, scaled ${fmt(E, 1)} mm per Å.` : edgeNote} ${lp ? 'Node magnets N-out, linker magnets S-out: nodes only stick to linkers.' : 'Alternate N-out / S-out nodes (dark / light in the preview).'}${st ? ` Stacking posts: top magnet N-out, bottom S-out${st.register === 'anti' ? ' (“turned over” prints: fit their stacking magnets the other way round from the normal print, S-out where it has N-out, then put them upside down in the 2nd, 4th… layers)' : ''}; layers ${fmt(st.spacing, 1)} mm apart${(a.k || (state.builder === 'cif' && state.cif?.scale)) ? ` (${fmt(st.spacing / (a.k || state.cif.scale), 2)} Å)` : ''}.` : ''}`;
  $('#viewInfo').textContent = `${a.net === 'cif' ? `${state.cif?.fw?.libNet ? state.cif.fw.libNet.replace('_t', '') + ', ' : ''}as in the crystal` : a.net.replace('_t', '')} — ${patch.verts.length} nodes, ${patch.edges.length} ${lp ? 'linkers' : 'direct bonds'}${editCount() ? ' · edited' : ''}`;
  renderEditBar(patch);
  applyMovieLabels();
}
$('#asmLook').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.l === state.asmLook) return;
  state.asmLook = b.dataset.l; save(); refreshView();
});
$('#asmReps').addEventListener('change', e => {
  if (!state.asm) return;
  if (editCount()) { pushUndo(); state.asm.edits = null; } // the edits belong to the old patch
  state.asm.reps = +e.target.value; save(); refreshView();
});


// =====================================================================
//  Simplify prints: fuse blocks into bigger prints (fewer prints and magnets)
// =====================================================================
// Groups of blocks, each printed as one piece: where two blocks of a group meet, the joint is solid (no
// magnets); only the joints between prints keep their magnets. The blocks keep the exact places they have
// in the assembled model (the viewer's poses), so fused prints fit together exactly like the blocks.
//   stars: each node with linkers attached (each linker goes with one of its two nodes, the same way
//          round everywhere, so the units are alike); cell1 / cell2: one print per unit cell or per
//          2×2×2 cells (2×2 for layers), linkers between them attached the same way; whole: the whole model
//          (each stacked layer) as one print.
const FUSE_MODES = {
  none: { label: 'Separate blocks', help: 'Every node and linker is its own print, joined by magnets.' },
  stars: { label: 'Nodes with linkers attached', help: 'Each node is printed with linkers attached, so linkers need no magnets at that end.', linkers: true },
  cell1: { label: 'One print per unit cell', help: 'All the blocks of each unit cell are printed as one piece.' },
  cell2: { label: 'One print per 2 × 2 × 2 cells', label2: 'One print per 2 × 2 cells', help: 'Bigger pieces: 2 × 2 × 2 unit cells (2 × 2 for a layer) printed as one piece.' },
  whole: { label: 'Whole model as one print', help: 'The model on screen as a single piece: no magnets at all (each stacked layer is one print).' },
};
const FUSE_COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#86bcb6', '#d37295', '#a0cbe8'];
const fuseMode = () => (state.asm && FUSE_MODES[state.asm.fuse] ? state.asm.fuse : 'none');
let fusePlanNow = null, lastPoses = null, forceExact = false;
const fuseMeshCache = new Map();
const det3 = R => R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
const mulRT = (R, v) => [0, 1, 2].map(c => R[0][c] * v[0] + R[1][c] * v[1] + R[2][c] * v[2]); // Rᵀ v
const mulRTR = (A, B) => [0, 1, 2].map(i => [0, 1, 2].map(j => A[0][i] * B[0][j] + A[1][i] * B[1][j] + A[2][i] * B[2][j])); // Aᵀ B
const mulRR = (A, B) => [0, 1, 2].map(i => [0, 1, 2].map(j => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]));
const apR = (R, v) => [0, 1, 2].map(i => R[i][0] * v[0] + R[i][1] * v[1] + R[i][2] * v[2]);
const symCache = new Map();
/** The turns (proper rotations, row-major) that leave a print unchanged: its arms onto its arms and, for a
 *  molecular model, its atoms onto atoms of the same element. Always includes "no turn". */
function partSyms(id) {
  const p = state.parts.find(q => q.id === id), I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (!p) return [I];
  const ck = id + JSON.stringify(state.P);
  if (symCache.has(ck)) return symCache.get(ck);
  const spec = p.spec, out = [I];
  // feature points: arm tips, and the atoms of a molecular model
  const pts = [...spec.arms.map(a => ({ k: 'arm', p: armTip(a), d: v3.norm(a.dir) })), ...(spec.model ? spec.model.atoms.map(a => ({ k: a.el, p: a.p })) : [])];
  const on = (Q, x) => pts.some(y => y.k === x.k && v3.len(v3.sub(apR(Q, x.p), y.p)) < 0.3 && (!x.d || v3.dot(apR(Q, x.d), y.d) > 0.999));
  const ok = Q => !(spec.stack?.posts?.length) && pts.every(x => on(Q, x));
  const frame = (u, w) => { const x = v3.norm(u), z = v3.norm(v3.cross(u, w)), y = v3.cross(z, x); return [x, y, z]; }; // rows
  const p0 = pts[0], L0 = v3.len(p0.p);
  const p1 = pts.find(x => v3.len(v3.cross(x.p, p0.p)) > 0.1 * L0 * Math.max(1e-6, v3.len(x.p)));
  if (!p1) { out.linear = { d: v3.norm(p0.d), flip: !(spec.stack?.posts?.length) && pts.every(x => pts.some(y => y.k === x.k && v3.len(v3.add(x.p, y.p)) < 0.3)) }; symCache.set(ck, out); return out; } // a straight rod: any turn about its axis
  const Fa = frame(p0.p, p1.p), dp = v3.dot(p0.p, p1.p), L1 = v3.len(p1.p);
  for (const q0 of pts) {
    if (q0.k !== p0.k || Math.abs(v3.len(q0.p) - L0) > 0.3) continue;
    for (const q1 of pts) {
      if (q1 === q0 || q1.k !== p1.k || Math.abs(v3.len(q1.p) - L1) > 0.3 || Math.abs(v3.dot(q0.p, q1.p) - dp) > 0.5) continue;
      const Fb = frame(q0.p, q1.p);
      const Q = [0, 1, 2].map(i => [0, 1, 2].map(j => Fb[0][i] * Fa[0][j] + Fb[1][i] * Fa[1][j] + Fb[2][i] * Fa[2][j])); // Fbᵀ Fa
      if (out.some(R => R.flat().every((x, k) => Math.abs(x - Q.flat()[k]) < 1e-3))) continue;
      if (ok(Q)) out.push(Q);
      if (out.length >= 48) break;
    }
  }
  symCache.set(ck, out);
  return out;
}
const lexPos = d => { for (const x of d) { if (x > 1e-6) return true; if (x < -1e-6) return false; } return true; };

/** The fused prints of the model just drawn: { copies (for the viewer), types, list (print list) }. */
function makeFusePlan(patch, direct) {
  const mode = fuseMode(), a = state.asm, an = net(a.net);
  const part = id => state.parts.find(p => p.id === id);
  const blocks = (viewer.blocks || []).map(g => g.userData.block).filter(b => b.kind === 'node' || b.kind === 'edge');
  // which group each node is in
  const cellOf = vi => patch.verts[vi].key.split(',').slice(0, 3).map(Number);
  const nodes = blocks.filter(b => b.kind === 'node');
  const lo = [0, 1, 2].map(c => Math.min(...nodes.map(b => cellOf(b.vi)[c])));
  const nodeKey = b => {
    if (mode === 'stars') return b.id;
    if (mode === 'whole') return 'L' + b.layer;
    const s = mode === 'cell2' ? 2 : 1, c = cellOf(b.vi);
    return `L${b.layer}|${c.map((x, i) => Math.floor((x - lo[i]) / s)).join(',')}`;
  };
  const groupOfNode = new Map(nodes.map(b => [`${b.layer}|${b.vi}`, nodeKey(b)]));
  const groups = new Map();
  const put = (k, b) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); };
  let unposed = 0;
  for (const b of blocks) {
    const p = part(b.partId);
    if (!b.pose || !p) { unposed++; continue; }
    if (b.kind === 'node') { put(groupOfNode.get(`${b.layer}|${b.vi}`), b); continue; }
    const [ia, ib] = b.ends, ga = groupOfNode.get(`${b.layer}|${ia}`), gb = groupOfNode.get(`${b.layer}|${ib}`);
    put(ga === gb || gb == null ? ga : ga == null ? gb : lexPos(b.dir) ? ga : gb, b); // a linker between two prints goes with one of them, the same way round everywhere
  }
  // each block as a member: its print, pose and magnet pole (nodes N-out, or alternating in a linker-free
  // net; linkers S-out; stacking posts N up, S down)
  const pole = b => (b.kind === 'edge' ? 'S' : direct && b.color === 1 ? 'S' : 'N');
  const r2 = x => Math.round(x * 5) / 5, r3 = x => Math.round(x * 50) / 50;
  // a group is printed as the pieces that are actually joined (blocks of one cell need not touch)
  const pieces = [];
  for (const [gk, mem] of groups) {
    const ms = mem.map(b => ({ b, spec: part(b.partId).spec, key: b.partId, at: b.pose.at, R: b.pose.R, pole: pole(b) }));
    const up = ms.map((_, i) => i), find = i => (up[i] === i ? i : (up[i] = find(up[i])));
    for (const [i, , j] of fusedPairs(ms)) up[find(i)] = find(j);
    const comp = new Map();
    ms.forEach((m, i) => { const r = find(i); if (!comp.has(r)) comp.set(r, []); comp.get(r).push(m); });
    [...comp.values()].forEach((c, n) => pieces.push([comp.size > 1 ? `${gk}#${n}` : gk, c]));
  }
  const types = new Map(), copies = [];
  for (const [gk, ms] of pieces) {
    const mem = ms.map(m => m.b);
    // anchor: a node (of the lowest print id) nearest the middle; the print's shape is described in its frame,
    // so prints that are turned or moved copies of each other are recognised as the same print
    const ctr = ms.reduce((s, m) => v3.add(s, v3.mul(m.at, 1 / ms.length)), [0, 0, 0]);
    const cands = ms.filter(m => m.b.kind === 'node'), pool = cands.length ? cands : ms;
    const minId = Math.min(...pool.map(m => m.key)), withId = pool.filter(m => m.key === minId);
    const dmin = Math.min(...withId.map(m => v3.len(v3.sub(m.at, ctr))));
    const anchors = withId.filter(m => v3.len(v3.sub(m.at, ctr)) < dmin + 0.5).slice(0, 24);
    // (the anchor block's own symmetry turns count too: a print turned 90° about a cubic node is the same print)
    let best = null;
    for (const A0 of anchors) for (const Q of partSyms(A0.key)) {
      const A = { ...A0, R: mulRR(A0.R, Q) };
      const rel = ms.map(m => ({ ...m, at: mulRT(A.R, v3.sub(m.at, A.at)), R: mulRTR(A.R, m.R) }));
      // each block up to its own symmetry: the smallest way of writing its turn
      const turnKey = m => {
        const sy = partSyms(m.key);
        if (sy.linear) { let ax = apR(m.R, sy.linear.d); if (sy.linear.flip && !lexPos(ax.map(r3))) ax = v3.mul(ax, -1); return 'ax' + ax.map(r3).join(); }
        return sy.map(Qm => mulRR(m.R, Qm).flat().map(r3).join()).sort()[0];
      };
      const sig = (det3(A.R) < 0 ? '-' : '+') + rel.map(m => `${m.key}${m.pole}|${m.at.map(r2)}|${turnKey(m)}`).sort().join(';');
      if (!best || sig < best.sig) best = { sig, A, rel };
    }
    if (!types.has(best.sig)) types.set(best.sig, { sig: best.sig, members: best.rel, world: ms, count: 0, layer: mem[0].layer });
    const T = types.get(best.sig);
    T.count++;
    copies.push({ sig: best.sig, at: best.A.at, R: best.A.R, centre: ctr, id: 'f|' + gk, layer: mem[0].layer });
  }
  // each print type: its solid (built once, in its anchor's frame), magnets and name
  const P = state.P, list = [...types.values()].sort((x, y) => y.members.length - x.members.length || y.count - x.count);
  const solids = new Map(); // block solids shared by the prints
  try {
  list.forEach((T, i) => {
    T.fused = fusedArms(T.members);
    T.seal = mode === 'whole' && T.members.length > 1; // nothing to join: no pockets (stacking posts keep theirs)
    T.poles = { N: 0, S: 0 };
    T.members.forEach((m, k) => {
      if (!T.seal) m.spec.arms.forEach((_, j) => { if (!T.fused[k].has(j)) T.poles[m.pole]++; });
      for (const post of stackPosts(m.spec)) T.poles[post.dir[2] > 0 ? 'N' : 'S']++;
    });
    T.magnets = T.poles.N + T.poles.S;
    const nN = T.members.filter(m => m.b.kind === 'node').length, nL = T.members.length - nN;
    T.single = T.members.length === 1;
    T.part = T.single ? part(T.members[0].key) : null;
    T.letter = String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : '');
    T.desc = `${nN ? `${nN} node${nN > 1 ? 's' : ''}` : ''}${nN && nL ? ' + ' : ''}${nL ? `${nL} linker${nL > 1 ? 's' : ''}` : ''}`;
    T.name = T.single ? T.part.spec.name : `Print ${T.letter}: ${T.desc}`;
    T.color = FUSE_COLORS[i % FUSE_COLORS.length];
    T.model = T.members.some(m => m.spec.model);
    const ck = `${T.sig}|${T.seal}|${JSON.stringify(P)}|${T.members.map(m => m.key).join()}`;
    if (!fuseMeshCache.has(ck)) {
      if (T.single) { const m = meshFor(T.part.spec, 'part' + T.part.id, true); fuseMeshCache.set(ck, m); }
      else { const solid = buildFused(T.members, P, { seal: T.seal, cache: solids }); fuseMeshCache.set(ck, solidToMesh(solid)); solid.delete(); }
    }
    T.mesh = fuseMeshCache.get(ck);
    const bb = T.mesh.bbox; T.size = [0, 1, 2].map(c => bb.max[c] - bb.min[c]);
  });
  } finally { freeFuseCache(solids); }
  if (fuseMeshCache.size > 400) fuseMeshCache.clear();
  for (const c of copies) { const T = types.get(c.sig); Object.assign(c, { positions: T.mesh.rest, pocket: T.mesh.pocket, color: hexNum(T.color), type: T.letter }); }
  const rows = list.map(T => ({ part: { id: T.single ? T.part.id : 'fused' + T.letter, spec: { name: T.name, kind: 'fused' } }, pol: T.poles.S && T.poles.N ? 'N+S' : T.poles.S ? 'S' : 'N', poles: T.single ? null : T.poles, count: T.count, magnets: T.magnets, type: T }));
  const sep = printList(true);
  return {
    types: list, copies, unposed,
    list: {
      rows, prints: rows.reduce((n, r) => n + r.count, 0), magnets: rows.reduce((n, r) => n + r.count * r.magnets, 0),
      scope: `${sep?.scope || ''}, simplified: ${FUSE_MODES[mode].label.toLowerCase()}`, sep,
    },
  };
}
const poleTags = p => [p.N ? `<span class="tag N" title="${p.N} magnet${p.N > 1 ? 's' : ''} with the north pole facing out">${p.N} N</span>` : '', p.S ? `<span class="tag S" title="${p.S} magnet${p.S > 1 ? 's' : ''} with the south pole facing out">${p.S} S</span>` : ''].join(' ') || '—';

/** The Simplify prints box (parts panel): the choice, what it saves, and the fused prints to download. */
function renderFuseBox() {
  const box = $('#fuseBox'); if (!box) return;
  const a = state.asm;
  if (!a) { box.innerHTML = ''; return; }
  const mode = fuseMode(), direct = !a.linker, dim = net(a.net).dim;
  const opts = Object.entries(FUSE_MODES).filter(([, m]) => !(m.linkers && direct));
  const F = fusePlanNow, sep = F?.list.sep;
  const big = F ? F.types.filter(T => !T.single && Math.max(...T.size) > 250) : [];
  box.innerHTML = `<label class="fusehead"><b>Simplify prints</b>
      <select id="fuseSel" title="Fuse blocks into bigger prints: fewer prints and magnets">${opts.map(([k, m]) => `<option value="${k}" ${k === mode ? 'selected' : ''} title="${esc(m.help)}">${esc(dim === 2 && m.label2 ? m.label2 : m.label)}</option>`).join('')}</select></label>
    ${F ? `<p class="fusesave">${sep ? `${sep.prints} prints and ${sep.magnets} magnets → <b>${F.list.prints} prints and ${F.list.magnets} magnets</b>` : ''}</p>
      <ul class="parts fused">${F.types.filter(T => !T.single).map(T => `<li data-fused="${T.letter}"><span class="pname"><i class="swatch" style="background:${T.color}"></i>Print ${T.letter}</span>
        <span class="pmeta">${esc(T.desc)} · ${T.size.map(x => fmt(x, 0)).join(' × ')} mm · ${T.magnets} magnet${T.magnets === 1 ? '' : 's'}${T.poles.N && T.poles.S ? ` (${T.poles.N} N-out, ${T.poles.S} S-out)` : ''} · print × ${T.count}</span>
        <span class="pact">${T.model ? '<button data-fact="3mf" title="Multicolor print: one part per color">3MF</button>' : ''}<button data-fact="stl" title="Download STL">STL</button></span></li>`).join('')}</ul>
      <p class="hint">${state.section === 'movies' ? 'Movies show the separate blocks. ' : state.editing ? 'Editing shows the separate blocks. ' : 'Each color in the 3D view is one kind of print. '}Joints inside a print are solid; magnets only where prints meet. Each magnet keeps its block's pole (${a.linker ? 'node arms N out, linker ends S out' : 'dark nodes N out, light S out'}).${dim === 3 || F.types.some(T => !T.single && T.size[2] > 30) ? ' Big 3D pieces need supports (tree supports work well).' : ''}${big.length ? ` ⚠ ${big.map(T => T.letter).join(', ')} ${big.length > 1 ? 'are' : 'is'} over 250 mm: bigger than most print beds. Choose smaller pieces or a smaller scale.` : ''}${F.unposed ? ` ${F.unposed} block${F.unposed > 1 ? 's' : ''} could not be placed exactly and ${F.unposed > 1 ? 'are' : 'is'} left out.` : ''}</p>`
    : `<p class="hint">${esc(FUSE_MODES[mode].help)} Fewer prints and magnets: choose how to fuse blocks into bigger pieces.</p>`}`;
}
$('#fuseBox')?.addEventListener('change', e => {
  if (e.target.id !== 'fuseSel' || !state.asm) return;
  state.asm.fuse = e.target.value === 'none' ? undefined : e.target.value;
  state.view = 'assembly';
  status('Fusing prints…');
  setTimeout(() => { try { save(); renderParts(); redrawKeep(); } finally { status('Ready'); } }, 20);
});
/** A fused print's files: the print as it sits in the model (so layers lie flat), on the build plate. */
function fusedSTL(T) {
  const solid = buildFused(T.world, state.P, { seal: T.seal }), b = solid.boundingBox();
  const out = solid.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]); solid.delete();
  const m = solidToMesh(out); out.delete();
  return meshToSTL(m.positions, T.name);
}
async function fused3MF(T) {
  const bodies = buildFusedColorBodies(T.world, state.P, elColorOf, { seal: T.seal });
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) { const bb = b.solid.boundingBox(); lo = lo.map((x, i) => Math.min(x, bb.min[i])); hi = hi.map((x, i) => Math.max(x, bb.max[i])); }
  const sh = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]];
  const out = bodies.map(b => { const s = b.solid.translate(sh); b.solid.delete(); const mesh = s.getMesh(); s.delete(); return { name: bodyName(b), color: b.color, mesh }; });
  return write3MF(T.name, out);
}
const fusedFile = T => `${safeName(`Print_${T.letter}_${T.desc}`)}.stl`;
$('#fuseBox')?.addEventListener('click', async e => {
  const b = e.target.closest('[data-fact]'); if (!b) return;
  const T = fusePlanNow?.types.find(t => t.letter === b.closest('[data-fused]').dataset.fused); if (!T) return;
  status('Building the print…'); await new Promise(r => setTimeout(r, 20));
  try {
    if (b.dataset.fact === 'stl') downloadBlob(new Blob([fusedSTL(T)], { type: 'model/stl' }), fusedFile(T));
    else downloadBlob(await fused3MF(T), fusedFile(T).replace(/\.stl$/, '_multicolor.3mf'));
    status('Ready');
  } catch (err) { console.error(err); status('Print failed: ' + err.message); }
});

// ---------------- Single print: the whole model on screen as one STL ----------------
// Every block placed as in the assembled model, every joint fused, open ends sealed (no magnets) and stacked
// layers joined through their posts: one solid to print (big 3D models need supports).
// Sizes: the scale of the print, with the smoothness (segments round an atom or rod) matched to it, so a
// curve is within about 0.03 mm of a true circle at every size and small prints make small files.
// Presentation is not for printing: a light mesh to put in a slide (PowerPoint: Insert → 3D Models), kept
// under a triangle budget so the slide opens and turns smoothly: as an STL (one colour) or a GLB in the
// colours of the 3D view (atoms by element, blocks in their colours).
const SINGLE_SIZES = {
  small: { s: 0.25, seg: 16, label: 'Small (¼ size)' },
  medium: { s: 0.5, seg: 24, label: 'Medium (½ size)' },
  full: { s: 1, seg: 32, label: 'Full (as the magnet parts)' },
  presentation: { s: 1, seg: 12, slide: true, budget: 60000, label: 'Presentation (for slides)' },
  'presentation-glb': { s: 1, seg: 12, slide: true, glb: true, budget: 60000, label: 'Presentation in colour (for slides)' },
};
async function exportSingle() {
  const a = state.asm; if (!a) return;
  const Z = SINGLE_SIZES[$('#singleSize').value] || SINGLE_SIZES.full;
  status(`Building the single print (${Z.label.split(' (')[0].toLowerCase()})…`);
  await new Promise(r => setTimeout(r, 30));
  try {
    if (state.view !== 'assembly') { state.view = 'assembly'; renderParts(); redrawKeep(); } // the model on screen
    let forced = false;
    if (!lastPoses) { forced = true; forceExact = true; try { redrawKeep(); } finally { forceExact = false; } } // the sketch view has no exact places
    const poses = lastPoses;
    if (forced) redrawKeep();
    if (!poses) throw new Error('the blocks could not be placed exactly');
    const part = id => state.parts.find(p => p.id === id);
    const members = poses.filter(b => b.pose && part(b.partId)).map(b => ({ spec: part(b.partId).spec, key: b.partId, at: b.pose.at, R: b.pose.R }));
    const left = poses.length - members.length;
    const fuse = seg => buildFused(members, { ...state.P, segments: Math.min(state.P.segments, seg), minSphereSegments: seg }, { seal: true, joinPosts: true });
    let fusedSolid = fuse(Z.seg);
    if (Z.slide) for (const seg of [8, 6]) { // over the budget: coarser still
      if (fusedSolid.numTri() <= Z.budget) break;
      fusedSolid.delete(); fusedSolid = fuse(seg);
    }
    const name = a.net === 'cif' && state.cif ? state.cif.name : a.title || a.net.replace('_t', '');
    if (Z.glb) { // coloured model for slides
      const mesh = fusedSolid.getMesh(), triangles = fusedSolid.numTri(); fusedSolid.delete();
      const byEl = state.style.byElement;
      const blockCol = i => (members[i].spec.model && byEl ? elColorOf('fittings') : colorOf(colorKeyFor(members[i].spec, members[i].key)));
      const { palette, triColor } = colorTrianglesByAtom(mesh, members, state.P, byEl ? elColorOf : null, blockCol);
      const groups = palette.map((color, k) => {
        let n = 0; for (const c of triColor) if (c === k) n++;
        const tris = new Uint32Array(n * 3);
        for (let t = 0, o = 0; t < triColor.length; t++) if (triColor[t] === k) { tris[o++] = mesh.triVerts[t * 3]; tris[o++] = mesh.triVerts[t * 3 + 1]; tris[o++] = mesh.triVerts[t * 3 + 2]; }
        return { color, tris, vp: mesh.vertProperties, np: mesh.numProp };
      });
      const glb = writeGLB(name, groups), mb = glb.byteLength / 1048576;
      downloadBlob(new Blob([glb], { type: 'model/gltf-binary' }), `${safeName(name).replace(/^_+|_+$/g, '')}_for_slides.glb`);
      status(`Model for slides: ${fmt(triangles / 1000, 0)}k triangles, ${fmt(mb, 1)} MB`);
      const notes = [`Model for slides saved in colour (GLB): ${members.length} blocks, ${fmt(triangles / 1000, 0)} thousand triangles, ${fmt(mb, 1)} MB. In PowerPoint: Insert → 3D Models → This Device, then drag to turn it. Keynote and most 3D viewers open it too. It is not meant for printing: use Full or Medium for that.`];
      if (triangles > Z.budget) notes.push('⚠ This model is big even at the lightest setting: it may turn slowly in a slide. Show fewer cells (Size) or one cage for a lighter file.');
      if (left) notes.push(`${left} block${left > 1 ? 's' : ''} could not be placed exactly and ${left > 1 ? 'are' : 'is'} left out.`);
      setWarnings(notes); return;
    }
    const solid = Z.s === 1 ? fusedSolid : fusedSolid.scale(Z.s); if (solid !== fusedSolid) fusedSolid.delete();
    const b = solid.boundingBox(), out = solid.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]); solid.delete();
    const volume = out.volume();
    const { stl, pieces: nPieces, triangles } = solidToSTL(out, `${name} single print`); out.delete();
    const size = [0, 1, 2].map(c => b.max[c] - b.min[c]), tag = Z.s === 1 ? '' : `_${$('#singleSize').value}`;
    downloadBlob(new Blob([stl], { type: 'model/stl' }), `${safeName(name).replace(/^_+|_+$/g, '')}${Z.slide ? '_for_slides' : `_single_print${tag}`}.stl`);
    const mb = stl.byteLength / 1048576;
    if (Z.slide) {
      status(`Model for slides: ${fmt(triangles / 1000, 0)}k triangles, ${fmt(mb, 1)} MB`);
      const notes = [`Model for slides saved: ${members.length} blocks as one light mesh, ${fmt(triangles / 1000, 0)} thousand triangles, ${fmt(mb, 1)} MB. In PowerPoint: Insert → 3D Models → This Device, then drag to turn it. It is not meant for printing: use Full or Medium for that.`];
      if (triangles > Z.budget) notes.push('⚠ This model is big even at the lightest setting: it may turn slowly in a slide. Show fewer cells (Size) or one cage for a lighter file.');
      if (left) notes.push(`${left} block${left > 1 ? 's' : ''} could not be placed exactly and ${left > 1 ? 'are' : 'is'} left out.`);
      setWarnings(notes); return;
    }
    status(`Single print: ${size.map(x => fmt(x, 0)).join(' × ')} mm, ≈${fmt(volume / 1000 * 1.24, 0)} g PLA, ${fmt(mb, mb < 10 ? 1 : 0)} MB`);
    const notes = [`Single print saved (${Z.label}): ${members.length} blocks as one solid, ${size.map(x => fmt(x, 0)).join(' × ')} mm, about ${fmt(volume / 1000 * 1.24, 0)} g of PLA, ${fmt(mb, mb < 10 ? 1 : 0)} MB. No magnets. ${net(a.net).dim === 3 || size[2] > 30 ? 'Print it with supports (tree supports work well).' : ''}`];
    if (Z.s < 1 && state.P.rodRadius * Z.s < 1.5) notes.push(`⚠ At this size the bonds are ${fmt(2 * state.P.rodRadius * Z.s, 1)} mm thick: print slowly, or choose a bigger size.`);
    if (Math.max(...size) > 250) notes.push('⚠ It is over 250 mm: bigger than most print beds. Choose a smaller size next to Single print, or Simplify prints to cut it into pieces.');
    if (nPieces > 1) notes.push(`⚠ The file has ${nPieces} separate pieces: parts of the model on screen don't touch (for example after editing, or layers without stacking posts).`);
    if (left) notes.push(`${left} block${left > 1 ? 's' : ''} could not be placed exactly and ${left > 1 ? 'are' : 'is'} left out.`);
    setWarnings(notes);
  } catch (e) { console.error(e); status('Ready'); setWarnings([`Could not build the single print: ${e.message}`]); }
}
$('#dlSingle').addEventListener('click', exportSingle);
$('#singleSize').value = store.get('singleSize', 'full');
$('#singleSize').addEventListener('change', e => store.set('singleSize', e.target.value));
// =====================================================================
//  Editing the assembled model: remove blocks, add blocks at open sites
// =====================================================================
// Edits are kept on the assembly as node / link keys (see nets.js patchFromKeys): add = nodes added,
// del = nodes removed, cut = linkers removed. Adding a node brings its links to every neighbour already
// in the model (its complementary linkers, or the direct bonds of a linker-free net).
const edits = () => (state.asm.edits ??= { add: [], del: [], cut: [] });
const editCount = () => { const e = state.asm?.edits; return e ? e.add.length + e.del.length + e.cut.length : 0; };
let undoStack = [];
const pushUndo = () => { undoStack.push(JSON.stringify(state.asm.edits || null)); if (undoStack.length > 100) undoStack.shift(); };
const without = (list, x) => list.filter(y => y !== x);
function editPick(pick) {
  if (!state.asm) return;
  pushUndo();
  const e = edits(), k = pick.key;
  switch (pick.kind) {
    case 'node': // remove a node (its linkers go with it)
      if (e.add.includes(k)) e.add = without(e.add, k); else e.del.push(k);
      break;
    case 'link': e.cut.push(k); break; // remove one linker
    case 'ghost': // add a node, with its linkers to the nodes already there
      if (e.del.includes(k)) e.del = without(e.del, k); else e.add.push(k);
      e.cut = e.cut.filter(c => !c.split('|').includes(k));
      break;
    case 'ghostLink': e.cut = without(e.cut, k); break; // put a removed linker back
  }
  save(); redrawKeep();
}
function redrawKeep() { keepView = true; try { refreshView(); } finally { keepView = false; } }
function renderEditBar(patch) {
  const bar = $('#editBar');
  const on = state.view === 'assembly' && state.asm && state.editing;
  bar.hidden = !on;
  $('#editBtn').classList.toggle('on', !!state.editing);
  if (!on) return;
  const lk = !!state.asm.linker, n = editCount();
  bar.innerHTML = `<span>${lk ? 'Click a node or linker to remove it. Click a faint blue site to add a node there; its linkers come with it.'
    : 'Click a node to remove it. Click a faint blue site to add a node there.'} ${patch.ghostLinks.length ? 'Faint rods are removed linkers: click to put one back.' : ''}</span>
    <span class="eb"><button class="ghost small" data-eb="undo" ${undoStack.length ? '' : 'disabled'}>Undo</button><button class="ghost small" data-eb="reset" ${n ? '' : 'disabled'}>Reset</button><button class="small" data-eb="done">Done</button></span>`;
}
$('#editBtn').addEventListener('click', () => { state.editing = !state.editing; if (state.editing) state.view = 'assembly'; renderParts(); redrawKeep(); });
$('#editBar').addEventListener('click', e => {
  const b = e.target.closest('[data-eb]'); if (!b || b.disabled) return;
  if (b.dataset.eb === 'done') state.editing = false;
  if (b.dataset.eb === 'undo' && undoStack.length) state.asm.edits = JSON.parse(undoStack.pop());
  if (b.dataset.eb === 'reset') { pushUndo(); state.asm.edits = null; }
  save(); redrawKeep();
});

/** The model's name, for file names. */
const modelName = () => { const a = state.asm; return a ? (a.net === 'cif' && state.cif ? state.cif.name : a.title || a.net.replace('_t', '')) : 'reticublox'; };
/** What was built, in one line (for the guide). */
function frameworkLine() {
  const a = state.asm; if (!a) return '';
  return `${state.builder === 'cif' && state.cif ? `from ${state.cif.name}.cif, ` : CLS[W.cls] ? CLS[W.cls] + ' ' : ''}${net(a.net).dim}D, ${a.net === 'cif' ? `${state.cif?.fw?.libNet ? `net ${state.cif.fw.libNet.replace('_t', '')}, ` : ''}blocks placed as in the crystal, ${a.k} mm per Å` : `net ${a.net.replace('_t', '')} (${NETS[a.net].title}, ${NETS[a.net].sg})`}`;
}
const PLA = vol => Math.round(vol / 1000 * 1.24);
/** The assembly guide as a spreadsheet: print list (with a tick column), magnets and polarity, parts, printing tips. */
async function assemblyWorkbook() {
  const P = state.P, L = printList(), F = fusePlanNow, a = state.asm;
  const title = a ? (a.net === 'cif' && state.cif ? state.cif.name : a.title || `${a.net.replace('_t', '')} net`) : 'Reticublox';
  const H = t => ({ v: t, s: ST.head }), B = t => ({ v: t, s: ST.bold }), Wr = t => ({ v: t, s: ST.wrap }), N = t => ({ v: t, s: ST.note });
  const sizeOf = m => m.bbox ? [0, 1, 2].map(i => Math.round(m.bbox.max[i] - m.bbox.min[i])).join(' × ') : '';
  const sheets = [];

  // 1 · Print list: what to print, how many, which way the magnets go
  const rows = [[{ v: `${title} — print list`, s: ST.title }], [frameworkLine()], [L ? `To build the model on screen: ${L.scope}` : 'Build the model to get a print list.'], []];
  const head = ['Print', 'File', 'Magnets each', 'N-out each', 'S-out each', 'Number to print', 'Magnets in all', 'N-out in all', 'S-out in all', 'Size (mm)', 'PLA each (g)', 'Printed ✓', 'Magnets in ✓'];
  rows.push(head.map(H));
  const first = rows.length + 1;
  for (const r of L?.rows || []) {
    const T = r.type, part = T ? (T.single ? T.part : null) : r.part, mesh = T ? T.mesh : meshFor(part.spec, 'part' + part.id);
    const nN = r.poles ? r.poles.N : r.pol === 'N' ? r.magnets : 0, nS = r.poles ? r.poles.S : r.pol === 'S' ? r.magnets : 0;
    const k = rows.length + 1;
    rows.push([Wr(r.mirror ? rowName(r) : r.part.spec.name), part ? fileName(part) : `fused/${fusedFile(T)}`, r.magnets, nN, nS, r.count,
      { f: `C${k}*F${k}`, v: r.magnets * r.count }, { f: `D${k}*F${k}`, v: nN * r.count }, { f: `E${k}*F${k}`, v: nS * r.count },
      sizeOf(mesh), mesh.volume ? PLA(mesh.volume) : '', '', '']);
  }
  const last = rows.length;
  if (L?.rows.length) {
    const sum = c => ({ f: `SUM(${c}${first}:${c}${last})`, v: 0, s: ST.total });
    const tot = { v: 'In all', s: ST.total };
    const r = [tot, { v: '', s: ST.total }, { v: '', s: ST.total }, { v: '', s: ST.total }, { v: '', s: ST.total }, sum('F'), sum('G'), sum('H'), sum('I'), { v: '', s: ST.total },
      { f: `SUMPRODUCT(F${first}:F${last},K${first}:K${last})`, v: 0, s: ST.total }];
    // cached values, so viewers that don't recalculate still show the totals
    const vals = L.rows.map(x => [x.count, x.count * x.magnets, x.count * (x.poles ? x.poles.N : x.pol === 'N' ? x.magnets : 0), x.count * (x.poles ? x.poles.S : x.pol === 'S' ? x.magnets : 0)]);
    [5, 6, 7, 8].forEach((c, i) => { r[c].v = vals.reduce((n, v) => n + v[i], 0); });
    r[10].v = rows.slice(first - 1, last).reduce((n, x) => n + (typeof x[10] === 'number' ? x[10] * x[5] : 0), 0);
    rows.push(r, []);
    rows.push([N('N-out: the magnet\'s north pole faces outwards; S-out: the south pole. Tick the last two columns as you go.')]);
  }
  sheets.push({ name: 'Print list', cols: [38, 34, 9, 9, 9, 10, 10, 10, 10, 14, 10, 9, 11], rows, freeze: 5, merge: ['A1:M1', 'A2:M2', 'A3:M3', `A${rows.length}:M${rows.length}`] });

  // 2 · Magnets and polarity
  const sep = L?.sep || L;
  const mag = [[{ v: 'Magnets and polarity', s: ST.title }], [],
    [H('Setting'), H('Value')],
    [B('Magnet'), `${P.magnetDiameter} × ${P.magnetThickness} mm disc`],
    [B('Pocket'), `${(P.magnetDiameter + 2 * P.clearance).toFixed(2)} × ${(P.magnetThickness + P.clearance).toFixed(2)} mm (press-fit, or a drop of CA glue)`],
    [B('Magnets needed'), L ? L.magnets : ''],
    ...(F && sep ? [[B('Without Simplify prints'), `${sep.magnets} magnets, ${sep.prints} prints`]] : []),
    [], [H('Step'), H('How to set the magnets')],
    [1, Wr('Stack all the magnets in one column; they line up north to south. Mark the exposed face of the top magnet with a pen: every magnet in the stack has that same pole facing up.')],
    [2, Wr('"N-out": push the magnet in with its NORTH pole facing outwards. "S-out": SOUTH pole outwards. The Print list says how many of each every print needs.')],
    [3, Wr(a?.linker ? 'Every node arm is N-out and every linker end is S-out, so nodes only stick to linkers.' : 'Nodes alternate: dark nodes (in the preview) are N-out, light nodes S-out, so every node sticks to its neighbours.')],
    [4, Wr('Test a few pieces before filling them all: two pieces that should join must attract, not push apart.')],
    ...(state.asm?.stack ? [[5, Wr(state.asm.stack.register === 'anti'
      ? 'Stacking posts: top magnet N-out, bottom S-out. Prints named “turned over” are the same shape with their stacking magnets the other way round (S-out where the normal print has N-out); they go upside down in the 2nd, 4th… layers, so all the stacking magnets attract.'
      : 'Stacking posts: top magnet N-out, bottom S-out, so layers stack the same way up.')]] : []),
    ...(F ? [[state.asm?.stack ? 6 : 5, Wr('Fused prints: each magnet keeps the pole of the block it is on (the N-out and S-out columns of the Print list).')]] : []),
  ];
  sheets.push({ name: 'Magnets', cols: [24, 90], rows: mag, merge: ['A1:B1'] });

  // 3 · Parts: each block design, and the fused prints
  const parts = [[{ v: 'Parts', s: ST.title }], [], ['Part', 'Kind', 'Magnets', 'Pole', 'Arms', 'File'].map(H),
    ...state.parts.map(p => [Wr(p.spec.name), p.spec.kind, p.spec.arms.length + (p.spec.stack?.posts.length || 0), p.spec.polarity === 'N+S' ? 'N & S out' : `${p.spec.polarity} out`, describeArms(p.spec), fileName(p)])];
  if (F) {
    parts.push([], [B(`Fused prints (Simplify prints: ${FUSE_MODES[fuseMode()].label.toLowerCase()})`)], ['Print', 'Contains', 'N-out magnets', 'S-out magnets', 'Size (mm)', 'File', 'Number to print'].map(H));
    for (const T of F.types.filter(T => !T.single)) parts.push([`Print ${T.letter}`, T.desc, T.poles.N, T.poles.S, T.size.map(x => Math.round(x)).join(' × '), `fused/${fusedFile(T)}`, T.count]);
    parts.push([N('Blocks in a fused print are one piece: where they meet inside the print the joint is solid, with no magnet.')]);
  }
  sheets.push({ name: 'Parts', cols: [38, 22, 14, 14, 22, 40, 14], rows: parts, merge: ['A1:F1'] });

  // 4 · Printing tips
  const tips = [[{ v: 'Printing', s: ST.title }], [], [H('Piece'), H('How to print it')],
    [B('Linkers'), Wr('Stand on one magnet end. Round all over: no supports.')],
    [B('Flat blocks and flat molecular models'), Wr('Lie flat on their round underside. Use a brim; the magnet fittings point level or upwards.')],
    [B('3D blocks, molecular models, fused prints'), Wr('Print with supports (tree supports work well).')],
    [B('Molecular models'), Wr('The magnet fittings stand for the bonds formed on assembly (imine, boronate, metal–carboxylate…). For several colors, print the _multicolor.3mf file.')],
    [B('Files'), Wr('Every STL is in millimetres. Pieces in the Print list are named after their file.')],
    [B('Session file'), Wr('The .reticublox-session.json file in the ZIP is this exact model. Open it in Reticublox (browser or desktop app) with Session ▾ → Open a session file… to see it again while you build.')],
  ];
  sheets.push({ name: 'Printing', cols: [38, 90], rows: tips, merge: ['A1:B1'] });
  return writeXLSX(sheets);
}

// ---------------- print settings ----------------
const PRINT_FIELDS = [
  ['rodRadius', 'Rod radius', 'mm'], ['flareRadius', 'Flare radius', 'mm'], ['flareLength', 'Flare length', 'mm'],
  ['hubRadius', 'Node hub radius', 'mm'], ['bulgeRadius', 'Ring bulge radius', 'mm'],
  ['magnetDiameter', 'Magnet diameter', 'mm'], ['magnetThickness', 'Magnet thickness', 'mm'],
  ['clearance', 'Pocket clearance', 'mm'], ['atomRadius', 'Atom radius (molecular models)', 'mm'], ['segments', 'Smoothness', 'segments'],
];
$('#printForm').innerHTML = PRINT_FIELDS.map(([k, l, u]) =>
  `<label>${l} <span class="unit">${u}</span><input type="number" step="${k === 'segments' ? 8 : 0.05}" data-k="${k}" value="${state.P[k]}"></label>`).join('');
$('#applyPrint').addEventListener('click', () => {
  $$('#printForm input').forEach(i => (state.P[i.dataset.k] = +i.value));
  state.parts.forEach(p => { restyle(p.spec); p.spec.notes = []; ensurePrintable(p.spec); });
  meshCache.clear();
  save(); renderParts(); renderWizard(); refreshView();
});

// =====================================================================
//  Style panel: colors, finish and block shapes, changed while viewing
// =====================================================================
let keepView = false; // redraw without moving the camera
const hexNum = h => parseInt(h.slice(1), 16);
const nodeIndex = label => Math.max(0, Object.keys(net(state.asm?.net ?? W.net ?? 'sql').types).indexOf(label));
/** Color of a block, by slot key: 'v:<label>' (':S' = its S-out copies) or 'edge'. */
function colorOf(key) {
  if (state.style.colors[key]) return state.style.colors[key];
  const pal = PALETTES[state.style.palette] || PALETTES.default;
  if (key === 'edge') return pal.linker;
  const [, label, s] = key.split(':');
  return (s ? pal.nodesB : pal.nodes)[nodeIndex(label) % 4];
}
/** Which slot a shown block belongs to (for its color). */
function colorKeyFor(spec, partKey) {
  const id = partKey && +String(partKey).replace('part', '');
  let k = null;
  if (id && state.asm) {
    if (state.asm.partSlot?.[id]) k = state.asm.partSlot[id];
    if (state.asm.linker === id) k = 'edge';
    for (const [l, pid] of Object.entries(state.asm.nodes || {})) if (pid === id) k = 'v:' + l;
  }
  if (!k && state.preview) k = state.builder === 'cif' && state.cif?.sel != null ? cifKey(state.cif.fw.types[state.cif.sel]) : W.open;
  if (!k) k = spec.kind === 'linker' ? 'edge' : 'v:' + (Object.keys(state.asm?.nodes || {})[0] || '');
  if (k !== 'edge' && spec.polarity === 'S' && !state.asm?.linker) k += ':S';
  return k;
}
/** The blocks in view, each with a color key and a name. */
function styleRows() {
  const a = state.asm, part = id => state.parts.find(p => p.id === id);
  if (state.view === 'assembly' && a) {
    const rows = [];
    for (const [label, id] of Object.entries(a.nodes || {})) {
      const p = part(id); if (!p) continue;
      if (a.linker) rows.push({ key: 'v:' + label, name: p.spec.name });
      else {
        if (p.spec.polarity !== 'S') rows.push({ key: 'v:' + label, name: p.spec.name + ' · N-out' });
        if (p.spec.polarity !== 'N') rows.push({ key: 'v:' + label + ':S', name: p.spec.name + ' · S-out' });
      }
    }
    if (a.linker && part(a.linker)) rows.push({ key: 'edge', name: part(a.linker).spec.name });
    return rows;
  }
  const p = state.preview ? { spec: state.preview } : state.parts.find(p => p.id === state.selected);
  return p?.spec ? [{ key: colorKeyFor(p.spec, p.id ? 'part' + p.id : null), name: p.spec.name }] : [];
}
const SHAPES = { node: [['hub', 'Hub & arms'], ['sphere', 'Sphere']], edge: [['rings', 'Ring bulges'], ['straight', 'Straight rod']] };
function shapeRows() {
  if (state.builder === 'cif') return '<p class="hint">Blocks from a CIF keep the molecule\'s own shape; colors and finish still apply.</p>';
  if (!W.net || !state.asm) return '<p class="hint">Build the model (step 4) to change block shapes here.</p>';
  return slotKeys().map(k => {
    const s = slot(k), title = slotTitle(k);
    if (s.source !== 'generic') return `<div class="srow"><span>${esc(title)}</span><span class="hint">${s.source === 'sbu' ? 'SBU' : 'molecule'}: its own shape</span></div>`;
    const cur = s.generic.shape || (k === 'edge' ? 'rings' : 'hub');
    const ends = k === 'edge' && cur === 'straight' ? `<div class="seg small">${[['plain', 'Plain ends'], ['flanged', 'Flanged ends']].map(([v, l]) =>
      `<button data-sa="flange" data-k="${k}" data-v="${v}" class="${!!s.generic.flanged === (v === 'flanged') ? 'on' : ''}">${l}</button>`).join('')}</div>` : '';
    return `<div class="srow"><span>${esc(title)}</span><div class="seg small">${SHAPES[k === 'edge' ? 'edge' : 'node'].map(([v, l]) =>
      `<button data-sa="shape" data-k="${k}" data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>${ends}</div>`;
  }).join('');
}
function renderStylePanel() {
  const el = $('#stylePanel');
  $('#styleBtn').classList.toggle('on', !el.hidden);
  if (el.hidden) return;
  const rows = styleRows();
  const swatch = p => [...p.nodes.slice(0, 3), p.linker].map(c => `<i style="background:${c}"></i>`).join('');
  el.innerHTML = `<header><b>Style</b><button class="ghost" data-sa="close" title="Close">✕</button></header>
    <h4>Colors</h4>
    <div class="palettes">${Object.entries(PALETTES).map(([k, p]) => `<button data-sa="palette" data-v="${k}" class="${state.style.palette === k ? 'on' : ''}" title="${p.label}"><span class="sw">${swatch(p)}</span>${p.label}</button>`).join('')}</div>
    ${rows.length ? rows.map(r => `<label class="crow"><input type="color" data-key="${r.key}" value="${colorOf(r.key)}"><span>${esc(r.name)}</span></label>`).join('') : '<p class="hint">Nothing to color yet.</p>'}
    ${Object.keys(state.style.colors).length ? '<button class="ghost small" data-sa="resetcol">Reset to preset</button>' : ''}
    ${atomSection()}
    <h4>Finish</h4>
    <div class="seg small">${Object.entries(FINISHES).map(([k, f]) => `<button data-sa="finish" data-v="${k}" class="${state.style.finish === k ? 'on' : ''}">${f.label}</button>`).join('')}</div>
    <h4>Block shapes</h4>
    ${shapeRows()}
    <p class="hint">Changing a shape rebuilds the parts to print. Saved images use these colors and finish, on a transparent background.</p>`;
}
/** Elements of the molecular-model blocks in view (for the multicolour section). */
function elementsInView() {
  const specs = state.view === 'assembly' && state.asm
    ? [...Object.values(state.asm.nodes || {}), state.asm.linker].map(id => state.parts.find(p => p.id === id)?.spec)
    : [state.preview || state.parts.find(p => p.id === state.selected)?.spec];
  const els = new Set();
  for (const s of specs) for (const a of s?.model?.atoms || []) els.add(a.el);
  return [...els].sort((a, b) => (a === 'C' ? -1 : b === 'C' ? 1 : a.localeCompare(b)));
}
function atomSection() {
  const els = elementsInView();
  if (!els.length) return '';
  const keys = [...els, 'fittings'];
  const n = new Set(keys.map(elColorOf)).size;
  return `<h4>Atoms</h4>${modelStyleSeg('sa')}<p class="hint">${MSTYLE_HINT[modelStyle(state.P)]}</p>
    <h4>Multicolor printing</h4>
    <label class="crow"><input type="checkbox" data-sa="byel" ${state.style.byElement ? 'checked' : ''}><span>Color atoms by element</span></label>
    ${keys.map(k => `<label class="crow"><input type="color" data-el="${k}" value="${elColorOf(k)}"><span>${k === 'fittings' ? 'Magnet fittings' : k}</span></label>`).join('')}
    ${Object.keys(state.style.elementColors).length ? '<button class="ghost small" data-sa="resetel">Reset element colors</button>' : ''}
    <p class="hint">${n} filament color${n === 1 ? '' : 's'}. <b>3MF</b> in the parts list gives a multicolor print: one part per color, for PrusaSlicer, Bambu Studio or OrcaSlicer. Give elements the same color to print them with one filament. <span style="color:#6aa616">Lime green</span> only marks the magnet pockets on screen; it is not one of the print colors.</p>`;
}
function restyleShape(key, v) {
  const s = slot(key), g = s.generic;
  if ((g.shape || (key === 'edge' ? 'rings' : 'hub')) === v) return;
  if (key !== 'edge') g.arm = null; // each node style has its own default size
  g.shape = v;
  rebuildFromStyle(key);
}
function restyleFlange(key, flanged) {
  const g = slot(key).generic;
  if (!!g.flanged === flanged) return;
  g.flanged = flanged;
  rebuildFromStyle(key);
}
/** Rebuild the parts after a style change, keeping the view, the camera and the model size. */
function rebuildFromStyle(key) {
  const view = state.view, reps = state.asm?.reps;
  keepView = true;
  try {
    buildModel(); // new parts and assembly
    if (state.asm && reps != null) { state.asm.reps = reps; syncRepsSelect(); }
    state.view = view;
    if (view === 'block' && state.asm) state.selected = key === 'edge' ? state.asm.linker : state.asm.nodes[key.slice(2)];
    save(); renderParts(); refreshView();
  } finally { keepView = false; }
}
$('#styleBtn').addEventListener('click', () => { $('#stylePanel').hidden = !$('#stylePanel').hidden; renderStylePanel(); });
$('#stylePanel').addEventListener('click', e => {
  const b = e.target.closest('[data-sa]'); if (!b) return;
  const v = b.dataset.v;
  switch (b.dataset.sa) {
    case 'close': $('#stylePanel').hidden = true; renderStylePanel(); return;
    case 'palette': state.style.palette = v; state.style.colors = {}; break;
    case 'resetcol': state.style.colors = {}; break;
    case 'finish': state.style.finish = v; break;
    case 'byel': state.style.byElement = b.checked; break;
    case 'resetel': state.style.elementColors = {}; break;
    case 'shape': restyleShape(b.dataset.k, v); return;
    case 'flange': restyleFlange(b.dataset.k, v === 'flanged'); return;
    case 'mstyle': setModelStyle(v); renderStylePanel(); return;
    default: return;
  }
  save(); keepView = true; try { refreshView(); } finally { keepView = false; }
});
let colorFrame = 0;
$('#stylePanel').addEventListener('input', e => {
  if (e.target.dataset.el) { // element colours re-split the block: wait for the picker to close (change)
    return;
  }
  const key = e.target.dataset.key; if (!key) return;
  state.style.colors[key] = e.target.value;
  cancelAnimationFrame(colorFrame);
  colorFrame = requestAnimationFrame(() => { keepView = true; try { drawView(); } finally { keepView = false; } }); // the panel stays put while the picker is open
});
$('#stylePanel').addEventListener('change', e => {
  if (e.target.dataset.el) { state.style.elementColors[e.target.dataset.el] = e.target.value; save(); redrawKeep(); return; }
  if (e.target.dataset.key) { save(); renderStylePanel(); }
});

$('#projSeg').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  viewer.setProjection(b.dataset.p);
  store.set('projection', viewer.projection);
  $$('#projSeg button').forEach(x => x.classList.toggle('on', x.dataset.p === viewer.projection));
});

$('#viewMode').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  state.view = b.dataset.v;
  if (state.view === 'block' && !state.preview && !state.selected && state.parts[0]) state.selected = state.parts[0].id;
  renderParts(); refreshView();
});

// ---------------- Movies: steps played on the 3D view, previewed or recorded ----------------
let movieStop = null, movieNow = -1, movieBusy = '';
const M = () => state.movie;
// ---- labels and captions (movies) ----
let labelPicking = false;
/** Chemical subscripts: a number right after a letter or a closing bracket (Zn4O(CO2)6 → Zn₄O(CO₂)₆; MOF-5 stays). */
const subscripts = t => t.replace(/([A-Za-z)\]])(\d+)/g, (_, a, d) => a + [...d].map(c => '₀₁₂₃₄₅₆₇₈₉'[c]).join(''));
/** A block's own name: its part (the name in the parts list). */
function blockName(b) {
  const a = state.asm; if (!a) return '';
  const p = state.parts.find(x => x.id === (b.kind === 'edge' ? a.linker : a.nodes?.[b.type]));
  return p ? p.spec.name.replace(/ · (arms fitted to the net|stack [a-z])$/, '') : '';
}
function applyMovieLabels() {
  if (!viewer) return;
  if (state.section !== 'movies' || !state.asm || state.view !== 'assembly') { viewer.setLabels([]); return; }
  viewer.setLabels(M().labels.map(l => ({ ...l, text: l.text ? (l.sub !== false ? subscripts(l.text) : l.text) : '' })), blockName);
}
/** Look along / ±1° turn buttons, shared by the Movies tab (data-mv…) and the builder's Position panel (data-pp…). */
const turnControls = (mv, idAngles) => `<div class="row"><span class="hint">Look along</span>${['x', 'y', 'z'].map(a => `<button class="ghost small" data-${mv}="axis" data-a="${a}" title="Look straight along the ${a} axis, centred on the model (the model as built)">${a.toUpperCase()}</button>`).join('')}<button class="ghost small" data-${mv}="unturn" title="Undo the turns below">Reset</button></div>
      <table>${['x', 'y', 'z'].map(a => `<tr><th>${a.toUpperCase()}</th><td><button class="ghost small" data-${mv}rot="${a}" data-d="-1" title="Turn the model −1° about ${a} (hold to keep turning)">−1°</button><button class="ghost small" data-${mv}rot="${a}" data-d="1" title="Turn the model +1° about ${a} (hold to keep turning)">+1°</button></td></tr>`).join('')}</table>
      <p class="hint" id="${idAngles}">${anglesText()}</p>`;
const anglesText = (movie = state.section === 'movies') => { const [x, y, z] = viewer ? viewer.modelAngles() : [0, 0, 0]; return `Model turned: x ${x}°, y ${y}°, z ${z}°.${movie ? ' Saved views (start, Fly to view) include this turn.' : ''}`; };
function stopMovie() { if (movieStop) { const f = movieStop; movieStop = null; f(); } }
function moviePanel() {
  const m = M(), L = movieLength(m), clear = m.bg === 'clear', vfmt = recordFormat(clear), out = movieOutput(m), fmt = out === 'png' ? { ext: 'png' } : vfmt;
  const num = (i, k, v, label, unit, attrs = '') => `<label>${label}${unit ? ` <span class="unit">${unit}</span>` : ''}<input type="number" data-mvf="${i}.${k}" value="${v}" ${attrs}></label>`;
  const step = (s, i) => {
    const T = STEP_TYPES[s.type];
    const fields = s.type === 'turn' ? num(i, 'angle', s.angle, 'Angle', '°', 'step="15"')
      : s.type === 'tilt' ? num(i, 'angle', s.angle, 'Angle', '°', 'step="5"')
      : s.type === 'zoom' ? num(i, 'factor', s.factor, 'Zoom', '×', 'step="0.25" min="0.1"')
      : s.type === 'fly' ? `<label>View<span class="hint" style="display:block;margin:4px 0">${s.view ? 'Saved.' : 'Not set yet.'} Set up the 3D view, then:</span><button class="ghost small" data-mv="setview" data-i="${i}">Use the view on screen</button></label>`
      : '';
    return `<div class="mvstep ${movieNow === i ? 'now' : ''}" title="${T.help}"><header><span class="num">${i + 1}</span>${T.label}<span class="sp"></span>
      <button class="ghost" data-mv="up" data-i="${i}" title="Earlier" ${i ? '' : 'disabled'}>↑</button><button class="ghost" data-mv="down" data-i="${i}" title="Later" ${i < m.steps.length - 1 ? '' : 'disabled'}>↓</button><button class="ghost" data-mv="del" data-i="${i}" title="Remove">✕</button></header>
      <div class="grid2">${fields}${num(i, 'dur', s.dur, 'Time', 's', 'step="0.5" min="0.1"')}</div></div>`;
  };
  const busy = !!movieStop;
  return `<div class="wtitle">Make a movie</div>
    <p class="hint">Plays the model in the 3D view: turn it, tilt it, zoom in, fly to views you choose, and build it up block by block. Set up the 3D view as you like (drag to turn, scroll to zoom, Exact parts or Simple, colors in Style), add steps, preview, then record a video.</p>
    ${state.asm ? '' : `<div class="simplecif">There's no model yet. Build one, or load a demo, in the Model builder.<br><button class="ghost small" data-mv="builder">← Model builder</button></div>`}
    <div class="lbl">Position the model</div>
    <div class="mvpos">
      ${turnControls('mv', 'mvAngles')}
    </div>
    <div class="lbl">Start</div>
    <div class="row"><button class="ghost small" data-mv="start">Start from the view on screen</button>${m.start ? '<button class="ghost small" data-mv="unstart" title="Start from whatever view is on screen when the movie plays">✕ Clear</button>' : ''}</div>
    <p class="hint">${m.start ? 'The movie starts from a saved view.' : 'The movie starts from whatever view is on screen.'}</p>
    <div class="lbl">Steps</div>
    ${m.steps.length ? m.steps.map(step).join('') : '<p class="hint">No steps yet: add some below, or pick a ready-made movie.</p>'}
    <div class="mvadd">${Object.entries(STEP_TYPES).map(([k, t]) => `<button class="ghost" data-mv="add" data-t="${k}" title="${t.help}">+ ${t.label}</button>`).join('')}</div>
    <div class="lbl">Labels and captions</div>
    ${labelRows()}
    <div class="mvadd"><button class="ghost" data-mv="lab" data-t="caption" title="Text at a fixed place on screen: a title, an explanation">+ Caption</button><button class="ghost" data-mv="lab" data-t="nodes" title="A label on every node (its name, or your text)">+ Label nodes</button>${state.asm?.linker ? '<button class="ghost" data-mv="lab" data-t="linkers" title="A label on every linker">+ Label linkers</button>' : ''}<button class="ghost" data-mv="labpick" title="Click one block in the 3D view to label it">+ Label one block…</button></div>
    ${labelPicking ? '<div class="simplecif">Click a block in the 3D view to label it. <button class="ghost small" data-mv="labcancel">Cancel</button></div>' : ''}
    <label>Ready-made movie<select data-mvf="preset"><option value="">Choose…</option>
      <option value="turntable">Turntable: one full turn</option>
      <option value="build">Build it up, then turn</option>
      <option value="zoom">Zoom in, look around, zoom out</option>
      <option value="tour">Tilt, turn and come back</option>
      <option value="clear">Clear all steps</option></select></label>
    <div class="mvplay"><button data-mv="${busy && movieBusy === 'play' ? 'stop' : 'play'}" ${(busy && movieBusy !== 'play') || !state.asm || !m.steps.length ? 'disabled' : ''}>${busy && movieBusy === 'play' ? '■ Stop' : '▶ Preview'}</button>
      <span class="bar"><i id="mvBar"></i></span><span class="hint" id="mvTime">${L.toFixed(1)} s</span></div>
    <div class="mvrec"><div class="lbl">Record a video</div>
      <div class="grid2">
        <label>Resolution<select data-mvf="scale">${[[1, 'Screen size'], [2, '2× (sharper)'], [3, '3×']].map(([v, l]) => `<option value="${v}" ${+m.scale === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Frames per second<select data-mvf="fps">${[24, 30, 60].map(v => `<option value="${v}" ${+m.fps === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <div class="lbl">Background</div>
      <div class="seg small"><button data-mv="bg" data-v="solid" class="${clear ? '' : 'on'}">As on screen</button><button data-mv="bg" data-v="clear" class="${clear ? 'on' : ''}" title="No background: the model alone, to lay over slides or other video">Transparent</button></div>
      ${clear ? `<label>Save as<select data-mvf="out">${vfmt ? `<option value="video" ${out === 'video' ? 'selected' : ''}>WebM video with transparency</option>` : ''}<option value="png" ${out === 'png' ? 'selected' : ''}>PNG frames (ZIP), for video editors</option></select></label>` : ''}
      <label class="crow"><input type="checkbox" data-mvf="grid" ${m.grid !== false ? 'checked' : ''}><span>Show the floor grid</span></label>
      <button class="primary" data-mv="${busy && movieBusy === 'rec' ? 'stop' : 'record'}" ${(busy && movieBusy !== 'rec') || !state.asm || !m.steps.length || !fmt ? 'disabled' : ''}>${busy && movieBusy === 'rec' ? (out === 'png' ? '■ Stop (keep the frames so far)' : '■ Stop recording') : out === 'png' ? '● Save movie frames (PNG)' : `● Record movie (${fmt ? fmt.ext.toUpperCase() : 'not supported here'})`}</button>
      <p class="hint">${out === 'png'
        ? `Draws every frame exactly (${Math.round(L * (+m.fps || 30)) + 1} frames) as a PNG with a transparent background and saves them in a ZIP. Import them into a video editor as an image sequence (After Effects, Premiere Pro, DaVinci Resolve, Motion); the README in the ZIP has the ffmpeg command that makes a ProRes 4444 .mov for Final Cut Pro, Keynote or iMovie.`
        : !fmt ? 'This browser cannot record video; use the Reticublox app, Chrome, Edge or Safari.'
        : `Records the 3D view in real time while the movie plays (${L.toFixed(0)} s), then saves a .${fmt.ext} file.${clear ? ' The background is transparent: the WebM keeps it in Chrome, Edge, web pages, DaVinci Resolve and OBS. For Keynote, PowerPoint or Final Cut, save PNG frames instead.' : fmt.ext === 'webm' ? ' WebM plays in browsers and VLC; for PowerPoint or Keynote, convert it to MP4.' : ''} Keep this window in front while it records.`}</p>
    </div>`;
}
function labelRows() {
  const L = M().labels;
  if (!L.length) return '<p class="hint">Label the nodes or linkers (with their names, or your own text such as a chemical name), one block you click, or add a caption. Labels follow the model as it turns and builds up, and are in the recorded video.</p>';
  const types = state.asm ? Object.keys(state.asm.nodes || {}) : [];
  return L.map((l, i) => {
    const title = l.target === 'caption' ? 'Caption' : l.target === 'nodes' ? 'Nodes' : l.target === 'linkers' ? 'Linkers' : `${l.kind === 'edge' ? 'Linker' : 'Node'} (one block)`;
    const auto = l.target === 'caption' ? 'Caption text' : l.target === 'block' ? (blockName({ kind: l.kind, type: l.type }) || 'Label text') : 'Blank: each block’s own name';
    const sel = (k, opts, v) => `<select data-mvl="${i}.${k}">${opts.map(([o, t]) => `<option value="${o}" ${String(v) === String(o) ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
    return `<div class="mvstep mvlab"><header><span class="num">${i + 1}</span>${title}<span class="sp"></span><button class="ghost" data-mv="labdel" data-i="${i}" title="Remove">✕</button></header>
      <label>Text<input type="text" data-mvl="${i}.text" value="${esc(l.text || '')}" placeholder="${esc(auto)}" spellcheck="false"></label>
      <div class="grid2">
        ${l.target === 'nodes' && types.length > 1 ? `<label>Which nodes${sel('type', [['', 'All'], ...types.map(t => [t, `Node ${t}`])], l.type || '')}</label>` : ''}
        ${l.target === 'caption' ? `<label>Where${sel('pos', [['top', 'Top'], ['bottom', 'Bottom'], ['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right'], ['center', 'Middle']], l.pos || 'bottom')}</label>` : ''}
        <label>Size${sel('size', [['S', 'Small'], ['M', 'Medium'], ['L', 'Large'], ['XL', 'Extra large']], l.size || 'M')}</label>
        <label>Show from <span class="unit">s</span><input type="number" data-mvl="${i}.from" value="${l.from ?? ''}" placeholder="start" min="0" step="0.5"></label>
        <label>Until <span class="unit">s</span><input type="number" data-mvl="${i}.to" value="${l.to ?? ''}" placeholder="end" min="0" step="0.5"></label>
      </div>
      <label class="crow"><input type="checkbox" data-mvl="${i}.sub" ${l.sub !== false ? 'checked' : ''}><span>Chemical subscripts (Zn4O(CO2)6 → Zn₄O(CO₂)₆)</span></label></div>`;
  }).join('');
}
const MOVIE_PRESETS = {
  turntable: () => [{ type: 'turn', angle: 360, dur: 10 }],
  build: () => [{ type: 'build', dur: 10 }, { type: 'pause', dur: 1 }, { type: 'turn', angle: 360, dur: 8 }],
  zoom: () => [{ type: 'zoom', factor: 2.5, dur: 3 }, { type: 'turn', angle: 90, dur: 4 }, { type: 'pause', dur: 1 }, { type: 'turn', angle: -90, dur: 4 }, { type: 'zoom', factor: 0.4, dur: 3 }],
  tour: () => [{ type: 'tilt', angle: 35, dur: 3 }, { type: 'turn', angle: 180, dur: 6 }, { type: 'tilt', angle: -60, dur: 4 }, { type: 'turn', angle: 180, dur: 6 }, { type: 'tilt', angle: 25, dur: 3 }],
};
function movieTick(t, L) {
  const bar = $('#mvBar'), tm = $('#mvTime');
  if (bar) bar.style.width = `${(100 * t / (L || 1)).toFixed(1)}%`;
  if (tm) tm.textContent = `${t.toFixed(1)} / ${L.toFixed(1)} s`;
  // highlight the step being played
  let acc = 0, now = -1;
  M().steps.forEach((s, i) => { if (now < 0 && t < acc + (+s.dur || 0)) now = i; acc += +s.dur || 0; });
  if (now !== movieNow) { movieNow = now; $$('.mvstep').forEach((el, i) => el.classList.toggle('now', i === now)); }
}
/** What a recording saves: 'video', or 'png' frames (transparent background, when chosen or when this browser can't record WebM). */
const movieOutput = m => (m.bg === 'clear' && (m.out === 'png' || !recordFormat(true)) ? 'png' : 'video');
function movieDone() { movieStop = null; movieBusy = ''; movieNow = -1; renderWizard(); }
$('#wizard').addEventListener('click', e => {
  const b = e.target.closest('[data-mv]'); if (!b || state.section !== 'movies') return;
  const m = M(), i = +b.dataset.i;
  switch (b.dataset.mv) {
    case 'builder': state.section = 'builder'; save(); applyUi(); renderWizard(); refreshView(); return;
    case 'start': m.start = viewer.getView(); break;
    case 'axis': viewer.lookAlong(b.dataset.a); m.rot = null; break;
    case 'unturn': viewer.setModelRotation(null); m.rot = null; break;
    case 'lab': m.labels.push({ target: b.dataset.t, text: b.dataset.t === 'caption' ? (state.cif?.name && state.builder === 'cif' ? state.cif.name : '') : '', pos: 'bottom', size: b.dataset.t === 'caption' ? 'L' : 'M', from: '', to: '', sub: true }); break;
    case 'labdel': m.labels.splice(i, 1); break;
    case 'labpick':
      if (state.view !== 'assembly') { state.view = 'assembly'; refreshView(); }
      labelPicking = true;
      viewer.onBlockPick = blk => {
        labelPicking = false; viewer.onBlockPick = null;
        M().labels.push({ target: 'block', blockId: blk.id, kind: blk.kind, type: blk.type || null, text: '', size: 'M', from: '', to: '', sub: true });
        save(); renderWizard(); applyMovieLabels();
      };
      break;
    case 'labcancel': labelPicking = false; viewer.onBlockPick = null; break;
    case 'unstart': m.start = null; break;
    case 'add': { const t = b.dataset.t; m.steps.push({ type: t, ...STEP_TYPES[t].defaults, ...(t === 'fly' ? { view: viewer.getView() } : {}) }); break; }
    case 'setview': m.steps[i].view = viewer.getView(); break;
    case 'del': m.steps.splice(i, 1); break;
    case 'up': if (i > 0) [m.steps[i - 1], m.steps[i]] = [m.steps[i], m.steps[i - 1]]; break;
    case 'down': if (i < m.steps.length - 1) [m.steps[i + 1], m.steps[i]] = [m.steps[i], m.steps[i + 1]]; break;
    case 'play':
      if (state.view !== 'assembly') { state.view = 'assembly'; refreshView(); }
      movieBusy = 'play';
      movieStop = playMovie(viewer, m, { onTick: movieTick, onEnd: movieDone });
      break;
    case 'stop': stopMovie(); return;
    case 'bg': m.bg = b.dataset.v; break;
    case 'record': {
      if (state.view !== 'assembly') { state.view = 'assembly'; refreshView(); }
      movieBusy = 'rec';
      const name = `${safeName((state.builder === 'cif' && state.cif?.name) || (W.net ? `${W.net} model` : 'reticublox'))}-movie`;
      const png = movieOutput(m) === 'png';
      const job = png ? renderFrames(viewer, m, { scale: +m.scale || 1, fps: +m.fps || 30, grid: m.grid !== false, name, onTick: movieTick })
        : recordMovie(viewer, m, { scale: +m.scale || 1, fps: +m.fps || 30, grid: m.grid !== false, transparent: m.bg === 'clear', onTick: movieTick });
      let stoppedEarly = false;
      movieStop = () => { stoppedEarly = true; job.stop(); }; // stopping early keeps the video (or frames) so far
      status(png ? 'Drawing frames…' : 'Recording…');
      const opts = { scale: +m.scale || 1, fps: +m.fps || 30, grid: m.grid !== false, name, onTick: movieTick };
      job.catch(err => {
        // a transparent WebM came out empty (this computer's VP9 encoder can't do it): draw PNG frames instead
        if (!err?.empty || m.bg !== 'clear' || stoppedEarly) throw err;
        status('Drawing frames…');
        setWarnings(['This computer could not record a WebM video with transparency, so the movie was saved as transparent PNG frames (ZIP) instead. Choose “Save as → PNG frames” to go straight to them next time.']);
        const again = renderFrames(viewer, m, opts);
        movieStop = () => again.stop();
        return again;
      })
        .then(({ blob, ext }) => { downloadBlob(blob, `${name}.${ext}`); status('Ready'); })
        .catch(err => { status('Ready'); setWarnings([`Recording failed: ${err.message}`]); })
        .finally(movieDone);
      break;
    }
    default: return;
  }
  save(); renderWizard(); applyMovieLabels();
});
// ±1° turns: press once for one degree, hold to keep turning (no re-render, so the button stays under the finger)
function holdToTurn(host, attr, ok, setRot, anglesId) {
  let timer = null;
  const turn = b => { setRot(viewer.turnModel(b.dataset[attr], +b.dataset.d)); const el = $('#' + anglesId); if (el) el.textContent = anglesText(); };
  const end = () => { if (timer) { clearTimeout(timer); clearInterval(timer); timer = null; save(); } };
  const sel = `[data-${attr.replace(/rot$/, '')}rot]`;
  host.addEventListener('pointerdown', e => {
    const b = e.target.closest(sel); if (!b || !ok()) return;
    e.preventDefault(); end(); turn(b);
    timer = setTimeout(() => { timer = setInterval(() => turn(b), 50); }, 400);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) host.addEventListener(ev, end);
  host.addEventListener('keydown', e => { const b = e.target.closest?.(sel); if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); turn(b); save(); } });
}
holdToTurn($('#wizard'), 'mvrot', () => state.section === 'movies' && !movieStop, q => { M().rot = q; }, 'mvAngles');

// ---------------- Position panel (Model builder): turn the model, or look along an axis ----------------
function renderPosPanel() {
  const el = $('#posPanel'); if (!el) return;
  $('#posBtn').classList.toggle('on', !el.hidden);
  if (el.hidden) return;
  el.innerHTML = `<header><b>Position the model</b><button class="ghost" data-pp="close" title="Close">✕</button></header>
    <div class="mvpos bare">${turnControls('pp', 'ppAngles')}</div>
    <p class="hint">Turns the model on screen only; the parts to print don't change. Saved images use this view.</p>`;
}
$('#posBtn').addEventListener('click', () => { $('#posPanel').hidden = !$('#posPanel').hidden; renderPosPanel(); });
$('#posPanel').addEventListener('click', e => {
  const b = e.target.closest('[data-pp]'); if (!b) return;
  switch (b.dataset.pp) {
    case 'close': $('#posPanel').hidden = true; break;
    case 'axis': viewer.lookAlong(b.dataset.a); state.turn = null; break;
    case 'unturn': viewer.setModelRotation(null); state.turn = null; break;
    default: return;
  }
  save(); renderPosPanel();
});
holdToTurn($('#posPanel'), 'pprot', () => state.section !== 'movies', q => { state.turn = q; }, 'ppAngles');
// label fields: text updates as you type; the rest on change
const labelField = (el, final) => {
  const [i, k] = el.dataset.mvl.split('.'), l = M().labels[+i]; if (!l) return;
  l[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value;
  applyMovieLabels();
  if (final) { save(); if (el.tagName === 'SELECT' || el.type === 'checkbox') renderWizard(); }
};
$('#wizard').addEventListener('input', e => { if (e.target.dataset?.mvl && e.target.type === 'text') labelField(e.target, false); });
$('#wizard').addEventListener('change', e => { if (e.target.dataset?.mvl) labelField(e.target, true); });
$('#wizard').addEventListener('change', e => {
  const el = e.target, f = el.dataset?.mvf; if (!f || state.section !== 'movies') return;
  const m = M();
  if (f === 'preset') { if (el.value) m.steps = el.value === 'clear' ? [] : MOVIE_PRESETS[el.value](); }
  else if (f === 'scale' || f === 'fps') m[f] = +el.value;
  else if (f === 'grid') m.grid = el.checked;
  else if (f === 'out') m.out = el.value;
  else { const [i, k] = f.split('.'); if (m.steps[+i]) m.steps[+i][k] = +el.value; }
  save(); renderWizard();
});

/** Ask for a name in a small dialog (window.prompt does not work in the desktop app) → Promise<string | null>. */
function askText(label, value = '', ok = 'Save') {
  return new Promise(resolve => {
    const d = document.createElement('dialog');
    d.className = 'askdlg';
    d.innerHTML = `<form method="dialog"><label>${esc(label)}<input type="text" value="${esc(value)}" required></label><div class="askbtns"><button type="button" class="askno">Cancel</button><button value="ok" class="primary">${esc(ok)}</button></div></form>`;
    document.body.append(d);
    const inp = d.querySelector('input');
    d.querySelector('.askno').addEventListener('click', () => d.close(''));
    d.addEventListener('close', () => { const v = d.returnValue === 'ok' ? inp.value.trim() : ''; d.remove(); resolve(v || null); });
    d.showModal(); inp.select();
  });
}
// ---------------- Sessions: everything you've done, saved to a file or kept in this browser ----------------
// A session is a snapshot of all the saved settings (the build, the parts, the movie, styles, print settings…)
// plus the camera. Opening one puts it in place of the current work and reloads the page, which rebuilds
// everything the way it does at start-up. This browser keeps a history: each visit is autosaved (the last
// AUTO_KEEP visits), and sessions saved by name stay until they are deleted.
const SESSION_KEYS = ['parts', 'print', 'asm', 'wiz', 'builder', 'ui', 'section', 'movie', 'cif', 'asmLook', 'stack', 'style', 'projection', 'imgFmt', 'imgScale', 'rcsrNets', 'turn'];
const AUTO_KEEP = 10;
const visitId = 'auto-' + Date.now().toString(36);
function sessionSummary() {
  const what = state.builder === 'cif' && state.cif ? state.cif.name : state.asm?.title && state.asm.net === W.net ? state.asm.title : W.net ? `${W.net} net` : 'Nothing built yet';
  const n = state.parts.length;
  return `${what}${n ? ` · ${n} part${n > 1 ? 's' : ''}` : ''}${state.movie?.steps?.length && state.section === 'movies' ? ' · movie' : ''}`;
}
function makeSession(name) {
  const data = {};
  for (const k of SESSION_KEYS) { try { const v = localStorage.getItem('reticublox:' + k); if (v != null) data[k] = JSON.parse(v); } catch { /* skip */ } }
  if (state.cif && !state.cif.text && cifTextMem) data.cif = { ...data.cif, text: cifTextMem }; // a large CIF: the file keeps it
  let view = null; try { view = viewer?.getView(); } catch { /* no view yet */ }
  return { format: 'reticublox-session', version: 1, name, summary: sessionSummary(), time: new Date().toISOString(), data, view };
}
const hasWork = () => !!(state.asm || state.cif || W.net || state.parts.length);
const sessionIndex = async () => (await idb.get('sessions')) || [];
async function keepSession(id, sess, kind) {
  const list = (await sessionIndex()).filter(e => e.id !== id);
  list.unshift({ id, kind, name: sess.name, summary: sess.summary, time: sess.time });
  const autos = list.filter(e => e.kind === 'auto'), drop = autos.slice(AUTO_KEEP);
  await idb.set('session:' + id, sess);
  for (const e of drop) await idb.set('session:' + e.id, null);
  await idb.set('sessions', list.filter(e => !drop.includes(e)));
}
let autoTimer = null, autoLast = '';
function autosaveSoon() { clearTimeout(autoTimer); autoTimer = setTimeout(autosaveNow, 2000); }
async function autosaveNow() {
  clearTimeout(autoTimer); autoTimer = null;
  if (!hasWork()) return;
  try {
    const sess = makeSession('Autosave'), key = JSON.stringify(sess.data);
    if (key === autoLast) return;
    if (!autoLast) { // a new visit: no new entry until something changes from the last one saved
      const last = (await sessionIndex()).find(e => e.kind === 'auto' && e.id !== visitId);
      const prev = last && await idb.get('session:' + last.id);
      if (prev && JSON.stringify(prev.data) === key) { autoLast = key; return; }
    }
    autoLast = key;
    await keepSession(visitId, sess, 'auto');
  } catch (e) { console.warn('autosave', e); }
}
/** Put session sess in place of the current work (the current work is autosaved first). */
async function openSession(sess) {
  if (sess?.format === 'reticublox-package') { await loadPackage(sess); return; } // a build package works here too
  if (sess?.format !== 'reticublox-session' || !sess.data) throw new Error('This is not a Reticublox session file.');
  await autosaveNow();
  const old = {};
  for (const k of SESSION_KEYS) old[k] = localStorage.getItem('reticublox:' + k);
  try {
    for (const k of SESSION_KEYS) {
      if (k in sess.data) localStorage.setItem('reticublox:' + k, JSON.stringify(sess.data[k]));
      else localStorage.removeItem('reticublox:' + k);
    }
    localStorage.setItem('reticublox:restoreView', JSON.stringify(sess.view || null));
  } catch (e) {
    for (const [k, v] of Object.entries(old)) { try { if (v == null) localStorage.removeItem('reticublox:' + k); else localStorage.setItem('reticublox:' + k, v); } catch { /* */ } }
    throw new Error(/quota/i.test(e.name + e.message) ? 'it is too large for this browser\'s storage' : e.message);
  }
  autoLast = ''; window.onbeforeunload = null;
  location.reload();
}
const sessIn = Object.assign(document.createElement('input'), { type: 'file', hidden: true }); // a session or package (.json), or a .cif (no accept filter: see fileIn)
document.body.append(sessIn);
sessIn.addEventListener('change', async () => {
  const f = sessIn.files[0]; if (!f) return;
  if (hasExt(f, '.cif')) return openCifFile(f);
  try { status('Opening session…'); await openSession(parseJsonFile(await f.text(), 'session')); }
  catch (e) { status('Ready'); setWarnings([`Could not open ${f.name}: ${e.message}`]); }
});
{
  const menu = $('#sessionMenu'), btn = menu.querySelector('button'), drop = menu.querySelector('.sessdrop');
  const when = t => { const d = new Date(t); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); };
  const row = e => `<div class="srow"><button class="sact" data-sess="open" data-id="${esc(e.id)}" title="Open this session in place of the current work"><b>${esc(e.kind === 'auto' ? (e.summary || 'Autosave').split(' · ')[0] : e.name)}</b><small>${esc([when(e.time), ...(e.kind === 'auto' ? (e.summary || '').split(' · ').slice(1) : [e.summary || '']), ...(e.id === visitId ? ['now'] : [])].filter(Boolean).join(' · '))}</small></button>`
    + `<button class="sicon" data-sess="dl" data-id="${esc(e.id)}" title="Save it to a file">⤓</button><button class="sicon" data-sess="del" data-id="${esc(e.id)}" title="Delete it from this browser">✕</button></div>`;
  async function fill() {
    const list = await sessionIndex(), saved = list.filter(e => e.kind !== 'auto'), autos = list.filter(e => e.kind === 'auto');
    drop.innerHTML = `<button class="sact" data-sess="save"><b>💾&nbsp; Save session to a file…</b><small>A .reticublox-session.json file you can keep, copy or share</small></button>`
      + `<button class="sact" data-sess="openfile"><b>📂&nbsp; Open a session file…</b><small>Also opens build packages (.reticublox.json)</small></button>`
      + `<button class="sact" data-sess="keep"><b>⭐&nbsp; Save in this browser…</b><small>Kept under a name in this browser's history</small></button>`
      + `<button class="sact" data-sess="new"><b>🆕&nbsp; Start over</b><small>A clean slate (the current work stays in the history)</small></button><hr>`
      + `<h4>Saved in this browser</h4>${saved.map(row).join('') || '<div class="sempty">None yet: use ⭐ Save in this browser.</div>'}`
      + `<h4>Recent visits (autosaved)</h4>${autos.map(row).join('') || '<div class="sempty">Your work is autosaved here as you go.</div>'}`
      + `<div class="sempty">The history stays in this browser on this computer only. To move work to another computer, save it to a file.</div>`;
  }
  const show = async on => { if (on) { await autosaveNow(); await fill(); } drop.hidden = !on; btn.setAttribute('aria-expanded', on); };
  btn.addEventListener('click', e => { e.stopPropagation(); show(drop.hidden); });
  document.addEventListener('click', e => { if (!menu.contains(e.target)) show(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') show(false); });
  const dlSession = sess => downloadBlob(new Blob([JSON.stringify(sess)], { type: 'application/json' }), `${safeName(sess.name || 'session')}.reticublox-session.json`);
  const defName = () => (state.builder === 'cif' && state.cif?.name) || (state.asm?.net === W.net && state.asm?.title) || (W.net ? `${W.net} model` : 'Reticublox session');
  drop.addEventListener('click', async e => {
    const b = e.target.closest('[data-sess]'); if (!b) return;
    e.stopPropagation();
    const act = b.dataset.sess, id = b.dataset.id;
    try {
      if (act === 'save') { show(false); const name = await askText('Name for this session file:', defName()); if (name) dlSession(makeSession(name)); }
      else if (act === 'openfile') { show(false); sessIn.value = ''; sessIn.click(); }
      else if (act === 'keep') {
        show(false); const name = await askText('Save in this browser as:', defName()); if (!name) return;
        await keepSession('saved-' + Date.now().toString(36), makeSession(name), 'saved'); status(`Saved “${name}” in this browser`);
      } else if (act === 'new') {
        show(false);
        if (!confirm('Start over with a clean slate? Your current work stays in Session ▸ Recent visits.')) return;
        await openSession({ format: 'reticublox-session', version: 1, data: { ui: state.ui, print: state.P, projection: store.get('projection', 'persp'), rcsrNets: store.get('rcsrNets', {}) } });
      } else if (act === 'open') {
        const sess = await idb.get('session:' + id); if (!sess) throw new Error('it is no longer in this browser');
        show(false); status('Opening session…'); await openSession(sess);
      } else if (act === 'dl') { const sess = await idb.get('session:' + id); if (sess) dlSession(sess.kind === 'auto' || sess.name === 'Autosave' ? { ...sess, name: sess.summary?.split(' · ')[0] || 'Autosave' } : sess); }
      else if (act === 'del') {
        const list = await sessionIndex(), ent = list.find(x => x.id === id);
        if (ent?.kind !== 'auto' && !confirm(`Delete “${ent?.name}” from this browser? This cannot be undone.`)) return;
        await idb.set('session:' + id, null); await idb.set('sessions', list.filter(x => x.id !== id));
        if (id === visitId) autoLast = '\u0000'; // this visit is saved again on the next change
        await fill();
      }
    } catch (err) { status('Ready'); setWarnings([`Session: ${err.message}`]); }
  });
}
window.addEventListener('pagehide', () => { if (autoTimer) autosaveNow(); });

// ---------------- Tutorial menu (written or video), in both tabs ----------------
{
  const menu = $('#helpMenu'), btn = menu.querySelector('button'), drop = menu.querySelector('.helpdrop');
  const show = on => { drop.hidden = !on; btn.setAttribute('aria-expanded', on); };
  btn.addEventListener('click', e => { e.stopPropagation(); show(drop.hidden); });
  drop.addEventListener('click', () => show(false));
  document.addEventListener('click', e => { if (!menu.contains(e.target)) show(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') show(false); });
}

// ---------------- Simple / Advanced interface ----------------
// Simple keeps the step-by-step builder, demos, the 3D view and the parts to print; everything marked
// .adv (crystal structures, RCSR nets, packages, editing, style, camera, images, print settings) is hidden.
function applyUi() {
  const movies = state.section === 'movies', simple = state.ui !== 'advanced' && !movies;
  document.body.classList.toggle('movies', movies);
  $$('#section button').forEach(b => { const on = b.dataset.s === state.section; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  if (movies) { state.editing = false; viewer.onPick = null; $('#editBar').hidden = true; if (state.asm) state.view = 'assembly'; }
  viewer.setModelRotation((movies ? state.movie.rot : state.turn) || null); // the movie's turn, or the builder's (Position panel)
  if (movies) $('#posPanel').hidden = true;
  renderPosPanel();
  if (!movies) { labelPicking = false; viewer.onBlockPick = null; }
  applyMovieLabels();
  document.body.classList.toggle('simple', simple);
  $$('#uiMode button').forEach(b => { const on = b.dataset.u === (simple ? 'simple' : 'advanced'); b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  if (simple) { state.editing = false; viewer.onPick = null; $('#editBar').hidden = true; $('#stylePanel').hidden = true; }
}
$('#section').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.s === state.section) return;
  stopMovie();
  state.section = b.dataset.s; save(); applyUi();
  renderWizard(); if (viewer) { keepView = true; try { refreshView(); } finally { keepView = false; } }
});
$('#uiMode').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.u === state.ui) return;
  state.ui = b.dataset.u; save(); applyUi();
  renderWizard(); if (viewer) { keepView = true; try { refreshView(); } finally { keepView = false; } }
});

// ---------------- boot ----------------
(async function boot() {
  viewer = new Viewer($('#viewer'));
  applyUi();
  viewer.setProjection(store.get('projection', 'persp'));
  $$('#projSeg button').forEach(b => b.classList.toggle('on', b.dataset.p === viewer.projection));
  registerCifNet();
  registerRcsrNets();
  if (W.net && !NETS[W.net]) Object.assign(W, freshWiz());
  renderWizard();
  renderParts();
  syncRepsSelect();
  await initManifold();
  status('Loading chemistry toolkit…');
  state.view = state.asm ? 'assembly' : 'block';
  refreshView();
  const rv = store.get('restoreView', null); // the camera of a session just opened
  if (rv) { try { viewer.setView(rv); } catch { /* */ } }
  try { localStorage.removeItem('reticublox:restoreView'); } catch { /* */ }
  try {
    await initRDKit();
    rdkitReady = true;
    status('Ready');
    renderWizard();
  } catch (e) {
    console.error(e);
    status('Chemistry toolkit failed to load — generic blocks still work');
  }
  window.__reticublox = { state, W, analyseNet, buildPatch, slotSpec, GEOMETRIES, loadPackage, viewer, makeSession, openSession, autosaveNow, sessionIndex, fusePlan: () => fusePlanNow };
  autosaveSoon();
})();
