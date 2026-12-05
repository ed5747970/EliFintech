const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('moneyplanDesktop', true);
