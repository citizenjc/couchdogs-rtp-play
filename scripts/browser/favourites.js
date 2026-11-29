// Item 4 of 0.5, extended for 0.5.1: favourites. A programme is marked beside
// its name on its page (or by clicking its card's star), a live channel in the
// player's controls (or its card star). The Favoritos tab and the Favoritos row
// on Direto show them. The TV sends a tap as an X mouse click, so the click
// checks use a mouse.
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
        return { region: f && f.dataset.region, text: f && f.textContent.trim(), fav: !!(f && f.dataset.odfavourite !== undefined) };
    });

    // A programme page marks and unmarks a programme. Its action is in the
    // header beside the name, and Up from a season chip reaches it.
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        // A programme with seasons, so there is a chip to walk up from.
        tile.dataset.odprogramme = '/play/p16194/jornal-2';
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(tile);
    });
    await press('Enter');
    await page.waitForSelector('.eprow');
    const programmeName = await page.evaluate(() => document.querySelector('.progname').textContent);
    r.ok(await page.evaluate(() => !!document.querySelector('.proginfo [data-odfavourite]')),
        'the favourite action is in the programme header (' + programmeName + ')');
    await page.evaluate(() => window.__rtpApp.setFocus(document.querySelector('.season')));
    await press('ArrowUp');
    r.ok((await focusText()).fav, 'Up from a season chip reaches the favourite action');
    await press('Enter');
    r.ok((await focusText()).text.indexOf('Remover dos favoritos') >= 0, 'Enter marks the programme as a favourite');
    r.ok(await page.evaluate(() => document.querySelector('[data-odfavourite] .favlabel').textContent === 'Remover dos favoritos'),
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
        const section = document.getElementById('livefavourites');
        const tile = section && [...section.querySelectorAll('.tile[data-key]')].find((n) => n.dataset.key === key);
        return { hasRow: !!section && section.textContent.length > 0, hasChannel: !!tile, star: !!(tile && tile.querySelector('.favstar.on')) };
    }, channel.key);
    r.ok(row.hasRow && row.hasChannel && row.star, 'Direto lists the favourite channel first (' + channel.name + ')');

    // A reload keeps the favourite and both its tiles carry the same now/next.
    await page.reload();
    await page.waitForSelector('.tile[data-key]');
    await page.waitForFunction((key) => {
        const tiles = [...document.querySelectorAll('[data-key="' + key + '"]')];
        return tiles.length === 2 && tiles.every((t) => t.querySelector('[data-now]').textContent.indexOf('·') > 0);
    }, channel.key, { timeout: 10000 }).catch(() => {});
    const times = await page.evaluate((key) => {
        return [...document.querySelectorAll('[data-key="' + key + '"]')].map((tile) => ({
            now: tile.querySelector('[data-now]').textContent,
            next: tile.querySelector('[data-next]').textContent
        }));
    }, channel.key);
    r.ok(times.length === 2 && times[0].now === times[1].now && times[0].next === times[1].next &&
        times[1].now.indexOf('·') > 0, 'the Favoritos row and the channel row show the same times (' + times.map((t) => t.now) + ')');
    const afterReload = await page.evaluate((key) => {
        const section = document.getElementById('livefavourites');
        return { row: !!section && section.textContent.length > 0,
            channel: !!(section && [...section.querySelectorAll('.tile[data-key]')].some((n) => n.dataset.key === key)) };
    }, channel.key);
    r.ok(afterReload.row && afterReload.channel, 'a reload keeps the favourite channel');

    // Clicking a channel card's star shows the Favoritos row at once, and the
    // card the viewer was on keeps its focus.
    const second = await page.evaluate(() => {
        const section = document.getElementById('livefavourites');
        const tile = [...document.querySelectorAll('.tile[data-key]')].find((n) =>
            !section.contains(n) && n.dataset.key === 'rtpmemoria');
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(tile);
        window.__mainTile = tile;
        const star = tile.querySelector('.favstar').getBoundingClientRect();
        return { key: tile.dataset.key, x: star.x + star.width / 2, y: star.y + star.height / 2 };
    });
    await page.mouse.click(second.x, second.y);
    await page.waitForTimeout(200);
    const immediate = await page.evaluate((key) => {
        const section = document.getElementById('livefavourites');
        return {
            row: !!(section && [...section.querySelectorAll('.tile[data-key]')].some((n) => n.dataset.key === key)),
            focusSame: document.querySelector('.focus') === window.__mainTile
        };
    }, second.key);
    r.ok(immediate.row, 'clicking a card star adds the channel to the Favoritos row at once');
    r.ok(immediate.focusSame, 'and the focused card stays focused');

    // Removing it from that row keeps the same channel focused in its own row.
    const remove = await page.evaluate((key) => {
        const section = document.getElementById('livefavourites');
        const tile = [...section.querySelectorAll('.tile[data-key]')].find((n) => n.dataset.key === key);
        window.__rtpApp.setFocus(tile);
        const star = tile.querySelector('.favstar').getBoundingClientRect();
        return { x: star.x + star.width / 2, y: star.y + star.height / 2 };
    }, second.key);
    await page.mouse.click(remove.x, remove.y);
    await page.waitForTimeout(200);
    const removed = await page.evaluate((key) => {
        const section = document.getElementById('livefavourites');
        const focused = document.querySelector('.focus');
        return {
            gone: !(section && [...section.querySelectorAll('.tile[data-key]')].some((n) => n.dataset.key === key)),
            focusKey: focused && focused.dataset.key,
            inFavourites: !!(section && focused && section.contains(focused))
        };
    }, second.key);
    r.ok(removed.gone, 'clicking the row star removes the channel at once');
    r.ok(removed.focusKey === second.key && !removed.inFavourites,
        'focus stays on that channel, now in its own row');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await page.context().close();

    // A tap on the TV is an X mouse click. A programme card's star sits inside
    // the card and toggles it without opening the card.
    const mouse = await lib.open(browser, server, { routes: routes.make(), now: '2026-11-28T20:00:00Z' });
    await mouse.waitForSelector('.tile[data-key]');
    await mouse.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await mouse.waitForSelector('.odgrid .ptile');
    const inside = await mouse.evaluate(() => {
        return [...document.querySelectorAll('.odgrid .ptile')].slice(0, 8).every((tile) => {
            const card = tile.getBoundingClientRect();
            const star = tile.querySelector('.favstar').getBoundingClientRect();
            return star.left >= card.left && star.top >= card.top &&
                star.right <= card.right && star.bottom <= card.bottom;
        });
    });
    r.ok(inside, 'every programme card star sits inside its card');
    const star = await mouse.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        const node = tile.querySelector('.favstar');
        const box = node.getBoundingClientRect();
        return { name: tile.querySelector('.cname').textContent, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    await mouse.mouse.move(star.x, star.y);
    await mouse.mouse.down();
    await mouse.mouse.up();
    await mouse.waitForTimeout(250);
    r.ok(await mouse.evaluate(() => window.__rtpApp.state.screen === 'ondemand' &&
        document.querySelector('.odgrid .ptile .favstar').classList.contains('on')),
        'a mouse click on a card star marks it without opening the card');

    // The header favourite action also takes a mouse click.
    await mouse.evaluate(() => {
        const tile = document.querySelector('.odgrid .ptile');
        tile.dataset.odprogramme = '/play/p16194/jornal-2';
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(tile);
    });
    await mouse.keyboard.press('Enter');
    await mouse.waitForSelector('.eprow');
    const button = await mouse.evaluate(() => {
        const node = document.querySelector('.proginfo [data-odfavourite]');
        const box = node.getBoundingClientRect();
        node.scrollIntoView({ block: 'center' });
        const again = node.getBoundingClientRect();
        return { x: again.x + again.width / 2, y: again.y + again.height / 2, before: node.querySelector('.favlabel').textContent };
    });
    await mouse.mouse.click(button.x, button.y);
    await mouse.waitForTimeout(200);
    r.ok(await mouse.evaluate(() => document.querySelector('.proginfo [data-odfavourite] .favlabel').textContent === 'Remover dos favoritos'),
        'a mouse click on the header favourite marks the programme (' + button.before + ')');
    r.ok(mouse.errors.length === 0, 'no page errors (mouse) ' + mouse.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
