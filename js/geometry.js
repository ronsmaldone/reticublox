// Reticublox — solid modelling of node / linker blocks with Manifold (robust mesh booleans).
//
// A block "spec" is the single data model shared by every way of making blocks:
// {
//   name, kind: 'node' | 'linker',
//   hubRadius: number | 0,            // sphere at the centre (mm), 0 = none
//   arms: [{ dir:[x,y,z] (unit), length: mm from centre to magnet face,
//            bulges: [{ t: mm from centre, r: mm }] }],
//   polarity: 'N' | 'S',              // which magnet pole faces outwards
//   shape: 'hub' | 'sphere'           // nodes: hub + arms (default), or one ball with a facet per magnet
//        | 'rings' | 'straight'       // linkers: ring bulges (default), or a straight rod
//   flanged: true                    // straight rod: thin rod flaring out round each magnet (else plain)
//   stack: { posts: [{ at:[x,y], z }] } // layer stacking: a post up (z > 0) and down (z < 0) from the
//                                       // block, its magnet face at (x, y, z), facing ±z
// }
import Module from '../vendor/manifold.js';
import { v3 } from './nets.js';

let wasm = null;
export async function initManifold() {
  if (wasm) return wasm;
  wasm = await Module({ locateFile: () => new URL('../vendor/manifold.wasm', import.meta.url).href });
  wasm.setup();
  return wasm;
}

export const DEFAULT_PRINT = {
  rodRadius: 4.5,      // mm
  flareRadius: 7.0,    // mm (end "trumpet" that holds the magnet)
  flareLength: 9.0,    // mm
  hubRadius: 8.0,      // default node hub sphere (mm)
  bulgeRadius: 6.5,    // ring / bulge sphere (mm)
  magnetDiameter: 6.0, // mm
  magnetThickness: 3.0,// mm
  clearance: 0.15,     // mm added to pocket radius and depth
  atomRadius: 5.5,     // mm, atom spheres in molecular models (bonds use the rod radius)
  modelStyle: 'ballstick', // molecular models: 'stick' | 'ballstick' | 'spacefill'
  segments: 64,
};

/** Rotation (column-major 4x4 for Manifold) taking +z onto `d`, then translating by `t`. */
function alignZ(d, t = [0, 0, 0]) {
  const z = v3.norm(d);
  const helper = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const x = v3.norm(v3.cross(helper, z));
  const y = v3.cross(z, x);
  return [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, t[0], t[1], t[2], 1];
}

/** Check a spec against print parameters; returns a list of human-readable warnings. */
export function checkSpec(spec, P) {
  const w = [];
  const pocketR = P.magnetDiameter / 2 + P.clearance;
  const flareR = effectiveFlareRadius(P);
  if (flareR > P.flareRadius + 1e-6)
    w.push(`Flare radius raised to ${flareR.toFixed(1)} mm so the magnet pocket keeps a 1 mm wall.`);
  if (P.flareLength < P.magnetThickness + P.clearance + 1)
    w.push('Flare is shorter than the magnet pocket — increase flare length.');
  const hub = spec.hubRadius || P.rodRadius;
  if (spec.shape === 'sphere' || (spec.shape === 'straight' && !spec.flanged)) {
    // no thin rods or flares to check
  } else if (spec.model) {
    if (modelStyle(P) === 'ballstick') spec.arms.forEach((a, i) => {
      if (a.bond) return; // a bond joint is the bond itself
      for (const A of fitAtoms(spec.model, i)) {
        const f = v3.len(v3.sub(armTip(a, a.length - P.flareLength), A.p));
        if (f < atomRadius(A.el, P) * 0.5) { w.push(`Magnet fitting ${i + 1} runs into its atom — press “Rebuild model & parts” after changing print settings.`); break; }
      }
    });
    const { atoms, bonds } = spec.model;
    const minBond = Math.min(...bonds.map(([i, j]) => v3.len(v3.sub(atoms[i].p, atoms[j].p))));
    if (modelStyle(P) === 'spacefill') w.push('Space-filling model: atoms are drawn at their van der Waals radii, so the piece is solid and heavy. Cut flat where blocks meet.');
    else if (modelStyle(P) === 'ballstick' && bonds.length && minBond < 2 * (P.atomRadius ?? 5.5) + 1)
      w.push(`Atoms touch (bonds ${minBond.toFixed(1)} mm long): rings print nearly closed. Molecular models look best at 9–12 mm per Å, or use a smaller atom radius.`);
  } else spec.arms.forEach((a, i) => {
    const straight = a.length - P.flareLength;
    if (straight < hub * 0.6) w.push(`Arm ${i + 1} is short (${a.length.toFixed(1)} mm): the flare runs into the hub. Increase the scale or arm length.`);
    for (const b of a.bulges) {
      if (b.t + b.r > a.length - P.flareLength * 0.4) w.push(`A bulge on arm ${i + 1} overlaps the magnet flare.`);
    }
  });
  // no piece has a flat side: everything is round all over
  if (spec.stack) w.push('Stacking posts above and below: print standing on the lower post (its magnet end is flat), with tree supports under the arms. Top magnets N-out, bottom magnets S-out.');
  else if (roundLinker(spec)) w.push('Linker prints standing on one magnet end: round all over, no flat side.');
  else if (spec.shape === 'sphere') w.push('Sphere node: round all over (no flat side). Print with tree supports, or a brim if no magnet points down.');
  else if (isPlanar(spec) || layFlat(spec)) w.push(spec.model ? 'Flat molecule: prints lying flat, round underside (no flat side). Use a brim; the magnet fittings point level or upwards.' : 'Planar block: prints lying flat, round underside (no flat side). Use a brim, or light supports under the arms.');
  else w.push(spec.model ? '3D molecular model: print with tree supports.' : '3D block: print with supports (tree supports work well). One arm points straight up.');
  return w;
}

export function effectiveFlareRadius(P) {
  return Math.max(P.flareRadius, P.magnetDiameter / 2 + P.clearance + 1.0, P.rodRadius);
}

/** Point at distance t along an arm. Arms start at the centre, or (crystal pieces) at their atom `at`. */
export const armTip = (a, t = a.length) => v3.add(a.at || [0, 0, 0], v3.mul(a.dir, t));

export const isPlanar = spec => spec.arms.every(a => Math.abs(a.dir[2]) < 1e-3 && Math.abs(armTip(a)[2]) < 1e-3) &&
  (!spec.model || spec.model.atoms.every(a => Math.abs(a.p[2]) < 1e-3));

/**
 * How a flat molecular model lies on the plate: { flip } (flip = turn it over so tilted fittings
 * point up), or null if its atoms don't all lie in one horizontal plane. No piece is cut flat.
 */
export function layFlat(spec) {
  if (!spec.model || roundLinker(spec)) return null;
  const zs0 = spec.model.atoms.map(a => a.p[2]);
  if (Math.max(...zs0) - Math.min(...zs0) > 1e-3) return null;
  return { flip: spec.arms.reduce((t, a) => t + armTip(a)[2], 0) < zs0[0] * spec.arms.length - 1e-6 };
}

/** Generic and drawn-molecule linkers (not molecular models) print standing up, round all over. */
export const roundLinker = spec => spec.kind === 'linker' && !spec.model;
/** Sphere node: the ball through the rim of every magnet facet (facet radius = flare radius). */
export const sphereRadius = (spec, P) => Math.hypot(Math.min(...spec.arms.map(a => a.length)), effectiveFlareRadius(P));
/** Straight linker rod: as thin as the rod setting allows, with at least a 1 mm wall round the magnet. */
export const straightRadius = P => Math.max(P.rodRadius, P.magnetDiameter / 2 + P.clearance + 1.0);

/** Atoms a fitting starts from: one connection atom, or several metals bridged by one carboxylate. */
export const fitAtoms = (model, k) => [].concat(model.fittings[k]).map(i => model.atoms[i]);

/** Atom sphere radius in molecular models: second-row atoms at the set size, heavier ones a bit larger.
 *  This is the ball-and-stick size; it also sets how far magnet fittings stand off their atoms. */
export const atomRadius = (el, P) => (P.atomRadius ?? 5.5) * (['C', 'N', 'O', 'B', 'F', 'H'].includes(el) ? 1 : 1.15);

/** How molecular models are drawn and printed: stick, ball and stick, or space-filling. */
export const MODEL_STYLES = { stick: 'Stick', ballstick: 'Ball & stick', spacefill: 'Space-filling' };
export const modelStyle = P => (MODEL_STYLES[P.modelStyle] ? P.modelStyle : 'ballstick');
/** Van der Waals radii (Å; Bondi, Alvarez for metals), for space-filling models. */
const VDW = {
  H: 1.2, B: 1.92, C: 1.7, N: 1.55, O: 1.52, F: 1.47, Si: 2.1, P: 1.8, S: 1.8, Cl: 1.75, Br: 1.85, I: 1.98, Se: 1.9,
  Li: 1.82, Na: 2.27, K: 2.75, Mg: 1.73, Ca: 2.31, Al: 1.84, Ga: 1.87, In: 1.93, Sn: 2.17,
  Ti: 2.0, V: 2.0, Cr: 2.0, Mn: 2.0, Fe: 2.0, Co: 2.0, Ni: 1.63, Cu: 1.4, Zn: 1.39, Zr: 2.0, Hf: 2.0, Cd: 1.58, Ag: 1.72, Pd: 1.63, Pt: 1.75, Au: 1.66,
};
const kCache = new WeakMap();
/** A model's scale in mm per Å: stored when it was made, else judged from its bonds (typical 1.45 Å). */
export function modelScale(model) {
  if (model.k) return model.k;
  if (kCache.has(model)) return kCache.get(model);
  const L = model.bonds.map(([i, j]) => v3.len(v3.sub(model.atoms[i].p, model.atoms[j].p))).sort((a, b) => a - b);
  const k = L.length ? L[L.length >> 1] / 1.45 : 10;
  kCache.set(model, k);
  return k;
}
/** Printed radius of each atom of a molecular model, in the set style. */
export function atomRadii(model, P) {
  const st = modelStyle(P);
  if (st === 'stick') return model.atoms.map(() => P.rodRadius);
  if (st === 'spacefill') { const k = modelScale(model); return model.atoms.map(a => Math.max(P.rodRadius, (VDW[a.el] ?? 2) * k)); }
  return model.atoms.map(a => Math.max(atomRadius(a.el, P), P.rodRadius));
}

/** Build the printable solid. Returns a Manifold (caller owns it). */
/** The printable solid. inPlace: keep it in the spec's frame (centre at the origin, arms along their
 *  net directions) instead of turning it for printing: used to place exact parts in the assembly. */
export function buildSolid(spec, P, { inPlace = false } = {}) {
  spec = fusedSpec(spec);
  const { Manifold } = wasm;
  const seg = P.segments;
  const flareR = effectiveFlareRadius(P);
  const pocketR = P.magnetDiameter / 2 + P.clearance;
  const pocketH = P.magnetThickness + P.clearance;
  const parts = [];
  if (spec.model) return finish(buildModelParts(spec, P, parts, seg, flareR), spec, P, pocketR, pocketH, seg, inPlace);
  if (spec.shape === 'sphere') {
    // one ball, flattened where each magnet sits so a linker end seats flush
    let ball = Manifold.sphere(sphereRadius(spec, P), Math.max(seg, P.minSphereSegments ?? 64));
    for (const a of spec.arms) { const t = ball.trimByPlane(v3.mul(a.dir, -1), -a.length); ball.delete(); ball = t; }
    return finish([ball], spec, P, pocketR, pocketH, seg, inPlace);
  }
  if (spec.shape === 'straight' && !spec.flanged) {
    // a plain rod from magnet face to magnet face (a flanged rod is two plain arms: built below)
    const [a0, a1] = spec.arms;
    parts.push(Manifold.cylinder(a0.length + a1.length, straightRadius(P), straightRadius(P), seg).transform(alignZ(a0.dir, armTip(a1))));
    return finish(parts, spec, P, pocketR, pocketH, seg, inPlace);
  }

  parts.push(Manifold.sphere(Math.max(spec.hubRadius || 0, P.rodRadius), seg));
  for (const arm of spec.arms) {
    const straight = Math.max(0.5, arm.length - P.flareLength);
    // rod runs 1 mm into the flare so the union is one watertight shell (no face-to-face contact)
    parts.push(Manifold.cylinder(straight + 1, P.rodRadius, P.rodRadius, seg).transform(alignZ(arm.dir)));
    const flareStart = v3.mul(arm.dir, straight);
    parts.push(Manifold.cylinder(arm.length - straight, P.rodRadius, flareR, seg).transform(alignZ(arm.dir, flareStart)));
    for (const b of arm.bulges) parts.push(Manifold.sphere(b.r, seg).translate(v3.mul(arm.dir, b.t)));
  }
  return finish(parts, spec, P, pocketR, pocketH, seg, inPlace);
}

/** Molecular model: atom spheres, bond rods, and a rod + flare from each connection atom to its arm tip. */
function buildModelParts(spec, P, parts, seg, flareR) {
  const { Manifold } = wasm;
  const { atoms, bonds } = spec.model, rad = atomRadii(spec.model, P);
  const aseg = Math.max(Math.min(24, seg), Math.round(seg * (modelStyle(P) === 'spacefill' ? 1 : 0.75)));
  atoms.forEach((a, i) => parts.push(Manifold.sphere(rad[i], aseg).translate(a.p)));
  for (const [i, j] of bonds) {
    const d = v3.sub(atoms[j].p, atoms[i].p);
    parts.push(Manifold.cylinder(v3.len(d), P.rodRadius, P.rodRadius, aseg).transform(alignZ(d, atoms[i].p)));
  }
  // fitting: rod from the atom to the flare start, then a flare along the net edge (so magnet faces
  // meet squarely); a sphere rounds the elbow when the rod has to bend to reach the edge
  spec.arms.forEach((arm, k) => {
    // bond joint: the cut bond itself, from its atom to the midpoint (the magnet face)
    if (arm.bond) {
      const tip = armTip(arm), atoms = fitAtoms(spec.model, k);
      if (atoms.length === 1) { parts.push(Manifold.cylinder(arm.length, P.rodRadius, P.rodRadius, seg).transform(alignZ(arm.dir, arm.at))); return; }
      // several atoms: a rod from each to the face, and a short stub square to the face that holds the magnet
      for (const { p: A } of atoms) { const r = v3.sub(tip, A); parts.push(Manifold.cylinder(v3.len(r), P.rodRadius, P.rodRadius, seg).transform(alignZ(r, A))); }
      const stub = Math.min(arm.length, P.magnetThickness + P.clearance + 1.5);
      parts.push(Manifold.cylinder(stub, P.rodRadius, P.rodRadius, seg).transform(alignZ(arm.dir, armTip(arm, arm.length - stub))));
      return;
    }
    const F = armTip(arm, arm.length - P.flareLength);
    for (const { p: A } of fitAtoms(spec.model, k)) {
      const r = v3.sub(F, A);
      parts.push(Manifold.cylinder(v3.len(r) + 0.5, P.rodRadius, P.rodRadius, seg).transform(alignZ(r, A)));
    }
    parts.push(Manifold.sphere(P.rodRadius, seg).translate(F));
    parts.push(Manifold.cylinder(P.flareLength, P.rodRadius, flareR, seg).transform(alignZ(arm.dir, F)));
  });
  return parts;
}

// Manifold IDs of the magnet-pocket cutters: the triangles they leave behind (pocket walls and floors) keep
// that ID through every later boolean and transform, so the viewer can colour the inside of each pocket.
const POCKET_IDS = new Set();

/** Union the parts, cut the magnet pockets, orient for printing, sit on z = 0. */
function finish(parts, spec, P, pocketR, pocketH, seg, inPlace = false) {
  const { Manifold } = wasm;
  if (spec.stack) parts.push(...stackPostParts(spec, P, seg));
  let solid = Manifold.union(parts);
  parts.forEach(p => p.delete());
  // bond joints: nothing past the magnet face (an atom sphere bigger than half the bond is cut flat there)
  // space-filling: atoms bigger than their bonds are cut flat at every magnet face, so blocks still meet face to face
  const fill = spec.model && modelStyle(P) === 'spacefill';
  const big = fill ? Math.max(...atomRadii(spec.model, P)) : 0;
  const trims = spec.arms.filter(a => a.bond || fill).map(a => {
    const r = fill ? big * 1.6 + 2 : (P.atomRadius ?? 5.5) * 1.15 + 1;
    return Manifold.cylinder(fill ? big + 2 : r + 1, r, r, seg).transform(alignZ(a.dir, armTip(a)));
  });
  // …and at the stacking faces, where layers rest on one another
  if (fill && !spec.joinPosts) for (const post of stackPosts(spec)) {
    const r = big * 1.6 + 2;
    trims.push(Manifold.cylinder(big + 2, r, r, seg).transform(alignZ(post.dir, post.face)));
  }
  if (trims.length) { const t = Manifold.union(trims); trims.forEach(x => x.delete()); const s3 = solid.subtract(t); solid.delete(); t.delete(); solid = s3; }

  // magnet pockets, along each arm (net edge) direction, and in each stacking post
  const pockets = spec.arms.filter(arm => !arm.fused && !arm.sealed).map(arm =>
    Manifold.cylinder(pocketH + 1, pocketR, pocketR, seg).transform(alignZ(arm.dir, armTip(arm, arm.length - pocketH))));
  if (!spec.joinPosts) for (const post of stackPosts(spec)) pockets.push(Manifold.cylinder(pocketH + 1, pocketR, pocketR, seg).transform(alignZ(post.dir, v3.sub(post.face, v3.mul(post.dir, pocketH)))));
  if (!pockets.length) { if (inPlace) return solid; const pl = printPlacement(spec, solid), out = pl(solid); solid.delete(); return out; }
  const pocketAll = Manifold.union(pockets);
  pockets.forEach(p => p.delete());
  const pocketU = pocketAll.asOriginal(); pocketAll.delete();
  POCKET_IDS.add(pocketU.originalID());
  let s2 = solid.subtract(pocketU);
  solid.delete(); pocketU.delete(); solid = s2;
  if (inPlace) return solid;
  const place = printPlacement(spec, solid);
  s2 = place(solid);
  solid.delete();
  return s2;
}

/** Stacking posts of a block: magnet face, the direction it faces (±z) and where the post starts. */
export function stackPosts(spec) {
  if (!spec.stack) return [];
  return spec.stack.posts.map(p => {
    const dir = [0, 0, Math.sign(p.z) || 1], face = [p.at[0], p.at[1], p.z];
    // the post grows from the block: its centre, or for a molecule the atom nearest the post
    let base = [0, 0, 0];
    if (spec.model) {
      let best = Infinity;
      for (const a of spec.model.atoms) { const d = Math.hypot(a.p[0] - p.at[0], a.p[1] - p.at[1]) + Math.abs(a.p[2]) * 0.5; if (d < best) { best = d; base = a.p; } }
    }
    return { face, dir, base };
  });
}
/** Solids of the stacking posts: a strut from the block to the flare, then a flare round the magnet, facing ±z. */
function stackPostParts(spec, P, seg) {
  const { Manifold } = wasm;
  const flareR = effectiveFlareRadius(P), out = [];
  for (const { face, dir, base } of stackPosts(spec)) {
    const F = v3.sub(face, v3.mul(dir, P.flareLength)), r = v3.sub(F, base), L = v3.len(r);
    if (L > 0.2) out.push(Manifold.cylinder(L + 0.5, P.rodRadius, P.rodRadius, seg).transform(alignZ(r, base)));
    out.push(Manifold.sphere(P.rodRadius, seg).translate(F));
    out.push(Manifold.cylinder(P.flareLength, P.rodRadius, flareR, seg).transform(alignZ(dir, F)));
    // joined layers (single print): the post runs on past its face, into the post of the next layer
    if (spec.joinPosts) out.push(Manifold.cylinder(FUSE_OVERLAP + 0.5, flareR, flareR, seg).transform(alignZ(dir, v3.sub(face, v3.mul(dir, 0.5)))));
  }
  return out;
}

/**
 * How a block is turned for printing, as a function that places any solid in the block's frame the
 * same way (so the colour bodies of a multicolour print line up with the whole block).
 */
function printPlacement(spec, solid) {
  const steps = [];
  // linkers stand on one magnet end (first arm up); a stacked block stands on its lower post instead
  if (roundLinker(spec) && !spec.stack) {
    const z = v3.norm(spec.arms[0].dir), h = Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const x = v3.norm(v3.cross(h, z)), y = v3.cross(z, x);
    steps.push(m => m.transform([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1])); // inverse of alignZ
  }
  // flat molecules lie on the plate with their fittings level or tilted up (no flat cut)
  if (!spec.stack && layFlat(spec)?.flip) steps.push(m => m.rotate([180, 0, 0]));
  const turn = m => steps.reduce((acc, f) => { const n = f(acc); if (acc !== m) acc.delete(); return n; }, m);
  const probe = turn(solid);
  const dz = -probe.boundingBox().min[2]; // sit on the build plate
  if (probe !== solid) probe.delete();
  return m => { const t = turn(m), out = t.translate([0, 0, dz]); if (t !== m) t.delete(); return out; };
}

// ---------------- fused prints: several blocks printed as one piece ----------------
// An arm marked fused joins another block of the same print: it has no magnet pocket and runs FUSE_OVERLAP
// past the magnet face, so the two halves overlap and merge into one solid (faces only touching would not).
export const FUSE_OVERLAP = 0.6;
const fusedSpec = spec => (spec.arms.some(a => a.fused && !a.fusedDone)
  ? { ...spec, arms: spec.arms.map(a => (a.fused && !a.fusedDone ? { ...a, length: a.length + FUSE_OVERLAP, fusedDone: true } : a)) } : spec);
/** Row-major rotation R and translation t → Manifold's column-major 4×4. */
const mat4 = (R, t) => [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, t[0], t[1], t[2], 1];
/** The arm indices of each member that meet another member's arm face to face (within tol mm). */
export function fusedArms(members, tol = 0.5) {
  const out = members.map(() => new Set());
  for (const [i, k, j, l] of fusedPairs(members, tol)) { out[i].add(k); out[j].add(l); }
  return out;
}
/** The joints inside a group of members: [i, k, j, l] = arm k of member i meets arm l of member j. */
export function fusedPairs(members, tol = 0.5) {
  const tips = [];
  members.forEach((m, i) => m.spec.arms.forEach((a, k) => {
    const loc = armTip(a), d = a.dir;
    const w = [0, 1, 2].map(r => m.at[r] + m.R[r][0] * loc[0] + m.R[r][1] * loc[1] + m.R[r][2] * loc[2]);
    const wd = [0, 1, 2].map(r => m.R[r][0] * d[0] + m.R[r][1] * d[1] + m.R[r][2] * d[2]);
    tips.push({ i, k, w, wd });
  }));
  // neighbours by a coarse grid (big groups have thousands of arms)
  const cell = k => k.map(x => Math.floor(x / 2)).join(','), grid = new Map(), out = [];
  tips.forEach((t, x) => { const c = cell(t.w); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(x); });
  tips.forEach((A, x) => {
    const c = A.w.map(v => Math.floor(v / 2));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const y of grid.get(`${c[0] + dx},${c[1] + dy},${c[2] + dz}`) || []) {
        if (y <= x) continue;
        const B = tips[y];
        if (A.i === B.i || v3.len(v3.sub(A.w, B.w)) > tol || v3.dot(A.wd, B.wd) > -0.9) continue;
        out.push([A.i, A.k, B.i, B.k]);
      }
    }
  });
  return out;
}
const withFused = (spec, set, seal = false, joinPosts = false) => (set.size || seal || joinPosts ? { ...spec, ...(joinPosts && spec.stack ? { joinPosts: true } : {}), arms: spec.arms.map((a, k) => (set.has(k) ? { ...a, fused: true } : seal ? { ...a, sealed: true } : a)) } : spec);
/**
 * One printable solid from several blocks: members [{ spec, at, R }] (R row-major, may be a mirror), in the
 * members' common frame, arms that meet another member's arm fused (no pockets there). Caller owns it.
 */
export function buildFused(members, P, { seal = false, joinPosts = false, cache: shared = null } = {}) {
  const { Manifold } = wasm;
  // shared: a Map the caller keeps (and empties with freeFuseCache) to reuse block solids across prints
  const fused = fusedArms(members), cache = shared || new Map(), parts = [];
  members.forEach((m, i) => {
    const sp = withFused(m.spec, fused[i], seal, joinPosts), key = JSON.stringify([m.key ?? m.spec.name, [...fused[i]].sort(), seal, joinPosts]);
    let base = m.key != null ? cache.get(key) : null;
    if (!base) { base = buildSolid(sp, P, { inPlace: true }); if (m.key != null) cache.set(key, base); }
    parts.push(base.transform(mat4(m.R, m.at)));
    if (m.key == null) base.delete();
  });
  const u = Manifold.union(parts);
  parts.forEach(x => x.delete()); if (!shared) cache.forEach(x => x.delete());
  return u;
}
export const freeFuseCache = cache => { cache.forEach(x => x.delete()); cache.clear(); };
/** buildFused split by print colour (molecular models): [{ color, keys, solid }]. */
export function buildFusedColorBodies(members, P, colorOf, { seal = false } = {}) {
  const { Manifold } = wasm;
  const fused = fusedArms(members), byColor = new Map();
  members.forEach((m, i) => {
    const sp = withFused(m.spec, fused[i], seal);
    const bodies = sp.model ? buildColorBodies(sp, P, colorOf, { inPlace: true }) : [{ color: colorOf('fittings'), keys: ['fittings'], solid: buildSolid(sp, P, { inPlace: true }) }];
    for (const b of bodies) {
      const t = b.solid.transform(mat4(m.R, m.at)); b.solid.delete();
      if (!byColor.has(b.color)) byColor.set(b.color, { color: b.color, keys: [], solids: [] });
      const g = byColor.get(b.color); for (const k of b.keys) if (!g.keys.includes(k)) g.keys.push(k); g.solids.push(t);
    }
  });
  return [...byColor.values()].map(g => { const solid = Manifold.union(g.solids); g.solids.forEach(x => x.delete()); return { color: g.color, keys: g.keys, solid }; });
}
/**
 * Colour each triangle of a fused mesh by the atom it belongs to (for display, e.g. a model for slides):
 * the atom whose power cell holds the triangle's centre, if the centre is on that atom's sphere or on one
 * of its bonds (half of each bond goes to each atom, as in buildColorBodies); everything else (magnet
 * fittings, generic blocks) gets otherColor(memberIndex) of the block it is in. With colorOfEl null every
 * triangle gets its block's colour.
 * mesh: Manifold MeshGL of the solid made by buildFused(members, …) (before any move or scale).
 * Returns { palette: ['#rrggbb'…], triColor: Uint16Array (palette index per triangle) }.
 */
export function colorTrianglesByAtom(mesh, members, P, colorOfEl, otherColor) {
  const tol = 0.6, rodR = P.rodRadius;
  const atoms = []; // { p, r, col, segs: [[A, B]…] }
  // which block a point is in: nearest centre, less the block's own reach (so a joint between two blocks
  // is where their arms meet)
  const centers = members.map(m => ({ p: m.at, reach: m.spec.arms.length ? m.spec.arms.reduce((s, a) => s + v3.len(armTip(a)), 0) / m.spec.arms.length : 0 }));
  if (colorOfEl) members.forEach(m => {
    const model = m.spec.model; if (!model) return;
    const w = p => [0, 1, 2].map(r => m.R[r][0] * p[0] + m.R[r][1] * p[1] + m.R[r][2] * p[2] + m.at[r]);
    const rad = atomRadii(model, P), base = atoms.length;
    model.atoms.forEach((a, i) => atoms.push({ p: w(a.p), r: rad[i], col: colorOfEl(a.el), segs: [] }));
    for (const [i, j] of model.bonds) { const A = atoms[base + i].p, B = atoms[base + j].p; atoms[base + i].segs.push([A, B]); atoms[base + j].segs.push([B, A]); }
    m.spec.arms.forEach((arm, k) => { // a cut bond reaches from its atom(s) to the joint and a little past it
      if (!arm.bond) return;
      const tip = w(armTip(arm, arm.length + 1));
      [].concat(model.fittings[k]).forEach(i => atoms[base + i].segs.push([atoms[base + i].p, tip]));
    });
  });
  const palette = [], pi = c => { let k = palette.indexOf(c); if (k < 0) { k = palette.length; palette.push(c); } return k; };
  const vp = mesh.vertProperties, np = mesh.numProp, tv = mesh.triVerts, nTri = tv.length / 3;
  const triColor = new Uint16Array(nTri);
  const cell = 12, grid = new Map(), keyOf = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  atoms.forEach((a, i) => { const k = keyOf(...a.p); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const segDist2 = (c, A, B) => {
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e = [c[0] - A[0], c[1] - A[1], c[2] - A[2]];
    const t = Math.max(0, Math.min(1, (d[0] * e[0] + d[1] * e[1] + d[2] * e[2]) / ((d[0] ** 2 + d[1] ** 2 + d[2] ** 2) || 1)));
    return (e[0] - t * d[0]) ** 2 + (e[1] - t * d[1]) ** 2 + (e[2] - t * d[2]) ** 2;
  };
  const otherCol = new Map();
  for (let t = 0; t < nTri; t++) {
    const c = [0, 0, 0];
    for (let k = 0; k < 3; k++) { const v = tv[t * 3 + k] * np; c[0] += vp[v] / 3; c[1] += vp[v + 1] / 3; c[2] += vp[v + 2] / 3; }
    const gx = Math.floor(c[0] / cell), gy = Math.floor(c[1] / cell), gz = Math.floor(c[2] / cell);
    let best = -1, bestPow = Infinity;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const l = grid.get(`${gx + dx},${gy + dy},${gz + dz}`); if (!l) continue;
      for (const i of l) { const a = atoms[i], pw = (c[0] - a.p[0]) ** 2 + (c[1] - a.p[1]) ** 2 + (c[2] - a.p[2]) ** 2 - a.r * a.r; if (pw < bestPow) { bestPow = pw; best = i; } }
    }
    const a = atoms[best];
    if (a && (bestPow + a.r * a.r <= (a.r + tol) ** 2 || a.segs.some(([A, B]) => segDist2(c, A, B) <= (rodR + tol) ** 2))) { triColor[t] = pi(a.col); continue; }
    // not an atom or bond: the colour of the block it is in (nearest block centre)
    let mi = 0, md = Infinity;
    centers.forEach(({ p, reach }, i) => { const d = Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]) - reach; if (d < md) { md = d; mi = i; } });
    if (!otherCol.has(mi)) otherCol.set(mi, pi(otherColor(mi)));
    triColor[t] = otherCol.get(mi);
  }
  return { palette, triColor };
}

/** Sit a solid on the build plate (z = 0), centred on the origin. */
export function onPlate(solid) {
  const b = solid.boundingBox();
  return solid.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]);
}

/** Default print colours by element (Jmol/CPK-like), and for the magnet fittings. */
export const ELEMENT_COLORS = {
  C: '#3a3d42', N: '#3050f8', O: '#e02020', S: '#e6c229', B: '#f4a3a3', P: '#ff8000', Si: '#c8a878',
  F: '#7fd03a', Cl: '#1fc01f', Br: '#a62929', I: '#940094', Se: '#ffa100',
  Zn: '#7d80b0', Cu: '#c88033', Zr: '#3fb5b5', Hf: '#4dc2ff', Fe: '#e06633', Co: '#f090a0', Ni: '#50d050',
  Mn: '#9c7ac7', Mg: '#8aff00', Al: '#bfa6a6', Ti: '#bfc2c7', Cr: '#8a99c7', V: '#a6a6ab', Cd: '#ffd98f',
  K: '#8f40d4', Na: '#ab5cf2', Li: '#cc80ff', Ca: '#3dff00', Sr: '#00ff00', Ba: '#00c900', In: '#a67573',
  Ga: '#c28f8f', Ag: '#c0c0c0', Au: '#ffd123', Pt: '#d0d0e0', Pd: '#006985', Ru: '#248f8f', Rh: '#0a7d8c',
  Ce: '#ffffc7', La: '#70d4ff', Eu: '#61ffc7', Tb: '#30ffc7', Gd: '#45ffc7', Y: '#94ffff', U: '#008fff',
};
export const FITTING_COLOR = '#c8ccd2';
export const elementColor = el => ELEMENT_COLORS[el] || '#ff1493';

/**
 * A molecular-model block split for multicolour printing: one body per colour.
 * colorOf(key) gives the colour of an element symbol or of 'fittings' (the magnet rods and flares).
 * Atoms and bonds are divided between atoms by power-diagram planes (each bond splits where its two
 * atom spheres meet); the fittings outside the atom spheres are a body of their own. Bodies with the
 * same colour are merged. Returns [{ color, keys: [element…], solid }] in the print frame (or the
 * block's own frame with inPlace), together exactly the block's solid.
 */
export function buildColorBodies(spec, P, colorOf, { inPlace = false } = {}) {
  if (!spec.model) return null;
  spec = fusedSpec(spec);
  const { Manifold } = wasm;
  const seg = P.segments, flareR = effectiveFlareRadius(P);
  const whole = buildSolid(spec, P, { inPlace: true });
  const { atoms, bonds } = spec.model;
  const rad = atomRadii(spec.model, P);
  const aseg = Math.max(24, Math.round(seg * (modelStyle(P) === 'spacefill' ? 1 : 0.75)));
  // atoms and bonds, built exactly as in the block; whatever else the block has is the magnet fittings
  const molParts = atoms.map((a, i) => Manifold.sphere(rad[i], aseg).translate(a.p));
  for (const [i, j] of bonds) {
    const d = v3.sub(atoms[j].p, atoms[i].p);
    molParts.push(Manifold.cylinder(v3.len(d), P.rodRadius, P.rodRadius, aseg).transform(alignZ(d, atoms[i].p)));
  }
  // half of each cut bond (a bond joint) is part of its atom, so it takes the atom's colour
  spec.arms.forEach((a, k) => {
    if (!a.bond) return;
    const atoms = fitAtoms(spec.model, k), tip = armTip(a);
    if (atoms.length === 1) molParts.push(Manifold.cylinder(a.length, P.rodRadius, P.rodRadius, aseg).transform(alignZ(a.dir, a.at)));
    else for (const { p: A } of atoms) { const r = v3.sub(tip, A); molParts.push(Manifold.cylinder(v3.len(r), P.rodRadius, P.rodRadius, aseg).transform(alignZ(r, A))); }
  });
  const molRegion = Manifold.union(molParts); molParts.forEach(m => m.delete());
  // shared surfaces leave zero-volume slivers: keep only real pieces (> 1 mm³)
  const clean = m => {
    const pieces = m.decompose(), keep = pieces.filter(x => x.volume() > 1);
    const out = keep.length ? Manifold.compose(keep) : Manifold.compose([]);
    pieces.forEach(x => x.delete()); m.delete();
    return out;
  };
  const atomBody = clean(whole.intersect(molRegion)), fitBody = clean(whole.subtract(molRegion));
  molRegion.delete();
  // power cells of the atoms, grouped by colour
  const bb = whole.boundingBox(), pad = 20;
  const box = Manifold.cube([bb.max[0] - bb.min[0] + 2 * pad, bb.max[1] - bb.min[1] + 2 * pad, bb.max[2] - bb.min[2] + 2 * pad]).translate([bb.min[0] - pad, bb.min[1] - pad, bb.min[2] - pad]);
  const maxBond = Math.max(1, ...bonds.map(([i, j]) => v3.len(v3.sub(atoms[i].p, atoms[j].p))));
  const reach = 2 * (Math.max(...rad) + maxBond);
  const byColor = new Map();
  atoms.forEach((a, i) => {
    let cell = box;
    atoms.forEach((b, j) => {
      if (i === j) return;
      const d = v3.sub(b.p, a.p), L = v3.len(d);
      if (L > reach || L < 1e-6) return;
      const n = v3.mul(d, 1 / L), t = (L * L + rad[i] * rad[i] - rad[j] * rad[j]) / (2 * L);
      const c2 = cell.trimByPlane(v3.mul(n, -1), -(v3.dot(n, a.p) + t)); // keep the side nearer atom i
      if (cell !== box) cell.delete();
      cell = c2;
    });
    const col = colorOf(a.el);
    if (!byColor.has(col)) byColor.set(col, { color: col, keys: [], cells: [] });
    const g = byColor.get(col);
    if (!g.keys.includes(a.el)) g.keys.push(a.el);
    g.cells.push(cell === box ? box.translate([0, 0, 0]) : cell);
  });
  box.delete();
  const out = [];
  for (const g of byColor.values()) {
    const region = Manifold.union(g.cells); g.cells.forEach(m => m.delete());
    const body = clean(atomBody.intersect(region)); region.delete();
    if (body.isEmpty()) { body.delete(); continue; }
    out.push({ color: g.color, keys: g.keys, solid: body });
  }
  atomBody.delete();
  const fc = colorOf('fittings');
  if (!fitBody.isEmpty()) {
    const same = out.find(o => o.color === fc);
    if (same) { const u = same.solid.add(fitBody); same.solid.delete(); fitBody.delete(); same.solid = u; same.keys.push('fittings'); }
    else out.push({ color: fc, keys: ['fittings'], solid: fitBody });
  } else fitBody.delete();
  if (!inPlace) {
    const place = printPlacement(spec, whole);
    for (const o of out) { const s = place(o.solid); o.solid.delete(); o.solid = s; }
  }
  whole.delete();
  return out;
}


/** Manifold -> flat triangle arrays usable by three.js and the STL writer. */
export function solidToMesh(solid) {
  const m = solid.getMesh();
  const np = m.numProp;
  const pos = new Float32Array(m.triVerts.length * 3);
  for (let i = 0; i < m.triVerts.length; i++) {
    const v = m.triVerts[i];
    pos[i * 3] = m.vertProperties[v * np];
    pos[i * 3 + 1] = m.vertProperties[v * np + 1];
    pos[i * 3 + 2] = m.vertProperties[v * np + 2];
  }
  // split off the magnet pockets' inner surfaces (for display: positions keeps the whole mesh, for STL)
  const inPocket = new Uint8Array(m.triVerts.length / 3);
  const ri = m.runIndex, ro = m.runOriginalID;
  if (ri && ro) for (let r = 0; r < ro.length; r++) if (POCKET_IDS.has(ro[r])) for (let t = ri[r] / 3; t < ri[r + 1] / 3; t++) inPocket[t] = 1;
  const nP = inPocket.reduce((a, x) => a + x, 0), rest = new Float32Array((inPocket.length - nP) * 9), pocket = new Float32Array(nP * 9);
  for (let t = 0, a = 0, b = 0; t < inPocket.length; t++) {
    if (inPocket[t]) { pocket.set(pos.subarray(t * 9, t * 9 + 9), b); b += 9; } else { rest.set(pos.subarray(t * 9, t * 9 + 9), a); a += 9; }
  }
  return { positions: pos, rest, pocket, volume: solid.volume(), triangles: m.triVerts.length / 3, bbox: solid.boundingBox() };
}

/** Binary STL from a flat triangle position array. */
/** Binary STL straight from a Manifold solid (no copies of the mesh beyond the file itself). */
export function solidToSTL(solid, name = 'reticublox') {
  const m = solid.getMesh(), np = m.numProp, tv = m.triVerts, vp = m.vertProperties, nTri = tv.length / 3;
  const buf = new ArrayBuffer(84 + nTri * 50), dv = new DataView(buf);
  const header = `Reticublox ${name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, nTri, true);
  let o = 84;
  const P = [0, 0, 0].map(() => [0, 0, 0]);
  for (let t = 0; t < nTri; t++) {
    for (let k = 0; k < 3; k++) { const v = tv[t * 3 + k] * np; P[k][0] = vp[v]; P[k][1] = vp[v + 1]; P[k][2] = vp[v + 2]; }
    const n = v3.norm(v3.cross(v3.sub(P[1], P[0]), v3.sub(P[2], P[0])));
    for (const x of [n, ...P]) { dv.setFloat32(o, x[0], true); dv.setFloat32(o + 4, x[1], true); dv.setFloat32(o + 8, x[2], true); o += 12; }
    dv.setUint16(o, 0, true); o += 2;
  }
  // count the separate pieces (union-find over shared vertices), cheaper than decompose()
  const parent = new Int32Array(vp.length / np).map((_, i) => i);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let t = 0; t < nTri; t++) { const a = find(tv[t * 3]); for (let k = 1; k < 3; k++) { const b = find(tv[t * 3 + k]); if (a !== b) parent[b] = a; } }
  const roots = new Set(); for (let t = 0; t < nTri; t++) roots.add(find(tv[t * 3]));
  return { stl: buf, triangles: nTri, pieces: roots.size };
}

export function meshToSTL(positions, name = 'reticublox') {
  const nTri = positions.length / 9;
  const buf = new ArrayBuffer(84 + nTri * 50);
  const dv = new DataView(buf);
  const header = `Reticublox ${name}`.slice(0, 79);
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, nTri, true);
  let o = 84;
  for (let t = 0; t < nTri; t++) {
    const p = i => [positions[t * 9 + i * 3], positions[t * 9 + i * 3 + 1], positions[t * 9 + i * 3 + 2]];
    const a = p(0), b = p(1), c = p(2);
    const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
    for (const x of [n, a, b, c]) { dv.setFloat32(o, x[0], true); dv.setFloat32(o + 4, x[1], true); dv.setFloat32(o + 8, x[2], true); o += 12; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return buf;
}

// ---------- spec factories ----------

/** Evenly spaced bulges along a segment [t0, t1]. */
export function spacedBulges(count, t0, t1, r) {
  const out = [];
  for (let k = 1; k <= count; k++) out.push({ t: t0 + (t1 - t0) * k / (count + 1), r });
  return out;
}

/** Generic node from a set of unit directions. */
export function makeNodeSpec({ name, dirs, armLength, hubRadius, bulgesPerArm = 0, bulgeRadius, polarity = 'N', flareLength, shape = 'hub' }) {
  const sphere = shape === 'sphere';
  return {
    name, kind: 'node', hubRadius, polarity, shape,
    arms: dirs.map(d => ({ dir: d, length: armLength, bulges: sphere ? [] : spacedBulges(bulgesPerArm, hubRadius, armLength - flareLength, bulgeRadius) })),
  };
}

/** Straight ditopic linker of total magnet-face-to-face length L with n ring bulges. */
export function makeLinkerSpec({ name, length, rings = 1, bulgeRadius, polarity = 'S', spacing, shape = 'rings', flanged = false }) {
  const half = length / 2;
  if (shape === 'straight') rings = 0;
  // ring centres spaced like a para-oligophenylene: `spacing` mm apart, centred on the middle
  const sp = spacing ?? Math.min(bulgeRadius * 2.2, length / (rings + 1));
  const ts = [];
  for (let k = 0; k < rings; k++) ts.push((k - (rings - 1) / 2) * sp);
  const centre = ts.find(t => Math.abs(t) < 1e-6) !== undefined;
  const arm = sign => ({
    dir: [sign, 0, 0], length: half,
    bulges: ts.filter(t => sign * t > 1e-6).map(t => ({ t: Math.abs(t), r: bulgeRadius })),
  });
  return { name, kind: 'linker', hubRadius: centre ? bulgeRadius : 0, polarity, shape, ...(shape === 'straight' && flanged ? { flanged: true } : {}), arms: [arm(1), arm(-1)] };
}
