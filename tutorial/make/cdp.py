"""Minimal Chrome DevTools Protocol client (stdlib only): headless Chrome, evaluate JS, screenshots."""
import base64, json, os, socket, struct, subprocess, time, urllib.request

CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

class WS:
    def __init__(self, url):
        host_port, path = url[len('ws://'):].split('/', 1)
        host, port = host_port.split(':')
        self.s = socket.create_connection((host, int(port)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f'GET /{path} HTTP/1.1\r\nHost: {host_port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                        f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
        buf = b''
        while b'\r\n\r\n' not in buf: buf += self.s.recv(4096)
        self.buf = buf.split(b'\r\n\r\n', 1)[1]
    def send(self, text):
        data = text.encode(); n = len(data)
        hdr = bytearray([0x81])
        if n < 126: hdr.append(0x80 | n)
        elif n < 65536: hdr.append(0x80 | 126); hdr += struct.pack('>H', n)
        else: hdr.append(0x80 | 127); hdr += struct.pack('>Q', n)
        mask = os.urandom(4); hdr += mask
        self.s.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.s.recv(1 << 20)
            if not chunk: raise ConnectionError('closed')
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out
    def recv(self):
        msg = b''
        while True:
            b0, b1 = self._read(2)
            n = b1 & 0x7f
            if n == 126: n = struct.unpack('>H', self._read(2))[0]
            elif n == 127: n = struct.unpack('>Q', self._read(8))[0]
            payload = self._read(n)
            op = b0 & 0x0f
            if op in (0, 1, 2): msg += payload
            if b0 & 0x80 and op in (0, 1, 2): return msg.decode()

class Chrome:
    def __init__(self, w=1440, h=810, scale=2, port=9333, profile='/tmp/reticublox-tut-profile'):
        prof = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'profile')
        self.p = subprocess.Popen([CHROME, '--headless=new', f'--remote-debugging-port={port}', f'--user-data-dir={prof}',
                                   '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--use-angle=metal',
                                   '--enable-unsafe-swiftshader', f'--window-size={w},{h}', 'about:blank'],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json'))
                page = [t for t in tabs if t['type'] == 'page'][0]; break
            except Exception: time.sleep(0.2)
        self.ws = WS(page['webSocketDebuggerUrl']); self.id = 0
        self.call('Page.enable'); self.call('Runtime.enable')
        self.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=scale, mobile=False)
        self.w, self.h = w, h
    def call(self, method, **params):
        self.id += 1; mid = self.id
        self.ws.send(json.dumps({'id': mid, 'method': method, 'params': params}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get('id') == mid:
                if 'error' in m: raise RuntimeError(f"{method}: {m['error']}")
                return m.get('result', {})
            if m.get('method') == 'Runtime.exceptionThrown':
                print('PAGE EXCEPTION', m['params']['exceptionDetails'].get('exception', {}).get('description', '')[:300])
    def js(self, expr):
        r = self.call('Runtime.evaluate', expression=f'(async () => {{ {expr} }})()', awaitPromise=True, returnByValue=True)
        if 'exceptionDetails' in r: raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description', str(r['exceptionDetails']))[:500])
        return r.get('result', {}).get('value')
    def go(self, url):
        self.call('Page.navigate', url=url); time.sleep(1.5)
    def shot(self, path, clip=None):
        args = {'format': 'png'}
        if clip: args['clip'] = {**clip, 'scale': 1}
        data = self.call('Page.captureScreenshot', **args)['data']
        open(path, 'wb').write(base64.b64decode(data))
    def mouse(self, typ, x, y, buttons=0, button='none'):
        self.call('Input.dispatchMouseEvent', type=typ, x=x, y=y, buttons=buttons, button=button)
    def close(self):
        try: self.call('Browser.close')
        except Exception: pass
        self.p.terminate()
