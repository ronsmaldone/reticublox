// Reticublox desktop app (Electron). Serves the web app from inside the app bundle on a private
// app:// scheme (WebAssembly and ES modules need a real origin; file:// won't do), in its own window.
const { app, BrowserWindow, protocol, shell, Menu, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs/promises');

const ROOT = __dirname; // index.html, css/, js/, vendor/ sit next to this file inside the bundle
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.gif': 'image/gif', '.jpg': 'image/jpeg', '.md': 'text/markdown', '.txt': 'text/plain',
};

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600,
    title: 'Reticublox', backgroundColor: '#14171c', show: false,
    // Windows and Linux take the window and taskbar icon from here; the Mac app uses its .icns
    ...(process.platform !== 'darwin' && { icon: path.join(__dirname, 'icon.png')}),
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  if (process.env.RETICUBLOX_SELFTEST) selfTest(win);
  else win.once('ready-to-show', () => win.show());
  // links to the web open in the normal browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
  win.loadURL('app://reticublox/index.html');
}

// RETICUBLOX_SELFTEST=1 …/Reticublox: load the app hidden, exercise the WebAssembly libraries and
// the structure editor, print the result and quit (used to check a fresh build).
function selfTest(win) {
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) console.log('page error:', msg); });
  win.webContents.once('did-finish-load', async () => {
    try {
      const r = await win.webContents.executeJavaScript(`(async () => {
        const until = async (f, ms = 30000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 200)); } return true; };
        const status = await until(() => /Ready/.test(document.querySelector('#status')?.textContent || ''));
        const chem = await import('./js/chem.js'), geo = await import('./js/geometry.js'), imp = await import('./js/import3d.js');
        const mm = chem.parseMolecule('OC(=O)c1cc(C(O)=O)cc(C(O)=O)c1');
        const g = chem.autoDetectGroup(mm);
        const P = { flareLength: 10, rodRadius: 3, flareRadius: 5, hubRadius: 6, atomRadius: 5.5, magnetDiameter: 6, magnetThickness: 3, clearance: 0.15, segments: 32, bulgeRadius: 6 };
        const spec = chem.sbuModelSpec('Cu₂/Zn₂ paddlewheel (4-c square)', { scale: 10, P });
        const s = geo.buildSolid(spec, P); const solid = s.decompose().length + ' shell(s), genus ' + s.genus(); s.delete();
        const xyz = '3\\nwater-free test\\nC 0 0 0\\nO 1.21 0 0\\nC -0.7 1.2 0.3\\n';
        const i3 = imp.importStructure(xyz, 't.xyz').molblock.includes('M  END');
        const sc = document.createElement('script'); sc.src = 'vendor/jsme/jsme.nocache.js'; document.body.append(sc);
        const jsme = await until(() => !!window.JSApplet, 20000);
        const builders = [...document.querySelectorAll('.seg.builder button')].map(b => b.textContent).join(' | ');
        const rcsrBridge = typeof window.reticubloxDesktop?.rcsrData === 'function';
        let rcsr2d = null;
        if (rcsrBridge && ${JSON.stringify(!!process.env.RETICUBLOX_SELFTEST_RCSR)}) { const t = await window.reticubloxDesktop.rcsrData(2); rcsr2d = { chars: t.length, kgm: t.includes('\\nkgm\\n') }; }
        // movies: the recording format, and a one-second test recording of the 3D view
        const mv = await import('./js/movie.js'), viewer = window.__reticublox?.viewer;
        let movie = mv.recordFormat()?.ext || 'none';
        if (viewer && movie !== 'none') {
          const rec = await Promise.race([mv.record(viewer, { steps: [{ type: 'turn', angle: 60, dur: 1 }] }, { fps: 30 }).then(r => r.blob.size), new Promise(r => setTimeout(() => r(0), 15000))]);
          movie += rec > 1000 ? ' ok' : ' failed';
        }
        // movies with a transparent background: a WebM that keeps the alpha channel, and PNG frames
        let clear = [];
        if (viewer) {
          let stage = 'record';
          try {
            const short = { steps: [{ type: 'turn', angle: 30, dur: 0.5 }] };
            const blob = mv.recordFormat(true) ? await mv.record(viewer, short, { fps: 30, transparent: true }).then(r => r.blob, e => { if (e.empty) return null; throw e; }) : undefined;
            if (blob === null) clear.push('webm empty: PNG frames instead');
            else if (blob) {
              stage = 'decode';
              const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(blob);
              await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; });
              v.currentTime = 0.2; await new Promise(ok => { v.onseeked = ok; setTimeout(ok, 1500); });
              const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
              const g2 = c.getContext('2d'); g2.drawImage(v, 0, 0);
              clear.push(g2.getImageData(2, 2, 1, 1).data[3] < 40 ? 'webm alpha ok' : 'webm opaque');
            } else clear.push('no webm');
            stage = 'png';
            const fr = await mv.renderFrames(viewer, short, { fps: 30 });
            clear.push(fr.frames > 10 && fr.blob.size > 1000 ? 'png ok' : 'png failed');
          } catch (e) { clear.push('failed at ' + stage + ': ' + (e?.message || e?.target?.error?.message || e?.type || String(e))); }
        }
        return { status, group: g, solid, import3d: i3, cifBuilder: typeof imp.importFramework === 'function' && /CIF/.test(builders), jsme, zip: !!window.JSZip, rcsrBridge, rcsr2d, movie, clear: clear.join(', ') };
      })()`);
      console.log('SELFTEST', JSON.stringify(r));
    } catch (e) { console.log('SELFTEST failed', e.message); }
    app.quit();
  });
}

// RCSR's net data (3dall.txt / 2dall.txt) for adding nets by link or name. Only these two files, only
// from rcsr.net; downloaded once and kept in the app's data folder.
ipcMain.handle('rcsr-data', async (_e, dim, refresh) => {
  if (dim !== 2 && dim !== 3) throw new Error('Unknown RCSR data set');
  const dir = path.join(app.getPath('userData'), 'rcsr'), file = path.join(dir, `${dim}dall.txt`);
  if (!refresh) { try { return await fs.readFile(file, 'utf8'); } catch { /* not downloaded yet */ } }
  const res = await fetch(`http://rcsr.net/data/${dim}dall.txt`);
  if (!res.ok) throw new Error(`rcsr.net answered ${res.status}`);
  const text = await res.text();
  if (text.length < 1000 || !/^\s*start\s*$/m.test(text)) throw new Error('rcsr.net sent something that is not its net data');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, text);
  return text;
});

// Windows groups the taskbar button and notifications under this id
if (process.platform === 'win32') app.setAppUserModelId('org.reticublox.app');
app.setAboutPanelOptions?.({ applicationName: 'Reticublox', copyright: 'Magnetic COF/MOF model blocks', website: 'https://ronsmaldone.github.io/reticublox/' });

app.whenReady().then(() => {
  protocol.handle('app', async req => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT + path.sep)) return new Response('Not found', { status: 404 });
    try {
      const body = await fs.readFile(file);
      return new Response(body, { headers: { 'content-type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []), { role: 'fileMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [
      // Windows and Linux usually have no app for .md files: open the README on GitHub there
      { label: 'Reticublox README', click: () => mac ? shell.openPath(path.join(ROOT, 'README.md')) : shell.openExternal('https://github.com/ronsmaldone/reticublox#readme') },
      { label: 'Tutorial', click: () => shell.openExternal('https://ronsmaldone.github.io/reticublox/tutorial/') },
      ...(mac ? [] : [{ type: 'separator' }, { label: `About Reticublox ${app.getVersion()}`, click: () => app.showAboutPanel() }]),
    ] },
  ]));
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
