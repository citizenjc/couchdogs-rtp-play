'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const rtpFetch = require('../../electron/rtp-fetch.js');

function reply(status, headers, body) {
    return {
        status,
        ok: status >= 200 && status < 300,
        headers: new Map(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v])),
        text: async () => body || ''
    };
}

// A fake net.fetch: each URL maps to a response, and every request is kept.
function fakeFetch(routes) {
    const calls = [];
    const impl = async (url, init) => {
        calls.push({ url, init });
        const response = routes[url];
        if (!response) throw new Error('no route ' + url);
        return response;
    };
    impl.calls = calls;
    return impl;
}

test('a redirect inside https rtp.pt is followed, with every hop asked for manually', async () => {
    const fetchImpl = fakeFetch({
        'https://www.rtp.pt/play/p12588/dinoster': reply(301, { location: '/play/zigzag/p12588/dinoster' }),
        'https://www.rtp.pt/play/zigzag/p12588/dinoster': reply(200, {}, '<h1>Dinoster</h1>')
    });
    const text = await rtpFetch.fetchText(fetchImpl, 'https://www.rtp.pt/play/p12588/dinoster');
    assert.equal(text, '<h1>Dinoster</h1>');
    assert.equal(fetchImpl.calls.length, 2);
    assert.ok(fetchImpl.calls.every((call) => call.init.redirect === 'manual'));
});

test('a redirect to http, to another host or to another scheme is refused', async () => {
    for (const location of [
        'http://www.rtp.pt/play/palco/',
        'https://example.com/play/palco/',
        'https://rtp.pt.evil.example/x',
        'file:///etc/passwd'
    ]) {
        const fetchImpl = fakeFetch({
            'https://www.rtp.pt/play/palco': reply(301, { location })
        });
        await assert.rejects(
            rtpFetch.fetchText(fetchImpl, 'https://www.rtp.pt/play/palco'),
            /outside https:\/\/rtp\.pt/,
            location
        );
        assert.equal(fetchImpl.calls.length, 1, 'the refused hop is never requested: ' + location);
    }
});

test('at most three redirects are followed', async () => {
    const hop = (n) => 'https://www.rtp.pt/h' + n;
    const routes = {};
    for (let n = 0; n < 6; n++) routes[hop(n)] = reply(302, { location: hop(n + 1) });
    routes[hop(6)] = reply(200, {}, 'end');
    const fetchImpl = fakeFetch(routes);
    await assert.rejects(rtpFetch.fetchText(fetchImpl, hop(0)), /too many redirects/);
    assert.equal(fetchImpl.calls.length, rtpFetch.MAX_REDIRECTS + 1);

    const three = fakeFetch({
        [hop(0)]: reply(302, { location: hop(1) }),
        [hop(1)]: reply(302, { location: hop(2) }),
        [hop(2)]: reply(307, { location: hop(3) }),
        [hop(3)]: reply(200, {}, 'ok')
    });
    assert.equal(await rtpFetch.fetchText(three, hop(0)), 'ok');
});

test('a redirect without a Location, and an HTTP error, are errors', async () => {
    await assert.rejects(
        rtpFetch.fetchText(fakeFetch({ 'https://www.rtp.pt/a': reply(302, {}) }), 'https://www.rtp.pt/a'),
        /without a Location/);
    await assert.rejects(
        rtpFetch.fetchText(fakeFetch({ 'https://www.rtp.pt/a': reply(404) }), 'https://www.rtp.pt/a'),
        /HTTP 404/);
});

test('the first URL is vetted too', async () => {
    const fetchImpl = fakeFetch({});
    await assert.rejects(rtpFetch.fetchText(fetchImpl, 'http://www.rtp.pt/play'), /outside/);
    await assert.rejects(rtpFetch.fetchText(fetchImpl, 'https://example.com/'), /outside/);
    assert.equal(fetchImpl.calls.length, 0);
});

test('the listing XHR endpoints are asked for the way the site does it', () => {
    const base = { 'User-Agent': 'x', 'Referer': 'https://www.rtp.pt/' };
    const list = rtpFetch.headersFor('https://www.rtp.pt/play/bg_l_pg/?page=2', base);
    assert.equal(list['X-Requested-With'], 'XMLHttpRequest');
    assert.equal(list.Referer, 'https://www.rtp.pt/play/programas');
    assert.deepEqual(rtpFetch.headersFor('https://www.rtp.pt/play/direto', base), base);
});
