// Sandboxed preload (must be CommonJS). Exposes only the two .spx operations.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spiexelDesktop', {
  saveProject: (fileName, bytes) => ipcRenderer.invoke('spx:save', fileName, bytes),
  openProject: () => ipcRenderer.invoke('spx:open'),
});
