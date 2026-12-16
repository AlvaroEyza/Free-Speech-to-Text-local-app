const {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  session,
  Tray
} = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const DEFAULT_SHORTCUT = process.platform === 'darwin' ? 'CommandOrControl+P' : 'Control+P';
const hasSingleInstanceLock = app.requestSingleInstanceLock();

const contentTypes = {
  '/': 'text/html; charset=utf-8',
  '/vendor/vosk.wasm.js': 'text/javascript; charset=utf-8',
  '/vendor/vosk.worker.js': 'text/javascript; charset=utf-8',
  '/vendor/vosk.wasm': 'application/wasm',
  '/models/vosk-model-en-us.tar.gz': 'application/gzip'
};

function startAppServer() {
  const files = {
    '/': path.join(__dirname, 'index.html'),
    '/vendor/vosk.wasm.js': path.join(__dirname, 'vendor', 'vosk.wasm.js'),
    '/vendor/vosk.worker.js': path.join(__dirname, 'vendor', 'vosk.worker.js'),
    '/vendor/vosk.wasm': path.join(__dirname, 'vendor', 'vosk.wasm'),
    '/models/vosk-model-en-us.tar.gz': path.join(__dirname, 'models', 'vosk-model-en-us.tar.gz')
  };

  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const file = files[new URL(request.url, 'http://localhost').pathname];
      if (!file) {
        response.writeHead(404).end('Not found');
        return;
      }

      response.writeHead(200, {
        'Content-Type': contentTypes[new URL(request.url, 'http://localhost').pathname],
        'Content-Length': fs.statSync(file).size,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(file).pipe(response);
    });

    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

let appServer;
let mainWindow;
let tray;
let isQuitting = false;
let pendingDictation = false;
let pendingSettings = false;
let currentShortcut = DEFAULT_SHORTCUT;
let recognitionMode = 'offline';

function isValidShortcut(accelerator) {
  if (typeof accelerator !== 'string') return false;
  const parts = accelerator.split('+');
  const key = parts.pop();
  const modifiers = parts;
  const allowedModifiers = new Set(['CommandOrControl', 'Control', 'Alt', 'Shift']);
  const validKey = /^[A-Z]$|^[0-9]$|^F(?:[1-9]|1[0-2])$|^Space$/.test(key);

  return validKey &&
    modifiers.length > 0 &&
    modifiers.every(modifier => allowedModifiers.has(modifier)) &&
    new Set(modifiers).size === modifiers.length &&
    modifiers.some(modifier => ['CommandOrControl', 'Control', 'Alt'].includes(modifier));
}

function getShortcutLabel(accelerator) {
  return accelerator
    .replace('CommandOrControl', process.platform === 'darwin' ? '⌘' : 'Ctrl')
    .replace('Control', process.platform === 'darwin' ? '⌃' : 'Ctrl')
    .replace('Alt', process.platform === 'darwin' ? '⌥' : 'Alt')
    .replace('Shift', process.platform === 'darwin' ? '⇧' : 'Shift');
}

function loadShortcutPreference() {
  const settingsPath = path.join(app.getPath('userData'), 'shortcut.txt');
  let savedShortcut;

  try {
    savedShortcut = fs.readFileSync(settingsPath, 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return DEFAULT_SHORTCUT;
    console.error('Could not read the shortcut preference:', error);
    dialog.showErrorBox('Shortcut settings unavailable', 'The saved shortcut could not be read. The default shortcut will be used.');
    return DEFAULT_SHORTCUT;
  }

  if (!isValidShortcut(savedShortcut)) {
    console.error('The saved keyboard shortcut is invalid:', savedShortcut);
    dialog.showErrorBox('Invalid shortcut setting', 'The saved shortcut is invalid. The default shortcut will be used.');
    return DEFAULT_SHORTCUT;
  }

  return savedShortcut;
}

function saveShortcutPreference(accelerator) {
  const settingsPath = path.join(app.getPath('userData'), 'shortcut.txt');
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, accelerator, 'utf8');
}

function loadRecognitionMode() {
  const settingsPath = path.join(app.getPath('userData'), 'recognition-mode.txt');
  let savedMode;

  try {
    savedMode = fs.readFileSync(settingsPath, 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return 'offline';
    console.error('Could not read the recognition mode preference:', error);
    dialog.showErrorBox('Recognition settings unavailable', 'The saved recognition mode could not be read. Offline recognition will be used.');
    return 'offline';
  }

  if (savedMode !== 'offline' && savedMode !== 'web-speech') {
    console.error('The saved recognition mode is invalid:', savedMode);
    dialog.showErrorBox('Invalid recognition setting', 'The saved recognition mode is invalid. Offline recognition will be used.');
    return 'offline';
  }

  return savedMode;
}

function saveRecognitionMode(mode) {
  const settingsPath = path.join(app.getPath('userData'), 'recognition-mode.txt');
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, mode, 'utf8');
}

function updateMenus() {
  const shortcutLabel = getShortcutLabel(currentShortcut);
  const menuTemplate = [
    {
      label: 'Just Type',
      submenu: [
        { label: 'Show Just Type', click: () => showWindow() },
        { label: `Toggle dictation (${shortcutLabel})`, click: () => showWindow(true) },
        { type: 'separator' },
        { label: 'Settings…', click: () => showWindow(false, true) },
        { type: 'separator' },
        {
          label: 'Quit Just Type',
          click: () => {
            isQuitting = true;
            app.quit();
          }
        }
      ]
    }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
  if (tray) {
    tray.setToolTip(`Just Type — ${shortcutLabel} to dictate`);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Show Just Type', click: () => showWindow() },
      { label: `Toggle dictation (${shortcutLabel})`, click: () => showWindow(true) },
      { label: 'Settings…', click: () => showWindow(false, true) },
      { type: 'separator' },
      {
        label: 'Quit Just Type',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ]));
  }
}

async function createWindow() {
  if (mainWindow) return mainWindow;

  mainWindow = new BrowserWindow({
    width: 900,
    height: 760,
    minWidth: 480,
    minHeight: 520,
    title: 'Just Type',
    backgroundColor: '#f7f6f2',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const window = mainWindow;
  window.on('close', event => {
    if (!isQuitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on('closed', () => {
    mainWindow = undefined;
  });
  window.webContents.on('did-finish-load', () => {
    if (pendingDictation) {
      pendingDictation = false;
      window.show();
      window.focus();
      window.webContents.send('dictation:shortcut');
    }
    if (pendingSettings) {
      pendingSettings = false;
      window.show();
      window.focus();
      window.webContents.send('settings:open');
    }
  });

  await window.loadURL(appServer.url);
  return window;
}

function showWindow(startDictation = false, openShortcutSettings = false) {
  createWindow().then(window => {
    window.show();
    window.focus();
    if (startDictation) {
      if (window.webContents.isLoading()) {
        pendingDictation = true;
      } else {
        window.webContents.send('dictation:shortcut');
      }
    }
    if (openShortcutSettings) {
      if (window.webContents.isLoading()) {
        pendingSettings = true;
      } else {
        window.webContents.send('settings:open');
      }
    }
  }).catch(error => {
    console.error('Could not open Just Type:', error);
    dialog.showErrorBox('Just Type', 'The application window could not be opened.');
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'just-type.ico'));
  if (icon.isEmpty()) throw new Error('The Just Type notification-area icon could not be loaded.');
  tray = new Tray(icon);
  tray.on('click', () => showWindow());
  updateMenus();
}

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) showWindow();
  });

  app.whenReady().then(async () => {
    // The app only requests microphone access when the user starts dictation.
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(permission === 'media');
    });
    session.defaultSession.setPermissionCheckHandler((_webContents, permission) => permission === 'media');

    currentShortcut = loadShortcutPreference();
    recognitionMode = loadRecognitionMode();
    ipcMain.handle('shortcut:get', () => ({
      accelerator: currentShortcut,
      label: getShortcutLabel(currentShortcut)
    }));
    ipcMain.handle('shortcut:set', (event, accelerator) => {
      if (event.sender !== mainWindow?.webContents) {
        return { ok: false, message: 'Shortcut changes are only allowed from the Just Type window.' };
      }
      if (!isValidShortcut(accelerator)) {
        return { ok: false, message: 'Use Ctrl or Alt with a letter, number, F1–F12, or Space.' };
      }
      if (accelerator === currentShortcut) {
        return { ok: true, accelerator: currentShortcut, label: getShortcutLabel(currentShortcut) };
      }
      if (!globalShortcut.register(accelerator, () => showWindow(true))) {
        return { ok: false, message: 'That shortcut is already in use. Try a different combination.' };
      }

      try {
        saveShortcutPreference(accelerator);
      } catch (error) {
        globalShortcut.unregister(accelerator);
        console.error('Could not save the shortcut preference:', error);
        return { ok: false, message: 'The shortcut could not be saved. Check that the app can write to its settings folder.' };
      }

      globalShortcut.unregister(currentShortcut);
      currentShortcut = accelerator;
      updateMenus();
      return { ok: true, accelerator: currentShortcut, label: getShortcutLabel(currentShortcut) };
    });
    ipcMain.handle('recognition:get', event => {
      if (event.sender !== mainWindow?.webContents) {
        throw new Error('Recognition settings are only available from the Just Type window.');
      }
      return recognitionMode;
    });
    ipcMain.handle('recognition:set', (event, mode) => {
      if (event.sender !== mainWindow?.webContents) {
        return { ok: false, message: 'Recognition settings can only be changed from the Just Type window.' };
      }
      if (mode !== 'offline' && mode !== 'web-speech') {
        return { ok: false, message: 'Choose a supported recognition mode.' };
      }

      try {
        saveRecognitionMode(mode);
      } catch (error) {
        console.error('Could not save the recognition mode preference:', error);
        return { ok: false, message: 'The recognition mode could not be saved. Check that the app can write to its settings folder.' };
      }

      recognitionMode = mode;
      return { ok: true, mode: recognitionMode };
    });

    appServer = await startAppServer();
    createTray();
    await createWindow();

    if (!globalShortcut.register(currentShortcut, () => showWindow(true))) {
      console.error(`Could not register the global shortcut ${currentShortcut}.`);
      tray.setToolTip(`Just Type — unable to register ${getShortcutLabel(currentShortcut)}`);
      dialog.showErrorBox(
        'Just Type shortcut unavailable',
        `${getShortcutLabel(currentShortcut)} is already in use by another application. Change the shortcut from the Just Type menu.`
      );
    }

    app.on('activate', () => {
      showWindow();
    });
  });
}

app.on('before-quit', () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  appServer?.server.close();
});
