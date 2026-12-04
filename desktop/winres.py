#!/usr/bin/env python3
"""Give Electron's electron.exe Reticublox's icon and name, on a Mac, with no Windows tools.

    python3 winres.py Reticublox.exe icon.png 1.17.1

Windows shows an .exe's icon and its "File description" / "Product name" (Explorer, Task Manager,
the taskbar) from resources stored inside the file. This rewrites them in place:

  * every icon image of the main icon group is replaced by icon.png scaled to that size, as a PNG
    (Windows Vista and later read PNG icons at any size); one too big for its slot is reduced to
    256 colours, which looks the same at icon size;
  * the version information block is rebuilt with Reticublox's name and version;
  * a code signature, if the file has one, is removed: it would no longer match the changed file,
    and a broken signature is worse than none (Electron's own downloads are not signed).

Nothing is moved: each new resource is written over the old one, which must be at least as big.
Uses only Python's standard library and macOS's `sips` to scale the icon.
"""
import os
import struct
import subprocess
import sys
import tempfile
import zlib
from collections import Counter

RT_ICON, RT_GROUP_ICON, RT_VERSION = 3, 14, 16


class PE:
    def __init__(self, data):
        self.d = data
        pe = struct.unpack_from('<I', data, 0x3C)[0]
        if data[pe:pe + 4] != b'PE\0\0':
            raise SystemExit('not a Windows program')
        nsec, = struct.unpack_from('<H', data, pe + 6)
        optsize, = struct.unpack_from('<H', data, pe + 20)
        opt = pe + 24
        magic, = struct.unpack_from('<H', data, opt)
        dd = opt + (112 if magic == 0x20B else 96)  # data directories (PE32+ / PE32)
        self.checksum_at = opt + 64
        self.security_at = dd + 4 * 8
        self.rsrc_rva, self.rsrc_size = struct.unpack_from('<II', data, dd + 2 * 8)
        self.sections = []
        for i in range(nsec):
            s = opt + optsize + 40 * i
            vsize, va, rawsize, rawptr = struct.unpack_from('<IIII', data, s + 8)
            self.sections.append((va, max(vsize, rawsize), rawptr))

    def off(self, rva):
        for va, size, raw in self.sections:
            if va <= rva < va + size:
                return raw + rva - va
        raise ValueError(f'RVA {rva:#x} is in no section')

    def resources(self):
        """{(type, id): [(lang, data_entry_offset, rva, size)]}"""
        base = self.off(self.rsrc_rva)
        out = {}

        def entries(o):
            named, ids = struct.unpack_from('<HH', self.d, base + o + 12)
            for i in range(named + ids):
                name, ptr = struct.unpack_from('<II', self.d, base + o + 16 + 8 * i)
                yield name, ptr

        for t, tp in entries(0):
            if not tp & 0x80000000:
                continue
            for n, np in entries(tp & 0x7FFFFFFF):
                if not np & 0x80000000:
                    continue
                for lang, lp in entries(np & 0x7FFFFFFF):
                    rva, size = struct.unpack_from('<II', self.d, base + lp)
                    out.setdefault((t, n), []).append((lang, base + lp, rva, size))
        return out

    def replace(self, entry_off, rva, old_size, new):
        if len(new) > old_size:
            raise SystemExit(f'new resource ({len(new)} bytes) is bigger than the old one ({old_size})')
        o = self.off(rva)
        self.d[o:o + old_size] = new + b'\0' * (old_size - len(new))
        struct.pack_into('<I', self.d, entry_off + 4, len(new))


def scaled_png(src, size, tmp):
    out = os.path.join(tmp, f'{size}.png')
    subprocess.run(['sips', '-z', str(size), str(size), src, '--out', out], check=True, capture_output=True)
    return open(out, 'rb').read()


# -- a 256-colour PNG, for an icon image too big for the slot it replaces ------------------------
def _chunk(t, c):
    return struct.pack('>I', len(c)) + t + c + struct.pack('>I', zlib.crc32(t + c) & 0xFFFFFFFF)


def _decode_rgba(b):
    """Pixels of an 8-bit RGBA, non-interlaced PNG (what sips writes)."""
    i, idat = 8, b''
    while i < len(b):
        n, = struct.unpack('>I', b[i:i + 4])
        t, c = b[i + 4:i + 8], b[i + 8:i + 8 + n]
        i += 12 + n
        if t == b'IHDR':
            w, h, depth, ctype, _, _, inter = struct.unpack('>IIBBBBB', c)
        elif t == b'IDAT':
            idat += c
    if (depth, ctype, inter) != (8, 6, 0):
        raise SystemExit('icon.png must be 8-bit RGBA')
    raw, st, out, prev, p = zlib.decompress(idat), w * 4, bytearray(), bytearray(w * 4), 0
    for _ in range(h):
        f, line = raw[p], bytearray(raw[p + 1:p + 1 + st])
        p += 1 + st
        for x in range(st):
            a, up, ul = (line[x - 4] if x >= 4 else 0), prev[x], (prev[x - 4] if x >= 4 else 0)
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + up) & 255
            elif f == 3: line[x] = (line[x] + (a + up) // 2) & 255
            elif f == 4:
                q = a + up - ul
                pa, pb, pc = abs(q - a), abs(q - up), abs(q - ul)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else up if pb <= pc else ul)) & 255
        out += line
        prev = line
    return w, h, out


def palette_png(png):
    """The same image with at most 256 colours (median cut), about a third of the size."""
    w, h, px = _decode_rgba(png)
    count = Counter(bytes(px[i:i + 4]) for i in range(0, len(px), 4))
    boxes = [list(count.items())]
    while len(boxes) < 256:
        best = None
        for bi, b in enumerate(boxes):
            if len(b) < 2:
                continue
            span = [max(c[0][k] for c in b) - min(c[0][k] for c in b) for k in range(4)]
            k = max(range(4), key=lambda k: span[k])
            score = span[k] * sum(c[1] for c in b) ** 0.5
            if best is None or score > best[0]:
                best = (score, bi, k)
        if not best:
            break
        _, bi, k = best
        b = sorted(boxes.pop(bi), key=lambda c: c[0][k])
        half, acc, j = sum(c[1] for c in b) / 2, 0, 0
        for j, c in enumerate(b):
            acc += c[1]
            if acc >= half:
                break
        j = min(j, len(b) - 2)
        boxes += [b[:j + 1], b[j + 1:]]
    pal = []
    for b in boxes:
        t = sum(c[1] for c in b)
        pal.append(tuple(round(sum(c[0][k] * c[1] for c in b) / t) for k in range(4)))
    index = {c: min(range(len(pal)), key=lambda i: sum((c[k] - pal[i][k]) ** 2 * (2 if k == 3 else 1) for k in range(4)))
             for c in count}
    rows = b''.join(b'\0' + bytes(index[bytes(px[(y * w + x) * 4:(y * w + x) * 4 + 4])] for x in range(w)) for y in range(h))
    return (b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 3, 0, 0, 0))
            + _chunk(b'PLTE', b''.join(bytes(p[:3]) for p in pal)) + _chunk(b'tRNS', bytes(p[3] for p in pal))
            + _chunk(b'IDAT', zlib.compress(rows, 9)) + _chunk(b'IEND', b''))


def version_info(name, version, exe):
    """A VS_VERSIONINFO block: fixed file info plus one English/Unicode string table."""
    def node(key, value=b'', children=b'', text=False):
        k = (key + '\0').encode('utf-16-le')
        head = 6 + len(k)
        pad1 = b'\0' * ((4 - head % 4) % 4)
        body = value + b'\0' * ((4 - len(value) % 4) % 4) + children if value else children
        total = head + len(pad1) + len(body)
        vlen = len(value) // 2 if text else len(value)
        return struct.pack('<HHH', total, vlen, 1 if text else 0) + k + pad1 + body

    def pad(b):
        return b + b'\0' * ((4 - len(b) % 4) % 4)

    nums = [int(x) for x in (version.split('.') + ['0', '0', '0'])[:4]]
    ms, ls = nums[0] << 16 | nums[1], nums[2] << 16 | nums[3]
    fixed = struct.pack('<13I', 0xFEEF04BD, 0x00010000, ms, ls, ms, ls, 0x3F, 0, 0x40004, 1, 0, 0, 0)
    strings = [('CompanyName', name), ('FileDescription', name), ('FileVersion', version),
               ('InternalName', name), ('LegalCopyright', f'{name} — magnetic COF/MOF model blocks'),
               ('OriginalFilename', exe), ('ProductName', name), ('ProductVersion', version)]
    table = b''.join(pad(node(k, (v + '\0').encode('utf-16-le'), text=True)) for k, v in strings)
    sfi = node('StringFileInfo', children=node('040904B0', children=table, text=True), text=True)
    vfi = node('VarFileInfo', children=node('Translation', struct.pack('<HH', 0x0409, 1200)), text=True)
    return node('VS_VERSION_INFO', fixed, pad(sfi) + vfi)


def main(exe, icon, version):
    pe = PE(bytearray(open(exe, 'rb').read()))
    res = pe.resources()

    # icons: the first icon group is the program's icon
    groups = sorted(k for k in res if k[0] == RT_GROUP_ICON)
    if not groups:
        raise SystemExit('no icon in the program')
    icons = {k[1]: v[0] for k, v in res.items() if k[0] == RT_ICON}
    _, gentry, grva, gsize = res[groups[0]][0]
    g = bytearray(pe.d[pe.off(grva):pe.off(grva) + gsize])
    count, = struct.unpack_from('<H', g, 4)
    done = []
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(count):
            e = 6 + 14 * i
            w, h = g[e] or 256, g[e + 1] or 256
            iid, = struct.unpack_from('<H', g, e + 12)
            _, ientry, irva, isize = icons[iid]
            png = scaled_png(icon, w, tmp)
            if len(png) > isize:
                png = palette_png(png)
            pe.replace(ientry, irva, isize, png)
            struct.pack_into('<HHI', g, e + 4, 1, 32, len(png))  # planes, bits per pixel, size
            done.append(f'{w}×{h}')
    pe.replace(gentry, grva, gsize, bytes(g))

    # name and version
    for key in (k for k in res if k[0] == RT_VERSION):
        for _, ventry, vrva, vsize in res[key]:
            pe.replace(ventry, vrva, vsize, version_info('Reticublox', version, os.path.basename(exe)))

    # drop the (now invalid) code signature, which sits at the end of the file
    cert_off, cert_size = struct.unpack_from('<II', pe.d, pe.security_at)
    if cert_off and cert_off + cert_size == len(pe.d):
        del pe.d[cert_off:]
    struct.pack_into('<II', pe.d, pe.security_at, 0, 0)
    struct.pack_into('<I', pe.d, pe.checksum_at, 0)

    open(exe, 'wb').write(pe.d)
    print(f'{os.path.basename(exe)}: icon ({", ".join(done)}), name Reticublox {version}, signature removed')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
