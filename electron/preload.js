// The renderer has no Node access. It can ask the main process for text from
// rtp.pt (the pages and the guide JSON) and to open the official site.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Only our own file gets the bridge. The same window can load the official
// RTP Play site as a fallback, and a remote page must not reach the main
// process through this preload.
if (window.location.protocol === 'file:') {
    contextBridge.exposeInMainWorld('rtp', {
        get: (url) => ipcRenderer.invoke('rtp:get', url),
        openWebsite: () => ipcRenderer.invoke('rtp:open-website')
    });
}
