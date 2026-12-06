const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('moneyplanDesktop', true);
/* live exchange rates, fetched by the program itself (src is one of the fixed sources in core.js) */
contextBridge.exposeInMainWorld('moneyplanFx', { get: src => ipcRenderer.invoke('fx:get', src) });
/* bank sync: the page can save login details and ask for a sync, but can never read the details back */
contextBridge.exposeInMainWorld('moneyplanBank', {
  info: () => ipcRenderer.invoke('bank:info'),
  save: (id, company, creds) => ipcRenderer.invoke('bank:save', id, company, creds),
  forget: id => ipcRenderer.invoke('bank:forget', id),
  sync: (id, opts) => ipcRenderer.invoke('bank:sync', id, opts),
  answerOtp: (n, code) => ipcRenderer.invoke('bank:otp-answer', n, code),
  onProgress: fn => { ipcRenderer.on('bank:progress', (e, p) => fn(p)); },
  onOtp: fn => { ipcRenderer.on('bank:otp', (e, p) => fn(p)); }
});
