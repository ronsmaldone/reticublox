// Reticublox desktop app: the one thing the page may ask of the app itself — RCSR's net data,
// which a web page can't download from rcsr.net (no https, and other sites aren't allowed to read it).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('reticubloxDesktop', {
  /** Text of RCSR's 3dall.txt (dim 3) or 2dall.txt (dim 2); downloaded once, then kept on disk. */
  rcsrData: (dim, { refresh = false } = {}) => ipcRenderer.invoke('rcsr-data', dim, refresh),
});
