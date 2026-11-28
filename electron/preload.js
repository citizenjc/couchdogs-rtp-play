// The renderer has no Node access. It can ask the main process for text from
// rtp.pt (the pages and the guide JSON) and to open the official site.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rtp', {
    get: (url) => ipcRenderer.invoke('rtp:get', url),
    openWebsite: () => ipcRenderer.invoke('rtp:open-website')
});
