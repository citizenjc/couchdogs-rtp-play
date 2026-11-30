// 0.5.3: a category's letter row is complete from the first frame, not only
// after the pages are scrolled in. The row is seeded with every letter, the
// category is read in the background, and picking a letter whose programmes
// are not read yet keeps the grid (never an empty one) until they arrive.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('letters');
    const server = await lib.serve();
    const browser = await lib.launch();
    const category = { category: 77, pages: 26, delay: 70 };
    const page = await lib.open(browser, server, {
        routes: routes.make({
            categorySynthetic: category,
            'https://www.rtp.pt/play/programas/letras/canal': () => routes.categoryPage(1, category)
        }),
        now: '2026-11-28T20:00:00Z'
    });
    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');

    await page.evaluate(() => window.__rtpApp.selectOdCategory('letras'));
    await page.waitForSelector('.odgrid .ptile');

    const letters = () => page.evaluate(() => [...document.querySelectorAll('.letter')].map((n) => n.textContent));
    const tileCount = () => page.evaluate(() => document.querySelectorAll('.odgrid .ptile').length);
    const pick = async (letter) => {
        await page.evaluate((l) => {
            const chip = [...document.querySelectorAll('.letter')].find((n) => n.textContent === l);
            window.__rtpApp.state.holdTabs = false;
            window.__rtpApp.setFocus(chip);
        }, letter);
        await page.keyboard.press('Enter');
    };
    const landed = () => page.evaluate(() => {
        const grid = document.querySelector('.odgrid');
        const focus = document.querySelector('.focus');
        if (!grid || !focus || !focus.classList.contains('ptile')) return { name: '', inTopRow: false, cards: [] };
        const gr = grid.getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(grid).paddingTop) || 0;
        const visible = [...grid.querySelectorAll('.ptile')]
            .filter((t) => t.getBoundingClientRect().bottom > gr.top + pad + 1);
        const minTop = Math.min(...visible.map((t) => t.getBoundingClientRect().top));
        return {
            name: focus.querySelector('.cname').textContent,
            inTopRow: focus.getBoundingClientRect().top <= minTop + 4,
            cards: [...grid.querySelectorAll('.ptile .cname')].map((n) => n.textContent)
        };
    });

    // The row is complete on the first frame, even though only page 1 (letter
    // A) has been read, and the viewer has not scrolled.
    const first = await letters();
    r.ok('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').every((letter) => first.indexOf(letter) >= 0),
        'a category shows every letter from the first frame (' + first.join('') + ')');
    r.ok(await page.evaluate(() => document.querySelector('.odgrid').scrollTop === 0),
        'the grid was never scrolled to make them appear');
    r.ok((await tileCount()) < 26 * 12, 'and the pages are still being read (' + (await tileCount()) + ' cards so far)');

    // Pick Z while its page (26) is far off. The grid must not go empty while
    // the pages are read, and the first Z must land in the top row.
    await pick('Z');
    const waiting = await page.evaluate(() => ({
        cards: document.querySelectorAll('.odgrid .ptile').length,
        empty: !!document.querySelector('.odbrowse > .note'),
        toast: (document.querySelector('#toast') || {}).textContent || ''
    }));
    r.ok(waiting.cards > 0 && !waiting.empty,
        'a letter not read yet keeps the grid, never an empty one (' + waiting.cards + ' cards)');
    r.ok(waiting.toast.indexOf('A procurar a letra Z') >= 0, 'and says it is looking for the letter (' + waiting.toast + ')');

    let z = { name: '' };
    for (let i = 0; i < 120 && z.name !== 'Z Prog 26 0'; i++) {
        await page.waitForTimeout(100);
        z = await landed();
    }
    r.ok(z.name === 'Z Prog 26 0', 'the letter arrives as soon as its page is read (' + z.name + ')');
    r.ok(z.inTopRow, 'and lands in the top row (' + z.name + ')');
    r.ok(z.cards.length > 0 && z.cards.every((n) => n.charAt(0) === 'Z'),
        'the grid holds only the letter picked (' + z.cards.length + ' cards)');

    // The rest of the category was read in the background, one page after
    // another.
    const paged = page.requests.filter((u) => /listcategory=77/.test(u));
    r.ok(new Set(paged.map((u) => (/page=(\d+)/.exec(u) || [])[1])).size >= 25,
        'the rest of the category was read in the background (' + paged.length + ' page requests)');

    // A letter already read is a plain landing too.
    await pick('M');
    await page.waitForTimeout(400);
    const m = await landed();
    r.ok(m.name === 'M Prog 13 0' && m.inTopRow, 'a read letter focuses its first programme in the top row (' + m.name + ')');

    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
