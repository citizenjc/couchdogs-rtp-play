'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RTP = require('../rtp.js');

function fixture(name) {
    return fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
}

test('the live page gives TV and radio channels with names, logos and keys', () => {
    const channels = RTP.parseChannels(fixture('direto.html'));

    assert.equal(channels.length, 4);
    assert.deepEqual(channels.map((c) => c.key), ['rtp1', 'rtp2', 'rtpmemoria', 'antena1']);
    assert.deepEqual(channels.map((c) => c.kind), ['tv', 'tv', 'tv', 'radio']);
    assert.deepEqual(channels.map((c) => c.name), ['RTP1', 'RTP2', 'RTP Memória', 'RTP Antena 1']);
    assert.deepEqual(channels.map((c) => c.number), [1, 2, 3, 101]);
    assert.deepEqual(channels.map((c) => c.path), [
        '/play/direto/rtp1', '/play/direto/rtp2', '/play/direto/rtpmemoria', '/play/direto/antena1'
    ]);
    assert.ok(channels.every((c) => c.logo.startsWith('https://')));
    assert.ok(channels.every((c) => c.current.length > 0));
});

test('a channel with no ev-logo takes its name from the image alt', () => {
    const html = `<span id="tv-1073" class="channel-on-air">
        <a title="Emiss&atilde;o em direto RTP Desporto 1 - A game" href="/play/direto/rtpdesporto1">
          <img alt="Imagem de RTP Desporto 1" src="//cdn-images.rtp.pt/one.png">
          <h4 class="ev-title-epg">A game</h4>
        </a></span>`;
    const [channel] = RTP.parseChannels(html);
    assert.equal(channel.name, 'RTP Desporto 1');
    assert.equal(channel.logo, 'https://cdn-images.rtp.pt/one.png');
    assert.equal(channel.current, 'A game');
});

test('an image outside https rtp.pt is dropped, not painted', () => {
    const html = `<span id="tv-1073" class="channel-on-air">
        <a title="Emiss&atilde;o em direto RTP Desporto 1 - A game" href="/play/direto/rtpdesporto1">
          <img alt="Imagem de RTP Desporto 1" src="http://cdn.example/one.png">
        </a></span>`;
    assert.equal(RTP.parseChannels(html)[0].logo, '');
});

test('the channel list ignores a block without a play link', () => {
    const html = `<span id="tv-1" class="channel-on-air"><h4 class="ev-title-epg">No link</h4></span>`;
    assert.deepEqual(RTP.parseChannels(html), []);
});

test('a changed live page parses to no channels instead of throwing', () => {
    // boot() reads zero channels as "RTP changed the page", not as a network
    // failure; the parser must keep that signal distinct.
    assert.deepEqual(RTP.parseChannels('<main><h1>RTP Play</h1><p>A new layout</p></main>'), []);
});

test('HTML escaping covers text and attribute delimiters', () => {
    assert.equal(RTP.escapeHtml('a"b\'c<d>&'), 'a&quot;b&#39;c&lt;d&gt;&amp;');
    assert.equal(RTP.escapeHtml(null), '');
});

test('an entity-encoded href can put a quote in a key, so keys are escaped', () => {
    const html = `<span id="tv-1" class="channel-on-air">
        <a title="Show" href="/play/direto/rtp1&quot; onmouseover=&quot;x">
          <img class="ev-logo" alt="Logo RTP1" src="//cdn.example/one.png">
          <h4 class="ev-title-epg">Show</h4>
        </a></span>`;
    const [channel] = RTP.parseChannels(html);
    assert.equal(channel.key, 'rtp1" onmouseover="x');
    assert.equal(RTP.escapeHtml(channel.key), 'rtp1&quot; onmouseover=&quot;x');
});

test('Zig Zag paths become stable keys', () => {
    assert.equal(RTP.keyForPath('/play/zigzag/direto/tv'), 'zigzag-tv');
    assert.equal(RTP.keyForPath('/play/zigzag/direto/radio'), 'zigzag-radio');
    assert.equal(RTP.keyForPath('/play/direto/antena1fado'), 'antena1fado');
});

test('RTP1 is marked DRM and keeps both the site HLS and DASH URLs', () => {
    const stream = RTP.parseStream(fixture('channel-rtp1.html'));
    assert.equal(stream.drm, true);
    assert.match(stream.hls, /^https:\/\/streaming-live\.rtp\.pt\/liverepeater\/smil:rtpClean1HD\.smil/);
    assert.match(stream.dash, /^https:\/\/streaming-live\.rtp\.pt\/liverepeater\/rtpClean1HD\.smil\/manifest\.mpd/);
});

test('the last dash field wins when a channel page has decoys', () => {
    const stream = RTP.parseStream(`
        var p = { file: { dash: "https://example.invalid/decoy.mpd" } };
        var q = { file: { dash: "https://streaming-live.rtp.pt/liverepeater/rtp1.smil/manifest.mpd?tk=1" } };`);
    assert.equal(stream.dash, 'https://streaming-live.rtp.pt/liverepeater/rtp1.smil/manifest.mpd?tk=1');
});

test('RTP Memoria is clear', () => {
    const stream = RTP.parseStream(fixture('channel-rtpmemoria.html'));
    assert.equal(stream.drm, false);
    assert.match(stream.hls, /smil:rtpmem\.smil/);
});

test('the last hls_url wins when a page has decoys', () => {
    const stream = RTP.parseStream(`
        let hls_url = "https://example.invalid/decoy.m3u8";
        let hls_url = "https://streaming-live.rtp.pt/livetvhlsDVR/rtpnHDdvr.smil/playlist.m3u8?DVR";
        var p = { file: { hls: hls_url, dash: "" } };`);
    assert.equal(stream.hls, 'https://streaming-live.rtp.pt/livetvhlsDVR/rtpnHDdvr.smil/playlist.m3u8?DVR');
    assert.equal(stream.drm, false);
});

test('stream URLs must be https on rtp.pt', () => {
    assert.equal(RTP.isStreamUrl('https://streaming-live.rtp.pt/x.m3u8'), true);
    assert.equal(RTP.isStreamUrl('https://www.rtp.pt/x'), true);
    assert.equal(RTP.isStreamUrl('https://rtp.pt/x'), true);
    assert.equal(RTP.isStreamUrl('http://streaming-live.rtp.pt/x.m3u8'), false);
    assert.equal(RTP.isStreamUrl('https://evil.example/x.m3u8'), false);
    assert.equal(RTP.isStreamUrl('https://rtp.pt.evil.example/x'), false);
    assert.equal(RTP.isStreamUrl('not a url'), false);
});

test('parseStream drops an hls URL that is not https rtp.pt', () => {
    for (const url of ['https://evil.example/x.m3u8', 'http://streaming-live.rtp.pt/x.m3u8']) {
        assert.equal(RTP.parseStream(`let hls_url = "${url}";`).hls, '');
    }
});

test('the guide JSON sorts its day parts and links each end to the next start', () => {
    const guide = RTP.parseEpg(fixture('epg-rtp1.json'));
    assert.equal(guide.name, 'RTP1');
    assert.equal(guide.programmes.length, 6);
    const starts = guide.programmes.map((p) => p.start.getTime());
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
    for (let i = 0; i < guide.programmes.length - 1; i++) {
        assert.equal(guide.programmes[i].end.getTime(), guide.programmes[i + 1].start.getTime());
    }
    assert.equal(guide.programmes[guide.programmes.length - 1].end, null);
    assert.ok(guide.programmes.some((p) => p.current));
});

test('the broadcast day is yesterday before 06:00 Lisbon', () => {
    const late = new Date('2026-11-29T01:42:00Z');
    const morning = new Date('2026-11-29T06:00:00Z');

    assert.equal(RTP.datePath(RTP.broadcastDate(late)), '28-11-2026');
    assert.equal(RTP.datePath(RTP.broadcastDate(morning)), '29-11-2026');
});

test('a late-night guide finds the programme across midnight', () => {
    const guide = RTP.parseEpg(fixture('epg-rtp1-late.json'));
    const at = new Date('2026-11-30T01:42:00Z');
    const now = RTP.nowNext(guide.programmes, at);

    assert.ok(guide.programmes.some((p) => p.current && p.name === '24 Horas'));
    assert.equal(now.now.name, 'Silêncio');
    assert.equal(now.next.name, 'Terra Europa');
});

test('the guide decodes HTML entities in names', () => {
    const guide = RTP.parseEpg(fixture('epg-rtpacores.json'));
    assert.equal(guide.name, 'RTP Açores');
    assert.ok(guide.programmes.every((p) => !p.name.includes('&')));
});

test('now and next follow the programme boundaries', () => {
    const guide = RTP.parseEpg(fixture('epg-rtp1.json'));
    const current = guide.programmes.find((p) => p.current);
    const next = RTP.nowNext(guide.programmes, new Date(current.start.getTime() + 60000));
    assert.equal(next.now.name, current.name);
    assert.equal(next.next.start.getTime(), current.end.getTime());
});

test('nowNext outside the guide returns the next programme, or nothing', () => {
    const guide = RTP.parseEpg(fixture('epg-rtp1.json'));
    const before = new Date(guide.programmes[0].start.getTime() - 3600000);
    assert.equal(RTP.nowNext(guide.programmes, before).now, null);
    assert.equal(RTP.nowNext(guide.programmes, before).next.name, guide.programmes[0].name);

    const after = new Date(guide.programmes[guide.programmes.length - 1].start.getTime() + 86400000);
    assert.deepEqual(RTP.nowNext(guide.programmes, after), { now: null, next: null });
});

test('the guide URL uses the EPG id and Lisbon date, and only for guide channels', () => {
    const day = new Date('2026-11-28T12:00:00Z');
    assert.equal(RTP.datePath(day), '28-11-2026');
    assert.equal(
        RTP.epgUrl('rtp1', day),
        'https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/1/28-11-2026/lis'
    );
    assert.equal(
        RTP.epgUrl('rtpmadeira', day),
        'https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/4/28-11-2026/lis'
    );
    assert.equal(RTP.epgUrl('antena1', day), null);
    assert.equal(RTP.epgUrl('rtpdesporto1', day), null);
});

test('Lisbon wall time in November is UTC', () => {
    assert.equal(RTP.lisbonToDate('2026-11-28 21:16:00').toISOString(), '2026-11-28T21:16:00.000Z');
});

test('the legacy clear feeds are behind one function', () => {
    assert.match(RTP.legacyUrl('rtp1'), /smil:rtp1HD\.smil\/playlist\.m3u8$/);
    assert.match(RTP.legacyUrl('rtp2'), /smil:rtp2\.smil\/playlist\.m3u8$/);
    assert.equal(RTP.legacyUrl('rtpmemoria'), null);
    assert.equal(RTP.legacyUrl('rtpnoticias'), null);
});

test('only the DVR live path counts as seekable', () => {
    assert.equal(RTP.hasDvr('https://streaming-live.rtp.pt/livetvhlsDVR/rtpnHDdvr.smil/playlist.m3u8?DVR'), true);
    assert.equal(RTP.hasDvr('https://streaming-live.rtp.pt/livetvhlsDVR/rtpnHDdvr.smil/chunklist_b640000_DVR_slpor.m3u8'), true);
    assert.equal(RTP.hasDvr('https://streaming-live.rtp.pt/liverepeater/smil:rtpmem.smil/playlist.m3u8'), false);
    assert.equal(RTP.hasDvr('https://streaming-live.rtp.pt/liverepeater/smil:rtp1HD.smil/playlist.m3u8'), false);
    assert.equal(RTP.hasDvr(''), false);
    // The live page's parser still gives the DVR URL unchanged.
    assert.match(RTP.parseStream(fixture('channel-rtpnoticias.html')).hls, /livetvhlsDVR\/rtpnHDdvr\.smil\/playlist\.m3u8\?DVR$/);
});

test('a channel number finds its printed number, not its array position', () => {
    const channels = [
        { key: 'rtp1', number: 1 },
        { key: 'rtp2', number: 2 },
        { key: 'antena1', number: 101 }
    ];
    assert.equal(RTP.channelIndexByNumber(channels, 2), 1);
    assert.equal(RTP.channelIndexByNumber(channels, 101), 2);
    assert.equal(RTP.channelIndexByNumber(channels, 9), -1);
});

test('channelUrl keeps the path the page advertised', () => {
    assert.equal(
        RTP.channelUrl({ key: 'zigzag-tv', path: '/play/zigzag/direto/tv' }),
        'https://www.rtp.pt/play/zigzag/direto/tv'
    );
    assert.equal(RTP.channelUrl({ key: 'rtp1' }), 'https://www.rtp.pt/play/direto/rtp1');
});
