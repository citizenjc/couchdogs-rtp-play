// The fake main process: URL in, saved fixture text out.
'use strict';

const { fixture } = require('./lib.js');

const FIXED = {
    'https://www.rtp.pt/play/direto': 'direto.html',
    'https://www.rtp.pt/play/direto/rtp1': 'channel-rtp1.html',
    'https://www.rtp.pt/play/direto/rtpmemoria': 'channel-rtpmemoria.html',
    'https://www.rtp.pt/play/programas': 'listing-recent.html',
    'https://www.rtp.pt/play/p16194/e970893/jornal-2': 'episode-clear.html',
    'https://www.rtp.pt/play/p16194/e970760/jornal-2': 'episode-drm.html',
    'https://www.rtp.pt/play/p16194/e970480/jornal-2': 'episode-drm-inline.html',
    'https://www.rtp.pt/play/p16194/e970219/jornal-2': 'episode-audio.html'
};

// The recent listing stretched to a real catalogue's length: more categories
// than the rail has room for and more cards than the grid shows at once.
function longListing() {
    let html = fixture('listing-recent.html');
    const cats = html.match(/<a\b[^>]*href="\/play\/programas\/[a-z0-9-]+\/canal"[^>]*>[\s\S]*?<\/a>/g) || [];
    let extraCats = '';
    for (let i = 0; i < 12; i++) {
        extraCats += cats[1 + (i % (cats.length - 1))].replace(/programas\/([a-z0-9-]+)\/canal/, 'programas/$1-x' + i + '/canal')
            .replace(/<h4>([^<]*)<\/h4>/, '<h4>$1 ' + (i + 2) + '</h4>');
    }
    html = html.replace(/(<a\b[^>]*href="\/play\/programas\/[a-z0-9-]+\/canal"[^>]*>[\s\S]*?<\/a>)(?![\s\S]*<a\b[^>]*href="\/play\/programas\/[a-z0-9-]+\/canal")/, '$1' + extraCats);
    const cards = html.match(/<article\b[^>]*episode-article[\s\S]*?<\/article>/g) || [];
    let extraCards = '';
    for (let i = 0; i < 36; i++) {
        extraCards += cards[i % cards.length].replace(/\/play\/p(\d+)\/e(\d+)\/([a-z0-9_-]+)/g, '/play/p9$1$2/e9$2' + i + '/$3-' + i);
    }
    return html.replace(cards[cards.length - 1], cards[cards.length - 1] + extraCards);
}

// extra: { url: text | (url) => text } checked first.
function make(extra) {
    return function route(url) {
        if (extra && extra[url] != null) {
            return typeof extra[url] === 'function' ? extra[url](url) : extra[url];
        }
        if (url.indexOf('streaming-live.rtp.pt') >= 0) return '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nchunklist.m3u8\n';
        if (FIXED[url]) return fixture(FIXED[url]);
        if (/^https:\/\/www\.rtp\.pt\/play\/programas\/[a-z0-9-]+\/canal$/.test(url)) return fixture('listing-recent.html');
        if (/^https:\/\/www\.rtp\.pt\/play\/p\d+\/[a-z0-9-]+\/?$/.test(url)) return fixture('programme.html');
        if (url.indexOf('/EPG/json/') >= 0) {
            const id = Number((/\/tv\/(\d+)\//.exec(url) || [])[1]);
            if (id === 1) return fixture(url.indexOf('/29-11-2026/') >= 0 ? 'epg-rtp1-late.json' : 'epg-rtp1.json');
            if (id === 3 || id === 9) return fixture('epg-rtpacores.json');
        }
        return undefined;
    };
}

module.exports = { make, longListing };
