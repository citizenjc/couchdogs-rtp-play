// Item 3: no focus ring is ever cropped. Focus every focusable on every screen
// in turn (through the app's own focus and scroll code) and require its outline
// box, the rect inflated by outline width + offset, to lie fully inside the
// visible rect of every scrolling ancestor and of the viewport.
'use strict';

const lib = require('./lib.js');
const routes = require('./routes.js');

const MEASURE = () => {
    const node = document.querySelector('.focus');
    if (!node) return { error: 'nothing focused' };
    const cs = getComputedStyle(node);
    const width = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) || 0;
    const offset = parseFloat(cs.outlineOffset) || 0;
    const grow = Math.max(0, width + offset);
    const rect = node.getBoundingClientRect();
    const box = { left: rect.left - grow, top: rect.top - grow, right: rect.right + grow, bottom: rect.bottom + grow };
    const problems = [];
    const visibleOf = (el) => {
        if (el === document.documentElement) return { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
        const r = el.getBoundingClientRect();
        return { left: r.left + el.clientLeft, top: r.top + el.clientTop,
            right: r.left + el.clientLeft + el.clientWidth, bottom: r.top + el.clientTop + el.clientHeight };
    };
    const check = (name, v) => {
        const d = { left: v.left - box.left, top: v.top - box.top, right: box.right - v.right, bottom: box.bottom - v.bottom };
        const bad = Object.keys(d).filter((k) => d[k] > 0.5).map((k) => k + ' by ' + d[k].toFixed(1) + 'px');
        if (bad.length) problems.push(name + ': ' + bad.join(', '));
    };
    check('viewport', visibleOf(document.documentElement));
    for (let el = node.parentElement; el && el !== document.body; el = el.parentElement) {
        const o = getComputedStyle(el);
        if (o.overflowX !== 'visible' || o.overflowY !== 'visible') {
            check(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + String(el.className).split(' ')[0], visibleOf(el));
        }
    }
    return { text: node.textContent.trim().slice(0, 30), problems };
};

// Focusing a Guide channel loads that channel's programmes and repaints the
// list, so the walk addresses each item by region and position, and looks the
// element up again after a short wait.
async function walk(page, r, tag, label) {
    const targets = await page.evaluate(() => {
        const seen = {};
        return window.__rtpApp.focusables().map((n) => {
            const region = n.dataset.region || 'main';
            seen[region] = (seen[region] || 0);
            return { region, index: seen[region]++ };
        });
    });
    let bad = 0;
    for (let i = 0; i < targets.length; i++) {
        await page.evaluate((t) => {
            const peers = window.__rtpApp.focusables().filter((n) => (n.dataset.region || 'main') === t.region);
            window.__rtpApp.state.holdTabs = false;
            if (peers[t.index]) window.__rtpApp.setFocus(peers[t.index]);
        }, targets[i]);
        await page.waitForTimeout(process.env.SMOOTH ? 500 : 40);
        const m = await page.evaluate(MEASURE);
        const size = await page.evaluate(() => {
            const n = document.querySelector('.focus');
            if (!n) return null;
            const cs = getComputedStyle(n);
            const h = n.getBoundingClientRect().height;
            const font = parseFloat(cs.fontSize);
            // Squashed (flex-shrink on an overflowing list) or text cut off vertically.
            if (h < 1.5 * font) return 'height ' + h.toFixed(1) + 'px < 1.5 x font ' + font + 'px';
            if (n.scrollHeight > n.clientHeight + 2 && cs.overflowY !== 'visible') return 'text clipped: ' + n.scrollHeight + ' > ' + n.clientHeight;
            return null;
        });
        if (size) m.problems = (m.problems || []).concat(['size: ' + size]);
        if (m.error || m.problems.length) {
            bad++;
            if (bad <= 4) console.log('   ' + tag + label + ' ' + targets[i].region + '#' + targets[i].index + ' "' + m.text + '": ' + (m.error || m.problems.join('; ')));
        }
    }
    r.ok(bad === 0, tag + label + ': ' + targets.length + ' focusables, ' + bad + ' with a cropped ring');
}

(async () => {
    const r = lib.reporter('focus-clip');
    const server = await lib.serve();
    const browser = await lib.launch();
    for (const size of [[1920, 1080], [3840, 2160]]) {
        const tag = size[0] + 'x' + size[1] + ' ';
        const page = await lib.open(browser, server, {
            smooth: !!process.env.SMOOTH, width: size[0], height: size[1], routes: routes.make({ 'https://www.rtp.pt/play/programas': routes.longListing }), now: '2026-11-28T20:00:00Z'
        });
        await page.waitForSelector('.tile[data-key]');
        await page.waitForTimeout(300);
        await walk(page, r, tag, 'Direto');

        await page.evaluate(() => window.__rtpApp.showScreen('guide'));
        await page.waitForSelector('.prow');
        await walk(page, r, tag, 'Guia');
        await page.evaluate(() => { const rows = document.querySelectorAll('.prow:not(.current)'); window.__rtpApp.setFocus(rows[rows.length - 1]); });
        await page.waitForTimeout(60);
        await page.keyboard.press('Enter');
        await page.waitForSelector('.gdetail');
        await walk(page, r, tag, 'Guia, detalhes');

        await page.evaluate(() => window.__rtpApp.showScreen('ondemand'));
        await page.waitForSelector('.ptile');
        await walk(page, r, tag, 'Programas');

        await page.evaluate(() => { window.__rtpApp.setFocus(document.querySelector('.ptile')); });
        await page.keyboard.press('Enter');
        await page.waitForSelector('.eprow');
        await walk(page, r, tag, 'Programa');
        r.ok(page.errors.length === 0, tag + 'no page errors ' + page.errors.join('|'));
        await page.context().close();
    }
    await browser.close();
    server.close();
    r.done();
})().catch((e) => { console.error(e); process.exit(1); });
