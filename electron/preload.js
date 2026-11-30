// The renderer has no Node access. It can ask the main process for text from
// rtp.pt (the pages and the guide JSON).
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Only our own file gets the bridge. A remote page must not reach the main
// process through this preload.
if (window.location.protocol === 'file:') {
    contextBridge.exposeInMainWorld('rtp', {
        get: (url) => ipcRenderer.invoke('rtp:get', url),
        quit: () => ipcRenderer.invoke('app:quit'),
        // Resolves once the main process knows whether the Widevine CDM is
        // usable. Stock Electron answers {supported: false} at once.
        drmReady: () => ipcRenderer.invoke('drm:ready')
    });
}
