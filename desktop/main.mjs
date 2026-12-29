import { app, BrowserWindow, Menu, dialog, shell } from 'electron';
import updaterPkg from 'electron-updater';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const SERVER_ENTRY = path.join(APP_ROOT, 'server', 'index.mjs');
const ICON_PATH = path.join(APP_ROOT, 'build', 'icon.png');
const SMOKE = process.argv.includes('--smoke');
/* Prueba oculta: comprueba si hay actualización, la registra y sale sin descargar ni mostrar diálogos. */
const UPDATE_CHECK = process.argv.includes('--update-check');
const HEADLESS = SMOKE || UPDATE_CHECK;
const APP_ID = 'com.pulso.terminal';

/* Los modos de prueba usan un perfil temporal aislado para no chocar con una app abierta. */
if (HEADLESS) {
  const profile = path.join(os.tmpdir(), SMOKE ? 'pulso-smoke-profile' : 'pulso-update-check-profile');
  fs.mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}
const REPO_URL = 'https://github.com/flufyy-ao-909/pulso';
const UPDATE_FIRST_CHECK_MS = 8000;
const UPDATE_CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const { autoUpdater } = updaterPkg;

let mainWindow = null;
let serverProcess = null;
let quitting = false;
let updatePromptOpen = false;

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
    if (!HEADLESS) mainWindow?.show();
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

function isPortableBuild() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
}

function portableDownloadUrl(info) {
  const tag = `v${info.version}`;
  const file = (info.files || []).find((item) => /portable/i.test(item.url || ''));
  if (file) {
    return `${REPO_URL}/releases/download/${tag}/${encodeURIComponent(path.basename(file.url))}`;
  }
  return `${REPO_URL}/releases/tag/${tag}`;
}

function askUpdate(options) {
  return mainWindow && !mainWindow.isDestroyed()
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options);
}

/* Comprueba si hay una versión nueva publicada en GitHub Releases.
   La versión instalada la descarga y la instala al reiniciar (o al cerrar).
   La versión portable no puede instalarse sola: ofrece la descarga. */
function setupAutoUpdater() {
  if (!app.isPackaged || SMOKE) return;
  const portable = isPortableBuild();
  autoUpdater.logger = console;
  autoUpdater.autoDownload = !portable && !UPDATE_CHECK;
  autoUpdater.autoInstallOnAppQuit = !portable && !UPDATE_CHECK;
  autoUpdater.disableWebInstaller = true;

  const finishProbe = (code, message) => {
    if (!UPDATE_CHECK) return;
    const line = `[pulso-desktop] update-check ${message} · local ${app.getVersion()}`;
    console.log(line);
    const reportPath = process.env.PULSO_UPDATE_REPORT;
    if (reportPath) {
      try {
        fs.writeFileSync(reportPath, `${line}\n`, 'utf8');
      } catch {
        /* sin informe de prueba */
      }
    }
    app.exit(code);
  };
  if (UPDATE_CHECK) {
    setTimeout(() => finishProbe(2, 'sin respuesta a tiempo'), 30000);
  }

  autoUpdater.on('error', (error) => {
    console.error('[pulso-desktop] actualización:', error?.message || String(error));
    finishProbe(1, `error: ${error?.message || error}`);
  });

  autoUpdater.on('update-not-available', (info) => {
    const version = info?.version ?? app.getVersion();
    console.log(`[pulso-desktop] sin actualizaciones · versión ${version} al día`);
    finishProbe(0, `al día · remota ${version}`);
  });

  autoUpdater.on('update-available', (info) => {
    console.log(`[pulso-desktop] actualización disponible: ${info.version}${portable ? ' (portable)' : ''}`);
    finishProbe(0, `disponible ${info.version}`);
    if (portable && !UPDATE_CHECK && !updatePromptOpen) {
      updatePromptOpen = true;
      askUpdate({
        type: 'info',
        title: 'Nueva versión de Pulso',
        message: `Pulso ${info.version} ya está disponible.`,
        detail: 'La versión portable no se instala sola. Descarga la nueva versión desde GitHub.',
        buttons: ['Descargar', 'Más tarde'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      })
        .then(({ response }) => {
          updatePromptOpen = false;
          if (response === 0) void shell.openExternal(portableDownloadUrl(info));
        })
        .catch(() => {
          updatePromptOpen = false;
        });
    }
  });

  autoUpdater.on('update-downloaded', (info) => {
    console.log(`[pulso-desktop] actualización descargada: ${info.version}`);
    if (updatePromptOpen) return;
    updatePromptOpen = true;
    askUpdate({
      type: 'info',
      title: 'Actualización lista',
      message: `Pulso ${info.version} está listo para instalarse.`,
      detail: 'Reinicia la app para usar la nueva versión. Si eliges «Más tarde», se instalará al cerrar Pulso.',
      buttons: ['Reiniciar ahora', 'Más tarde'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    })
      .then(({ response }) => {
        updatePromptOpen = false;
        if (response !== 0) return;
        stopServer();
        autoUpdater.quitAndInstall(false, true);
      })
      .catch(() => {
        updatePromptOpen = false;
      });
  });

  const check = () => {
    autoUpdater.checkForUpdates().catch((error) => {
      console.error('[pulso-desktop] no se pudo comprobar la actualización:', error?.message || String(error));
    });
  };
  setTimeout(check, UPDATE_FIRST_CHECK_MS);
  setInterval(check, UPDATE_CHECK_EVERY_MS);
}

async function boot() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}/`;
  serverProcess = startServer(port);
  await waitForServer(baseUrl);
  const window = await createWindow(baseUrl);
  setupAutoUpdater();
  if (SMOKE) {
    const state = await waitForRenderer(window);
    console.log(`[pulso-desktop] smoke ok · ${baseUrl} · título="${state.title}"`);
    quitting = true;
    app.exit(0);
  }
  if (UPDATE_CHECK) {
    const state = await waitForRenderer(window);
    console.log(`[pulso-desktop] update-check inicio · ${baseUrl} · título="${state.title}"`);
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
      if (!HEADLESS) {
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
