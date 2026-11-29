// The fake main process: URL in, saved fixture text out.
'use strict';

const { fixture } = require('./lib.js');

const FIXED = {
    'https://www.rtp.pt/play/direto': 'direto.html',
    'https://www.rtp.pt/play/direto/rtp1': 'channel-rtp1.html',
    'https://www.rtp.pt/play/direto/rtpmemoria': 'channel-rtpmemoria.html',
    'https://www.rtp.pt/play/programas': 'programas.html',
    'https://www.rtp.pt/play/p16194/e970893/jornal-2': 'episode-clear.html',
    'https://www.rtp.pt/play/p16194/e970760/jornal-2': 'episode-drm.html',
    'https://www.rtp.pt/play/p16194/e970480/jornal-2': 'episode-drm-inline.html',
    'https://www.rtp.pt/play/p16194/e970219/jornal-2': 'episode-audio.html'
};

// extra: { url: text | (url) => text } checked first.
function make(extra) {
    return function route(url) {
        if (extra && extra[url] != null) {
            return typeof extra[url] === 'function' ? extra[url](url) : extra[url];
        }
        if (url.indexOf('streaming-live.rtp.pt') >= 0) return '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nchunklist.m3u8\n';
        if (FIXED[url]) return fixture(FIXED[url]);
        if (/^https:\/\/www\.rtp\.pt\/play\/programas\/[a-z0-9-]+\/canal$/.test(url)) return fixture('programas.html');
        if (/^https:\/\/www\.rtp\.pt\/play\/p\d+\/[a-z0-9-]+\/?$/.test(url)) return fixture('programme.html');
        if (url.indexOf('/EPG/json/') >= 0) {
            const id = Number((/\/tv\/(\d+)\//.exec(url) || [])[1]);
            if (id === 1) return fixture(url.indexOf('/29-11-2026/') >= 0 ? 'epg-rtp1-late.json' : 'epg-rtp1.json');
            if (id === 3) return fixture('epg-rtpacores.json');
        }
        return undefined;
    };
}

module.exports = { make };
