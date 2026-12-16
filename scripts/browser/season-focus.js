// A show with several seasons: the selector sits between the header and the
// episode list. Up from the episodes must reach it (not the header), Down must
// return to the episode list (not the actions below), and choosing a season
// must load its episodes and leave focus on the first one.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

function seasonShow(path) {
    const id = (/\/p(\d+)\//.exec(path) || [])[1];
    let html = lib.fixture('programme-seasons.html');
    html = html.replace(/<link rel="canonical" href="[^"]+">/,
        '<link rel="canonical" href="https://www.rtp.pt' + path + '">');
    html = html.replace(/(<option\b[^>]*?)\s+selected\b/g, '$1');
    html = html.replace('value="' + path + '"', 'value="' + path + '" selected');
    html = html.replace(/\/play\/p16194\/e970893\/jornal-2/g, '/play/p' + id + '/e' + id + '1/jornal-2')
        .replace(/\/play\/p16194\/e970760\/jornal-2/g, '/play/p' + id + '/e' + id + '2/jornal-2');
    // Keep the regression on the season flow, without an automatic next page.
    html = html.replace(/<div class='last_id sr-only'>\d+<\/div>/, '');
    return html;
}

(async () => {
    const r = lib.reporter('season-focus');
    const server = await lib.serve();
    const browser = await lib.launch();
    const base = routes.make();
    const route = (url) => {
        const show = /^https:\/\/www\.rtp\.pt\/play\/(p\d+)\/jornal-2$/.exec(url);
        if (show) return seasonShow('/play/' + show[1] + '/jornal-2');
        return base(url);
    };
    const page = await lib.open(browser, server, { routes: route, now: '2026-11-28T20:00:00Z' });
    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        tile.dataset.odprogramme = '/play/p16194/jornal-2';
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(tile, false);
    });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.eprow');
    await page.waitForTimeout(300);

    const focused = () => page.evaluate(() => {
        const f = document.querySelector('.focus');
        if (!f) return null;
        return {
            region: f.dataset.region || '',
            key: f.dataset.odeepisode || f.dataset.odseason || f.dataset.odfavourite ||
                f.dataset.action || f.dataset.nav || '',
            text: f.textContent.trim().slice(0, 40)
        };
    });
    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(180); };

    const first = await focused();
    const firstEpisode = '/play/p16194/e161941/jornal-2';
    r.ok(first && first.region === 'episodes' && first.key === firstEpisode,
        'the show opens on its first episode (' + (first && first.text) + ')');

    await press('ArrowUp');
    let state = await focused();
    r.ok(state && state.region === 'seasons',
        'Up from the episode list reaches the season selector (' + (state && state.text) + ')');
    await press('ArrowDown');
    state = await focused();
    r.ok(state && state.region === 'episodes' && state.key === firstEpisode,
        'Down from the season selector returns to the episode list (' + (state && state.text) + ')');

    await press('ArrowUp');
    const before = await focused();
    await press('ArrowRight');
    state = await focused();
    r.ok(state && state.region === 'seasons' && state.key !== before.key && state.key === '/play/p14285/jornal-2',
        'Right moves to the next season chip (' + (state && state.text) + ')');
    await press('Enter');
    await page.waitForFunction(() => {
        const f = document.querySelector('.focus');
        return f && f.dataset.odeepisode === '/play/p14285/e142851/jornal-2';
    }, null, { timeout: 5000 });
    state = await focused();
    const selected = await page.evaluate(() => ({
        chip: (document.querySelector('.season.sel') || {}).textContent,
        episodes: [...document.querySelectorAll('.eprow')].map((n) => n.dataset.odeepisode)
    }));
    r.ok(state && state.region === 'episodes' && state.key === '/play/p14285/e142851/jornal-2',
        'choosing a season loads its episodes and focuses the first one (' + (state && state.text) + ')');
    r.ok(selected.chip === 'Temporada 2025' &&
        selected.episodes[0] === '/play/p14285/e142851/jornal-2' &&
        selected.episodes.every((path) => path.indexOf('/play/p14285/') === 0),
        'the new season is marked selected and its episodes replace the old list');

    await press('ArrowUp');
    state = await focused();
    r.ok(state && state.region === 'seasons',
        'Up from the new season episodes reaches the season selector');
    await press('ArrowUp');
    state = await focused();
    r.ok(state && state.region === 'programmeHeader',
        'Up from the season selector reaches the header favourite button (' + (state && state.text) + ')');
    await press('ArrowDown');
    state = await focused();
    r.ok(state && state.region === 'seasons',
        'Down from the header returns to the season selector (' + (state && state.text) + ')');
    await press('ArrowDown');
    state = await focused();
    r.ok(state && state.region === 'episodes' && state.key === '/play/p14285/e142851/jornal-2',
        'Down from the season selector returns to the new season first episode');

    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
