import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cdp import Chrome
from scenes import SCENES
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'shots'); os.makedirs(OUT, exist_ok=True)
only = sys.argv[1:]
helpers = open(os.path.join(HERE, 'helpers.js')).read()
c = Chrome(w=1440, h=810, scale=2)
c.call('Emulation.setEmulatedMedia', features=[{'name': 'prefers-color-scheme', 'value': 'light'}])
def fresh():
    c.go('http://127.0.0.1:8765/')
    c.js("Object.keys(localStorage).filter(k => k.startsWith('reticublox')).forEach(k => localStorage.removeItem(k)); return 1")
    c.go('http://127.0.0.1:8765/'); time.sleep(3)
    c.call('Runtime.evaluate', expression=helpers)
    c.js("await T.ready(500); return 1")
fresh()
for s in SCENES:
    if s.get('reset'): fresh()
    try: c.js(f"await T.ui('{s.get('ui', 'simple')}'); " + s['js'] + '; return 1')
    except Exception as e: print('FAIL', s['id'], e); continue
    time.sleep(0.4)
    if only and s['id'] not in only and not any(s['id'].startswith(o) for o in only): continue
    c.shot(os.path.join(OUT, s['id'] + '.png'))
    if s.get('clip'):
        # a clip of what plays in the 3D view (a movie preview): frames at 15 per second
        fd = os.path.join(OUT, s['id'] + '-frames'); os.makedirs(fd, exist_ok=True)
        t0 = time.time(); k = 0
        while time.time() - t0 < s['clip']:
            data = c.call('Page.captureScreenshot', format='jpeg', quality=88)['data']
            open(os.path.join(fd, f'{k:03d}.jpg'), 'wb').write(__import__('base64').b64decode(data)); k += 1
            time.sleep(max(0, t0 + k / 15 - time.time()))
        c.js("document.querySelector('[data-mv=\"stop\"]')?.click(); return 1")
        # the still for the written tutorial: halfway through the clip (a JPEG; sips reads it by content)
        mid = os.path.join(fd, f'{min(k - 1, int(k * 0.5)):03d}.jpg')
        open(os.path.join(OUT, s['id'] + '.png'), 'wb').write(open(mid, 'rb').read())
    if s.get('orbit'):
        fd = os.path.join(OUT, s['id'] + '-frames'); os.makedirs(fd, exist_ok=True)
        r = c.js("const r = document.querySelector('#viewer canvas').getBoundingClientRect(); return [r.left + r.width/2, r.top + r.height/2]")
        x0, y0 = r; n = 90
        c.mouse('mouseMoved', x0 - 150, y0); c.mouse('mousePressed', x0 - 150, y0, buttons=1, button='left')
        for k in range(n):
            c.mouse('mouseMoved', x0 - 150 + k * 4, y0 + 15 * __import__('math').sin(k / n * 6.28), buttons=1)
            time.sleep(0.03)
            data = c.call('Page.captureScreenshot', format='jpeg', quality=88)['data']
            open(os.path.join(fd, f'{k:03d}.jpg'), 'wb').write(__import__('base64').b64decode(data))
        c.mouse('mouseReleased', x0 - 150 + n * 4, y0, button='left')
    print('ok', s['id'])
c.close()
