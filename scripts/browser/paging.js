// Item 4: every listing pages on, sections exist, A-Z is an index, cards never
// carry the section's name as a subtitle. Drives the real screens with
// fixtures; scripts/browser/live-coverage.js does the same against rtp.pt.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('paging');
    const server = await lib.serve();
    const browser = await lib.launch();
    const page = await lib.open(browser, server, { routes: routes.make(), now: '2026-11-28T20:00:00Z' });
    await page.waitForSelector('.tile[data-key]');

    const tiles = () => page.evaluate(() => document.querySelectorAll('.odgrid [data-odprogramme]').length);
    const names = () => page.evaluate(() => [...document.querySelectorAll('.odgrid .ptile .cname')].map((n) => n.textContent));
    const requested = (re) => page.requests.filter((u) => re.test(u)).length;
    const press = async (key, n) => { for (let i = 0; i < (n || 1); i++) await page.keyboard.press(key); await page.waitForTimeout(80); };
    const settle = () => page.waitForTimeout(400);
    const pickCategory = async (label) => {
        await page.evaluate((text) => {
            const chip = [...document.querySelectorAll('.odcat')].find((n) => n.textContent === text);
            window.__rtpApp.state.holdTabs = false;
            window.__rtpApp.setFocus(chip);
        }, label);
        await page.keyboard.press('Enter');
        await page.waitForSelector('.odgrid .ptile');
        await settle();
    };
    const focusLastTile = async () => {
        await page.evaluate(() => {
            const all = document.querySelectorAll('.odgrid [data-odprogramme]');
            window.__rtpApp.state.holdTabs = false;
            window.__rtpApp.setFocus(all[all.length - 1]);
        });
        await settle();
    };
    const toEnd = async () => {
        for (let i = 0; i < 12; i++) { const before = await tiles(); await focusLastTile(); if ((await tiles()) === before) return; }
    };

    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await settle();

    // The rail: search, favourites, Recentes, A-Z, the site's sections, then
    // categories.
    const rail = await page.evaluate(() => [...document.querySelectorAll('.odcat')].map((n) => n.textContent));
    r.ok(rail[0] === 'Pesquisar' && rail[1] === 'Favoritos' && rail[2] === 'Recentes' && rail[3] === 'A-Z',
        'the rail starts with Pesquisar, Favoritos, Recentes and A-Z (' + rail.slice(0, 5) + ')');
    for (const section of ['Séries', 'Desporto', 'DOCS', 'ZigZag', 'Palco', 'Podcasts']) {
        r.ok(rail.indexOf(section) >= 0, 'the rail has the section ' + section);
    }
    r.ok(rail.filter((n) => n === 'Desporto').length === 1, 'the Desporto category is told apart from the section (' + rail.filter((n) => /Desporto/.test(n)) + ')');

    // Recentes pages on until RTP has no more.
    const first = await tiles();
    await toEnd();
    const all = await tiles();
    r.ok(first >= 10 && all > first, 'Recentes grows with focus at the end: ' + first + ' -> ' + all);
    r.ok(requested(/bg_l_pg\/.*listtype=recent.*page=2/) === 1 && requested(/bg_l_pg\/.*listtype=recent.*page=3/) === 1,
        'it asked for page 2 and page 3, once each');
    const before = page.requests.length;
    await focusLastTile();
    r.ok(page.requests.length === before, 'no request once RTP has no more (status line gone: ' +
        (await page.evaluate(() => !document.querySelector('.odstatus'))) + ')');
    const list = await names();
    r.ok(new Set(list.map((n) => n.toLowerCase())).size === list.length, 'no programme is listed twice across pages');

    // Subtitles: a season when the card names one, otherwise nothing.
    const subs = await page.evaluate(() => [...document.querySelectorAll('.odgrid .ptile')].map((n) => (n.querySelector('.next') || {}).textContent || ''));
    const railLabels = new Set(rail.map((n) => n.toLowerCase()));
    r.ok(subs.some((t) => /^Temporada \S+$/.test(t)), 'a card that names a season shows it (' + subs.filter(Boolean).slice(0, 3) + ')');
    r.ok(subs.every((t) => t === '' || /^Temporada \S+$/.test(t)) && !subs.some((t) => railLabels.has(t.toLowerCase())),
        'no card carries a date or a section name as filler');

    // A category reads its own pages in the background so its letter row is
    // complete without the viewer scrolling.
    await pickCategory('Desporto (programas)');
    let c1 = await tiles();
    for (let i = 0; i < 20; i++) {
        await settle();
        const more = await tiles();
        if (more === c1) break;
        c1 = more;
    }
    r.ok(c1 > 12 && requested(/listcategory=5&.*page=2/) >= 1,
        'a category reads its pages by itself: ' + c1 + ' cards');

    // A-Z: all letters, a jump loads pages until the letter shows up.
    await pickCategory('A-Z');
    const letters = await page.evaluate(() => [...document.querySelectorAll('.letter')].map((n) => n.textContent));
    r.ok(letters.length === 27 && letters[0] === '#' && letters[26] === 'Z', 'A-Z offers # and A to Z (' + letters.length + ' chips)');
    const azFirst = await tiles();
    await page.evaluate(() => { const chip = [...document.querySelectorAll('.letter')].find((n) => n.textContent === 'S'); window.__rtpApp.state.holdTabs = false; window.__rtpApp.setFocus(chip); });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    r.ok((await tiles()) > azFirst && requested(/listtype=az.*page=2/) >= 1,
        'a letter not loaded yet loads pages until RTP has no more (' + azFirst + ' -> ' + (await tiles()) + ')');
    r.ok(await page.evaluate(() => !!document.querySelector('.focus') && document.querySelector('.focus').matches('.ptile')),
        'focus lands on a programme after the jump');
    // Once the list is exhausted a letter is a plain jump with no request. The
    // fixture's two pages hold no title starting with a letter, so any letter
    // lands on the end of what RTP has.
    await page.evaluate(() => { const chip = [...document.querySelectorAll('.letter')].find((n) => n.textContent === 'A'); window.__rtpApp.setFocus(chip); });
    const requestsBefore = page.requests.length;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const landed = await page.evaluate(() => { const f = document.querySelector('.focus'); return f && f.classList.contains('ptile') ? f.querySelector('.cname').textContent : ''; });
    r.ok(landed !== '' && page.requests.length === requestsBefore, 'a letter on an exhausted list is a plain jump, no request (' + landed + ')');
    await page.evaluate(() => { const chip = [...document.querySelectorAll('.letter')].find((n) => n.textContent === '#'); window.__rtpApp.setFocus(chip); });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const hash = await page.evaluate(() => { const f = document.querySelector('.focus'); return f && f.classList.contains('ptile') ? f.querySelector('.cname').textContent : ''; });
    r.ok(hash === 'Lideres Parlamentares Entrevista', '# jumps to the top of the index (' + hash + ')');

    // Sections.
    await pickCategory('Séries');
    const hubFirst = await tiles();
    const shelfRequests = () => requested(/\/play\/shelf\//);
    const s1 = shelfRequests();
    r.ok(hubFirst >= 8 && s1 >= 2 && s1 < 23, 'a hub opens with its first shelves (' + hubFirst + ' programmes, ' + s1 + ' shelf requests)');
    await toEnd();
    r.ok((await tiles()) > hubFirst && shelfRequests() > s1, 'a hub loads more shelves when focus nears the end (' + (await tiles()) + ' programmes)');
    await pickCategory('Podcasts');
    let p1 = await tiles();
    for (let i = 0; i < 20; i++) {
        await settle();
        const more = await tiles();
        if (more === p1) break;
        p1 = more;
    }
    r.ok(p1 > 12 && requested(/bg_l_pd\//) >= 1, 'Podcasts reads its pages through bg_l_pd: ' + p1 + ' cards');

    // A programme's episodes load as focus nears the end of the list.
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await pickCategory('Recentes');
    await page.evaluate(() => {
        const state = window.__rtpApp.state;
        state.holdTabs = false;
        const tile = [...document.querySelectorAll('.ptile')].find((n) => n.textContent.includes('Fuga da Arte'));
        (tile || document.querySelector('.ptile')).dataset.odprogramme = '/play/p16194/jornal-2';
        window.__rtpApp.setFocus(tile || document.querySelector('.ptile'));
    });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.eprow');
    await settle();
    const rows1 = await page.evaluate(() => document.querySelectorAll('.eprow').length);
    r.ok(rows1 > 2 && requested(/bg_l_ep\//) >= 1, 'episodes: the next page loads by itself when focus is within a row of the end (' + rows1 + ' rows)');
    for (let i = 0; i < 12; i++) { await press('ArrowDown'); await settle(); }
    const rows2 = await page.evaluate(() => document.querySelectorAll('.eprow').length);
    r.ok(rows2 > rows1 && await page.evaluate(() => !!document.querySelector('.focus')), 'episodes keep coming while moving down: ' + rows1 + ' -> ' + rows2);
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
