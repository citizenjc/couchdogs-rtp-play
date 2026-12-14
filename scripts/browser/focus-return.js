// Focus can return to anything it can leave. The reported trap: Down past a
// programme's last episode lands on the action tiles below it, and Up used to
// jump from there to the tab row instead of back into the episode list, so the
// episodes stayed unreachable until the viewer left the programme and reopened
// it. The same geometry made the header and season chips unreachable once the
// list had scrolled past them. This walks out of the list in both directions
// and back.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('focus-return');
    const server = await lib.serve();
    const browser = await lib.launch();
    const page = await lib.open(browser, server, { routes: routes.make(), now: '2026-11-28T20:00:00Z' });

    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.eprow');
    await page.waitForTimeout(300);
    const focusFirstEpisode = () => page.evaluate(() => {
        window.__rtpApp.setFocus(document.querySelector('.eprow'), false);
    });
    await focusFirstEpisode();

    const focused = () => page.evaluate(() => {
        const f = document.querySelector('.focus');
        if (!f) return null;
        return {
            region: f.dataset.region || '',
            key: f.dataset.odeepisode || f.dataset.action || f.dataset.nav || f.dataset.odmore || '',
            text: (f.querySelector('.pname, .cname, .navchip') || f).textContent.trim().slice(0, 40),
            reachable: window.__rtpApp.focusables().indexOf(f) >= 0
        };
    });
    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(180); };

    // 1. Leave the episode list downward, then Up comes back to the same row.
    let left = null;
    let state = await focused();
    for (let i = 0; i < 20 && state && state.region === 'episodes'; i++) {
        left = state;
        await press('ArrowDown');
        state = await focused();
    }
    r.ok(left && state && state.region === 'actions',
        'Down past the last episode reaches the actions below (' + (state && state.text) + ')');
    await press('ArrowUp');
    state = await focused();
    r.ok(state && state.region === 'episodes' && state.key === left.key,
        'Up returns into the episode list at the row it left (' + (state && state.text) + ')');

    // 2. Leave it upward to the tab row, then Down comes back to the same row.
    // Reopen the programme so this scenario starts from its first episode.
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.evaluate(() => window.__rtpApp.setFocus(document.querySelector('.odgrid .ptile'), false));
    await page.keyboard.press('Enter');
    await page.waitForSelector('.eprow');
    await page.waitForTimeout(400);
    await focusFirstEpisode();
    const firstKey = (await focused()).key;
    left = null;
    state = await focused();
    for (let i = 0; i < 30 && state && state.region !== 'nav'; i++) {
        left = state;
        await press('ArrowUp');
        state = await focused();
    }
    r.ok(left && state && state.region === 'nav' && state.key === 'ondemand',
        'Up past the row above the episodes reaches the Programas tab (' + (state && state.text) + ')');
    await press('ArrowDown');
    state = await focused();
    r.ok(state && left && state.region === left.region && state.key === left.key,
        'Down from the tab returns to the row it left (' + (state && state.text) + ')');

    // 3. Scrolling to the bottom and back up must not lose the header above
    // the list: the tab row sits at the top too, and used to win that move.
    for (let i = 0; i < 10; i++) await press('ArrowDown');
    for (let i = 0; i < 20; i++) {
        state = await focused();
        if (state && state.key === firstKey) break;
        await press('ArrowUp');
    }
    r.ok(state && state.key === firstKey, 'Up climbs back to the first episode after scrolling');
    await press('ArrowUp');
    state = await focused();
    r.ok(state && state.region === 'programmeHeader',
        'Up from the first episode reaches the header above it (' + (state && state.text) + ')');
    await press('ArrowDown');
    state = await focused();
    r.ok(state && state.key === firstKey,
        'Down from the header returns to the first episode (' + (state && state.text) + ')');

    // 4. The same round trip in the live grid, so the rule is not the
    // programme page's alone.
    await page.evaluate(() => window.__rtpApp.showScreen('live'));
    await page.waitForSelector('.tile[data-key]');
    const liveLeft = await focused();
    await press('ArrowUp');
    state = await focused();
    r.ok(state && state.region === 'nav' && state.key === 'live',
        'Up from the first channel reaches the Direto tab (' + (state && state.text) + ')');
    await press('ArrowDown');
    state = await focused();
    r.ok(liveLeft && state && state.region === liveLeft.region && state.key === liveLeft.key,
        'Down from the tab returns to that channel (' + (state && state.text) + ')');

    // 5. A programme with several seasons: the season chips sit above the
    // episodes and must stay reachable after scrolling through them.
    const base = routes.make();
    const withSeasons = (url) => /^https:\/\/www\.rtp\.pt\/play\/p\d+\/[a-z0-9-]+\/?$/.test(url)
        ? lib.fixture('programme-seasons.html') : base(url);
    const seasonsPage = await lib.open(browser, server, { routes: withSeasons, now: '2026-11-28T20:00:00Z' });
    await seasonsPage.waitForSelector('.tile[data-key]');
    await seasonsPage.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await seasonsPage.waitForSelector('.odgrid .ptile');
    await seasonsPage.evaluate(() => {
        window.__rtpApp.setFocus(document.querySelector('.odgrid .ptile'), false);
    });
    await seasonsPage.keyboard.press('Enter');
    await seasonsPage.waitForSelector('.eprow');
    await seasonsPage.waitForTimeout(400);
    await seasonsPage.evaluate(() => window.__rtpApp.setFocus(document.querySelector('.eprow'), false));
    const seasonFirstKey = await seasonsPage.evaluate(() => document.querySelector('.focus').dataset.odeepisode);
    for (let i = 0; i < 10; i++) {
        await seasonsPage.keyboard.press('ArrowDown');
        await seasonsPage.waitForTimeout(150);
    }
    let seasonState = null;
    for (let i = 0; i < 20; i++) {
        seasonState = await seasonsPage.evaluate(() => {
            const f = document.querySelector('.focus');
            return f ? { region: f.dataset.region || '', key: f.dataset.odeepisode || '' } : null;
        });
        if (seasonState && seasonState.key === seasonFirstKey) break;
        await seasonsPage.keyboard.press('ArrowUp');
        await seasonsPage.waitForTimeout(150);
    }
    r.ok(seasonState && seasonState.key === seasonFirstKey, 'the multi-season list returns to its first episode');
    await seasonsPage.keyboard.press('ArrowUp');
    await seasonsPage.waitForTimeout(150);
    seasonState = await seasonsPage.evaluate(() => {
        const f = document.querySelector('.focus');
        return f ? { region: f.dataset.region || '', key: f.dataset.odeepisode || '' } : null;
    });
    r.ok(seasonState && seasonState.region === 'seasons',
        'Up from the first episode reaches the season chips (' + (seasonState && seasonState.region) + ')');
    await seasonsPage.keyboard.press('ArrowDown');
    await seasonsPage.waitForTimeout(150);
    seasonState = await seasonsPage.evaluate(() => {
        const f = document.querySelector('.focus');
        return f ? { region: f.dataset.region || '', key: f.dataset.odeepisode || '' } : null;
    });
    r.ok(seasonState && seasonState.key === seasonFirstKey, 'Down from the season chips returns to that episode');
    r.ok(seasonsPage.errors.length === 0, 'no page errors (seasons) ' + seasonsPage.errors.join('|'));
    await seasonsPage.context().close();

    // Every landed focus is one the app can move from again.
    r.ok(state && state.reachable, 'the returned item is still a focusable');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));

    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
