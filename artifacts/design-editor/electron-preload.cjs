// Sandboxed preload (must be CommonJS). Exposes only the .spx operations.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spiexelDesktop', {
  saveProject: (fileName, bytes) => ipcRenderer.invoke('spx:save', fileName, bytes),
  saveProjectAs: (fileName, bytes) => ipcRenderer.invoke('spx:save-as', fileName, bytes),
  openProject: () => ipcRenderer.invoke('spx:open'),
  /** Files the OS asked us to open; each is returned once. */
  takePendingFiles: () => ipcRenderer.invoke('spx:take-pending'),
  /** Offline "Send to Phone": temporary local-network server for one project. */
  startHandoff: (fileName, bytes) => ipcRenderer.invoke('handoff:start', fileName, bytes),
  startHandoffReceive: () => ipcRenderer.invoke('handoff:receive'),
  stopHandoff: () => ipcRenderer.invoke('handoff:stop'),
  onHandoffStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('handoff:status', listener);
    return () => ipcRenderer.removeListener('handoff:status', listener);
  },
  onPendingFiles: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('spx:pending', listener);
    return () => ipcRenderer.removeListener('spx:pending', listener);
  },
});
