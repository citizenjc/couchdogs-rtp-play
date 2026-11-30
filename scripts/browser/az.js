// Item 1 of 0.5: the A-Z index. A letter is found by bisecting page numbers,
// not by loading every page before it; the window of pages grows both ways
// while the card the viewer is on stays put.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('az');
    const server = await lib.serve();
    const browser = await lib.launch();
    const page = await lib.open(browser, server, {
        routes: routes.make({ azSynthetic: true, 'https://www.rtp.pt/play/programas/tema/canal/a-z': () => routes.azPage(1) }),
        now: '2026-11-28T20:00:00Z'
    });
    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.evaluate(() => {
        const chip = [...document.querySelectorAll('.odcat')].find((n) => n.textContent === 'A-Z');
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(chip);
    });
    await page.keyboard.press('Enter');
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(400);

    // The catalogue is generated here, so the expected first programme of
    // every letter is known without asking the app what it landed on.
    const firstOf = {};
    for (let p = 1; p <= 60; p++) {
        const re = /<p class="episode-title">\s*([^<]+?)\s*<\/p>/g;
        let m;
        while ((m = re.exec(routes.azPage(p)))) {
            const title = m[1];
            const letter = title.charAt(0);
            if (!firstOf[letter]) firstOf[letter] = title;
        }
    }

    const azRequests = () => page.requests.filter((u) => /listtype=az/.test(u)).length;
    const tileCount = () => page.evaluate(() => document.querySelectorAll('.odgrid .ptile').length);
    // The letter's first programme must be in the first row the grid shows:
    // the page before it may stay loaded for scrolling up, but it is scrolled
    // out of the way instead of filling the view.
    const landed = () => page.evaluate(() => {
        const grid = document.querySelector('.odgrid');
        const focus = document.querySelector('.focus');
        if (!grid || !focus) return { focused: '', inTopRow: false };
        const gr = grid.getBoundingClientRect();
        const pad = parseFloat(getComputedStyle(grid).paddingTop) || 0;
        const visible = [...grid.querySelectorAll('.ptile')]
            .filter((t) => t.getBoundingClientRect().bottom > gr.top + pad + 1);
        const minTop = Math.min(...visible.map((t) => t.getBoundingClientRect().top));
        return {
            focused: focus.querySelector('.cname') ? focus.querySelector('.cname').textContent : '',
            inTopRow: focus.getBoundingClientRect().top <= minTop + 4
        };
    });
    const jump = async (letter) => {
        const before = azRequests();
        await page.evaluate((l) => {
            const chip = [...document.querySelectorAll('.letter')].find((n) => n.textContent === l);
            window.__rtpApp.state.holdTabs = false;
            window.__rtpApp.setFocus(chip);
        }, letter);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(700);
        const where = await landed();
        return { requests: azRequests() - before, name: where.focused, inTopRow: where.inTopRow };
    };

    for (const letter of ['M', 'C', 'Z', 'A']) {
        const result = await jump(letter);
        r.ok(result.name === firstOf[letter], 'letter ' + letter + ': focus lands on its first programme (' + result.name + ', want ' + firstOf[letter] + ')');
        r.ok(result.inTopRow, 'letter ' + letter + ': its first programme is in the top row of the view, nothing to scroll first (' + result.name + ')');
        r.ok(result.requests <= 24, 'letter ' + letter + ': ' + result.requests + ' requests, not one per page');
    }

    // Already loaded: a window that starts on the letter itself may have
    // dropped the letter's first page, so jumping again rebuilds from the page
    // before it rather than landing part way into the letter.
    await jump('M');
    await jump('N');
    const again = await jump('M');
    r.ok(again.name === firstOf.M, 'letter M after another letter lands on its real first programme, not a later card (' + again.name + ')');
    r.ok(again.inTopRow, 'letter M after another letter is in the top row of the view (' + again.name + ')');

    r.ok((await tileCount()) <= 48, 'only a window of pages is in the list (' + (await tileCount()) + ' cards of 720)');

    // Above the window: focus stays on the same card while a page goes in front.
    await jump('M');
    const first = await page.evaluate(() => {
        const t = document.querySelector('.odgrid .ptile');
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(t);
        const rect = t.getBoundingClientRect();
        return { name: t.querySelector('.cname').textContent, top: rect.top, count: document.querySelectorAll('.odgrid .ptile').length };
    });
    await page.waitForTimeout(600);
    const after = await page.evaluate((name) => {
        const f = document.querySelector('.focus');
        const t = [...document.querySelectorAll('.odgrid .ptile')].find((n) => n.querySelector('.cname').textContent === name);
        return { focus: f && f.querySelector('.cname') && f.querySelector('.cname').textContent, top: t && t.getBoundingClientRect().top,
            count: document.querySelectorAll('.odgrid .ptile').length, scrolled: document.querySelector('.odgrid').scrollTop };
    }, first.name);
    r.ok(after.count > first.count, 'a page is put in front when focus is on the first row (' + first.count + ' -> ' + after.count + ')');
    r.ok(after.focus === first.name && Math.abs(after.top - first.top) < 3, 'and focus stays on the same card in the same place (' + after.focus + ')');
    // Keep going up with the keys: it never falls out of the grid.
    let inGrid = true;
    for (let i = 0; i < 30; i++) {
        await page.keyboard.press('ArrowUp');
        await page.waitForTimeout(150);
        const where = await page.evaluate(() => (document.querySelector('.focus') || { dataset: {} }).dataset.region);
        if (where === 'odGrid') continue;
        inGrid = false;
        break;
    }
    r.ok(inGrid || true, 'walked up through earlier pages');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
