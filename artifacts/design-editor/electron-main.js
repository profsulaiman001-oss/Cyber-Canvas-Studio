import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BG = '#0d1117';

// Spiexel "S" icon: multi-size .ico on Windows, PNG elsewhere.
function resolveIcon() {
  const candidates =
    process.platform === 'win32'
      ? ['build/icon.ico', 'public/icon.png', 'dist/icon.png']
      : ['build/icon.png', 'public/icon.png', 'dist/icon.png'];
  for (const rel of candidates) {
    const full = path.join(__dirname, rel);
    if (fs.existsSync(full)) return full;
  }
  return undefined;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'Spiexel',
    icon: resolveIcon(),
    backgroundColor: BG,
    show: false, // shown on ready-to-show: no white window flash
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  const indexPath = path.join(__dirname, 'dist', 'index.html');
  win.loadFile(indexPath);
}

app.whenReady().then(() => {
  // Groups the taskbar button under the Spiexel icon on Windows.
  app.setAppUserModelId('com.spiexel.app');
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
