// Item 2: the top tabs. From every screen, Up reaches the current tab; Left and
// Right on the tab row switch screens at once; Down returns to the item the
// viewer left. Also: RTP's own words, and tabs at least the size of the
// category rail's items.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('tabs');
    const server = await lib.serve();
    const browser = await lib.launch();

    for (const size of [[1920, 1080], [3840, 2160]]) {
        const page = await lib.open(browser, server, {
            width: size[0], height: size[1], routes: routes.make(), now: '2026-11-28T20:00:00Z'
        });
        const tag = size[0] + 'x' + size[1] + ' ';
        await page.waitForSelector('.tile[data-key]');

        const focused = () => page.evaluate(() => {
            const n = document.querySelector('.focus');
            return n ? { region: n.dataset.region || '', nav: n.dataset.nav || '',
                text: n.textContent.trim().slice(0, 40), cls: n.className.replace(/\s*focus/, '') } : null;
        });
        const press = async (key, times) => {
            for (let i = 0; i < (times || 1); i++) await page.keyboard.press(key);
            await page.waitForTimeout(60);
        };
        const sectionShown = () => page.evaluate(() => ({
            live: !!document.querySelector('.tile[data-key]'),
            guide: !!document.querySelector('.guide'),
            ondemand: !!document.querySelector('.od')
        }));
        // Up until a tab is focused; remembers the item the last Up left.
        let lastLeft = null;
        const upToTab = async () => {
            for (let i = 0; i < 10; i++) {
                const f = await focused();
                if (f && f.nav) return f;
                lastLeft = f;
                await press('ArrowUp');
            }
            return focused();
        };

        // Labels and size.
        const labels = await page.evaluate(() => [...document.querySelectorAll('.navchip')].map((n) => n.textContent.trim()));
        r.ok(JSON.stringify(labels) === JSON.stringify(['Direto', 'Guia', 'Programas']), tag + 'tabs are Direto, Guia, Programas (' + labels + ')');
        await press('ArrowDown');
        await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
        await page.waitForSelector('.odcat');
        const sizes = await page.evaluate(() => {
            const chip = document.querySelector('.navchip').getBoundingClientRect();
            const cat = document.querySelector('.odcat').getBoundingClientRect();
            return { chipH: chip.height, catH: cat.height,
                chipFont: parseFloat(getComputedStyle(document.querySelector('.navchip')).fontSize),
                catFont: parseFloat(getComputedStyle(document.querySelector('.odcat')).fontSize) };
        });
        r.ok(sizes.chipH >= sizes.catH && sizes.chipFont >= sizes.catFont,
            tag + 'tabs are at least as big as category items (' + sizes.chipH.toFixed(0) + 'px/' + sizes.chipFont.toFixed(1) +
            'px vs ' + sizes.catH.toFixed(0) + 'px/' + sizes.catFont.toFixed(1) + 'px)');
        await page.evaluate(() => window.__rtpApp.showScreen('live'));
        await page.waitForSelector('.tile[data-key]');

        // From every screen: Up reaches the current tab, Down comes back.
        const starts = [
            ['live', 'live', async () => { await page.evaluate(() => window.__rtpApp.showScreen('live')); await press('ArrowRight', 2); }],
            ['guide rail', 'guide', async () => { await page.evaluate(() => window.__rtpApp.showScreen('guide')); await page.waitForSelector('.prow'); }],
            ['guide programmes', 'guide', async () => { await page.evaluate(() => window.__rtpApp.showScreen('guide')); await page.waitForSelector('.prow'); await press('ArrowRight'); await press('ArrowDown', 2); }],
            ['programas rail', 'ondemand', async () => { await page.evaluate(() => window.__rtpApp.showScreen('ondemand')); await page.waitForSelector('.odcat'); await press('ArrowLeft'); await press('ArrowDown', 2); }],
            ['programas grid', 'ondemand', async () => { await page.evaluate(() => window.__rtpApp.showScreen('ondemand')); await page.waitForSelector('.ptile'); await press('ArrowRight'); }],
            ['programme page', 'ondemand', async () => { await page.evaluate(() => window.__rtpApp.showScreen('ondemand')); await page.waitForSelector('.ptile'); await press('Enter'); await page.waitForSelector('.eprow'); await press('ArrowDown'); }]
        ];
        for (const start of starts) {
            await start[2]();
            const tab = await upToTab();
            const before = lastLeft;
            r.ok(tab && tab.nav === start[1], tag + start[0] + ': Up reaches the current tab (' + (tab && tab.nav) + ')');
            await press('ArrowDown');
            const after = await focused();
            r.ok(before && after && before.text === after.text && before.region === after.region,
                tag + start[0] + ': Down returns to the item left (' + (before && before.text) + ' / ' + (after && after.text) + ')');
        }

        // Guide details are a screen too.
        await page.evaluate(() => window.__rtpApp.showScreen('guide'));
        await page.waitForSelector('.prow');
        await press('ArrowRight');
        await press('ArrowDown', 3);
        await press('Enter');
        await page.waitForSelector('.gdetail');
        const detail = await upToTab();
        r.ok(detail && detail.nav === 'guide', tag + 'guide details: Up reaches the Guia tab');
        await press('Escape');
        await page.waitForSelector('.prow');

        // Walk the tabs: Left/Right switch at once and focus stays on the tab.
        await page.evaluate(() => window.__rtpApp.showScreen('live'));
        await page.waitForSelector('.tile[data-key]');
        await upToTab();
        let f = await focused();
        r.ok(f.nav === 'live', tag + 'on the Direto tab');
        await press('ArrowRight');
        f = await focused();
        let shown = await sectionShown();
        r.ok(f.nav === 'guide' && shown.guide && !shown.live, tag + 'Right: Guia opens at once and keeps focus on its tab');
        await page.waitForSelector('.prow');
        f = await focused();
        r.ok(f.nav === 'guide', tag + 'the Guia content finishing loading does not steal focus');
        await press('ArrowRight');
        f = await focused();
        shown = await sectionShown();
        r.ok(f.nav === 'ondemand' && shown.ondemand && !shown.guide, tag + 'Right: Programas opens at once');
        await page.waitForSelector('.ptile');
        f = await focused();
        r.ok(f.nav === 'ondemand', tag + 'the Programas content finishing loading does not steal focus');
        await press('ArrowRight');
        f = await focused();
        r.ok(f.nav === 'ondemand', tag + 'Right on the last tab stays');
        await press('ArrowLeft', 2);
        f = await focused();
        shown = await sectionShown();
        r.ok(f.nav === 'live' && shown.live, tag + 'Left twice is back on Direto');
        await press('ArrowLeft');
        f = await focused();
        r.ok(f.nav === 'live', tag + 'Left on the first tab stays');
        await press('ArrowDown');
        f = await focused();
        r.ok(f.region === 'live', tag + 'Down from Direto lands on a channel (' + f.text + ')');

        r.ok(page.errors.length === 0, tag + 'no page errors ' + page.errors.join('|'));
        await page.context().close();
    }
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
