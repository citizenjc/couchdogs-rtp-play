// The fake main process: URL in, saved fixture text out.
'use strict';

const { fixture } = require('./lib.js');

const FIXED = {
    'https://www.rtp.pt/play/direto': 'direto.html',
    'https://www.rtp.pt/play/direto/rtp1': 'channel-rtp1.html',
    'https://www.rtp.pt/play/direto/rtpmemoria': 'channel-rtpmemoria.html',
    'https://www.rtp.pt/play/direto/rtpnoticias': 'channel-rtpnoticias.html',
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

// A synthetic A-Z index of 60 pages of 12 programmes, sorted by title the way
// RTP's is: the first 24 start with a symbol, then 27 for each letter.
function azPage(n) {
    if (n > 60) return '';
    let html = '';
    for (let i = 0; i < 12; i++) {
        const g = (n - 1) * 12 + i;
        const letter = g < 24 ? '#' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.min(25, Math.floor((g - 24) / 27))];
        const title = letter + ' Prog ' + g;
        const slug = letter.replace('#', 'x').toLowerCase() + '-prog-' + g;
        html += '<article class="col-xs-6 episode-article"><a href="/play/p' + (9000 + g) + '/e' + (5000 + g) + '/' + slug +
            '" title="Aceder a ' + title + '" class="episode-item"><p class="episode-title"> ' + title +
            '</p><div class="episode-date"></div></a></article>';
    }
    const script = n === 1 ? "<script>RTPPLAY.currentHPListCategory = ''; RTPPLAY.currentHPList = 'az'; RTPPLAY.startPage.programsPage();</script>" : '';
    return '<main id="main"><div id="listProgramsContent">' + html + "<div class='last_id sr-only'>" + (700000 - n) + '</div></div></main>' + script;
}

// A synthetic category of 26 pages of 12 programmes, one letter per page, so
// the first screen cannot hold them all: every letter past A is on a page the
// viewer has not scrolled to.
function categoryPage(n, opts) {
    const pages = (opts && opts.pages) || 26;
    if (n < 1 || n > pages) return '';
    const letter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[(n - 1) % 26];
    let html = '';
    for (let i = 0; i < 12; i++) {
        const slug = letter.toLowerCase() + '-prog-' + n + '-' + i;
        const title = letter + ' Programa ' + n + ' ' + i;
        html += '<article class="col-xs-6 episode-article"><a href="/play/p' + (9100 + n) + '/e' +
            (6000 + n * 100 + i) + '/' + slug + '" title="Aceder a ' + title +
            '" class="episode-item"><p class="episode-title">' + title +
            '</p><div class="episode-date"></div></a></article>';
    }
    const cat = String((opts && opts.category) || 77);
    const script = n === 1 ? "<script>RTPPLAY.currentHPListCategory = '" + cat +
        "'; RTPPLAY.currentHPList = 'recent'; RTPPLAY.startPage.programsPage();</script>" : '';
    return '<main id="main"><div id="listProgramsContent">' + html +
        "<div class='last_id sr-only'>" + (800000 - n) + '</div></div></main>' + script;
}

// extra: { url: text | (url) => text } checked first.
function make(extra) {
    return function route(url) {
        if (extra && typeof extra[url] !== 'boolean' && extra[url] != null) {
            return typeof extra[url] === 'function' ? extra[url](url) : extra[url];
        }
        const paged = /^https:\/\/www\.rtp\.pt\/play\/(bg_l_pg|bg_l_pd)\/\?(.*)$/.exec(url);
        if (paged) {
            const q = new URLSearchParams(paged[2]);
            const page = Number(q.get('page'));
            if (extra && extra.azSynthetic && q.get('listtype') === 'az' && paged[1] === 'bg_l_pg') return azPage(page);
            if (extra && extra.categorySynthetic && paged[1] === 'bg_l_pg' &&
                    q.get('listcategory') === String(extra.categorySynthetic.category)) {
                const text = categoryPage(page, extra.categorySynthetic);
                const delay = extra.categorySynthetic.delay || 0;
                return delay ? new Promise((resolve) => setTimeout(() => resolve(text), delay)) : text;
            }
            if (page > 2) return '';
            if (paged[1] === 'bg_l_pd') return fixture('listing-podcasts-2.html');
            return fixture(q.get('listtype') === 'az' ? 'listing-az-2.html' : 'listing-recent-2.html');
        }
        const search = /^https:\/\/www\.rtp\.pt\/play\/(pesquisa\?q=jornal|bg_l_s\/\?.*)$/.exec(url);
        if (search) {
            if (search[1].indexOf('pesquisa') === 0) return fixture('search-jornal.html');
            const page = Number(new URLSearchParams(search[1].split('?')[1]).get('page'));
            return page > 2 ? '' : fixture('search-jornal-2.html');
        }
        const episodes = /^https:\/\/www\.rtp\.pt\/play\/bg_l_ep\/\?(.*)$/.exec(url);
        if (episodes) {
            const page = Number(new URLSearchParams(episodes[1]).get('page'));
            if (page > 5) return '';
            const base = fixture('programme-seasons.html').split('<div id="listProgramsContent">')[1] || '';
            return base.replace(/e970893/g, 'e9' + page + '0001').replace(/e970760/g, 'e9' + page + '0002')
                .replace(/968392/, String(960000 - page));
        }
        if (url === 'https://www.rtp.pt/play/hub/series' || url === 'https://www.rtp.pt/play/zigzag/' ||
                url === 'https://www.rtp.pt/play/hub/rtpdesporto' || url === 'https://www.rtp.pt/play/hub/documentarios' ||
                url === 'https://www.rtp.pt/play/palco/') return fixture('hub-series.html');
        if (url.indexOf('https://www.rtp.pt/play/podcasts') === 0) return fixture('listing-podcasts.html');
        if (url === 'https://www.rtp.pt/play/programas/tema/canal/a-z') return fixture('listing-az.html');
        if (url === 'https://www.rtp.pt/play/programas/desporto/canal') return fixture('listing-desporto.html');
        const shelf = /^https:\/\/www\.rtp\.pt\/play\/shelf\/([a-z-]+)\?.*key=([0-9a-f]+)/.exec(url);
        if (shelf) {
            // Every shelf answers with the same row; make its programmes its own.
            const k = parseInt(shelf[2].slice(0, 5), 16) % 9000 + 1000;
            return fixture(shelf[1] === 'most-popular' ? 'shelf-most-popular.html' : 'shelf-highlights.html')
                .replace(/\/play\/p(\d+)\/([a-z0-9-]+)/g, '/play/p$1' + k + '/$2-' + k);
        }
        if (url === 'https://www.rtp.pt/play/p16046/e970013/bom-dia-portugal') return fixture('episode-clear.html');
        if (url === 'https://www.rtp.pt/play/p16884/e969946/a-escrava-isaura') return fixture('episode-drm.html');
        if (url.indexOf('streaming-live.rtp.pt') >= 0) return '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nchunklist.m3u8\n';
        if (FIXED[url]) return fixture(FIXED[url]);
        if (/^https:\/\/www\.rtp\.pt\/play\/programas\/[a-z0-9-]+\/canal$/.test(url)) return fixture('listing-recent.html');
        if (url === 'https://www.rtp.pt/play/p16194/jornal-2') return fixture('programme-seasons.html');
        if (/^https:\/\/www\.rtp\.pt\/play\/(?:zigzag\/)?p\d+\/[a-z0-9-]+\/?$/.test(url)) return fixture('programme.html');
        if (url.indexOf('/EPG/json/') >= 0) {
            const id = Number((/\/tv\/(\d+)\//.exec(url) || [])[1]);
            const day = (/\/(\d+)-(\d+)-(\d+)\/lis/.exec(url) || []).slice(1).map(Number);
            // Days before the 28th are past days: RTP's guide lists what can be watched again.
            if (id === 1 && day[2] === 2026 && day[1] === 11 && day[0] < 28) return fixture('epg-rtp1-past.json');
            if (id === 1 && day[2] === 2026 && day[1] === 11 && day[0] > 29) return fixture('epg-rtp1.json');
            if (id === 1) return fixture(url.indexOf('/29-11-2026/') >= 0 ? 'epg-rtp1-late.json' : 'epg-rtp1.json');
            if (id === 3 || id === 9) return fixture('epg-rtpacores.json');
        }
        return undefined;
    };
}

module.exports = { make, longListing, azPage, categoryPage };
