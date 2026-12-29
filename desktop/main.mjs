import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const SERVER_ENTRY = path.join(APP_ROOT, 'server', 'index.mjs');
const ICON_PATH = path.join(APP_ROOT, 'build', 'icon.png');
const SMOKE = process.argv.includes('--smoke');
const APP_ID = 'com.pulso.terminal';

let mainWindow = null;
let serverProcess = null;
let quitting = false;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => (port ? resolve(port) : reject(new Error('No se encontró un puerto libre'))));
    });
  });
}

function startServer(port) {
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: APP_ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      ELECTRON_RUN_AS_NODE: '1',
      PULSO_DESKTOP: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', (chunk) => process.stdout.write(`[servidor] ${chunk}`));
  child.stderr.on('data', (chunk) => process.stderr.write(`[servidor] ${chunk}`));
  child.on('exit', (code) => {
    if (!quitting && code !== 0 && code !== null) {
      console.error(`[pulso-desktop] el servidor interno terminó con código ${code}`);
    }
  });
  return child;
}

async function waitForServer(baseUrl, timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (serverProcess && serverProcess.exitCode !== null) {
      throw new Error(`El servidor interno se cerró (código ${serverProcess.exitCode}).`);
    }
    try {
      const response = await fetch(`${baseUrl}api/health`);
      if (response.ok) return;
    } catch {
      /* el servidor aún está arrancando */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('El servidor interno no respondió a tiempo.');
}

async function waitForRenderer(window, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const state = await window.webContents.executeJavaScript(
        "(() => ({ title: document.title, rootChildren: document.getElementById('root')?.children.length || 0 }))()",
      );
      if (state && state.rootChildren > 0) return state;
    } catch {
      /* la página aún está cargando */
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('La interfaz de Pulso no terminó de cargar.');
}

async function createWindow(baseUrl) {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0e14',
    title: 'Pulso',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!SMOKE) mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  /* Los enlaces externos (noticias, fuentes) se abren en el navegador del sistema. */
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(baseUrl)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });

  await mainWindow.loadURL(baseUrl);
  return mainWindow;
}

async function boot() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}/`;
  serverProcess = startServer(port);
  await waitForServer(baseUrl);
  const window = await createWindow(baseUrl);
  if (SMOKE) {
    const state = await waitForRenderer(window);
    console.log(`[pulso-desktop] smoke ok · ${baseUrl} · título="${state.title}"`);
    quitting = true;
    app.exit(0);
  }
}

function stopServer() {
  quitting = true;
  if (serverProcess && serverProcess.exitCode === null) {
    try {
      serverProcess.kill();
    } catch {
      /* el proceso ya terminó */
    }
  }
}

app.setAppUserModelId(APP_ID);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    boot().catch((error) => {
      console.error('[pulso-desktop] error al iniciar:', error);
      if (!SMOKE) {
        dialog.showErrorBox('Pulso no pudo iniciar', String(error?.message || error));
      }
      stopServer();
      app.exit(1);
    });
  });

  app.on('before-quit', stopServer);

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      boot().catch((error) => console.error('[pulso-desktop] error al reabrir:', error));
    }
  });

  process.on('exit', stopServer);
}
