// Reticublox — movies of the assembled model: a list of steps (turn, tilt, zoom, fly to a saved view,
// pause, build the model up block by block) played on the 3D view, previewed live or recorded to a video.
//
// A movie: { start: view | null, steps: [{ type, dur, … }] }, view = { pos, target, zoom } (see Viewer.getView).
// Steps run one after another; each changes the camera (or the build) from where the previous one left it.
/* global JSZip */

export const STEP_TYPES = {
  turn:  { label: 'Turn', help: 'Turn the model round its vertical axis', defaults: { angle: 360, dur: 8 } },
  tilt:  { label: 'Tilt', help: 'Tilt the view up or down (positive: look from higher)', defaults: { angle: 30, dur: 3 } },
  zoom:  { label: 'Zoom', help: 'Zoom in (factor above 1) or out (below 1)', defaults: { factor: 2, dur: 3 } },
  fly:   { label: 'Fly to view', help: 'Move the camera smoothly to a view saved from the 3D view', defaults: { dur: 4 } },
  pause: { label: 'Pause', help: 'Hold still', defaults: { dur: 1.5 } },
  build: { label: 'Build up', help: 'Add the blocks one by one, from the middle outwards', defaults: { dur: 10 } },
};

const ease = f => (f <= 0 ? 0 : f >= 1 ? 1 : f * f * (3 - 2 * f));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Rodrigues: v turned by angle t (rad) about unit axis k. */
const rot = (v, k, t) => { const c = Math.cos(t), s = Math.sin(t); return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))); };
const UP = [0, 0, 1];
/** Quaternion slerp ([x, y, z, w]), the short way round. */
const slerpQ = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], bb = b;
  if (d < 0) { d = -d; bb = b.map(x => -x); }
  if (d > 0.9995) { const r = a.map((x, i) => x + (bb[i] - x) * t), l = Math.hypot(...r); return r.map(x => x / l); }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((x, i) => wa * x + wb * bb[i]);
};

export const movieLength = m => m.steps.reduce((t, s) => t + Math.max(0, +s.dur || 0), 0);
/** Does the movie build the model up? (Then it starts with no blocks shown.) */
export const buildsUp = m => m.steps.some(s => s.type === 'build');

/** Apply step s, a fraction f (0–1) of the way, to camera state c = { pos, target, zoom }. */
function applyStep(c, s, f, ortho) {
  const e = ease(f);
  switch (s.type) {
    case 'turn': {
      const off = sub(c.pos, c.target);
      return { ...c, pos: add(c.target, rot(off, UP, (+s.angle || 0) * Math.PI / 180 * e)) };
    }
    case 'tilt': {
      const off = sub(c.pos, c.target), right = norm(cross(off, UP));
      // keep clear of looking straight down or up
      const el = Math.asin(Math.max(-1, Math.min(1, dot(norm(off), UP)))), want = (+s.angle || 0) * Math.PI / 180;
      const lim = 85 * Math.PI / 180, turn = Math.max(-lim - el, Math.min(lim - el, want));
      return { ...c, pos: add(c.target, rot(off, right, turn * e)) };
    }
    case 'zoom': {
      const k = Math.pow(Math.max(0.05, +s.factor || 1), e);
      return ortho ? { ...c, zoom: c.zoom * k } : { ...c, pos: add(c.target, mul(sub(c.pos, c.target), 1 / k)) };
    }
    case 'fly': {
      if (!s.view) return c;
      const v = s.view, t = add(c.target, mul(sub(v.target, c.target), e));
      const o0 = sub(c.pos, c.target), o1 = sub(v.pos, v.target), d0 = len(o0), d1 = len(o1);
      // direction: slerp; distance: geometric
      const u0 = norm(o0), u1 = norm(o1), om = Math.acos(Math.max(-1, Math.min(1, dot(u0, u1))));
      let u = u0;
      if (om > 1e-4) { const so = Math.sin(om); u = add(mul(u0, Math.sin((1 - e) * om) / so), mul(u1, Math.sin(e * om) / so)); }
      const d = d0 * Math.pow(d1 / (d0 || 1), e), z = (c.zoom || 1) * Math.pow((v.zoom || 1) / (c.zoom || 1), e);
      // the model's own turn (set with the position buttons) follows along
      const rot = v.rot ? slerpQ(c.rot || [0, 0, 0, 1], v.rot, e) : c.rot;
      return { pos: add(t, mul(u, d)), target: t, zoom: z, ...(rot ? { rot } : {}) };
    }
    default: return c; // pause, build: the camera stays
  }
}

/** The state of the movie at time t (s): camera, and how many blocks are built (null: all). */
export function evaluate(m, start, t, ortho, nBlocks) {
  let c = { ...start }, built = buildsUp(m) ? 0 : null, time = 0;
  for (const s of m.steps) {
    const d = Math.max(0, +s.dur || 0), f = d ? (t - time) / d : (t >= time ? 1 : 0);
    if (f <= 0) break;
    const ff = Math.min(1, f);
    if (s.type === 'build') built = Math.min(nBlocks, (built || 0) + ff * Math.max(0, nBlocks - (built || 0)));
    else c = applyStep(c, s, ff, ortho);
    time += d;
    if (f < 1) break;
  }
  return { camera: c, built };
}

/**
 * Play movie m on the viewer: onTick(t, length) each frame; returns a stop() function. The view returns to
 * where it was when the movie ends or is stopped (unless keepEnd).
 */
export function play(viewer, m, { onTick = () => {}, onEnd = () => {}, keepEnd = false, startPaused = false } = {}) {
  const before = viewer.getView(), start = m.start || before, L = movieLength(m), ortho = viewer.projection === 'ortho';
  const nBlocks = viewer.buildCount;
  viewer.controls.enabled = false;
  let t0 = null, stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    viewer.beforeRender = null;
    viewer.setBuild(null);
    viewer.setLabelTime(null);
    if (!keepEnd) viewer.setView(before);
    viewer.controls.enabled = true;
    onEnd();
  };
  // the first frame straight away (a movie that builds up starts with no blocks)
  const first = evaluate(m, start, 0, ortho, nBlocks);
  viewer.setView(first.camera); viewer.setBuild(first.built); viewer.setLabelTime(0);
  let paused = startPaused;
  viewer.beforeRender = now => {
    if (paused) return;
    t0 ??= now;
    const t = Math.min(L, (now - t0) / 1000), st = evaluate(m, start, t, ortho, nBlocks);
    viewer.setView(st.camera);
    viewer.setBuild(st.built);
    viewer.setLabelTime(t); // labels show between their own from and to times
    onTick(t, L);
    if (t >= L) setTimeout(finish, 0);
  };
  finish.resume = () => { paused = false; };
  return finish;
}

/**
 * Best video format this browser can record: MP4 where supported (Safari, recent Chrome/Electron), else WebM.
 * transparent: a format that keeps the alpha channel — only VP9/VP8 WebM (Chrome, Edge, the desktop app); MP4 can't.
 */
export function recordFormat(transparent = false) {
  const MR = window.MediaRecorder;
  if (!MR) return null;
  const all = [['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm;codecs=vp8', 'webm'], ['video/webm', 'webm']];
  for (const [type, ext] of transparent ? all.filter(([t]) => /vp[89]/.test(t)) : all)
    if (MR.isTypeSupported(type)) return { type, ext };
  return null;
}

/**
 * Record movie m from the viewer's canvas → Promise<{ blob, ext }>. scale: render at that multiple of the
 * screen resolution; fps: frames per second. The grid can be hidden for the recording.
 */
export function record(viewer, m, { scale = 1, fps = 30, grid = true, transparent = false, onTick } = {}) {
  const fmt = recordFormat(transparent);
  if (!fmt) return Promise.reject(new Error(transparent ? 'This browser cannot record video with a transparent background; save PNG frames instead.' : 'This browser cannot record video (no MediaRecorder).'));
  const r = viewer.renderer, pr = r.getPixelRatio();
  r.setPixelRatio(Math.max(1, Math.min(4, scale * (window.devicePixelRatio || 1))));
  viewer.resize();
  if (viewer.grid && !grid) viewer.grid.visible = false;
  if (transparent) viewer.setTransparent(true);
  const stream = r.domElement.captureStream(fps);
  const px = r.domElement.width * r.domElement.height;
  const rec = new MediaRecorder(stream, { mimeType: fmt.type, videoBitsPerSecond: Math.round(Math.min(40e6, Math.max(4e6, px * fps * 0.12))) });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const restore = () => { r.setPixelRatio(pr); viewer.resize(); if (viewer.grid) viewer.grid.visible = true; if (transparent) viewer.setTransparent(false); };
  let stopPlay = null, stopped = false;
  const done = new Promise((resolve, reject) => {
    rec.onstop = () => {
      restore();
      const blob = new Blob(chunks, { type: fmt.type.split(';')[0] });
      // some encoders (VP9 with alpha on some Intel Macs) record nothing at all: say so, so PNG frames can be saved instead
      if (!blob.size) reject(Object.assign(new Error('This computer recorded an empty video.'), { empty: true }));
      else resolve({ blob, ext: fmt.ext });
    };
    rec.onerror = e => { restore(); reject(e.error || new Error('Recording failed.')); };
    // the first frame is on screen before recording starts; a short still lead-in and tail so players
    // don't clip the first and last frames
    stopPlay = play(viewer, m, { onTick, onEnd: () => setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, 300), startPaused: true });
    rec.start(250);
    setTimeout(() => { if (!stopped) stopPlay.resume(); }, 300);
  });
  /** Stop early: the video so far is kept. */
  done.stop = () => { stopped = true; stopPlay?.(); };
  return done;
}

/**
 * PNG encoders: a few workers drawing ImageBitmaps into OffscreenCanvases (in parallel, ~100× faster than
 * canvas.toBlob on a WebGL canvas); canvas.toBlob where workers can't do it. encode(canvas) → Promise<Blob>.
 */
function pngPool() {
  const direct = c => new Promise(res => c.toBlob(res, 'image/png'));
  let workers = [];
  try {
    if (!window.OffscreenCanvas || !window.createImageBitmap) throw new Error();
    const src = `onmessage = async e => { const { bmp, id } = e.data; try { const c = new OffscreenCanvas(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0); bmp.close(); postMessage({ id, blob: await c.convertToBlob({ type: 'image/png' }) }); }
      catch (err) { postMessage({ id, error: String(err) }); } };`;
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const n = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
    workers = Array.from({ length: n }, () => new Worker(url));
    URL.revokeObjectURL(url);
  } catch { workers = []; }
  if (!workers.length) return { size: 2, encode: direct, close() {} };
  const pending = new Map();
  let next = 0;
  for (const w of workers) w.onmessage = e => { const f = pending.get(e.data.id); pending.delete(e.data.id); f?.(e.data); };
  return {
    size: workers.length,
    async encode(canvas) {
      const bmp = await createImageBitmap(canvas), id = next++;
      const out = await new Promise(res => { pending.set(id, res); workers[id % workers.length].postMessage({ bmp, id }, [bmp]); });
      if (!out.blob) throw new Error(`Could not save a frame (${out.error}).`);
      return out.blob;
    },
    close() { workers.forEach(w => w.terminate()); },
  };
}

/**
 * Render movie m frame by frame as transparent PNGs → Promise<{ blob (a ZIP), ext: 'zip', frames }>.
 * Not real time: every frame is drawn exactly, whatever the computer's speed. The frames import into video
 * editors as an image sequence (After Effects, Premiere, DaVinci Resolve, Final Cut via Motion), or ffmpeg
 * turns them into a ProRes 4444 or WebM video with transparency (see the README in the ZIP).
 * The returned promise has stop(): finish early, keeping the frames so far.
 */
export function renderFrames(viewer, m, { scale = 1, fps = 30, grid = true, name = 'movie', onTick = () => {} } = {}) {
  const r = viewer.renderer, pr = r.getPixelRatio(), before = viewer.getView();
  const start = m.start || before, L = movieLength(m), ortho = viewer.projection === 'ortho', nBlocks = viewer.buildCount;
  const n = Math.max(1, Math.round(L * fps) + 1), digits = String(n).length;
  let stopped = false;
  const job = (async () => {
    viewer.controls.enabled = false;
    viewer.beforeRender = () => {}; // the view loop leaves the camera alone; frames are drawn here
    r.setPixelRatio(Math.max(1, Math.min(4, scale * (window.devicePixelRatio || 1))));
    viewer.resize();
    if (viewer.grid && !grid) viewer.grid.visible = false;
    viewer.setTransparent(true);
    const zip = new JSZip(), dir = zip.folder(`${name}_frames`);
    let count = 0, w = 0, h = 0;
    const busy = new Set(), pool = pngPool(), encode = pool.encode;
    try {
      for (let i = 0; i < n && !stopped; i++) {
        const t = Math.min(L, i / fps), st = evaluate(m, start, t, ortho, nBlocks);
        viewer.setView(st.camera); viewer.setBuild(st.built); viewer.setLabelTime(t);
        viewer.drawFrame();
        // the frame is copied now and encoded in the background (workers, in parallel): draw the next ones meanwhile
        const file = `frame_${String(i).padStart(digits, '0')}.png`;
        const p = encode(r.domElement).then(blob => { dir.file(file, blob); busy.delete(p); });
        busy.add(p);
        count++; w = r.domElement.width; h = r.domElement.height;
        onTick(t, L);
        if (busy.size >= pool.size * 3) await Promise.race(busy); else if (i % 4 === 3) await new Promise(res => setTimeout(res, 0));
      }
      await Promise.all(busy);
    } finally {
      pool.close();
      viewer.beforeRender = null;
      viewer.setBuild(null); viewer.setLabelTime(null); viewer.setView(before);
      r.setPixelRatio(pr); viewer.resize();
      if (viewer.grid) viewer.grid.visible = true;
      viewer.setTransparent(false);
      viewer.controls.enabled = true;
    }
    zip.file('README.txt', [
      `${count} frames, ${w} x ${h} pixels, ${fps} frames per second, transparent background (PNG with alpha).`, '',
      'Video editors: import the folder as an image sequence at ' + fps + ' fps',
      '  (After Effects, Premiere Pro, DaVinci Resolve, Motion / Final Cut Pro).', '',
      'Or make a video with transparency using ffmpeg (https://ffmpeg.org), in this folder:',
      `  ProRes 4444 (.mov: Final Cut Pro, Keynote, iMovie, Premiere):`,
      `    ffmpeg -framerate ${fps} -i ${name}_frames/frame_%0${digits}d.png -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le ${name}.mov`,
      `  WebM (VP9, web pages and Chrome):`,
      `    ffmpeg -framerate ${fps} -i ${name}_frames/frame_%0${digits}d.png -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 20 ${name}.webm`, '',
    ].join('\n'));
    // PNGs are compressed already: store them
    return { blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }), ext: 'zip', frames: count };
  })();
  job.stop = () => { stopped = true; };
  return job;
}
