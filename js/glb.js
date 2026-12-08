// =====================================================================
//  GLB (binary glTF 2.0) writer: a coloured, light mesh for slides and 3D viewers
// =====================================================================
// PowerPoint (Insert → 3D Models), Keynote, Windows 3D Viewer and web pages read GLB. Each colour is one
// primitive with its own material; vertices are shared (indexed) with smooth normals, split at creases.

const CREASE = Math.cos(50 * Math.PI / 180); // faces meeting at a sharper angle keep their own normals

/** sRGB '#rrggbb' → linear RGBA, as glTF's baseColorFactor expects. */
const linear = hex => [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).concat(1);

/**
 * One colour's triangles as an indexed mesh with smooth normals (split where faces meet at a crease).
 * vp: vertex positions (numProp per vertex, xyz first), tris: the triangles' vertex indices (flat, 3 per tri).
 * mapP / mapN take positions / normals to the output frame.
 */
function indexed(vp, np, tris, mapP, mapN) {
  const nTri = tris.length / 3;
  const fn = new Float32Array(nTri * 3); // face normals (area-weighted: not normalised)
  const P = i => [vp[i * np], vp[i * np + 1], vp[i * np + 2]];
  const byVert = new Map(); // vertex → faces using it
  for (let t = 0; t < nTri; t++) {
    const a = P(tris[t * 3]), b = P(tris[t * 3 + 1]), c = P(tris[t * 3 + 2]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    fn[t * 3] = u[1] * v[2] - u[2] * v[1]; fn[t * 3 + 1] = u[2] * v[0] - u[0] * v[2]; fn[t * 3 + 2] = u[0] * v[1] - u[1] * v[0];
    for (let k = 0; k < 3; k++) { const vi = tris[t * 3 + k]; let l = byVert.get(vi); if (!l) byVert.set(vi, l = []); l.push(t); }
  }
  const unit = t => { const x = fn[t * 3], y = fn[t * 3 + 1], z = fn[t * 3 + 2], L = Math.hypot(x, y, z) || 1; return [x / L, y / L, z / L]; };
  const pos = [], nor = [], idx = new Uint32Array(nTri * 3), seen = new Map();
  for (let t = 0; t < nTri; t++) {
    const ft = unit(t);
    for (let k = 0; k < 3; k++) {
      const vi = tris[t * 3 + k];
      let n = [0, 0, 0];
      for (const f of byVert.get(vi)) { const uf = unit(f); if (uf[0] * ft[0] + uf[1] * ft[1] + uf[2] * ft[2] >= CREASE) { n[0] += fn[f * 3]; n[1] += fn[f * 3 + 1]; n[2] += fn[f * 3 + 2]; } }
      const L = Math.hypot(...n) || 1; n = n.map(x => x / L);
      const key = `${vi}|${Math.round(n[0] * 50)}|${Math.round(n[1] * 50)}|${Math.round(n[2] * 50)}`;
      let o = seen.get(key);
      if (o == null) { o = pos.length / 3; seen.set(key, o); pos.push(...mapP(...P(vi))); nor.push(...mapN(...n)); }
      idx[t * 3 + k] = o;
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx };
}

/**
 * groups: [{ color: '#rrggbb', vp, np, tris }] (positions in mm, z up). Returns the GLB file as an ArrayBuffer:
 * metres, y up (glTF's frame), sitting on y = 0 and centred.
 */
export function writeGLB(name, groups) {
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const g of groups) for (let t = 0; t < g.tris.length; t++) { const i = g.tris[t] * g.np; for (let c = 0; c < 3; c++) { const x = g.vp[i + c]; if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; } }
  const cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, z0 = lo[2], mm = 0.001;
  const toPos = (x, y, z) => [(x - cx) * mm, (z - z0) * mm, -(y - cy) * mm]; // z up → y up
  const toNor = (x, y, z) => [x, z, -y];
  const bufs = [], views = [], accessors = [], prims = [], materials = [];
  let off = 0;
  const add = (arr, target) => { views.push({ buffer: 0, byteOffset: off, byteLength: arr.byteLength, target }); bufs.push(arr); off += arr.byteLength; return views.length - 1; };
  for (const g of groups) {
    if (!g.tris.length) continue;
    const m = indexed(g.vp, g.np, g.tris, toPos, toNor), nn = m.nor;
    const vmin = [Infinity, Infinity, Infinity], vmax = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.pos.length; i += 3) for (let c = 0; c < 3; c++) { vmin[c] = Math.min(vmin[c], m.pos[i + c]); vmax[c] = Math.max(vmax[c], m.pos[i + c]); }
    const nV = m.pos.length / 3, small = nV < 65536;
    const idx = small ? Uint16Array.from(m.idx) : m.idx;
    const pv = add(m.pos, 34962), nv = add(nn, 34962), iv = add(idx, 34963);
    if (off % 4) { const pad = new Uint8Array(4 - (off % 4)); bufs.push(pad); off += pad.length; }
    accessors.push({ bufferView: pv, componentType: 5126, count: nV, type: 'VEC3', min: vmin, max: vmax });
    accessors.push({ bufferView: nv, componentType: 5126, count: nV, type: 'VEC3' });
    accessors.push({ bufferView: iv, componentType: small ? 5123 : 5125, count: idx.length, type: 'SCALAR' });
    materials.push({ name: g.name || g.color, pbrMetallicRoughness: { baseColorFactor: linear(g.color), metallicFactor: 0, roughnessFactor: 0.45 } });
    const a = accessors.length;
    prims.push({ attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: materials.length - 1 });
  }
  const json = {
    asset: { version: '2.0', generator: 'Reticublox' },
    scene: 0, scenes: [{ name, nodes: [0] }], nodes: [{ name, mesh: 0 }],
    meshes: [{ name, primitives: prims }], materials, accessors, bufferViews: views, buffers: [{ byteLength: off }],
  };
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (jsonBytes.length % 4)) % 4;
  if (jpad) { const j = new Uint8Array(jsonBytes.length + jpad); j.set(jsonBytes); j.fill(0x20, jsonBytes.length); jsonBytes = j; }
  const total = 12 + 8 + jsonBytes.length + 8 + off;
  const out = new ArrayBuffer(total), dv = new DataView(out), u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length, true); dv.setUint32(16, 0x4E4F534A, true); u8.set(jsonBytes, 20);
  let o = 20 + jsonBytes.length;
  dv.setUint32(o, off, true); dv.setUint32(o + 4, 0x004E4942, true); o += 8;
  for (const b of bufs) { u8.set(new Uint8Array(b.buffer, b.byteOffset, b.byteLength), o); o += b.byteLength; }
  return out;
}
