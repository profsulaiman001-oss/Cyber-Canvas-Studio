import { app, BrowserWindow, dialog, ipcMain } from 'electron';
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

// Largest .spx accepted by the native open dialog.
const MAX_SPX_BYTES = 512 * 1024 * 1024;

/** Documents/Spiexel, created on demand. */
function ensureProjectsDir() {
  const dir = path.join(app.getPath('documents'), 'Spiexel');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function registerProjectHandlers() {
  ipcMain.handle('spx:save', async (_event, requestedName, bytes) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('Invalid project data');
    const dir = ensureProjectsDir();
    // basename + character filter: the renderer can never write outside the folder.
    const base =
      path
        .basename(String(requestedName))
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .replace(/\.spx$/i, '')
        .replace(/^[.\s]+|[.\s]+$/g, '')
        .slice(0, 90) || 'spiexel-project';

    // Never overwrite an existing project: "name.spx", "name (2).spx", …
    for (let n = 1; n < 1000; n += 1) {
      const fileName = n === 1 ? `${base}.spx` : `${base} (${n}).spx`;
      const target = path.join(dir, fileName);
      try {
        await fs.promises.writeFile(target, bytes, { flag: 'wx' });
        return { path: target, fileName };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    throw new Error('Too many projects with this name');
  });

  ipcMain.handle('spx:open', async (event) => {
    const options = {
      title: 'Import Spiexel Project',
      defaultPath: ensureProjectsDir(),
      properties: ['openFile'],
      filters: [
        { name: 'Spiexel Project', extensions: ['spx'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner ? await dialog.showOpenDialog(owner, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return null;
    const file = result.filePaths[0];
    if ((await fs.promises.stat(file)).size > MAX_SPX_BYTES) throw new Error('That file is too large to import');
    return { fileName: path.basename(file), data: await fs.promises.readFile(file) };
  });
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
      preload: path.join(__dirname, 'electron-preload.cjs'),
    },
  });

  win.once('ready-to-show', () => win.show());

  const indexPath = path.join(__dirname, 'dist', 'index.html');
  win.loadFile(indexPath);
}

app.whenReady().then(() => {
  // Groups the taskbar button under the Spiexel icon on Windows.
  app.setAppUserModelId('com.spiexel.app');
  registerProjectHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
