// Item 3 of 0.5: search. A plain text input takes the remote's number pad and
// a keyboard, the pad reaches it, a finger taps it, and Enter asks RTP for the
// matching programmes. The results are the usual programme cards.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('search');
    const server = await lib.serve();
    const browser = await lib.launch();
    const base = routes.make();
    const page = await lib.open(browser, server, { routes: base, now: '2026-11-28T20:00:00Z' });
    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(300);

    const searchRequests = () => page.requests.filter((u) => /\/play\/pesquisa\?q=jornal/.test(u)).length;
    const pageTwoRequests = () => page.requests.filter((u) => /bg_l_s\/\?.*page=2/.test(u)).length;
    const tileCount = () => page.evaluate(() => document.querySelectorAll('.odgrid .ptile').length);
    const where = () => page.evaluate(() => {
        const f = document.querySelector('.focus');
        return { region: f && f.dataset.region, name: f && f.querySelector('.cname') && f.querySelector('.cname').textContent };
    });

    // Reachable from the rail with the pad, which opens a focused text input.
    await page.evaluate(() => {
        const chip = [...document.querySelectorAll('.odcat')].find((n) => n.textContent === 'Pesquisar');
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(chip);
    });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.searchinput');
    r.ok(await page.evaluate(() => document.activeElement === document.querySelector('.searchinput')),
        'the Pesquisar chip opens the input ready to type');
    r.ok(await page.evaluate(() => !!document.querySelector('[data-odsearch]')), 'the form has a search action for the pad too');

    // Letters that are also shortcuts (g, l, i) must land in the box, not
    // change screen.
    await page.keyboard.type('lgi');
    r.ok(await page.evaluate(() => document.querySelector('.searchinput').value === 'lgi'),
        'letters that are app shortcuts are typed into the box');
    r.ok(await page.evaluate(() => window.__rtpApp.state.screen === 'ondemand'), 'typing leaves the screen alone');
    await page.evaluate(() => {
        const input = document.querySelector('.searchinput');
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
    });
    await page.keyboard.type('jornal');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(400);

    // The search page holds the site's programme results and episode results,
    // deduplicated into programmes.
    r.ok(searchRequests() === 1, 'Enter asked the site search once (' + searchRequests() + ')');
    r.ok((await tileCount()) >= 8, 'the results are programme cards (' + (await tileCount()) + ')');
    let state = await where();
    r.ok(state.region === 'odGrid' && /Jornal/i.test(state.name || ''),
        'focus lands on the first result (' + state.name + ')');

    // More results load as focus nears the end.
    await page.evaluate(() => {
        const tiles = [...document.querySelectorAll('.odgrid .ptile')];
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(tiles[tiles.length - 1]);
    });
    await page.waitForTimeout(700);
    r.ok(pageTwoRequests() >= 1 && (await tileCount()) > 8,
        'a search pages on like any listing (' + (await tileCount()) + ' cards, page 2 asked)');

    // The card opens the programme page.
    await page.evaluate(() => {
        const tiles = [...document.querySelectorAll('.odgrid .ptile')];
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(tiles[0]);
    });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.eprow');
    r.ok(await page.evaluate(() => window.__rtpApp.state.screen === 'programme'), 'a result opens the programme page');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await page.context().close();

    // Touch: tap the chip, tap the box, type, tap Pesquisar, tap a result.
    const touch = await lib.open(browser, server, { routes: base, now: '2026-11-28T20:00:00Z', touch: true });
    await touch.waitForSelector('.tile[data-key]');
    await touch.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await touch.waitForSelector('.odgrid .ptile');
    const point = (selector, text) => touch.evaluate(({ sel, label }) => {
        const nodes = [...document.querySelectorAll(sel)];
        const node = label ? nodes.find((n) => n.textContent === label) : nodes[0];
        node.scrollIntoView({ block: 'center' });
        const box = node.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }, { sel: selector, label: text });
    let tap = await point('.odcat', 'Pesquisar');
    await touch.touchscreen.tap(tap.x, tap.y);
    await touch.waitForSelector('.searchinput');
    tap = await point('.searchinput');
    await touch.touchscreen.tap(tap.x, tap.y);
    await touch.keyboard.type('jornal');
    tap = await point('.odsearch', 'Pesquisar');
    await touch.touchscreen.tap(tap.x, tap.y);
    await touch.waitForSelector('.odgrid .ptile');
    const result = await touch.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        const box = tile.getBoundingClientRect();
        return { name: tile.querySelector('.cname').textContent, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await touch.touchscreen.tap(result.x, result.y);
    await touch.waitForSelector('.eprow');
    r.ok(await touch.evaluate(() => window.__rtpApp.state.screen === 'programme'),
        'touch: a tapped result opens its programme (' + result.name + ')');
    r.ok(touch.errors.length === 0, 'no page errors (touch) ' + touch.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
