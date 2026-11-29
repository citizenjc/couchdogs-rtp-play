// Item 5 of 0.5: seen status. A partly played episode says how far and resumes;
// one played to near the end says Visto. The positions live in the same local
// profile as favourites.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('seen');
    const server = await lib.serve();
    const browser = await lib.launch();
    const page = await lib.open(browser, server, { routes: routes.make(), now: '2026-11-28T20:00:00Z' });
    await page.waitForSelector('.tile[data-key]');

    const press = async (key) => { await page.keyboard.press(key); await page.waitForTimeout(250); };
    const rowText = () => page.evaluate(() => {
        const row = document.querySelector('.eprow');
        return { path: row && row.dataset.odeepisode, progress: row && row.querySelector('.eprogress') ? row.querySelector('.eprogress').textContent : '' };
    });
    // The browser has no real media file: give the element a length and a
    // clock so the app's progress code sees a normal on-demand video.
    const clock = (duration, position) => page.evaluate(({ duration, position }) => {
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
    }, { duration, position });

    await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
    await page.waitForSelector('.odgrid .ptile');
    await page.waitForTimeout(300);
    await page.evaluate(() => {
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(document.querySelector('.odgrid .ptile'));
    });
    await press('Enter');
    await page.waitForSelector('.eprow');
    const first = await rowText();
    r.ok(first.progress === '', 'an unseen episode carries no progress line');
    await press('Enter');
    await page.waitForSelector('#player.on');
    await page.waitForTimeout(300);

    // Half way: the programme page says how far and where it will resume.
    await clock(100, 50);
    await page.evaluate(() => {
        const video = document.getElementById('video');
        video.dispatchEvent(new Event('timeupdate'));
        video.dispatchEvent(new Event('pause'));
    });
    await press('Escape');
    await page.waitForSelector('.eprow');
    const halfway = await rowText();
    r.ok(/Visto até 50%/.test(halfway.progress) && /0:50/.test(halfway.progress),
        'a half-played episode shows how far (' + halfway.progress + ')');

    // Opening it again resumes at that point once the length is known.
    await clock(100, 0);
    await page.evaluate(() => {
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(document.querySelector('.eprow'));
    });
    await press('Enter');
    await page.waitForSelector('#player.on');
    await page.waitForTimeout(400);
    const resumed = await page.evaluate(() => document.getElementById('video').currentTime);
    r.ok(Math.abs(resumed - 50) < 0.5, 'it resumes at 0:50 (' + resumed + ')');

    // To the end: the row says Visto, and the next play starts from the top.
    await page.evaluate(() => {
        const video = document.getElementById('video');
        video.__position = 100;
        video.dispatchEvent(new Event('ended'));
    });
    await press('Escape');
    await page.waitForSelector('.eprow');
    const watched = await rowText();
    r.ok(watched.progress === 'Visto', 'an episode played to the end says Visto (' + watched.progress + ')');
    await clock(100, 0);
    await page.evaluate(() => {
        window.__rtpApp.state.holdTabs = false;
        window.__rtpApp.setFocus(document.querySelector('.eprow'));
    });
    await press('Enter');
    await page.waitForSelector('#player.on');
    await page.waitForTimeout(400);
    const restarted = await page.evaluate(() => document.getElementById('video').currentTime);
    r.ok(restarted === 0, 'a watched episode starts from the top (' + restarted + ')');

    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
