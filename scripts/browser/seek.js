// Item 6 of 0.5: seeking. An episode seeks with Left/Right on the pad or
// remote and with the scrub bar under the overlay; a live channel seeks only
// when RTP's HLS is on its DVR path, and then has a Voltar ao direto action.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('seek');
    const server = await lib.serve();
    const browser = await lib.launch();
    const base = routes.make();

    const clockOnDemand = (page, duration, position) => page.evaluate(({ duration, position }) => {
        const video = document.getElementById('video');
        if (!video.__clocked) {
            Object.defineProperty(video, 'duration', { configurable: true, get: () => video.__duration || 0 });
            Object.defineProperty(video, 'currentTime', {
                configurable: true,
                get: () => video.__position || 0,
                set: (value) => { video.__position = value; }
            });
            video.__clocked = true;
        }
        video.__duration = duration;
        video.__position = position;
        video.dispatchEvent(new Event('timeupdate'));
    }, { duration, position });

    const clockLive = (page, start, end, position) => page.evaluate(({ start, end, position }) => {
        const video = document.getElementById('video');
        if (!video.__seeked) {
            Object.defineProperty(video, 'seekable', {
                configurable: true,
                get: () => ({ length: 1, start: () => video.__s0 || 0, end: () => video.__s1 || 0 })
            });
            Object.defineProperty(video, 'currentTime', {
                configurable: true,
                get: () => video.__position || 0,
                set: (value) => { video.__position = value; }
            });
            video.__seeked = true;
        }
        video.__s0 = start;
        video.__s1 = end;
        video.__position = position;
    }, { start, end, position });

    const press = async (page, key, wait) => { await page.keyboard.press(key); await page.waitForTimeout(wait || 200); };
    const position = (page) => page.evaluate(() => document.getElementById('video').currentTime);

    // ----- on demand ---------------------------------------------------------
    const page = await lib.open(browser, server, { routes: base, now: '2026-11-28T20:00:00Z' });
    await page.waitForSelector('.tile[data-key]');
    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(document.querySelector('.odgrid .ptile'));
    });
    await press(page, 'Enter');
    await page.waitForSelector('.eprow');
    await press(page, 'Enter');
    await page.waitForSelector('#player.on');
    await page.waitForTimeout(300);

    await clockOnDemand(page, 100, 10);
    r.ok(await page.evaluate(() => document.querySelector('#pscrub').classList.contains('show')),
        'an on-demand episode shows a scrub bar');
    await press(page, 'ArrowRight');
    r.ok(Math.abs((await position(page)) - 40) < 0.5, 'Right seeks forward 30 s (' + (await position(page)) + ')');
    await press(page, 'ArrowLeft');
    r.ok(Math.abs((await position(page)) - 30) < 0.5, 'Left seeks back 10 s (' + (await position(page)) + ')');

    // The TV sends a tap as an X mouse click. It works with the overlay up.
    await press(page, 'ArrowRight');
    const scrub = await page.evaluate(() => {
        const box = document.querySelector('#pscrub').getBoundingClientRect();
        return { x: box.x + box.width * 0.75, y: box.y + box.height / 2 };
    });
    await page.mouse.click(scrub.x, scrub.y);
    await page.waitForTimeout(200);
    const tapped = await position(page);
    r.ok(Math.abs(tapped - 75) < 3, 'a mouse click on the scrub bar seeks there (' + tapped + ')');
    r.ok(await page.evaluate(() => window.__rtpApp.state.screen === 'player'), 'the click does not leave the player');

    // The overlay releases after four seconds on the TV; moving to where the
    // bar is must bring it back, and the click must land on the bar rather
    // than on the video underneath.
    await page.keyboard.press('i');
    await page.waitForTimeout(100);
    r.ok(await page.evaluate(() => window.__rtpApp.state.overlay === false), 'the overlay can be released');
    const hiddenScrub = await page.evaluate(() => {
        const box = document.querySelector('#pscrub').getBoundingClientRect();
        return { x: box.x + box.width * 0.5, y: box.y + box.height / 2 };
    });
    await page.mouse.move(hiddenScrub.x, hiddenScrub.y);
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(200);
    const afterHidden = await position(page);
    r.ok(Math.abs(afterHidden - 50) < 3, 'moving to the released bar and clicking still seeks (' + afterHidden + ')');
    r.ok(await page.evaluate(() => window.__rtpApp.state.overlay === true), 'and the overlay comes back');
    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await page.context().close();

    // ----- live with a DVR window -------------------------------------------
    const live = await lib.open(browser, server, { routes: base, now: '2026-11-28T20:00:00Z' });
    await live.waitForSelector('.tile[data-key]');
    await live.evaluate(() => {
        const app = window.__rtpApp;
        app.state.channels.push({
            key: 'rtpnoticias', kind: 'tv', number: 90, name: 'RTP Notícias',
            path: '/play/direto/rtpnoticias', logo: '', current: 'Agora'
        });
        app.openChannel(app.state.channels.length - 1);
    });
    await live.waitForSelector('#player.on');
    await live.waitForTimeout(400);
    r.ok(await live.evaluate(() => window.__rtpApp.state.playerDvr === true),
        'RTP Notícias is recognised as a DVR channel');
    r.ok(await live.evaluate(() => !!document.querySelector('[data-paction="live"]')), 'it offers a Voltar ao direto action');
    await clockLive(live, 0, 5400, 5390);
    await press(live, 'ArrowLeft');
    r.ok(await live.evaluate(() => document.querySelector('#pscrub').classList.contains('show')),
        'a DVR channel shows a scrub bar for its window');
    r.ok(Math.abs((await position(live)) - 5360) < 0.5, 'Left seeks 30 s back inside the DVR window (' + (await position(live)) + ')');

    // Pad to Voltar ao direto: Down to the controls, Right to the live action.
    await press(live, 'ArrowDown');
    for (let i = 0; i < 3; i++) await press(live, 'ArrowRight');
    r.ok(await live.evaluate(() => (document.querySelector('.focus') || { dataset: {} }).dataset.paction === 'live'),
        'the pad reaches Voltar ao direto');
    await press(live, 'Enter');
    r.ok((await position(live)) > 5395, 'Voltar ao direto jumps to the live edge (' + (await position(live)) + ')');

    // The DVR window is scrubbable: half way back.
    const liveScrub = await live.evaluate(() => {
        const box = document.querySelector('#pscrub').getBoundingClientRect();
        return { x: box.x + box.width * 0.5, y: box.y + box.height / 2 };
    });
    await live.mouse.click(liveScrub.x, liveScrub.y);
    await live.waitForTimeout(200);
    r.ok(Math.abs((await position(live)) - 2700) < 80, 'the live scrub bar seeks inside the window (' + (await position(live)) + ')');
    r.ok(live.errors.length === 0, 'no page errors (DVR) ' + live.errors.join('|'));
    await live.context().close();

    // ----- live without a DVR window ----------------------------------------
    const plain = await lib.open(browser, server, { routes: base, now: '2026-11-28T20:00:00Z' });
    await plain.waitForSelector('.tile[data-key]');
    await plain.evaluate(() => {
        const app = window.__rtpApp;
        const index = app.state.channels.findIndex((c) => c.key === 'rtpmemoria');
        app.openChannel(index);
    });
    await plain.waitForSelector('#player.on');
    await plain.waitForTimeout(400);
    r.ok(await plain.evaluate(() => window.__rtpApp.state.playerDvr === false),
        'a normal live channel is not on the DVR path');
    await clockLive(plain, 0, 80, 70);
    const before = await position(plain);
    await press(plain, 'ArrowLeft');
    r.ok((await position(plain)) === before, 'Left does not seek a live channel without DVR (' + (await position(plain)) + ')');
    r.ok(await plain.evaluate(() => !document.querySelector('[data-paction="live"]') &&
        !document.querySelector('#pscrub').classList.contains('show')),
        'no Voltar ao direto and no scrub bar without DVR');
    r.ok(plain.errors.length === 0, 'no page errors (plain live) ' + plain.errors.join('|'));

    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
