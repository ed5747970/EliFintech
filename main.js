// Money Plan desktop: opens the same page as the website in its own window.
// Data is kept in the app's own folder on this computer (%APPDATA%\Money Plan).
const { app, BrowserWindow, shell, Menu } = require('electron');
const path = require('path');
const bank = require('./bank/desktop');

if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 500,
    title: 'Money Plan', backgroundColor: '#F6F7F6',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  });
  // Links such as the exchange-rate page open in the normal web browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.loadFile(path.join(__dirname, 'web', 'index.html'));
}

Menu.setApplicationMenu(null);
app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.whenReady().then(() => { bank.setup(); createWindow(); });
app.on('window-all-closed', () => app.quit());
