// RTP Play's public pages and JSON, the parts this app reads.
//
// Everything that knows the shape of RTP's HTML or JSON lives here. The rest
// of the app only calls these functions, so when the site changes this is the
// one file to fix, and node --test app/test covers it with saved fixtures.
//
// No dependency on Electron or the DOM: the same module runs in the renderer
// and under node --test. The app fetches through the Electron main process
// (the pages have no CORS headers); this module only parses.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.RTP = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var ORIGIN = 'https://www.rtp.pt';

    // Blocks on /play/direto that carry the live list are plain HTML spans.
    // RTP's EPG JSON uses its own channel ids, which are not the ids in the
    // page's HTML (tv-5 is RTP1 but its guide is id 1). Only these eight
    // channels have a guide; the event channels and radio do not.
    var EPG_IDS = {
        rtp1: 1,
        rtp2: 8,
        rtpmemoria: 9,
        rtpnoticias: 7,
        rtpacores: 3,
        rtpafrica: 6,
        rtpmadeira: 4,
        rtpmundo: 5
    };

    // RTP1 and RTP2 on the site are FairPlay HLS / Widevine DASH. These older
    // clear renditions still answer today, without a key. They are
    // undocumented and best effort, so the player health-checks one before
    // using it and says so plainly when it fails.
    var LEGACY = {
        rtp1: 'https://streaming-live.rtp.pt/liverepeater/smil:rtp1HD.smil/playlist.m3u8',
        rtp2: 'https://streaming-live.rtp.pt/liverepeater/smil:rtp2.smil/playlist.m3u8'
    };

    var ENTITIES = {
        amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
        atilde: 'ã', Atilde: 'Ã', ccedil: 'ç', Ccedil: 'Ç',
        aacute: 'á', Aacute: 'Á', eacute: 'é', Eacute: 'É',
        iacute: 'í', Iacute: 'Í', oacute: 'ó', Oacute: 'Ó',
        uacute: 'ú', Uacute: 'Ú', acirc: 'â', Acirc: 'Â',
        ecirc: 'ê', Ecirc: 'Ê', ocirc: 'ô', Ocirc: 'Ô',
        agrave: 'à', Agrave: 'À', otilde: 'õ', Otilde: 'Õ',
        udiaeresis: 'ü', Udiaeresis: 'Ü'
    };

    function decodeEntities(value) {
        if (!value) return '';
        return String(value)
            .replace(/&#x([0-9a-f]+);/gi, function (_, hex) {
                return String.fromCodePoint(parseInt(hex, 16));
            })
            .replace(/&#(\d+);/g, function (_, dec) {
                return String.fromCodePoint(parseInt(dec, 10));
            })
            .replace(/&([a-z][a-z0-9]+);/gi, function (whole, name) {
                return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : whole;
            });
    }

    function stripTags(value) {
        return decodeEntities(String(value || '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
    }

    // For both text and attribute values: the channel keys come from an
    // entity-decoded href, so a quote in one must never close an attribute.
    function escapeHtml(value) {
        return String(value == null ? '' : value)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function absoluteUrl(src) {
        if (!src) return '';
        if (src.indexOf('//') === 0) return 'https:' + src;
        if (src.charAt(0) === '/') return ORIGIN + src;
        return src;
    }

    // A stream the app will hand to the player: https and RTP's own hosts,
    // because the parser reads a page that could one day point elsewhere.
    function isStreamUrl(url) {
        var parsed;
        try {
            parsed = new URL(url);
        } catch (error) {
            return false;
        }
        if (parsed.protocol !== 'https:') return false;
        var host = parsed.hostname;
        return host === 'rtp.pt' || host.endsWith('.rtp.pt');
    }

    function firstMatch(text, re) {
        var m = re.exec(text || '');
        return m ? decodeEntities(m[1]) : '';
    }

    // Attribute order on RTP's images is not stable, so find the <img> tag
    // first and read its class and src however they are ordered.
    function imgAttrByClass(html, className, attribute) {
        var tags = String(html || '').match(/<img\b[^>]*>/gi) || [];
        for (var i = 0; i < tags.length; i++) {
            if (new RegExp('class="[^"]*\\b' + className + '\\b', 'i').test(tags[i])) {
                return firstMatch(tags[i], new RegExp('\\b' + attribute + '="([^"]+)"', 'i'));
            }
        }
        return '';
    }

    // /play/direto/<key> keeps its key. The Zig Zag pages live at
    // /play/zigzag/direto/<tv|radio>, so they become zigzag-tv / zigzag-radio.
    function keyForPath(href) {
        var m = /^\/play\/direto\/([^/?#]+)/.exec(href || '');
        if (m) return m[1];
        m = /^\/play\/([^?#]+?)\/direto\/([^/?#]+)/.exec(href || '');
        if (m) return m[1] + '-' + m[2];
        return String(href || '').replace(/^\/play\//, '')
            .replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
    }

    // One block looks like:
    //   <span id="tv-5" class="channel-on-air channel-tv-5">
    //     <a title="Emissão em direto RTP1 - Show" href="/play/direto/rtp1">
    //       <img alt="Imagem de RTP1" src="...">
    //       <img class="ev-logo" alt="Logo RTP1" src="...">
    //       <h4 class="ev-title-epg">Show</h4>
    //     </a>
    //   </span>
    // Event channels have no ev-logo; their name comes from the image alt or
    // the link title. Deduplicate by key: the page repeats a channel only if
    // the site does.
    function parseChannels(html) {
        var block = /<span\s+id="(tv|radio)-[^"]*"[^>]*>([\s\S]*?)<\/span>/gi;
        var channels = [];
        var seen = {};
        var tvNumber = 0;
        var radioNumber = 100;
        var m;
        while ((m = block.exec(html || ''))) {
            var kind = m[1];
            var body = m[2];
            var href = firstMatch(body, /<a\b[^>]*href="([^"]+)"/i);
            if (!href || href.indexOf('/play/') !== 0) continue;
            var key = keyForPath(href);
            if (!key || seen[key]) continue;
            seen[key] = true;

            var logo = imgAttrByClass(body, 'ev-logo', 'src');
            var name = imgAttrByClass(body, 'ev-logo', 'alt').replace(/^Logo\s+/, '')
                || firstMatch(body, /<img\b[^>]*alt="Imagem de ([^"]+)"/i);
            var title = firstMatch(body, /<a\b[^>]*title="([^"]+)"/i);
            if (!name && title) {
                var named = /^Emiss[^ ]*o em direto (.+?)(?: - |$)/.exec(title);
                name = named ? named[1] : title;
            }
            if (!name) name = key;

            if (!logo) logo = firstMatch(body, /<img\b[^>]*\bsrc="([^"]+)"/i);

            channels.push({
                key: key,
                path: href,
                kind: kind === 'radio' ? 'radio' : 'tv',
                number: kind === 'radio' ? ++radioNumber : ++tvNumber,
                name: name,
                logo: absoluteUrl(logo),
                current: stripTags(firstMatch(body, /class="ev-title-epg"[^>]*>([\s\S]*?)<\/h4>/i))
            });
        }
        return channels;
    }

    // The live player page sets hls_url in a plain script, then builds an
    // RTPPlayer with it. RTP1/RTP2 also set drm: true (their HLS is FairPlay
    // and the DASH is Widevine). Clear channels have no drm line and an empty
    // fps/dash. There are decoy assignments on some pages, so take the last
    // hls_url and the last hls: field.
    function parseStream(html) {
        var text = html || '';
        var hls = '';
        var assignments = text.match(/(?:let|var|const)\s+hls_url\s*=\s*"([^"]+)"/g) || [];
        if (assignments.length) {
            hls = /"([^"]+)"/.exec(assignments[assignments.length - 1])[1];
        }
        if (!hls) {
            var fields = text.match(/\bhls\s*:\s*"([^"]+)"/g) || [];
            if (fields.length) hls = /"([^"]+)"/.exec(fields[fields.length - 1])[1];
        }
        var streamUrl = hls ? hls.replace(/\\\//g, '/') : '';
        return {
            hls: isStreamUrl(streamUrl) ? streamUrl : '',
            drm: /\bdrm\s*:\s*true/.test(text)
        };
    }

    // The guide JSON is {"_info": {...}, "result": {morning, afternoon,
    // evening: [...]}}, each programme {date: "2026-11-28 21:16:00", name,
    // description, current}. Times are Lisbon wall time, not the container's.
    function parseEpg(text) {
        var data = typeof text === 'string' ? JSON.parse(text) : text;
        var result = (data && data.result) || {};
        var programmes = [];
        ['morning', 'afternoon', 'evening'].forEach(function (slot) {
            (result[slot] || []).forEach(function (item) {
                if (!item || !item.date) return;
                programmes.push({
                    start: lisbonToDate(item.date),
                    startText: item.date,
                    name: decodeEntities(item.name || ''),
                    description: decodeEntities(item.description || ''),
                    current: !!item.current,
                    end: null
                });
            });
        });
        programmes.sort(function (a, b) { return a.start - b.start; });
        for (var i = 0; i < programmes.length; i++) {
            programmes[i].end = i + 1 < programmes.length ? programmes[i + 1].start : null;
        }
        return {
            name: decodeEntities((data && data._info && data._info.name) || ''),
            programmes: programmes
        };
    }

    function nowNext(programmes, now) {
        var at = now instanceof Date ? now : new Date(now || Date.now());
        if (!programmes || !programmes.length) return { now: null, next: null };
        // A guide we fetched for one day has no end for its last programme;
        // treat that one as now for a plausible six hours, not forever.
        var maxTail = 6 * 3600000;
        for (var i = 0; i < programmes.length; i++) {
            var p = programmes[i];
            if (p.start <= at && (p.end ? p.end > at : at - p.start < maxTail)) {
                return { now: p, next: programmes[i + 1] || null };
            }
        }
        for (var j = 0; j < programmes.length; j++) {
            if (programmes[j].start > at) return { now: null, next: programmes[j] };
        }
        return { now: null, next: null };
    }

    function epgId(key) {
        return Object.prototype.hasOwnProperty.call(EPG_IDS, key) ? EPG_IDS[key] : null;
    }

    function hasGuide(key) {
        return epgId(key) !== null;
    }

    function legacyUrl(key) {
        return Object.prototype.hasOwnProperty.call(LEGACY, key) ? LEGACY[key] : null;
    }

    // The player's number keys mean the number printed on the tile, which is
    // 101+ for radio; that is not the channel's position in the array.
    function channelIndexByNumber(channels, number) {
        for (var i = 0; i < (channels || []).length; i++) {
            if (channels[i].number === number) return i;
        }
        return -1;
    }

    function channelUrl(channel) {
        if (!channel) return '';
        return ORIGIN + (channel.path || ('/play/direto/' + channel.key));
    }

    // The EPG URL wants D-M-YYYY with no leading zeros, in Lisbon's calendar.
    function datePath(date) {
        var p = lisbonParts(date || new Date());
        return p.day + '-' + p.month + '-' + p.year;
    }

    function epgUrl(key, date) {
        var id = epgId(key);
        if (id === null) return null;
        return ORIGIN + '/EPG/json/rtp-channels-page/list-grid/tv/' + id + '/' +
            datePath(date) + '/lis';
    }

    function lisbonParts(date) {
        var parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Europe/Lisbon',
            year: 'numeric', month: 'numeric', day: 'numeric',
            hour: 'numeric', minute: 'numeric', second: 'numeric',
            hour12: false
        }).formatToParts(date);
        var out = {};
        parts.forEach(function (p) { if (p.type !== 'literal') out[p.type] = parseInt(p.value, 10); });
        if (out.hour === 24) out.hour = 0;
        return out;
    }

    // Europe/Lisbon's offset for an instant, as milliseconds to add to UTC.
    function lisbonOffset(date) {
        var p = lisbonParts(date);
        var asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        return asUtc - date.getTime();
    }

    function lisbonToDate(text) {
        var bits = String(text || '').split(' ');
        var d = (bits[0] || '').split('-').map(Number);
        var t = (bits[1] || '00:00:00').split(':').map(Number);
        if (d.length !== 3 || d.some(isNaN)) return new Date(NaN);
        var guess = Date.UTC(d[0], d[1] - 1, d[2], t[0] || 0, t[1] || 0, t[2] || 0);
        var offset = lisbonOffset(new Date(guess));
        return new Date(guess - offset);
    }

    // Lisbon's clock and date, for the header and the guide's day tabs.
    function lisbonNow(date) {
        var p = lisbonParts(date || new Date());
        return p;
    }

    function addDays(date, days) {
        return new Date((date ? date.getTime() : Date.now()) + days * 86400000);
    }

    function dayLabel(offset, date) {
        if (offset === 0) return 'Today';
        if (offset === 1) return 'Tomorrow';
        var p = lisbonParts(addDays(date, offset));
        return p.day + '/' + p.month;
    }

    return {
        ORIGIN: ORIGIN,
        EPG_IDS: EPG_IDS,
        LEGACY: LEGACY,
        decodeEntities: decodeEntities,
        stripTags: stripTags,
        escapeHtml: escapeHtml,
        absoluteUrl: absoluteUrl,
        isStreamUrl: isStreamUrl,
        keyForPath: keyForPath,
        parseChannels: parseChannels,
        parseStream: parseStream,
        parseEpg: parseEpg,
        nowNext: nowNext,
        epgId: epgId,
        hasGuide: hasGuide,
        legacyUrl: legacyUrl,
        channelIndexByNumber: channelIndexByNumber,
        channelUrl: channelUrl,
        datePath: datePath,
        epgUrl: epgUrl,
        lisbonParts: lisbonParts,
        lisbonToDate: lisbonToDate,
        lisbonNow: lisbonNow,
        addDays: addDays,
        dayLabel: dayLabel
    };
}));
