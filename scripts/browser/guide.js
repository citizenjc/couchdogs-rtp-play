// Item 5: Guide catch-up. Day chips for the past week, today and the coming
// days; Left/Right on the chips and LT/RT from anywhere change day; a past
// programme RTP lets the viewer watch again is marked and plays on A; the one
// on air is live; a future one shows its details.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('guide');
    const server = await lib.serve();
    const browser = await lib.launch();
    const page = await lib.open(browser, server, {
        routes: routes.make(), now: '2026-11-28T20:00:00Z'
    });
    await page.evaluate(() => {
        window.__pad = { buttons: Array.from({ length: 16 }, () => ({ pressed: false })), axes: [0, 0] };
        Object.defineProperty(navigator, 'getGamepads', { value: () => [window.__pad], configurable: true });
    });
    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('guide'));
    await page.waitForSelector('.prow');
    await page.waitForTimeout(200);

    const chips = () => page.evaluate(() => [...document.querySelectorAll('.day')].map((n) => ({
        text: n.textContent.trim(), sel: n.classList.contains('sel'), day: Number(n.dataset.day) })));
    const selectedDay = async () => (await chips()).filter((c) => c.sel).map((c) => c.day)[0];
    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(250); };
    const hints = () => page.evaluate(() => document.getElementById('hints').textContent);
    const padPress = async (button) => {
        await page.evaluate((b) => { window.__pad.buttons[b].pressed = true; }, button);
        await page.waitForTimeout(120);
        await page.evaluate((b) => { window.__pad.buttons[b].pressed = false; }, button);
        await page.waitForTimeout(300);
    };

    const list = await chips();
    r.ok(list.length === 10 && list[0].day === -7 && list[7].day === 0, 'ten day chips, the past 7 days, today and 2 ahead (' + list.length + ')');
    r.ok(list[7].text === 'Hoje' && list[6].text === 'Ontem', 'labelled Hoje and Ontem (' + list[7].text + ', ' + list[6].text + ')');
    r.ok(/^[a-zà-ú.-]+,? \d+\/\d+$/i.test(list[5].text) && /^[a-zà-ú.-]+,? \d+\/\d+$/i.test(list[8].text), 'the others are weekday and date (' + list[5].text + ' | ' + list[8].text + ')');
    r.ok(list[7].sel && (await selectedDay()) === 0, 'today is selected');
    r.ok(await page.evaluate(() => { const c = document.querySelector('.day.sel').getBoundingClientRect(); const s = document.querySelector('.tabs').getBoundingClientRect(); return c.left >= s.left && c.right <= s.right; }), 'today is in view');
    r.ok(/LT \/ RT/.test(await hints()) && /Dia/.test(await hints()), 'the hint bar says LT / RT changes the day (' + (await hints()) + ')');

    // Day changes from anywhere.
    await press(']');
    r.ok((await selectedDay()) === 1, '] steps to the next day');
    await press('[');
    await press('[');
    r.ok((await selectedDay()) === -1, '[ twice is Ontem');
    await padPress(7);
    r.ok((await selectedDay()) === 0, 'RT steps forward from the programme list');
    await padPress(6);
    await padPress(6);
    r.ok((await selectedDay()) === -2, 'LT steps back');
    for (let i = 0; i < 8; i++) await press('[');
    r.ok((await selectedDay()) === -7, 'it stops at 7 days back');
    await padPress(7);
    for (let i = 0; i < 14; i++) await press(']');
    r.ok((await selectedDay()) === 2, 'and at 2 days ahead');
    await page.evaluate(() => window.__rtpApp.state.holdTabs = false);

    // Left and Right on the chips.
    await page.evaluate(() => { const chip = document.querySelector('.day[data-day="0"]'); window.__rtpApp.setFocus(chip); document.querySelector('.day[data-day="0"]').click(); });
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__rtpApp.setFocus(document.querySelector('.day[data-day="0"]')));
    await press('ArrowLeft');
    r.ok((await selectedDay()) === -1 && await page.evaluate(() => document.querySelector('.focus').dataset.day === '-1'), 'Left on a chip moves to the day before, focus follows');
    await press('ArrowRight');
    await press('ArrowRight');
    r.ok((await selectedDay()) === 1 && await page.evaluate(() => document.querySelector('.focus').dataset.day === '1'), 'Right moves on');

    // A past day: playable programmes are marked.
    await page.evaluate(() => window.__rtpApp.setFocus(document.querySelector('.day[data-day="-3"]')));
    await page.evaluate(() => document.querySelector('.day[data-day="-3"]').click());
    await page.waitForSelector('.prow');
    await page.waitForTimeout(300);
    const rows = await page.evaluate(() => [...document.querySelectorAll('.prow')].map((n) => ({ name: n.querySelector('.pname').textContent.trim(), glyph: !!n.querySelector('.pplay') })));
    r.ok(rows.length === 20 && rows.filter((x) => x.glyph).length === 12, 'a past day marks the 12 of 20 programmes that can be watched again (' + rows.filter((x) => x.glyph).length + ')');
    r.ok(!rows.find((x) => x.name.indexOf('Televendas') >= 0).glyph, 'a programme with no replay is not marked');

    // A on a playable past programme plays its own episode and B returns.
    const before = page.requests.length;
    await page.evaluate(() => { const row = [...document.querySelectorAll('.prow')].find((n) => n.textContent.includes('Bom Dia Portugal')); window.__rtpApp.state.holdTabs = false; window.__rtpApp.setFocus(row); });
    await press('Enter');
    await page.waitForTimeout(400);
    const fetched = page.requests.slice(before).filter((u) => /\/play\/p\d+\/e\d+\//.test(u));
    r.ok(fetched.length === 1 && fetched[0] === 'https://www.rtp.pt/play/p16046/e970013/bom-dia-portugal', 'A fetches that programme\'s own episode (' + fetched + ')');
    r.ok(await page.evaluate(() => document.getElementById('player').classList.contains('on') && window.__rtpApp.state.playerKind === 'ondemand' && (window.__hlsLoaded || []).length > 0),
        'and plays it in the on-demand player');
    r.ok(await page.evaluate(() => document.getElementById('pnow').textContent.length > 0 && /Bom Dia Portugal/.test(document.getElementById('pnow').textContent + document.getElementById('pnext').textContent)),
        'the overlay names the programme');
    await press('Escape');
    await page.waitForSelector('.prow');
    await page.waitForTimeout(300);
    const back = await page.evaluate(() => ({ screen: window.__rtpApp.state.screen, day: window.__rtpApp.state.guideDay, focus: (document.querySelector('.focus') || { textContent: '' }).textContent }));
    r.ok(back.screen === 'guide' && back.day === -3 && /Bom Dia Portugal/.test(back.focus), 'B returns to the same Guide day and row (' + back.screen + ', day ' + back.day + ')');

    // DRM: the existing message.
    await page.evaluate(() => { const row = [...document.querySelectorAll('.prow')].find((n) => n.textContent.includes('A Escrava Isaura')); window.__rtpApp.setFocus(row); });
    await press('Enter');
    await page.waitForTimeout(500);
    r.ok(await page.evaluate(() => document.getElementById('pmessage').classList.contains('show') && /protegida/.test(document.querySelector('#pmessage h2').textContent)), 'a protected episode says it is not supported yet');
    await press('Escape');
    await page.waitForSelector('.prow');

    // No replay: details, and the details say so.
    await page.evaluate(() => { const row = [...document.querySelectorAll('.prow')].find((n) => n.textContent.includes('Televendas')); window.__rtpApp.setFocus(row); });
    await press('Enter');
    await page.waitForSelector('.gdetail');
    r.ok(await page.evaluate(() => /não o disponibiliza/.test(document.querySelector('.gdetail').textContent)), 'a past programme with no replay opens its details and says so');
    await press('Escape');
    await page.waitForSelector('.prow');

    // Today: the one on air is live, a later one shows details.
    await page.evaluate(() => document.querySelector('.day[data-day="0"]').click());
    await page.waitForSelector('.prow.current');
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.__rtpApp.state.holdTabs = false; window.__rtpApp.setFocus(document.querySelector('.prow.current')); });
    await press('Enter');
    await page.waitForTimeout(300);
    r.ok(await page.evaluate(() => window.__rtpApp.state.playerKind === 'live' && document.getElementById('player').classList.contains('on')), 'A on the programme on air opens the live channel');
    await press('Escape');
    await page.waitForSelector('.prow.current');
    await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.prow')];
        const index = rows.findIndex((n) => n.classList.contains('current'));
        window.__rtpApp.setFocus(rows[index + 1]);
    });
    await press('Enter');
    await page.waitForSelector('.gdetail');
    r.ok(await page.evaluate(() => !!document.querySelector('.gdetail') && !document.getElementById('player').classList.contains('on')), 'A on a future programme opens its details');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
