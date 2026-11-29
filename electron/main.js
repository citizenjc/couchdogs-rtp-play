// Couchdogs RTP Play: the Electron main process.
//
// The window only ever loads the app's own index.html. RTP's pages send no
// CORS headers, so page and guide fetches go through net.fetch here, and the
// session adds CORS headers to RTP's own responses for hls.js. Nothing is
// proxied and no content is rewritten.
'use strict';

const { app, BrowserWindow, ipcMain, session, net } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_FILE = pathToFileURL(path.join(__dirname, '..', 'app', 'index.html')).href;
const ORIGIN = 'https://www.rtp.pt';
// RTP's own origin, not a page URL: the stream hosts (streaming-live.rtp.pt
// and others) are other origins, and Chromium cancels a cross-origin request
// whose Referer carries a path ("invalid referrer", ERR_BLOCKED_BY_CLIENT)
// under its default strict-origin-when-cross-origin policy. A browser on
// rtp.pt sends just the origin there too (checked 2026-11-29: 200 with it,
// 204 with a foreign one).
const REFERER = ORIGIN + '/';
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';
const HEADERS = {
    'User-Agent': USER_AGENT,
    'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'pt-PT,pt;q=0.9,en;q=0.7',
    'Referer': REFERER
};

const RTP_URLS = ['*://rtp.pt/*', '*://*.rtp.pt/*'];

let win = null;

function allowed(url) {
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return false;
    }
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname;
    return host === 'rtp.pt' || host.endsWith('.rtp.pt');
}

async function fetchText(url) {
    if (!allowed(url)) throw new Error('couchdogs: refusing a URL outside https://rtp.pt');
    // A stalled connection must fail, not leave "Loading channels…" forever:
    // the screen would then have nothing focusable to leave it with. A
    // redirect takes the fetch somewhere this function did not vet.
    const response = await net.fetch(url, {
        headers: HEADERS,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.text();
}

// Header names arrive in whatever case the sender used. Replace every variant
// so the request never carries both a foreign Referer and ours.
function setHeader(headers, name, value) {
    const lower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === lower) delete headers[key];
    }
    headers[name] = value;
}

function addCors(details, callback) {
    const headers = Object.assign({}, details.responseHeaders);
    setHeader(headers, 'Access-Control-Allow-Origin', ['*']);
    setHeader(headers, 'Access-Control-Allow-Methods', ['GET, HEAD, OPTIONS']);
    setHeader(headers, 'Access-Control-Allow-Headers', ['*']);
    callback({ responseHeaders: headers });
}

// RTP's stream hosts answer 204 to a request with a foreign Referer but play
// with its own page as the Referer. Requests from the app's file page carry
// none (the page fetches text through net.fetch, which sets HEADERS itself),
// so filling in the missing one covers the page, the guide and every HLS
// segment without a host list to keep in step with RTP.
function addBrowserHeaders(details, callback) {
    const headers = Object.assign({}, details.requestHeaders);
    setHeader(headers, 'User-Agent', USER_AGENT);
    const hasReferer = Object.keys(headers).some((key) => key.toLowerCase() === 'referer');
    if (!hasReferer) {
        setHeader(headers, 'Referer', REFERER);
    }
    callback({ requestHeaders: headers });
}

function createWindow() {
    win = new BrowserWindow({
        width: 1920,
        height: 1080,
        fullscreen: true,
        kiosk: true,
        autoHideMenuBar: true,
        backgroundColor: '#121318',
        title: 'RTP Play',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            backgroundThrottling: false
        }
    });

    win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    // The only page this window may show is the app's own file. Anything else
    // would be a mouse page with no focus ring and no way back on a controller.
    win.webContents.on('will-navigate', (event, url) => {
        if (url !== APP_FILE) event.preventDefault();
    });
    win.webContents.on('will-redirect', (event) => {
        event.preventDefault();
    });
    win.loadURL(APP_FILE);
}

// Only the app's own page may ask the main process for a fetch. A page that
// somehow replaced it must not inherit rtp.pt access.
function fromApp(event) {
    const frame = event.senderFrame;
    return !!frame && frame.url === APP_FILE;
}

app.whenReady().then(() => {
    session.defaultSession.setUserAgent(USER_AGENT);
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
        callback(false);
    });
    session.defaultSession.webRequest.onBeforeSendHeaders(
        { urls: RTP_URLS }, addBrowserHeaders);
    session.defaultSession.webRequest.onHeadersReceived(
        { urls: RTP_URLS }, addCors);

    ipcMain.handle('rtp:get', (event, url) => {
        if (!fromApp(event)) throw new Error('couchdogs: refusing IPC from a foreign frame');
        return fetchText(url);
    });

    // The controller's Back at the top level ends the app, which is how the
    // Couchdogs runner returns to its Home screen.
    ipcMain.handle('app:quit', (event) => {
        if (!fromApp(event)) throw new Error('couchdogs: refusing IPC from a foreign frame');
        if (win) win.close();
        else app.quit();
    });

    createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', () => {
    app.quit();
});
