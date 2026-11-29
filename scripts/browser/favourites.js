// Item 4 of 0.5: favourites. A programme is marked on its page (or by tapping
// its card's star), a live channel in the player's controls (or its card star).
// The Favoritos tab and the Favoritos row on Direto show them, and a reload
// keeps them because they live in the app's own storage.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('favourites');
    const server = await lib.serve();
    const browser = await lib.launch();
    const page = await lib.open(browser, server, { routes: routes.make(), now: '2026-11-28T20:00:00Z' });
    await page.waitForSelector('.tile[data-key]');

    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(200); };
    const focusText = () => page.evaluate(() => {
        const f = document.querySelector('.focus');
        return { region: f && f.dataset.region, text: f && f.textContent.trim() };
    });

    // A programme page marks and unmarks a programme.
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(300);
    const programme = await page.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(tile);
        return tile.querySelector('.cname').textContent;
    });
    await press('Enter');
    await page.waitForSelector('.eprow');
    // The programme page is what the favourite entry is named after (the
    // fixture pages all answer with Jornal 2, so the card name may differ).
    const programmeName = await page.evaluate(() => document.querySelector('.progname').textContent);
    r.ok(programmeName.length > 0, 'opened the programme (' + programme + ' -> ' + programmeName + ')');
    r.ok(await page.evaluate(() => !!document.querySelector('[data-odfavourite]')), 'a programme page offers a favourite action');
    await page.evaluate(() => window.__rtpApp.setFocus(document.querySelector('[data-odfavourite]')));
    await press('Enter');
    r.ok((await focusText()).text.indexOf('Remover dos favoritos') === 0, 'Enter marks the programme as a favourite');
    r.ok(await page.evaluate(() => document.querySelector('[data-odfavourite] .cname').textContent === 'Remover dos favoritos'),
        'the action now offers to remove it');

    // Back on Programas, Favoritos holds it first.
    await press('Escape');
    await page.waitForSelector('.odgrid .ptile');
    await page.evaluate(() => {
        const chip = [...document.querySelectorAll('.odcat')].find((n) => n.textContent === 'Favoritos');
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(chip);
    });
    await press('Enter');
    await page.waitForSelector('.odgrid .ptile');
    const favourite = await page.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        return { name: tile.querySelector('.cname').textContent, star: !!tile.querySelector('.favstar.on') };
    });
    r.ok(favourite.name === programmeName && favourite.star, 'the Favoritos tab lists the programme with its star (' + favourite.name + ')');
    r.ok(await page.evaluate(() => document.querySelectorAll('.odgrid .ptile').length === 1), 'and nothing else');

    // Unmarking on the page empties the tab.
    await press('Enter');
    await page.waitForSelector('.eprow');
    await page.evaluate(() => window.__rtpApp.setFocus(document.querySelector('[data-odfavourite]')));
    await press('Enter');
    await press('Escape');
    await page.waitForTimeout(250);
    r.ok(await page.evaluate(() => document.querySelectorAll('.odgrid .ptile').length === 0 &&
        !!document.querySelector('.note') && window.__rtpApp.state.od.category === 'favourites'),
        'removing the programme empties the Favoritos tab');

    // A live channel is marked from the player's own controls.
    await page.evaluate(() => window.__rtpApp.showScreen('live'));
    await page.waitForSelector('.tile[data-key]');
    const channel = await page.evaluate(() => {
        const tile = document.querySelector('.tile[data-key]');
        window.__rtpApp.setFocus(tile);
        return { key: tile.dataset.key, name: tile.querySelector('.cname').textContent };
    });
    await press('Enter');
    await page.waitForSelector('#player.on');
    await press('ArrowDown');
    let control = await focusText();
    r.ok(control.region === 'playerControls' && control.text === 'Favoritar canal', 'Down in live playback reaches the channel favourite (' + control.text + ')');
    await press('Enter');
    r.ok(await page.evaluate(() => document.querySelector('[data-paction="fav"]').textContent === 'Remover canal dos favoritos'),
        'Enter marks the channel as a favourite');
    await press('Escape');
    await page.waitForSelector('.tile[data-key]');
    const row = await page.evaluate((key) => {
        const groups = [...document.querySelectorAll('.group')];
        const group = groups.find((n) => n.textContent === 'Favoritos');
        const tiles = group ? [...group.parentNode.querySelectorAll('.tile[data-key]')] : [];
        const tile = tiles.find((n) => n.dataset.key === key);
        return { hasRow: !!group, hasChannel: !!tile, star: !!(tile && tile.querySelector('.favstar.on')) };
    }, channel.key);
    r.ok(row.hasRow && row.hasChannel && row.star, 'Direto lists the favourite channel first (' + channel.name + ')');

    // A reload keeps both the programme and the channel they were told about.
    await page.reload();
    await page.waitForSelector('.tile[data-key]');
    const afterReload = await page.evaluate((key) => {
        const group = [...document.querySelectorAll('.group')].find((n) => n.textContent === 'Favoritos');
        return { row: !!group, channel: !!(group && [...group.parentNode.querySelectorAll('.tile[data-key]')].some((n) => n.dataset.key === key)) };
    }, channel.key);
    r.ok(afterReload.row && afterReload.channel, 'a reload keeps the favourite channel');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await page.context().close();

    // Touch: the star on a programme card marks it without opening the card.
    const touch = await lib.open(browser, server, { routes: routes.make(), now: '2026-11-28T20:00:00Z', touch: true });
    await touch.waitForSelector('.tile[data-key]');
    await touch.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await touch.waitForSelector('.odgrid .ptile');
    const star = await touch.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        const node = tile.querySelector('.favstar');
        const box = node.getBoundingClientRect();
        return { name: tile.querySelector('.cname').textContent, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await touch.touchscreen.tap(star.x, star.y);
    await touch.waitForTimeout(250);
    r.ok(await touch.evaluate(() => window.__rtpApp.state.screen === 'ondemand' &&
        document.querySelector('.odgrid .ptile .favstar').classList.contains('on')),
        'touch: tapping a card star marks it without opening the card');
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
