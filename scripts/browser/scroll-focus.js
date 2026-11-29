// Item 2 of 0.5: focus never leaves the list while more of it loads. Keys only
// (a TV remote sends plain keyboard keys), plus a tap.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('scroll-focus');
    const server = await lib.serve();
    const browser = await lib.launch();
    const base = routes.make();
    let failPage2 = true;
    const route = (url) => {
        if (/bg_l_pg\/.*listtype=recent.*page=2/.test(url) && failPage2) throw new Error('network');
        return base(url);
    };
    const page = await lib.open(browser, server, { routes: route, now: '2026-11-28T20:00:00Z' });
    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(400);

    const where = () => page.evaluate(() => {
        const tiles = [...document.querySelectorAll('.odgrid [data-odprogramme], .odgrid [data-odloadmore]')];
        const f = document.querySelector('.focus');
        return { n: tiles.length, idx: tiles.indexOf(f), region: f && f.dataset.region, retry: !!(f && f.dataset.odloadmore !== undefined),
            name: f && f.querySelector('.cname') && f.querySelector('.cname').textContent };
    });
    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(160); };

    // 1. Down to the end of the loaded list while the next page fails.
    let state = await where();
    let left = false;
    for (let i = 0; i < 12; i++) {
        await press('ArrowDown');
        state = await where();
        if (state.region !== 'odGrid') { left = true; break; }
    }
    r.ok(!left, 'Down past the last loaded card (page 2 failing) stays in the grid');
    r.ok(state.retry || state.idx >= 0, 'focus is on a card or the retry tile (' + (state.retry ? 'retry' : state.name) + ')');
    await press('ArrowDown');
    await press('ArrowDown');
    state = await where();
    r.ok(state.region === 'odGrid', 'more Down presses do not leave it either');

    // 2. The failed load shows a retry; Enter retries and focus lands on the first new card.
    const retry = await page.evaluate(() => !!document.querySelector('[data-odloadmore]'));
    r.ok(retry, 'a failed load leaves a retry tile at the end');
    const countBefore = state.n - 1;
    for (let i = 0; i < 4 && !(await where()).retry; i++) await press('ArrowDown');
    r.ok((await where()).retry, 'Down reaches the retry tile');
    failPage2 = false;
    await press('Enter');
    await page.waitForTimeout(600);
    state = await where();
    r.ok(state.n > countBefore + 1 && state.region === 'odGrid' && !state.retry && state.idx === countBefore,
        'Enter retries and focus lands on the first new card (' + countBefore + ' -> ' + state.n + ', idx ' + state.idx + ')');

    // 3. Keep going down through the empty last page: focus stays on its card.
    let last = state;
    for (let i = 0; i < 12; i++) {
        await press('ArrowDown');
        last = await where();
        if (last.region !== 'odGrid') break;
    }
    r.ok(last.region === 'odGrid', 'Down through the end of the list (an empty last page) never leaves the grid');
    const before = await page.evaluate(() => document.querySelector('.focus .cname').textContent);
    await press('ArrowDown');
    await press('ArrowDown');
    r.ok(await page.evaluate((n) => document.querySelector('.focus .cname').textContent === n, before), 'at the very end focus stays on the same card');

    // 4. Escape and Enter still work from the grid.
    await press('Enter');
    await page.waitForSelector('.eprow');
    r.ok(true, 'Enter opens the card');
    await press('Escape');
    await page.waitForSelector('.odgrid .ptile');
    r.ok(await page.evaluate(() => document.querySelector('.focus').dataset.region === 'odGrid'), 'Escape returns to the grid with a card focused');

    r.ok(page.errors.length === 0, 'no page errors (keys) ' + page.errors.join('|'));
    await page.context().close();

    // 5. A tap on a card near the end (the TV sends it as an X mouse click):
    // more loads and focus stays on that card.
    const mouse = await lib.open(browser, server, { routes: base, now: "2026-11-28T20:00:00Z" });
    await mouse.waitForSelector('.tile[data-key]');
    await mouse.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await mouse.waitForSelector('.odgrid .ptile');
    await mouse.waitForTimeout(300);
    const target = await mouse.evaluate(() => {
        const tiles = [...document.querySelectorAll('.odgrid .ptile')];
        const t = tiles[tiles.length - 2];
        t.scrollIntoView({ block: 'center' });
        const b = t.getBoundingClientRect();
        return { name: t.querySelector('.cname').textContent, x: b.x + b.width / 2, y: b.y + b.height / 2, n: tiles.length };
    });
    await mouse.waitForTimeout(100);
    // Clicking a card opens it, so click the last card of a grid that has a next page, then come back.
    await mouse.mouse.click(target.x, target.y);
    await mouse.waitForTimeout(500);
    await mouse.keyboard.press('Escape');
    await mouse.waitForSelector('.odgrid .ptile');
    await mouse.waitForTimeout(500);
    const back = await mouse.evaluate(() => ({ n: document.querySelectorAll('.odgrid .ptile').length,
        focus: (document.querySelector('.focus .cname') || {}).textContent, region: (document.querySelector('.focus') || { dataset: {} }).dataset.region }));
    r.ok(back.region === 'odGrid' && back.focus === target.name && back.n >= target.n,
        'a click near the end and back, the card keeps focus while the list grew (' + target.n + ' -> ' + back.n + ')');
    r.ok(mouse.errors.length === 0, 'no page errors (mouse) ' + mouse.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
