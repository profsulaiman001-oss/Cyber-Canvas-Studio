import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerHandoffHandlers, stopHandoff } from './electron-handoff.js';
import { registerLinkHandlers, stopLink } from './electron-link.js';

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

/** basename + character filter: the renderer can never pick a path outside the folder. */
function safeProjectBaseName(requestedName) {
  return (
    path
      .basename(String(requestedName))
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .replace(/\.spx$/i, '')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .slice(0, 90) || 'spiexel-project'
  );
}

/* ── Opening .spx files from the OS (double-click, "Open with", command line) ── */
let mainWindow = null;
/** Paths waiting for the renderer. Only the main process ever adds to this. */
const pendingFiles = [];

function spxArguments(argv, cwd) {
  return argv
    .slice(1)
    .filter((arg) => !arg.startsWith('-') && /\.spx$/i.test(arg))
    .map((arg) => path.resolve(cwd, arg));
}

function focusWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function queueFiles(paths) {
  if (!paths.length) return;
  pendingFiles.push(...paths);
  // The renderer also asks on start-up, so a message sent too early is harmless.
  mainWindow?.webContents.send('spx:pending');
}

async function readProjectFile(file) {
  if (typeof file !== 'string') return file; // received from the phone, already in memory
  const fileName = path.basename(file);
  try {
    const stats = await fs.promises.stat(file);
    if (!stats.isFile()) throw new Error('not a file');
    if (stats.size > MAX_SPX_BYTES) return { fileName, error: 'That file is too large to open.' };
    return { fileName, data: await fs.promises.readFile(file) };
  } catch {
    return { fileName, error: `Could not read ${fileName}.` };
  }
}

function registerProjectHandlers() {
  ipcMain.handle('spx:take-pending', () => Promise.all(pendingFiles.splice(0).map(readProjectFile)));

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

  // Export Project: OS "Save As" dialog, starting in Documents/Spiexel.
  ipcMain.handle('spx:save-as', async (event, requestedName, bytes) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('Invalid project data');
    const dir = ensureProjectsDir();
    const options = {
      title: 'Export Spiexel Project',
      defaultPath: path.join(dir, `${safeProjectBaseName(requestedName)}.spx`),
      buttonLabel: 'Export',
      filters: [{ name: 'Spiexel Project', extensions: ['spx'] }],
      // createDirectory: "New Folder" on macOS. Windows and Linux dialogs always offer it.
      // showOverwriteConfirmation: asks before replacing a file on Linux.
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    };
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner ? await dialog.showSaveDialog(owner, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { canceled: true };

    const target = /\.spx$/i.test(result.filePath) ? result.filePath : `${result.filePath}.spx`;
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, bytes); // the user confirmed this exact path
    return { canceled: false, path: target, fileName: path.basename(target) };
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

  mainWindow = win;
  // A reload or a closed window has no modal left to stop the server with.
  win.webContents.on('did-start-loading', stopHandoff);
  win.webContents.on('did-start-loading', stopLink);
  win.webContents.on('render-process-gone', stopHandoff);
  win.webContents.on('render-process-gone', stopLink);
  win.on('closed', () => {
    stopHandoff();
    stopLink();
    if (mainWindow === win) mainWindow = null;
  });

  win.once('ready-to-show', () => win.show());

  const indexPath = path.join(__dirname, 'dist', 'index.html');
  win.loadFile(indexPath);
}

// macOS delivers files through this event, possibly before the app is ready.
app.on('open-file', (event, file) => {
  event.preventDefault();
  if (!/\.spx$/i.test(file)) return;
  queueFiles([file]);
  if (app.isReady() && !mainWindow) createWindow();
  else focusWindow();
});

// One window only: a second double-click hands its file to the running app.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, workingDirectory) => {
    queueFiles(spxArguments(argv, workingDirectory));
    if (app.isReady() && !mainWindow) createWindow();
    else focusWindow();
  });

  // Windows / Linux pass a double-clicked file as a command-line argument.
  queueFiles(spxArguments(process.argv, process.cwd()));

  app.whenReady().then(() => {
    // Groups the taskbar button under the Spiexel icon on Windows.
    app.setAppUserModelId('com.spiexel.app');
    registerProjectHandlers();
    registerHandoffHandlers((project) => queueFiles([project]));
    registerLinkHandlers(ipcMain);
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', stopHandoff);
  app.on('before-quit', stopLink);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
