// Money Plan desktop: opens the same page as the website in its own window.
// Data is kept in the app's own folder on this computer (%APPDATA%\Money Plan).
const { app, BrowserWindow, shell, Menu, ipcMain, net, session } = require('electron');
const path = require('path');
const bank = require('./bank/desktop');
const { FX_SOURCES } = require('./web/js/core.js');
const { INDEX, isAppUrl, isSafeExternal } = require('./security');

const fromApp = e => { try { return isAppUrl(e.senderFrame && e.senderFrame.url); } catch (x) { return false; } };

/* exchange rates: fetched here, not in the page, so the bank's site does not need to allow the page's origin.
   Only the fixed addresses in core.js can be asked for, and only by the app's own page. */
ipcMain.handle('fx:get', async (e, src) => {
  if (!fromApp(e)) throw new Error('denied');
  if (typeof src !== 'string' || !Object.prototype.hasOwnProperty.call(FX_SOURCES, src)) throw new Error('unknown source');
  const r = await net.fetch(FX_SOURCES[src], { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
});

if (!app.requestSingleInstanceLock()) app.quit();

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 380, minHeight: 500,
    title: 'Money Plan', backgroundColor: '#F6F7F6',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, navigateOnDragDrop: false, spellcheck: false
    }
  });
  // Links such as the exchange-rate page open in the normal web browser (https only). The window itself never
  // leaves the app's own page, so no other page or file can reach the bank functions.
  win.webContents.setWindowOpenHandler(({ url }) => { if (isSafeExternal(url)) shell.openExternal(url); return { action: 'deny' }; });
  const guard = (e, url) => { if (!isAppUrl(url)) { e.preventDefault(); if (isSafeExternal(url)) shell.openExternal(url); } };
  win.webContents.on('will-navigate', guard);
  win.webContents.on('will-redirect', guard);
  win.webContents.on('will-attach-webview', e => e.preventDefault());
  win.loadFile(INDEX);
}

Menu.setApplicationMenu(null);
app.on('second-instance', () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
app.whenReady().then(() => {
  // the page needs no camera, microphone, location, notifications or other permissions
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  bank.setup(fromApp);
  createWindow();
});
app.on('web-contents-created', (e, wc) => { wc.setWindowOpenHandler(() => ({ action: 'deny' })); });
app.on('window-all-closed', () => app.quit());
