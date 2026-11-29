// Reticublox — save the 3D view as an image with a transparent background: PNG, TIFF, GIF or PDF.
// Input everywhere: { width, height, data } with straight (not premultiplied) RGBA bytes, as from
// a 2D canvas's getImageData. No libraries: TIFF, GIF and PDF are written here; deflate comes from
// the browser's CompressionStream.

const deflate = async bytes =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

export const IMAGE_FORMATS = {
  png: { label: 'PNG', type: 'image/png' },
  tif: { label: 'TIFF', type: 'image/tiff' },
  gif: { label: 'GIF', type: 'image/gif' },
  pdf: { label: 'PDF', type: 'application/pdf' },
};

/** Encode an image as a Blob in the given format ('png' | 'tif' | 'gif' | 'pdf'). dpi is stored in TIFF and sets PDF page size. */
export async function encodeImage(img, fmt, { dpi = 300 } = {}) {
  if (fmt === 'png') return pngBlob(img);
  if (fmt === 'tif') return new Blob([await tiff(img, dpi)], { type: 'image/tiff' });
  if (fmt === 'gif') return new Blob([gif(img)], { type: 'image/gif' });
  if (fmt === 'pdf') return new Blob([await pdf(img, dpi)], { type: 'application/pdf' });
  throw new Error('Unknown image format ' + fmt);
}

function pngBlob(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return new Promise(res => c.toBlob(res, 'image/png'));
}

/** Crop to the drawn pixels plus a margin, so the picture isn't mostly empty space. */
export function trimImage(img, margin = 0.04) {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return img;
  const m = Math.round(Math.max(x1 - x0, y1 - y0) * margin);
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
  const W = x1 - x0 + 1, H = y1 - y0 + 1, out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) out.set(data.subarray(((y + y0) * w + x0) * 4, ((y + y0) * w + x1 + 1) * 4), y * W * 4);
  return { width: W, height: H, data: out };
}

// ---------------- TIFF: RGBA, 8 bits, Adobe deflate, unassociated alpha ----------------
async function tiff({ width: w, height: h, data }, dpi) {
  const pix = await deflate(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  const tags = [ // [tag, type (3 short, 4 long, 5 rational), count, value | offset placeholder]
    [256, 4, 1, w], [257, 4, 1, h], [258, 3, 4, 'bps'], [259, 3, 1, 8], [262, 3, 1, 2], [273, 4, 1, 'strip'],
    [277, 3, 1, 4], [278, 4, 1, h], [279, 4, 1, pix.length], [282, 5, 1, 'xres'], [283, 5, 1, 'yres'],
    [284, 3, 1, 1], [296, 3, 1, 2], [338, 3, 1, 2],
  ];
  const ifdAt = 8, ifdLen = 2 + tags.length * 12 + 4;
  const bpsAt = ifdAt + ifdLen, resAt = bpsAt + 8, stripAt = resAt + 16;
  const buf = new ArrayBuffer(stripAt + pix.length), v = new DataView(buf);
  v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, ifdAt, true);
  v.setUint16(ifdAt, tags.length, true);
  const ext = { bps: bpsAt, strip: stripAt, xres: resAt, yres: resAt + 8 };
  tags.forEach(([tag, type, count, val], i) => {
    const o = ifdAt + 2 + i * 12;
    v.setUint16(o, tag, true); v.setUint16(o + 2, type, true); v.setUint32(o + 4, count, true);
    const x = typeof val === 'string' ? ext[val] : val;
    if (type === 3 && count === 1) v.setUint16(o + 8, x, true); else v.setUint32(o + 8, x, true);
  });
  v.setUint32(ifdAt + ifdLen - 4, 0, true);
  for (let k = 0; k < 4; k++) v.setUint16(bpsAt + k * 2, 8, true);
  for (const o of [resAt, resAt + 8]) { v.setUint32(o, dpi, true); v.setUint32(o + 4, 1, true); }
  new Uint8Array(buf).set(pix, stripAt);
  return buf;
}

// ---------------- GIF: 255 colours (median cut) + one fully transparent index ----------------
function gif({ width: w, height: h, data }) {
  const n = w * h, opaque = i => data[i * 4 + 3] >= 128;
  // palette from a sample of the opaque pixels
  const step = Math.max(1, Math.floor(n / 120000)), sample = [];
  for (let i = 0; i < n; i += step) if (opaque(i)) sample.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
  const palette = medianCut(sample.length ? sample : [[0, 0, 0]], 255);
  const T = palette.length; // transparent index, after the colours
  const cache = new Map(), idx = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!opaque(i)) { idx[i] = T; continue; }
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2], key = (r >> 2) << 12 | (g >> 2) << 6 | (b >> 2);
    let k = cache.get(key);
    if (k === undefined) {
      let best = Infinity;
      for (let j = 0; j < T; j++) {
        const p = palette[j], d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2;
        if (d < best) { best = d; k = j; }
      }
      cache.set(key, k);
    }
    idx[i] = k;
  }
  const out = [];
  const u16 = x => out.push(x & 255, x >> 8);
  out.push(...'GIF89a'.split('').map(c => c.charCodeAt(0)));
  u16(w); u16(h); out.push(0xf7, 0, 0); // global colour table, 256 entries
  for (let j = 0; j < 256; j++) out.push(...(palette[j] || [0, 0, 0]));
  out.push(0x21, 0xf9, 4, 0x01, 0, 0, T, 0); // graphic control: transparent index T
  out.push(0x2c); u16(0); u16(0); u16(w); u16(h); out.push(0);
  out.push(8);
  const lzw = lzwEncode(idx, 8);
  for (let i = 0; i < lzw.length; i += 255) { const c = lzw.subarray(i, i + 255); out.push(c.length); for (const b of c) out.push(b); }
  out.push(0, 0x3b);
  return new Uint8Array(out);
}

function medianCut(px, k) {
  const boxes = [px];
  while (boxes.length < k) {
    let bi = -1, bc = 0, br = 0;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      for (let c = 0; c < 3; c++) {
        let lo = 255, hi = 0;
        for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
        if (hi - lo > br) { br = hi - lo; bi = i; bc = c; }
      }
    });
    if (bi < 0 || br === 0) break;
    const b = boxes[bi].sort((p, q) => p[bc] - q[bc]), m = b.length >> 1;
    boxes.splice(bi, 1, b.slice(0, m), b.slice(m));
  }
  return boxes.map(b => [0, 1, 2].map(c => Math.round(b.reduce((s, p) => s + p[c], 0) / b.length)));
}

function lzwEncode(idx, minSize) {
  const clear = 1 << minSize, eoi = clear + 1, out = [];
  let size = minSize + 1, next = eoi + 1, dict = new Map(), acc = 0, bits = 0;
  const emit = code => { acc |= code << bits; bits += size; while (bits >= 8) { out.push(acc & 255); acc >>>= 8; bits -= 8; } };
  emit(clear);
  let prefix = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const c = idx[i], key = prefix << 8 | c, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); size = minSize + 1; next = eoi + 1; }
    prefix = c;
  }
  emit(prefix); emit(eoi);
  if (bits > 0) out.push(acc & 255);
  return new Uint8Array(out);
}

// ---------------- PDF: one page, RGB image with an alpha soft mask ----------------
async function pdf({ width: w, height: h, data }, dpi) {
  const rgb = new Uint8Array(w * h * 3), a = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = data[i * 4]; rgb[i * 3 + 1] = data[i * 4 + 1]; rgb[i * 3 + 2] = data[i * 4 + 2]; a[i] = data[i * 4 + 3]; }
  const [zr, za] = await Promise.all([deflate(rgb), deflate(a)]);
  const W = +(w * 72 / dpi).toFixed(2), H = +(h * 72 / dpi).toFixed(2);
  const content = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`;
  const enc = s => new TextEncoder().encode(s);
  const objs = [
    enc('<< /Type /Catalog /Pages 2 0 R >>'),
    enc('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    enc(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 6 0 R >>`),
    [enc(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /SMask 5 0 R /Length ${zr.length} >>\nstream\n`), zr, enc('\nendstream')],
    [enc(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${za.length} >>\nstream\n`), za, enc('\nendstream')],
    enc(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`),
  ];
  const parts = [enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')], offs = [];
  let pos = parts[0].length;
  const push = b => { parts.push(b); pos += b.length; };
  objs.forEach((o, i) => {
    offs.push(pos);
    push(enc(`${i + 1} 0 obj\n`));
    for (const b of [].concat(o)) push(b);
    push(enc('\nendobj\n'));
  });
  const xref = pos;
  push(enc(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}` +
    `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return new Blob(parts).arrayBuffer();
}
