const path = require('path');
const { app, BrowserWindow, shell } = require('electron');

const PORTAL_ORIGINS = new Set([
  'https://ipcstalenzo.com',
  'https://www.ipcstalenzo.com',
]);

let mainWindow = null;
let splashWindow = null;

function isPortalUrl(value) {
  try {
    return PORTAL_ORIGINS.has(new URL(value).origin);
  } catch {
    return false;
  }
}

function openSafeExternalUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      shell.openExternal(url.toString()).catch((error) => {
        console.error('Could not open external link:', error.message);
      });
    }
  } catch {
    // Ignore malformed or unsupported links from the remote page.
  }
}

function createWindow() {
  splashWindow = new BrowserWindow({
    width: 440,
    height: 310,
    frame: false,
    resizable: false,
    center: true,
    show: false,
    skipTaskbar: true,
    backgroundColor: '#0B0F17',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
  splashWindow.once('ready-to-show', () => splashWindow?.show());

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 620,
    icon: path.join(__dirname, 'src-tauri/icons/icon.ico'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });

  const win = mainWindow;
  const splash = splashWindow;
  let splashTimer;
  const revealPortal = () => {
    if (win.isDestroyed()) return;
    win.show();
    if (!splash.isDestroyed()) splash.close();
    clearTimeout(splashTimer);
  };

  win.webContents.setWindowOpenHandler(({ url }) => {
    openSafeExternalUrl(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isPortalUrl(url)) event.preventDefault();
  });
  win.once('ready-to-show', revealPortal);
  win.webContents.on('did-fail-load', (_event, _code, _description, _url, isMainFrame) => {
    if (isMainFrame) revealPortal();
  });
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
    clearTimeout(splashTimer);
  });

  win.loadURL('https://ipcstalenzo.com').catch((error) => {
    console.error('Could not load the student portal:', error.message);
    revealPortal();
  });
  splashTimer = setTimeout(revealPortal, 15_000);
}

app.whenReady().then(createWindow).catch((error) => {
  console.error('Could not start the student portal window:', error);
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
