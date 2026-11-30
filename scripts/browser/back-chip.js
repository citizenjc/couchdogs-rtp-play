// Item 1: the back chip is the only back control, it never touches the logo,
// and it shows only when there is a level to go back to.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

(async () => {
    const r = lib.reporter('back-chip');
    const server = await lib.serve();
    const browser = await lib.launch();
    const page = await lib.open(browser, server, {
        routes: routes.make(), now: '2026-11-28T20:00:00Z'
    });
    await page.waitForSelector('.tile[data-key]');

    const shown = (sel) => page.evaluate((s) => {
        const n = document.querySelector(s);
        if (!n) return false;
        const cs = getComputedStyle(n);
        const rect = n.getBoundingClientRect();
        return cs.display !== 'none' && cs.visibility !== 'hidden' && rect.width > 0;
    }, sel);

    // The logo is visible and nothing covers its middle.
    const logoClear = () => page.evaluate(() => {
        const mark = document.getElementById('mark');
        const rect = mark.getBoundingClientRect();
        const cs = getComputedStyle(mark);
        const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return cs.visibility === 'visible' && cs.display !== 'none' &&
            !!top && (top === mark || mark.contains(top));
    });
    const tap = async (selector) => {
        const box = await page.locator(selector).first().boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(150);
    };

    r.ok(!(await shown('#backchip')), 'no chip on Direto before any input');
    await tap('.navchip[data-nav="ondemand"]');
    await page.waitForSelector('.ptile');
    r.ok(await page.evaluate(() => document.body.classList.contains('pointer')), 'a tap switches to pointer mode');
    r.ok(await logoClear(), 'the logo is visible on Programas in pointer mode');
    r.ok(!(await shown('#backchip')), 'no chip on the top-level Programas tab');
    await tap('.navchip[data-nav="guide"]');
    await page.waitForSelector('.prow');
    r.ok(!(await shown('#backchip')), 'no chip on the top-level Guia tab');
    r.ok(await logoClear(), 'the logo is visible on Guia in pointer mode');
    await tap('.navchip[data-nav="live"]');
    r.ok(!(await shown('#backchip')), 'no chip on the top-level Direto tab');

    // A programme page has a level to go back to.
    await tap('.navchip[data-nav="ondemand"]');
    await page.waitForSelector('.ptile');
    await tap('.ptile');
    await page.waitForSelector('.eprow');
    r.ok(await shown('#backchip'), 'the chip shows on a programme page');
    r.ok(await logoClear(), 'the logo is still visible with the chip showing');
    const geometry = await page.evaluate(() => {
        const chip = document.getElementById('backchip').getBoundingClientRect();
        const nav = document.querySelector('.navchip').getBoundingClientRect();
        const mark = document.getElementById('mark').getBoundingClientRect();
        return { chipRight: chip.right, navLeft: nav.left, chipLeft: chip.left, markRight: mark.right,
            chipHeight: chip.height };
    });
    r.ok(geometry.chipRight <= geometry.navLeft, 'the chip sits left of the tabs');
    r.ok(geometry.chipLeft >= geometry.markRight, 'the chip does not overlap the logo');
    const navBefore = await page.evaluate(() => document.querySelector('.navchip').getBoundingClientRect().left);
    await tap('#backchip');
    await page.waitForSelector('.ptile');
    r.ok(!(await shown('#backchip')), 'tapping the chip returns to the list and the chip goes');
    const navAfter = await page.evaluate(() => document.querySelector('.navchip').getBoundingClientRect().left);
    r.ok(navBefore === navAfter, 'the tabs do not move when the chip comes and goes');

    // Guide details are a level too.
    await tap('.navchip[data-nav="guide"]');
    await page.waitForSelector('.prow');
    const future = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.prow')];
        return rows.findIndex((n) => !n.classList.contains('current') &&
            n.compareDocumentPosition(document.querySelector('.prow.current') || n) & Node.DOCUMENT_POSITION_PRECEDING);
    });
    await tap('.prow:not(.current) >> nth=' + Math.max(future, 0));
    await page.waitForSelector('.gdetail');
    r.ok(await shown('#backchip'), 'the chip shows on Guide details');
    await tap('#backchip');
    await page.waitForSelector('.prow');
    r.ok(!(await shown('#backchip')), 'tapping the chip closes the details and the chip goes');

    // The player: the chip shows only with the overlay.
    await tap('.navchip[data-nav="live"]');
    await tap('.tile[data-key="rtp1"]');
    await page.waitForSelector('#player.on');
    await page.waitForTimeout(100);
    r.ok(await page.evaluate(() => document.getElementById('poverlay').classList.contains('show')), 'the overlay is up on start');
    r.ok(await shown('#pback'), 'the player chip shows with the overlay');
    r.ok(!(await shown('#backchip')), 'the header chip is not drawn over the player');
    // Couchdogs' logo block (115.2 x 108 px at 1080 lines) holds a phone's
    // menu badge: the player chip must stay out of it.
    const pback = await page.evaluate(() => {
        const rect = document.getElementById('pback').getBoundingClientRect();
        const unit = window.innerHeight / 1080;
        return { left: rect.left, top: rect.top, bottom: rect.bottom, corner: 115.2 * unit };
    });
    r.ok(pback.left >= pback.corner, 'the player chip is clear of the menu badge corner (left ' + pback.left + ')');
    await page.evaluate(() => document.getElementById('poverlay').classList.remove('show'));
    await page.evaluate(() => window.__rtpApp.state.overlay = false);
    await page.evaluate(() => document.dispatchEvent(new Event('pointerdown')));
    await page.mouse.click(960, 540); // a tap on the video toggles the overlay
    await page.waitForTimeout(100);
    const afterTap = await page.evaluate(() => document.getElementById('poverlay').classList.contains('show'));
    r.ok(afterTap === await shown('#pback'), 'the player chip follows the overlay (overlay ' + afterTap + ')');
    await page.mouse.click(960, 540);
    await page.waitForTimeout(100);
    const afterTap2 = await page.evaluate(() => document.getElementById('poverlay').classList.contains('show'));
    r.ok(afterTap2 !== afterTap && afterTap2 === await shown('#pback'), 'a second tap flips both together (overlay ' + afterTap2 + ')');
    r.ok(!afterTap || !afterTap2 ? true : false, 'the overlay was hidden at some point while checking');

    // A key press ends pointer mode and so every chip.
    await page.keyboard.press('Escape');
    await page.waitForSelector('.tile[data-key]');
    await tap('.navchip[data-nav="ondemand"]');
    await page.waitForSelector('.ptile');
    await tap('.ptile');
    await page.waitForSelector('.eprow');
    r.ok(await shown('#backchip'), 'the chip shows again in pointer mode on a programme page');
    await page.keyboard.press('ArrowDown');
    r.ok(!(await shown('#backchip')), 'a key press hides the chip for pad and keyboard users');

    // The on-demand error message's back button names the action, "Voltar ao
    // programa", and the longer label still fits and stays clear of both the
    // console's corner badge and the clock.
    const drm = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.eprow')];
        const row = rows[1];
        if (!row) return null;
        const rect = row.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    if (drm) {
        await page.mouse.click(drm.x, drm.y);
        await page.waitForSelector('#pmessage.show');
        const back = await page.evaluate(() => {
            const button = document.querySelector('#pmessage [data-paction="back"]');
            const rect = button.getBoundingClientRect();
            const unit = window.innerHeight / 1080;
            // A 115.2 x 108 px corner block at the top right, like the one the
            // console puts over the app for its menu badge.
            const corner = { left: window.innerWidth - 115.2 * unit, top: 0,
                right: window.innerWidth, bottom: 108 * unit };
            const overlapsCorner = rect.left < corner.right && rect.right > corner.left &&
                rect.top < corner.bottom && rect.bottom > corner.top;
            const clock = document.getElementById('clock').getBoundingClientRect();
            const overlapsClock = rect.left < clock.right && rect.right > clock.left &&
                rect.top < clock.bottom && rect.bottom > clock.top;
            return {
                text: button.textContent.trim(),
                fits: button.scrollWidth <= button.clientWidth + 1,
                inside: rect.left >= 0 && rect.top >= 0 &&
                    rect.right <= window.innerWidth && rect.bottom <= window.innerHeight,
                overlapsCorner: overlapsCorner,
                overlapsClock: overlapsClock
            };
        });
        r.ok(back.text === 'Voltar ao programa', 'the player back button says "Voltar ao programa" (' + back.text + ')');
        r.ok(back.fits, 'the longer label fits its button');
        r.ok(back.inside, 'the back button is fully on screen');
        r.ok(!back.overlapsCorner, 'the back button is clear of the top-right menu badge corner');
        r.ok(!back.overlapsClock, 'the back button is clear of the clock');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.eprow');
    }

    r.ok(page.errors.length === 0, 'no page errors ' + page.errors.join('|'));
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
