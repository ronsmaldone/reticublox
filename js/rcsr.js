// Reticublox — nets from the Reticular Chemistry Structure Resource (RCSR, rcsr.net).
// Reads a net's data (space group, cell, vertex and edge-centre coordinates) either from text copied
// off a net's page (rcsr.net/nets/… or /layers/…) or from RCSR's data files (3dall.txt, 2dall.txt),
// expands it by the space-group symmetry, joins the vertices into edges, and checks the result
// against RCSR's own coordination sequences. The result is a net in the same form as nets.js NETS.
import { SPACE_GROUPS, SG_ALIASES } from './spacegroups.js';

const NUM = /^-?\d+(\.\d+)?$/;
const isNums = (s, n) => { const t = s.trim().split(/\s+/); return t.length >= n && t.slice(0, n).every(x => NUM.test(x)); };
const nums = s => s.trim().split(/\s+/).map(Number);

/** Parse RCSR text (one pasted page, or a whole 3dall.txt / 2dall.txt) → records. */
export function parseRcsr(text) {
  text = text.replace(/\r/g, '');
  if (/^\s*start\s*$/m.test(text) && /!\s*number of/.test(text)) return parseArchive(text);
  const r = parsePage(text);
  return r ? [r] : [];
}

// ---------------- data files (3dall.txt / 2dall.txt) ----------------
function parseArchive(text) {
  const out = [];
  for (const block of text.split(/^\s*start\s*$/m)) {
    const L = block.split('\n').map(s => s.trim()).filter(s => s !== '');
    if (L.length < 6) continue;
    try { const r = parseArchiveRecord(L); if (r) out.push(r); } catch { /* skip a malformed record */ }
  }
  return out;
}
function parseArchiveRecord(L) {
  let i = 1; // L[0] is RCSR's running number
  const rec = { name: L[i++], names: [], keywords: [], verts: [], edges: [], cs: {} };
  if (!/!/.test(L[i])) rec.embed = L[i++]; // 3D: embed type (1a, 1b…)
  while (i < L.length && /^\d+\s*!/.test(L[i])) {
    const n = parseInt(L[i]), what = L[i].toLowerCase();
    const list = L.slice(i + 1, i + 1 + n);
    if (/number of names/.test(what)) rec.names = list;
    else if (/keywords/.test(what)) rec.keywords = list;
    i += n + 1;
  }
  if (/^\S+\s+\d+$/.test(L[i])) { rec.dim = 3; rec.sg = L[i].split(/\s+/)[0]; i++; }
  else { rec.dim = 2; rec.plane = L[i]; rec.sg = L[i + 1]; i += 2; }
  if (!isNums(L[i], 6)) return null;
  rec.cell = nums(L[i]).slice(0, 6); i++;
  if (/^\d+(\s+\d+)*$/.test(L[i])) rec.nV = parseInt(L[i]); // 3D: number of vertex kinds; 2D: "vertices edges faces"
  // vertex / edge blocks: "label n" followed by a line of three coordinates
  const blocks = [];
  const csLines = []; // [line, index of the last block before it]
  for (; i < L.length; i++) {
    if (/^\S+\s+\d+$/.test(L[i]) && !NUM.test(L[i].split(/\s+/)[0]) && isNums(L[i + 1] || '', 3) && L[i + 1].trim().split(/\s+/).length === 3)
      blocks.push({ label: L[i].split(/\s+/)[0], n: +L[i].split(/\s+/)[1], f: nums(L[i + 1]), at: i });
    else if (isNums(L[i], 11) && L[i].trim().split(/\s+/).length === 11) csLines.push([nums(L[i]).slice(0, 10), blocks.length - 1]);
  }
  splitBlocks(rec, blocks);
  // 3D: one sequence per vertex, in order, after all the blocks; 2D: each follows its vertex
  csLines.forEach(([cs, b], k) => {
    const v = rec.dim === 2 ? rec.verts[b] : rec.verts[k];
    if (v && !rec.cs[v.label]) rec.cs[v.label] = cs;
  });
  return rec;
}
function splitBlocks(rec, blocks) {
  // 3D files list the rec.nV vertices, then the edge centres; 2D files list vertices only
  const nV = rec.nV ?? blocks.length;
  blocks.forEach((b, k) => {
    if (k < nV) rec.verts.push({ label: b.label, cn: b.n, f: b.f });
    else if (rec.dim === 3) rec.edges.push({ label: b.label, f: b.f });
  });
}

// ---------------- text copied from a net's page ----------------
function parsePage(text) {
  const L = text.split('\n').map(s => s.trim()).filter(Boolean);
  const rec = { names: [], keywords: [], verts: [], edges: [], cs: {} };
  const ref = text.match(/rcsr\.net\/(nets|layers)\/([^\s/]+)/);
  if (ref) { rec.name = ref[2]; rec.dim = ref[1] === 'layers' ? 2 : 3; }
  let section = '';
  for (let i = 0; i < L.length; i++) {
    const l = L[i], t = l.split(/\s+/), low = l.toLowerCase();
    if (/^names:/i.test(l)) { rec.names = l.slice(6).split(',').map(s => s.trim()).filter(Boolean); continue; }
    if (/^key words:/i.test(l)) { rec.keywords = l.slice(10).split(',').map(s => s.trim()).filter(Boolean); continue; }
    if (/^embed type/i.test(l) && L[i + 1]) { const v = L[i + 1].split(/\s+/); rec.embed = v[0]; rec.sg = v[1]; rec.dim ??= 3; i++; continue; }
    if (/^2 periodic group/i.test(l) && L[i + 1]) { const v = L[i + 1].split(/\s+/); rec.plane = v[0]; rec.sg = v[1]; rec.dim = 2; i++; continue; }
    if (/^a\s+b\s+c\s+alpha/i.test(l) && L[i + 1] && isNums(L[i + 1], 6)) { rec.cell = nums(L[i + 1]).slice(0, 6); i++; continue; }
    if (/^vertex\s+(cn|coordination)\s+x/i.test(l)) { section = 'v'; continue; }
    if (/^vertex\s+cs1/i.test(l)) { section = 'cs'; continue; }
    if (/^edge\s+x\s+y\s+z/i.test(low)) { section = 'e'; continue; }
    if (/^(vertices|edges|tiling|find occurrences)/i.test(l) || /^tiling\s/i.test(l)) { section = ''; continue; }
    if (section === 'v' && t.length >= 5 && NUM.test(t[1]) && isNums(t.slice(2).join(' '), 3)) rec.verts.push({ label: t[0], cn: +t[1], f: t.slice(2, 5).map(Number) });
    else if (section === 'cs' && t.length >= 11 && isNums(t.slice(1).join(' '), 10)) rec.cs[t[0]] = t.slice(1, 11).map(Number);
    else if (section === 'e' && t.length >= 4 && isNums(t.slice(1).join(' '), 3)) rec.edges.push({ label: t[0], f: t.slice(1, 4).map(Number) });
  }
  if (!rec.name) {
    const first = L.find(l => /^[a-z0-9][\w-]*(-[a-z0-9]+)*$/i.test(l) && !/^(RCSR|HOME)/.test(l));
    rec.name = first || 'net';
  }
  return rec.sg && rec.cell && rec.verts.length ? rec : null;
}

// ---------------- symmetry ----------------
const normSG = s => s.replace(/\((\d)\)/g, '$1').replace(/\s+/g, '');
function groupFor(rec) {
  let k = normSG(rec.sg);
  if (k === 'Pmbm' && rec.plane === 'p4gm') k = 'P4/mbm';
  k = SG_ALIASES[k] || k;
  const g = SPACE_GROUPS[k];
  if (!g) return null;
  const ops = g.ops.split(';').map(parseOp);
  const cen = [[0, 0, 0], ...(g.cen || [])];
  return { key: k, n: g.n, ops: cen.flatMap(c => ops.map(o => ({ R: o.R, t: o.t.map((x, i) => x + c[i]) }))) };
}
function parseOp(s) {
  const R = [], t = [];
  for (const part of s.split(',')) {
    const row = [0, 0, 0];
    let c = 0;
    for (const m of part.matchAll(/([+-]?)(\d+\/\d+|\d*\.?\d+)?\*?([xyz])?/g)) {
      if (!m[0]) continue;
      const sg = m[1] === '-' ? -1 : 1;
      const v = m[2] ? (m[2].includes('/') ? m[2].split('/').reduce((a, b) => a / b) : +m[2]) : 1;
      if (m[3]) row['xyz'.indexOf(m[3])] += sg * (m[2] ? v : 1);
      else c += sg * v;
    }
    R.push(row); t.push(c);
  }
  return { R, t };
}
const applyOp = (o, f) => o.R.map((r, i) => r[0] * f[0] + r[1] * f[1] + r[2] * f[2] + o.t[i]);
const wrap = x => { const y = x - Math.floor(x); return y > 1 - 1e-6 ? 0 : y; };
// RCSR prints 4 decimals: put 0.3333 back to 1/3, 0.4167 to 5/12 …
const snap = x => { const k = Math.round(x * 48); return Math.abs(x - k / 48) < 1.2e-4 ? k / 48 : x; };

/** Cell vectors (rows, Cartesian) from a, b, c, α, β, γ. */
export function cellMatrix([a, b, c, al, be, ga]) {
  const r = Math.PI / 180, ca = Math.cos(al * r), cb = Math.cos(be * r), cg = Math.cos(ga * r), sg = Math.sin(ga * r);
  const cy = (ca - cb * cg) / sg;
  return [[a, 0, 0], [b * cg, b * sg, 0], [c * cb, c * cy, c * Math.sqrt(Math.max(0, 1 - cb * cb - cy * cy))]];
}
const toCart = (M, f) => [0, 1, 2].map(k => f[0] * M[0][k] + f[1] * M[1][k] + f[2] * M[2][k]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function orbit(f0, ops, M) {
  const pts = [];
  for (const o of ops) {
    const p = applyOp(o, f0).map(wrap);
    if (!pts.some(q => periodicDist(p, q, M) < 0.02)) pts.push(p);
  }
  return pts;
}
function periodicDist(p, q, M) {
  const d = p.map((x, i) => { const y = x - q[i]; return y - Math.round(y); });
  return Math.hypot(...toCart(M, d));
}

/**
 * Build a Reticublox net from an RCSR record. Returns { net, report } where net has the NETS shape
 * plus edgeList [{i, j, off}], and report = { ok, csMatch, problems[], vertsPerCell, edgeSpread }.
 */
export function rcsrNet(rec, { maxVerts = 400, debug = null } = {}) {
  const problems = [];
  const g = groupFor(rec);
  if (!g) throw new Error(`Space group ${rec.sg} isn't in Reticublox's table.`);
  const M = cellMatrix(rec.cell);
  const dim = rec.dim;
  const verts = [], cn = {};
  for (const v of rec.verts) {
    cn[v.label] = v.cn;
    for (const f of orbit(v.f.map(snap), g.ops, M)) verts.push({ t: v.label, f });
  }
  if (verts.length > maxVerts) throw new Error(`${rec.name} has ${verts.length} vertices per cell, too many to build as a model (limit ${maxVerts}).`);
  const cart = verts.map(v => toCart(M, v.f));
  // a layer (2D) is periodic along two cell axes; RCSR uses c = 10 for the third, sometimes b or a
  const thick = dim === 2 ? [2, 0, 1].filter(k => verts.every(v => Math.abs(v.f[k] - verts[0].f[k]) < 1e-6)).sort((x, y) => rec.cell[y] - rec.cell[x])[0] ?? 2 : -1;
  const lattice = r => { const out = []; for (const a of r) for (const b of r) for (const c of r) { const o = [a, b, c]; if (thick < 0 || o[thick] === 0) out.push(o); } return [...new Set(out.map(String))].map(x => x.split(',').map(Number)); };
  const offs = lattice([-1, 0, 1]);
  // vertex j and lattice offset m with f_j + m ≈ q, via a hash of the wrapped positions
  const G = 100, grid = new Map(), gkey = f => f.map(x => ((Math.round(wrap(x) * G) % G) + G) % G).join(',');
  verts.forEach((v, j) => { const k = gkey(v.f); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(j); });
  const findVert = (q, tol = 0.03) => {
    const base = q.map(x => Math.round(wrap(x) * G));
    if (tol > 0.05) { // loose: the nearest vertex within tol
      let best = null;
      verts.forEach((v, j) => {
        const d = q.map((x, i) => x - v.f[i]), m = d.map(Math.round), e = Math.hypot(...toCart(M, d.map((x, i) => x - m[i])));
        if (e < tol && (!best || e < best.e)) best = { j, m, e };
      });
      return best;
    }
    for (const da of [0, -1, 1]) for (const db of [0, -1, 1]) for (const dc of [0, -1, 1]) {
      const k = [base[0] + da, base[1] + db, base[2] + dc].map(x => ((x % G) + G) % G).join(',');
      for (const j of grid.get(k) || []) {
        const d = q.map((x, i) => x - verts[j].f[i]), m = d.map(Math.round);
        if (Math.hypot(...toCart(M, d.map((x, i) => x - m[i]))) < tol) return { j, m };
      }
    }
    return null;
  };
  const edges = new Map();
  const addEdge = (i, j, off) => {
    const k1 = `${i},${j},${off}`, k2 = `${j},${i},${off.map(x => -x)}`;
    if (!edges.has(k1) && !edges.has(k2)) edges.set(k1, { i, j, off });
  };
  const firstOf = {};
  verts.forEach((v, i) => { firstOf[v.t] ??= i; });
  const labs = Object.keys(firstOf);
  const canon = (i, j, off) => {
    const k1 = `${i},${j},${off}`, k2 = `${j},${i},${off.map(x => -x)}`;
    return k1 < k2 ? [k1, { i, j, off }] : [k2, { i: j, j: i, off: off.map(x => -x) }];
  };
  const degOf = members => Object.fromEntries(labs.map(l => [l, members.reduce((s, e) => s + (e.i === firstOf[l]) + (e.j === firstOf[l]), 0)]));
  const csOk = list => labs.every(l => !rec.cs[l] || coordSeq(verts.length, list, firstOf[l], 10).join() === rec.cs[l].join());
  /** Pick one option per group so every vertex gets its coordination number and RCSR's sequences. */
  const choose = (groups, optional) => {
    let best = null, steps = 0;
    const dfs = (k, chosen, deg) => {
      if (best || ++steps > 50000) return;
      const full = labs.every(l => deg[l] === cn[l]);
      if (full && (optional || k === groups.length)) { const list = chosen.flatMap(o => o.members); if (csOk(list)) best = list; return; }
      if (k === groups.length) return;
      for (const o of groups[k]) {
        if (!labs.every(l => deg[l] + o.deg[l] <= cn[l])) continue;
        const d2 = {}; for (const l of labs) d2[l] = deg[l] + o.deg[l];
        dfs(k + 1, [...chosen, o], d2);
        if (best) return;
      }
      if (optional) dfs(k + 1, chosen, deg);
    };
    dfs(0, [], Object.fromEntries(labs.map(l => [l, 0])));
    return best;
  };
  // Vertices only: sort the short vertex–vertex contacts into symmetry classes, then take the set of
  // classes that gives every vertex its RCSR coordination number and reproduces RCSR's coordination
  // sequences, preferring shorter contacts. (Distances alone mislead: in kgd the 3-c vertices are as
  // far from each other as from their 6-c neighbours.)
  const byContacts = () => {
    const big = lattice([-2, -1, 0, 1, 2]);
    const contacts = new Map(); // canonical key → { i, j, off, d }
    for (const lab of Object.keys(firstOf)) {
      const i = firstOf[lab], c = [];
      verts.forEach((w, j) => { for (const o of big) { if (i === j && !o.some(Boolean)) continue; c.push({ j, off: o, d: dist(cart[i], toCart(M, w.f.map((x, k) => x + o[k]))) }); } });
      c.sort((x, y) => x.d - y.d);
      // look well past the nearest neighbours: real edges can be longer than non-bonded contacts
      const lim = Math.max(c[Math.min(c.length - 1, cn[lab] + 12)]?.d ?? 0, 1.8 * (c[0]?.d ?? 0)) + 1e-3;
      for (const e of c) if (e.d <= lim) { const [k, v] = canon(i, e.j, e.off); if (!contacts.has(k)) contacts.set(k, { ...v, d: e.d }); }
    }
    // symmetry classes of contacts
    const orbits = [], seen = new Set();
    for (const [k0, e0] of contacts) {
      if (seen.has(k0)) continue;
      const members = new Map();
      const p = verts[e0.i].f, q = verts[e0.j].f.map((x, k) => x + e0.off[k]);
      for (const o of g.ops) {
        const A = findVert(applyOp(o, p)), B = findVert(applyOp(o, q));
        if (!A || !B) continue;
        const [k, v] = canon(A.j, B.j, B.m.map((x, t) => x - A.m[t]));
        members.set(k, v);
      }
      for (const k of members.keys()) seen.add(k);
      const deg = {};
      for (const lab of Object.keys(firstOf)) {
        const r = firstOf[lab];
        deg[lab] = [...members.values()].reduce((s, e) => s + (e.i === r) + (e.j === r), 0);
      }
      orbits.push({ d: e0.d, members: [...members.values()], deg });
    }
    orbits.sort((x, y) => x.d - y.d);
    if (debug) debug.orbits = orbits.map(o => ({ d: +o.d.toFixed(4), n: o.members.length, deg: o.deg }));
    return choose(orbits.map(o => [o]), true);
  };
  let best = null;
  if (rec.edges.length) {
    // Each edge centre joins a pair of vertices placed symmetrically about it, usually the closest
    // pair; but sometimes two edges cross at one centre, or the closest pair isn't bonded. So list the
    // pairs about each centre by distance and take the choice that matches RCSR's net.
    const edgeGroups = loose => rec.edges.map(e => {
      const levels = new Map();
      for (const ef of orbit(e.f.map(snap), g.ops, M)) {
        const ec = toCart(M, ef);
        verts.forEach((v, i) => {
          for (const o of offs) {
            const p = v.f.map((x, k) => x + o[k]), d = dist(toCart(M, p), ec);
            if (d < 0.05 || d > 3) continue;
            // RCSR's printed edge centres can sit a little off the true midpoint in low-symmetry embeddings
            const hit = findVert(p.map((x, k) => 2 * ef[k] - x), loose ? 0.2 : 0.03);
            if (!hit) continue;
            const lk = Math.round(d * 500);
            if (!levels.has(lk)) levels.set(lk, new Map());
            const [ck, ce] = canon(i, hit.j, hit.m.map((x, k) => Math.round(x - o[k])));
            levels.get(lk).set(ck, ce);
          }
        });
      }
      const opts = [...levels.entries()].sort((x, y) => x[0] - y[0]).slice(0, 8).map(([, m]) => ({ members: [...m.values()] }));
      for (const o of opts) o.deg = degOf(o.members);
      return opts;
    });
    let groups = edgeGroups(false);
    best = groups.every(o => o.length) ? choose(groups, false) : null;
    if (!best) { groups = edgeGroups(true); best = groups.every(o => o.length) ? choose(groups, false) : null; }
  }
  // no edge centres (2D files), or they don't fit the vertices: work from the vertices alone
  if (!best && Object.keys(rec.cs).length) best = byContacts();
  if (best) for (const e of best) addEdge(e.i, e.j, e.off);
  else problems.push('no set of edges gives every vertex its coordination number and RCSR\'s coordination sequences');
  const edgeList = [...edges.values()];
  // coordination check
  const deg = new Array(verts.length).fill(0);
  for (const e of edgeList) { deg[e.i]++; deg[e.j]++; }
  verts.forEach((v, i) => { if (deg[i] !== cn[v.t]) problems.push(`vertex ${v.t} has ${deg[i]} edges, RCSR says ${cn[v.t]}`); });
  // edge lengths
  const lens = edgeList.map(e => dist(cart[e.i], toCart(M, verts[e.j].f.map((x, k) => x + e.off[k]))));
  const mean = lens.reduce((s, x) => s + x, 0) / (lens.length || 1);
  const edgeSpread = lens.length ? (Math.max(...lens) - Math.min(...lens)) / mean : 0;
  // coordination sequences against RCSR's
  let csMatch = null;
  if (!problems.length && Object.keys(rec.cs).length) {
    csMatch = true;
    const firstOf = {};
    verts.forEach((v, i) => { firstOf[v.t] ??= i; });
    for (const [label, want] of Object.entries(rec.cs)) {
      if (firstOf[label] === undefined) continue;
      const got = coordSeq(verts.length, edgeList, firstOf[label], 10);
      if (got.join() !== want.join()) { csMatch = false; problems.push(`vertex ${label}: coordination sequence ${got.slice(0, 5).join(' ')}… differs from RCSR's ${want.slice(0, 5).join(' ')}…`); }
    }
  }
  // layers: turn the cell (cyclically, keeping handedness) so the layer lies in the a–b plane
  let cellOut = M;
  if (dim === 2 && thick !== 2) {
    const perm = thick === 1 ? [2, 0, 1] : [1, 2, 0]; // new axis k = old axis perm[k]
    const [a, b, c, al, be, ga] = rec.cell, len = [a, b, c], ang = [al, be, ga]; // ang[k]: between the other two axes
    cellOut = cellMatrix([len[perm[0]], len[perm[1]], len[perm[2]], ang[perm[0]], ang[perm[1]], ang[perm[2]]]);
    for (const v of verts) v.f = perm.map(k => v.f[k]);
    for (const e of edges.values()) e.off = perm.map(k => e.off[k]);
  }
  const title = rec.names[0] && rec.names[0] !== rec.name ? rec.names[0] : `${[...new Set(Object.values(cn))].sort((a, b) => a - b).join(',')}-c net`;
  const net = {
    name: `${rec.name} — ${title}`, title, dim, rcsr: rec.name,
    sg: rec.plane ? `${rec.plane}` : rec.sg.replace(/\((\d)\)/g, (_, d) => String.fromCharCode(0x2080 + +d)),
    cell: cellOut, verts, cn, edgeList, edgeSpread,
    examples: '', note: '', mof: '', cof: '',
    names: rec.names, keywords: rec.keywords,
  };
  return { net, report: { ok: !problems.length, csMatch, problems, vertsPerCell: verts.length, edgesPerCell: edgeList.length, edgeSpread } };
}

/** Coordination sequence (shells 1…n) of vertex s in a periodic graph given as an edge list with cell offsets. */
export function coordSeq(nV, edgeList, s, n) {
  const adj = Array.from({ length: nV }, () => []);
  for (const e of edgeList) { adj[e.i].push([e.j, e.off]); adj[e.j].push([e.i, e.off.map(x => -x)]); }
  const key = (v, o) => `${v}|${o[0]},${o[1]},${o[2]}`;
  const seen = new Set([key(s, [0, 0, 0])]);
  let shell = [[s, [0, 0, 0]]];
  const out = [];
  for (let k = 0; k < n; k++) {
    const next = [];
    for (const [v, o] of shell) for (const [w, d] of adj[v]) {
      const o2 = [o[0] + d[0], o[1] + d[1], o[2] + d[2]], kk = key(w, o2);
      if (!seen.has(kk)) { seen.add(kk); next.push([w, o2]); }
    }
    out.push(next.length);
    shell = next;
  }
  return out;
}
