// Headless-Chromium harness for the browser checks. Electron cannot run in CI
// or on a build box without GTK, so these drive app/index.html in Chromium with
// a fake main-process bridge (window.rtp) that answers from the saved
// fixtures, or from live RTP data when a check asks for it.
//
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core node scripts/browser/<check>.js
//
// playwright-core is not a dependency of the app; point PLAYWRIGHT_CORE at any
// install of it. CHROMIUM=/path/to/chrome picks the browser.
'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = path.join(ROOT, 'app', 'test', 'fixtures');

function loadPlaywright() {
    const candidates = [process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright',
        '/workspace/cardball-audit-tools/node_modules/playwright-core'].filter(Boolean);
    for (const name of candidates) {
        try { return require(name); } catch (e) { /* try the next */ }
    }
    throw new Error('playwright-core not found; set PLAYWRIGHT_CORE');
}

function findChromium() {
    if (process.env.CHROMIUM) return process.env.CHROMIUM;
    const base = path.join(os.homedir(), '.cache', 'ms-playwright');
    try {
        const dirs = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort();
        for (let i = dirs.length - 1; i >= 0; i--) {
            const exe = path.join(base, dirs[i], 'chrome-linux64', 'chrome');
            if (fs.existsSync(exe)) return exe;
        }
    } catch (e) { /* use playwright's own */ }
    return undefined;
}

function serve() {
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
        '.json': 'application/json', '.ttf': 'font/ttf' };
    const server = http.createServer((req, res) => {
        const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
        if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
            res.writeHead(404); res.end(); return;
        }
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function launch() {
    const { chromium } = loadPlaywright();
    return chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] });
}

function fixture(name) {
    return fs.readFileSync(path.join(FIXTURES, name), 'utf8');
}

// A video element and hls.js that never touch the network: the checks are
// about the interface, not about RTP's streams.
const MEDIA_STUB = `
(function () {
    window.__paused = false;
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get: function () { return window.__paused; } });
    HTMLMediaElement.prototype.play = function () { window.__paused = false; this.dispatchEvent(new Event('playing')); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { window.__paused = true; this.dispatchEvent(new Event('pause')); };
    function FakeHls() { this.handlers = {}; }
    FakeHls.isSupported = function () { return true; };
    FakeHls.Events = { MANIFEST_PARSED: 'mp', ERROR: 'err' };
    FakeHls.prototype.on = function (e, cb) { this.handlers[e] = cb; };
    FakeHls.prototype.attachMedia = function () {};
    FakeHls.prototype.loadSource = function (url) {
        window.__hlsLoaded = (window.__hlsLoaded || []).concat([url]);
        var self = this;
        setTimeout(function () { if (self.handlers.mp) self.handlers.mp(); }, 20);
    };
    FakeHls.prototype.destroy = function () {};
    var wait = setInterval(function () { if (document.readyState !== 'loading') { window.Hls = FakeHls; clearInterval(wait); } }, 1);
    window.Hls = FakeHls;
})();
`;

// routes: (url) => string | Promise<string>, throwing for an unknown URL.
// Opens the app with window.rtp set (so ?demo=1 is not used) and the test
// hook window.__rtpApp exposed by the app because window.rtp.test is true.
async function open(browser, server, options) {
    options = options || {};
    const context = await browser.newContext({
        viewport: { width: options.width || 1920, height: options.height || 1080 },
        hasTouch: !!options.touch
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.errors = errors;
    page.requests = [];
    await page.exposeFunction('__nodeGet', async (url) => {
        page.requests.push(url);
        const text = await options.routes(url);
        if (typeof text !== 'string') throw new Error('no fixture for ' + url);
        return text;
    });
    await page.addInitScript(MEDIA_STUB);
    await page.addInitScript(() => {
        window.rtp = { get: (url) => window.__nodeGet(url), quit: () => Promise.resolve(), test: true };
    });
    if (options.smooth) await page.addInitScript('window.__smooth = true;');
    await page.addInitScript(`(function(){
        var s = document.createElement('style');
        s.textContent = '*{transition:none !important;' + (window.__smooth ? '' : 'scroll-behavior:auto !important') + '}';
        document.addEventListener('DOMContentLoaded', function(){ document.head.appendChild(s); });
    })();`);
    if (options.now) await page.clock.setFixedTime(new Date(options.now));
    await page.goto('http://127.0.0.1:' + server.address().port + '/app/index.html');
    await page.waitForSelector('#view *');
    return page;
}

// The checks print one line per assertion and exit non-zero at the end.
function reporter(name) {
    const failures = [];
    return {
        ok(condition, message) {
            if (!condition) failures.push(message);
            console.log((condition ? 'ok   ' : 'FAIL ') + name + ': ' + message);
        },
        done() {
            if (failures.length) {
                console.log('\n' + failures.length + ' failed');
                process.exitCode = 1;
            } else {
                console.log('\nall passed');
            }
        }
    };
}

module.exports = { ROOT, fixture, serve, launch, open, reporter };
