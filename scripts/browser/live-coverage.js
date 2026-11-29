// Item 4: the app against rtp.pt itself. Opens the real screens in headless
// Chromium with a bridge that does what electron/main.js does (the same
// redirect rules, from electron/rtp-fetch.js) over Node's fetch, then reports
// per section how many programmes the app lists against how many rtp.pt shows
// (the distinct cards in the very pages a browser on rtp.pt would scroll
// through, counted from the raw responses, not through the app's parsers).
//
//   node scripts/browser/live-coverage.js [Palco saude ...]   (at most 60 requests)
'use strict';

const fs = require('node:fs');
const lib = require('./lib.js');
const rtpFetch = require('../../electron/rtp-fetch.js');
const routes = require('./routes.js');

const COUNTER = process.env.REQUEST_COUNTER || '';
const LIMIT = Number(process.env.REQUEST_LIMIT || 60);
const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    'Accept-Language': 'pt-PT,pt;q=0.9,en;q=0.7',
    'Referer': 'https://www.rtp.pt/'
};

function count() {
    if (!COUNTER) return 0;
    let n = 0;
    try { n = Number(fs.readFileSync(COUNTER, 'utf8')) || 0; } catch (e) { /* first request */ }
    fs.writeFileSync(COUNTER, String(n + 1));
    return n + 1;
}

(async () => {
    const wanted = process.argv.slice(2);
    const sections = wanted.length ? wanted : ['Palco', 'Institucionais', 'Saúde'];
    const server = await lib.serve();
    const browser = await lib.launch();
    const raw = [];       // every live response, in order
    const fake = routes.make();
    let requests = 0;
    const live = async (url) => {
        // The guide and the streams are not what is measured here.
        if (url.indexOf('/EPG/') >= 0 || url.indexOf('streaming-') >= 0) return fake(url);
        if (++requests > LIMIT) throw new Error('request budget used up');
        const n = count();
        if (COUNTER && n > LIMIT) throw new Error('shared request budget used up (' + n + ')');
        const text = await rtpFetch.fetchText(fetch, url, { headers: HEADERS, timeoutMs: 20000 });
        raw.push({ url, text });
        if (process.env.RAW_DIR) fs.writeFileSync(process.env.RAW_DIR + '/' + raw.length + '.html', '<!-- ' + url + ' -->\n' + text);
        return text;
    };
    const page = await lib.open(browser, server, { routes: live, now: new Date().toISOString() });
    await page.waitForSelector('.tile[data-key]');
    const settle = () => page.waitForTimeout(700);
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile', { timeout: 30000 });
    const rail = await page.evaluate(() => [...document.querySelectorAll('.odcat')].map((n) => n.textContent));
    console.log('rail:', rail.join(' | '));

    const report = [];
    for (const label of sections) {
        if (rail.indexOf(label) < 0) { console.log('no rail entry ' + label); continue; }
        const from = raw.length;
        await page.evaluate((text) => {
            const chip = [...document.querySelectorAll('.odcat')].find((n) => n.textContent === text);
            window.__rtpApp.state.holdTabs = false;
            window.__rtpApp.setFocus(chip);
        }, label);
        await page.keyboard.press('Enter');
        await page.waitForSelector('.odgrid .ptile', { timeout: 60000 });
        let previous = -1;
        for (let i = 0; i < 40; i++) {
            await settle();
            const tiles = await page.evaluate(() => document.querySelectorAll('.odgrid [data-odprogramme]').length);
            const done = await page.evaluate(() => !document.querySelector('.odstatus'));
            if (done && tiles === previous) break;
            previous = tiles;
            await page.evaluate(() => {
                const all = document.querySelectorAll('.odgrid [data-odprogramme]');
                window.__rtpApp.setFocus(all[all.length - 1]);
            });
        }
        const app = await page.evaluate(() => document.querySelectorAll('.odgrid [data-odprogramme]').length);
        const exhausted = await page.evaluate(() => !document.querySelector('.odstatus'));
        const pages = raw.slice(from);
        const ids = new Set();
        const cards = new Set();
        pages.forEach((p) => {
            const hrefs = p.text.match(/href="(?:https:\/\/www\.rtp\.pt)?\/play\/(?:zigzag\/)?p\d+(?:\/e\d+)?\/[^"]*"/g) || [];
            const body = p.url.indexOf('/play/shelf/') >= 0 ? p.text : p.text.replace(/^[\s\S]*?(<div id="listProgramsContent|<main id="main")/, '$1');
            (body.match(/<article\b[^>]*>[\s\S]*?<\/article>|<a [^>]*class="item[ "][^>]*>/g) || []).forEach((block) => {
                const m = /href="(?:https:\/\/www\.rtp\.pt)?\/play\/(?:zigzag\/)?(p\d+)/.exec(block);
                if (m) { ids.add(m[1]); cards.add(m[1] + '|' + (/(e\d+)/.exec(block) || [])[1]); }
            });
            void hrefs;
        });
        report.push({ label, requests: pages.length, siteProgrammeIds: ids.size, siteCards: cards.size, app, exhausted });
        console.log(JSON.stringify(report[report.length - 1]));
    }

    // A programme RTP moved: the redirect has to be followed.
    const moved = 'https://www.rtp.pt/play/p12588/dinoster-os-herois-quanticos';
    let ok = false;
    try {
        const html = await live(moved);
        const programme = require('../../app/rtp.js').parseProgramme(html);
        ok = !!programme.name && programme.episodes.length > 0;
        console.log('redirected programme: ' + JSON.stringify({ name: programme.name, path: programme.path, episodes: programme.episodes.length }));
    } catch (e) {
        console.log('redirected programme failed: ' + e.message);
    }
    console.log('live requests made by this run: ' + requests + (ok ? '' : ' (redirect check failed)'));
    console.log('page errors: ' + page.errors.length);
    await browser.close();
    server.close();
})().catch((e) => { console.error(e); process.exit(1); });
