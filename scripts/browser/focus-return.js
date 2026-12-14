// Focus can return to anything it can leave. The reported trap: Down past a
// programme's last episode lands on the action tiles below it, and Up used to
// jump from there to the tab row instead of back into the episode list, so the
// episodes stayed unreachable until the viewer left the programme and reopened
// it. This walks out of the list in both directions and back.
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

    // 3. The same round trip in the live grid, so the rule is not the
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

    // Every landed focus is one the app can move from again.
    r.ok(state && state.reachable, 'the returned item is still a focusable');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));

    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
