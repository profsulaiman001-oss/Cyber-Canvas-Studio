// Sandboxed preload (must be CommonJS). Exposes only the .spx operations.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spiexelDesktop', {
  saveProject: (fileName, bytes) => ipcRenderer.invoke('spx:save', fileName, bytes),
  saveProjectAs: (fileName, bytes) => ipcRenderer.invoke('spx:save-as', fileName, bytes),
  openProject: () => ipcRenderer.invoke('spx:open'),
  /** Files the OS asked us to open; each is returned once. */
  takePendingFiles: () => ipcRenderer.invoke('spx:take-pending'),
  onPendingFiles: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('spx:pending', listener);
    return () => ipcRenderer.removeListener('spx:pending', listener);
  },
});
