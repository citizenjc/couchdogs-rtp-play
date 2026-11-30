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

    // String.fromCodePoint throws for an out-of-range number, and one bad
    // entity in one card used to abort the whole page parse. Leave anything
    // that is not a real Unicode scalar as the text the page wrote.
    function entityChar(text, radix) {
        var cp = parseInt(text, radix);
        if (!isFinite(cp) || cp < 0 || cp > 0x10FFFF) return null;
        if (cp >= 0xD800 && cp <= 0xDFFF) return null;
        return String.fromCodePoint(cp);
    }

    function decodeEntities(value) {
        if (!value) return '';
        return String(value)
            .replace(/&#x([0-9a-f]+);/gi, function (whole, hex) {
                var ch = entityChar(hex, 16);
                return ch === null ? whole : ch;
            })
            .replace(/&#(\d+);/g, function (whole, dec) {
                var ch = entityChar(dec, 10);
                return ch === null ? whole : ch;
            })
            .replace(/&([a-z][a-z0-9]+);/gi, function (whole, name) {
                return Object.prototype.hasOwnProperty.call(ENTITIES, name) ? ENTITIES[name] : whole;
            });
    }

    function stripTags(value) {
        return decodeEntities(String(value || '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
    }

    // The element that starts at startIndex, cut at its matching close tag.
    // Used to keep "program-info-detail" from reaching into later page chrome.
    function elementBlock(text, startIndex, tag) {
        var re = new RegExp('<!--[\\s\\S]*?-->|<' + tag + '\\b|</' + tag + '\\s*>', 'gi');
        var openEnd = text.indexOf('>', startIndex);
        if (openEnd < 0) return '';
        re.lastIndex = openEnd + 1;
        var depth = 1;
        var m;
        while ((m = re.exec(text))) {
            if (m[0].indexOf('<!--') === 0) continue;
            if (m[0].charAt(1) === '/') {
                depth--;
                if (depth === 0) return text.slice(startIndex, m.index + m[0].length);
            } else {
                depth++;
            }
        }
        return text.slice(startIndex);
    }

    function programmeDescription(text) {
        var open = /<div\b[^>]*class="[^"]*\bprogram-info-detail\b[^"]*"[^>]*>/i.exec(text);
        if (!open) return '';
        var block = elementBlock(text, open.index, 'div');
        var re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
        var m;
        while ((m = re.exec(block))) {
            var value = stripTags(m[1]);
            if (value) return value;
        }
        return '';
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

    // Image tags are page data too. Keep only https on RTP's own hosts, the
    // same rule streams use: an http image is blocked by the CSP and would
    // leave an empty tile, and an unrelated https host would be a tracker.
    function imageUrl(src) {
        var url = absoluteUrl(src);
        return isStreamUrl(url) ? url : '';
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

    // Card images are sometimes deferred or supplied by srcset rather than a
    // plain src. Read the first of src, data-src, data-original, data-lazy-src,
    // then the last srcset URL, then a background-image in the card.
    function imageSrc(html) {
        var text = String(html || '');
        var tag = /<img\b[^>]*>/i.exec(text);
        if (tag) {
            var attrs = tag[0];
            var names = ['src', 'data-src', 'data-original', 'data-lazy-src'];
            for (var i = 0; i < names.length; i++) {
                var value = firstMatch(attrs, new RegExp('\\b' + names[i] + '="([^"]+)"', 'i'));
                if (value) return value;
            }
            var srcset = firstMatch(attrs, /\bsrcset="([^"]+)"/i);
            if (srcset) {
                var parts = srcset.split(',');
                var last = parts[parts.length - 1].trim().split(/\s+/)[0];
                if (last) return last;
            }
        }
        var bg = /background-image\s*:\s*url\(([^)]+)\)/i.exec(text);
        if (!bg) return '';
        return decodeEntities(bg[1]).trim().replace(/^['"]|['"]$/g, '');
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
                logo: imageUrl(logo),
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
        // RTP1/RTP2 carry the Widevine DASH next to the FairPlay HLS. The page
        // has decoys too, so take the last dash field, as with hls_url.
        var dashFields = text.match(/\bdash\s*:\s*"([^"]+)"/g) || [];
        var dash = dashFields.length ? /"([^"]+)"/.exec(dashFields[dashFields.length - 1])[1] : '';
        dash = dash ? dash.replace(/\\\//g, '/') : '';
        return {
            hls: isStreamUrl(streamUrl) ? streamUrl : '',
            dash: isStreamUrl(dash) ? dash : '',
            drm: /\bdrm\s*:\s*true/.test(text)
        };
    }

    // An entry RTP lets the viewer watch again carries the episode's own Play
    // address, e.g. https://www.rtp.pt/play/p16048/e970193/telejornal. (The
    // guide's own programme id, p48335 in "/programa/tv/p48335", is not a Play
    // id: /play/p48335 is an empty page.) Only an https rtp.pt address that is
    // a play path is kept.
    function watchAgainPath(url) {
        var text = String(url || '').trim();
        var m = /^https:\/\/www\.rtp\.pt(\/play\/[^?#\s]+)$/i.exec(text);
        return m && isPlayPath(m[1]) && /\/e\d+\//.test(m[1]) ? m[1] : '';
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
                    watchAgain: watchAgainPath(item.watch_again_url),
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

    // RTP's live channels are a sliding window of a few segments, except the
    // ones on the DVR path (RTP Notícias on 2026-11-29: livetvhlsDVR/...DVR
    // with about 90 minutes of segments). Only the DVR path can be seeked.
    function hasDvr(url) {
        return /(?:livetvhlsdvr|[?&]dvr\b|\bdvr\.smil)/i.test(String(url || ''));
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

    // RTP's guide day changes at 06:00 Lisbon, not midnight: the 29th page
    // starts at 06:00 on the 29th and carries on past midnight into the 30th.
    // Before 06:00 the current broadcast day is still yesterday's page.
    function broadcastDate(date) {
        var at = date instanceof Date ? date : new Date(date || Date.now());
        var p = lisbonParts(at);
        return p.hour < 6 ? addDays(at, -1) : at;
    }

    function dayLabel(offset, date) {
        if (offset === 0) return 'Today';
        if (offset === 1) return 'Tomorrow';
        var p = lisbonParts(addDays(date, offset));
        return p.day + '/' + p.month;
    }

    // ----- on demand ---------------------------------------------------------

    // Links in the on-demand pages are relative paths under /play/. Only those
    // are ever turned into a request: no absolute URL, no scheme-relative
    // path, no query and no dot segments from a page. Slugs may carry an
    // underscore or an accented letter; a bare episode path has no slug.
    function isPlayPath(path) {
        if (typeof path !== 'string') return false;
        if (path.indexOf('//') !== -1 || path.indexOf('..') !== -1) return false;
        return /^\/play\/(?:zigzag\/)?p\d+(?:\/(?:e\d+\/)?[a-z0-9_\-\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f]+)?\/?$/i.test(path);
    }

    function playUrl(path) {
        return isPlayPath(path) ? ORIGIN + path : '';
    }

    function programmeUrl(path) {
        return playUrl(path);
    }

    function categoryUrl(id) {
        if (!/^[a-z0-9-]+$/i.test(String(id || ''))) return '';
        return ORIGIN + '/play/programas/' + id + '/canal';
    }

    function recentUrl() {
        return ORIGIN + '/play/programas';
    }

    function plainText(value) {
        var text = String(value || '').replace(/\s+/g, ' ').trim();
        if (text.normalize) text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return text.toLowerCase();
    }

    function sameText(a, b) {
        var left = plainText(a).replace(/[^a-z0-9]/g, '');
        var right = plainText(b).replace(/[^a-z0-9]/g, '');
        return !!left && left === right;
    }

    function slugOf(path) {
        var bits = String(path || '').split('/');
        var slug = bits[bits.length - 1] || '';
        if (/^e\d+$/i.test(slug)) {
            var previous = bits[bits.length - 2] || '';
            slug = /^p\d+$/i.test(previous) ? '' : previous;
        }
        return slug;
    }

    function titleCase(word) {
        return word ? word.charAt(0).toUpperCase() + word.slice(1) : '';
    }

    // Portuguese titles keep their short connectors lowercase after the
    // first word: "Conversas e Controvérsias", not "Conversas E ...".
    var SMALL_WORDS = {
        a: 1, o: 1, as: 1, os: 1, e: 1, de: 1, da: 1, do: 1,
        das: 1, dos: 1, em: 1, para: 1, com: 1
    };

    // The slug is the programme's own name on an episode card. The card's
    // title is one episode's title, so it cannot name the tile or the letter
    // filter. Use the slug for the words, and take accented spellings from
    // the card title when the same word appears there.
    function nameFromSlug(path) {
        return slugOf(path).split(/[-_]+/).filter(Boolean).map(function (word, index) {
            if (index > 0 && Object.prototype.hasOwnProperty.call(SMALL_WORDS, word)) return word;
            return titleCase(word);
        }).join(' ');
    }

    // Copy a spelling from the card title only to restore accents. The slug
    // keeps its own case, so "O PREÇO CERTO" becomes "O Preço Certo", not
    // "O PREÇO CERTO".
    function matchWordCase(word, source) {
        var lower = source.toLowerCase();
        if (word === word.toUpperCase() && word !== word.toLowerCase()) return source.toUpperCase();
        if (word.charAt(0) === word.charAt(0).toUpperCase()) {
            return lower.charAt(0).toUpperCase() + lower.slice(1);
        }
        return lower;
    }

    function withAccents(name, source) {
        var map = {};
        String(source || '').split(/\s+/).forEach(function (word) {
            var clean = word.replace(/^[^0-9A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f]+|[^0-9A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f]+$/g, '');
            var key = plainText(clean).replace(/[^a-z0-9]/g, '');
            if (key && !Object.prototype.hasOwnProperty.call(map, key)) map[key] = clean;
        });
        return String(name || '').split(' ').map(function (word) {
            var key = plainText(word).replace(/[^a-z0-9]/g, '');
            var source = map[key];
            if (source && plainText(source) === plainText(word)) return matchWordCase(word, source);
            return word;
        }).join(' ');
    }

    function cardName(path, title) {
        var name = withAccents(nameFromSlug(path), title);
        return name || title || '';
    }

    // "temporada 9" on a card is the one place a listing names a season.
    function seasonOf(date) {
        var m = /^temporada\s+\S+/i.exec(String(date || '').trim());
        return m ? m[0].charAt(0).toUpperCase() + m[0].slice(1).toLowerCase() : '';
    }

    function cardTitle(body) {
        var zigzag = stripTags(firstMatch(body,
            /<h4\b[^>]*class="[^"]*\bprogram-name\b[^"]*"[^>]*>([\s\S]*?)<\/h4>/i));
        if (zigzag) return zigzag;
        var listed = stripTags(firstMatch(body,
            /<p\b[^>]*class="[^"]*\bepisode-title\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i));
        if (listed && !/<a\b[^>]*\btitle="/i.test(body)) return listed;
        var podcast = stripTags(firstMatch(body,
            /<p\b[^>]*class="[^"]*\bpodcast-title\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i));
        if (podcast) return podcast;
        var title = decodeEntities(firstMatch(body, /<a\b[^>]*\btitle="([^"]+)"/i))
            .replace(/^(?:Aceder a|Ouvir epis[^ ]*)\s+/i, '');
        if (title) return title;
        return decodeEntities(firstMatch(body,
            /<img\b[^>]*\balt="Imagem do Programa \/ Episi[^"]*? - ([^"]+)"/i));
    }

    // Cards on the recent, category and A-Z pages:
    //   <article class="... episode-article">
    //     <a class="episode-item" href="/play/p16194/e970893/jornal-2" title="...">
    //       <img src="...">
    //       <p class="episode-title">Jornal 2</p><div class="episode-date">...</div>
    //     </a>
    //   </article>
    // Radio programme pages use <a class="vod-audio"> around article.podcast-item
    // with a podcast-title and podcast-date instead. Both are one episode; the
    // programme is the p<id> part and its name is the slug.
    function parseCards(html) {
        var text = html || '';
        var cards = [];
        var re = /<article\b[^>]*>([\s\S]*?)<\/article>/gi;
        var m;
        while ((m = re.exec(text))) {
            var body = m[1];
            var path = decodeEntities(firstMatch(body, /<a\b[^>]*\bhref="([^"]+)"/i));
            if (!isPlayPath(path)) continue;
            var idMatch = /^\/play\/((?:zigzag\/)?)(p\d+)/i.exec(path);
            var episodeMatch = /\/e(\d+)(?:\/|$)/i.exec(path);
            if (!idMatch) continue;
            var id = idMatch[2];
            var slug = slugOf(path);
            var programmePath = '/play/' + idMatch[1] + id + (slug ? '/' + slug : '');
            var icon = firstMatch(body, /<i\b[^>]*\bclass="([^"]+)"/i);
            var title = cardTitle(body);
            cards.push({
                id: id,
                episodeId: episodeMatch ? episodeMatch[1] : '',
                path: programmePath,
                episodePath: path,
                name: cardName(path, title),
                episodeTitle: title,
                // What a listing sorts by (the A-Z index is in this order, the
                // slug-derived name is not): the card's own title line.
                listTitle: stripTags(firstMatch(body,
                    /<p\b[^>]*class="[^"]*\bepisode-title\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i)),
                date: stripTags(firstMatch(body, /<(?:div|span)\b[^>]*class="[^"]*\bepisode-date\b[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span)>/i)),
                image: imageUrl(imageSrc(body)),
                kind: /fa-(?:headphones|volume|music|podcast)/i.test(icon) ? 'audio' : 'video'
            });
        }
        var podcast = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
        while ((m = podcast.exec(text))) {
            var attrs = m[1] || '';
            if (!/\bclass="[^"]*\bvod-audio\b/i.test(attrs)) continue;
            var podcastPath = decodeEntities(firstMatch(attrs, /\bhref="([^"]+)"/i));
            if (!isPlayPath(podcastPath)) continue;
            var podcastId = /^\/play\/(?:zigzag\/)?(p\d+)/i.exec(podcastPath);
            var podcastEpisode = /\/e(\d+)(?:\/|$)/i.exec(podcastPath);
            if (!podcastId || !podcastEpisode) continue;
            var podcastBody = m[2];
            var podcastTitle = stripTags(firstMatch(podcastBody,
                /<p\b[^>]*class="[^"]*\bpodcast-title\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i));
            cards.push({
                id: podcastId[1],
                episodeId: podcastEpisode[1],
                path: '/play/' + podcastId[1] + '/' + slugOf(podcastPath),
                episodePath: podcastPath,
                name: cardName(podcastPath, podcastTitle),
                episodeTitle: podcastTitle,
                date: stripTags(firstMatch(podcastBody,
                    /<span\b[^>]*class="[^"]*\bpodcast-date\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i)),
                image: imageUrl(imageSrc(podcastBody)),
                kind: 'audio'
            });
        }
        return cards;
    }

    // The same programme can appear once per season under different p-ids.
    // The slug is stable across seasons, so name + slug is the programme,
    // where the p-id alone would show it twice.
    function programmeKey(card) {
        var slug = slugOf(card.path) || card.id;
        return plainText(card.name).replace(/[^a-z0-9]/g, '') + '|' + slug;
    }

    function parseProgrammes(html) {
        var list = [];
        addProgrammes(list, {}, parseCards(html));
        return list;
    }

    // Adds a page's programmes to a list that holds the earlier pages, skipping
    // any it already has (a programme with a card on every page, or one per
    // season). Returns the ones added.
    function addProgrammes(list, seen, cards) {
        var added = [];
        (cards || []).forEach(function (card) {
            var key = programmeKey(card);
            if (seen[key]) return;
            seen[key] = true;
            card.season = seasonOf(card.date);
            list.push(card);
            added.push(card);
        });
        return added;
    }

    // The same for the page before the first one: new programmes go in front,
    // in their own order. Returns them.
    function prependProgrammes(list, seen, cards) {
        var added = [];
        (cards || []).forEach(function (card) {
            var key = programmeKey(card);
            if (seen[key]) return;
            seen[key] = true;
            card.season = seasonOf(card.date);
            added.push(card);
        });
        Array.prototype.unshift.apply(list, added);
        return added;
    }

    // ----- listings and sections ---------------------------------------------

    function lastListingId(html) {
        var re = /class=['"][^'"]*\blast_id\b[^'"]*['"][^>]*>\s*(\d+)/gi;
        var last = '';
        var m;
        while ((m = re.exec(html || ''))) last = m[1];
        return last;
    }

    // One page of a listing (the first page is the HTML page itself, the next
    // ones come from /play/bg_l_pg/): its cards, the id to ask the next page
    // with, and what the page's own script says the list is (the category's
    // number, "recent" or "az").
    function parseListing(html) {
        var text = html || '';
        return {
            cards: parseCards(text),
            lastId: lastListingId(text),
            category: firstMatch(text, /RTPPLAY\.currentHPListCategory\s*=\s*'([^']*)'/),
            listType: firstMatch(text, /RTPPLAY\.currentHPList\s*=\s*'([^']*)'/) || 'recent'
        };
    }

    // The URL of page 2, 3, ... of a listing the way the site's own script asks
    // for it. Page numbers are the offset: the server does not need the pages
    // before it. "stamp" is the last id the previous page ended on.
    function listingPageUrl(listing, page) {
        var category = String((listing && listing.category) || '');
        var type = String((listing && listing.listType) || 'recent');
        var n = Number(page);
        if (!/^\d*$/.test(category) || !/^[a-z]+$/.test(type) || !(n >= 2)) return '';
        var endpoint = listing && listing.endpoint === 'podcasts' ? 'bg_l_pd' : 'bg_l_pg';
        var stamp = String((listing && listing.lastId) || '');
        if (!/^\d*$/.test(stamp)) return '';
        return ORIGIN + '/play/' + endpoint + '/?stamp=' + stamp + '&listDate=&listQuery=&listProgram=' +
            '&listcategory=' + category + '&listchannel=&listtype=' + type + '&page=' + n +
            '&type=all&currentItemSelected=0&listbroadcaster=';
    }

    function azUrl() {
        return ORIGIN + '/play/programas/tema/canal/a-z';
    }

    // ----- search ------------------------------------------------------------

    // The site's search box posts to /play/pesquisa with q. The query is typed
    // by a viewer, so keep it to one short, plain line: control characters and
    // a runaway paste are dropped rather than sent to RTP.
    function normaliseQuery(query) {
        return String(query == null ? '' : query)
            .replace(/[\u0000-\u001f\u007f]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 100);
    }

    function searchUrl(query) {
        var q = normaliseQuery(query);
        return q ? ORIGIN + '/play/pesquisa?q=' + encodeURIComponent(q) : '';
    }

    // Page 2 onwards of the results: the site's own script asks /play/bg_l_s/
    // with the query and the last id of the page before it.
    function searchPageUrl(query, lastId, page) {
        var q = normaliseQuery(query);
        var n = Number(page);
        var stamp = String(lastId == null ? '' : lastId);
        if (!q || !/^\d*$/.test(stamp) || !(n >= 2)) return '';
        return ORIGIN + '/play/bg_l_s/?stamp=' + stamp + '&listDate=&listQuery=' +
            encodeURIComponent(q) + '&listProgram=&listcategory=0&listchannel=0&listtype=' +
            '&page=' + n + '&type=&currentItemSelected=0&listbroadcaster=';
    }

    // The search page can hold programme cards (Programas) and episode cards
    // (Episódios). parseListing reads both; only the last id differs from a
    // normal listing, and the search page sets no list type.
    function parseSearch(html) {
        var text = html || '';
        return {
            cards: parseCards(text),
            lastId: lastListingId(text)
        };
    }

    var SEARCH_MAX_PAGES = 10;

    // The site's own sections (its top navigation). A hub is a page of shelves,
    // each a short row of programmes, loaded one request apiece; Podcasts is a
    // normal paged listing.
    var SECTIONS = [
        { id: 'series', label: 'Séries', kind: 'hub', path: '/play/hub/series' },
        { id: 'desporto', label: 'Desporto', kind: 'hub', path: '/play/hub/rtpdesporto' },
        { id: 'docs', label: 'DOCS', kind: 'hub', path: '/play/hub/documentarios' },
        { id: 'zigzag', label: 'ZigZag', kind: 'hub', path: '/play/zigzag/' },
        { id: 'palco', label: 'Palco', kind: 'hub', path: '/play/palco/' },
        { id: 'podcasts', label: 'Podcasts', kind: 'list', path: '/play/podcasts', endpoint: 'podcasts' }
    ];

    function sectionUrl(section) {
        return ORIGIN + section.path;
    }

    // The hub page lists its shelves in a script: var homepageShelfs = [...].
    // Only the rows of programmes are wanted; the viewer's own "continue
    // watching" and favourites rows, and a rail of collections, are not.
    function parseShelves(html) {
        var text = html || '';
        var start = text.search(/homepageShelfs\s*=\s*\[/);
        if (start < 0) return [];
        var open = text.indexOf('[', start);
        var end = text.indexOf('];', open);
        if (end < 0) return [];
        var data;
        try {
            data = JSON.parse(text.slice(open, end + 1));
        } catch (error) {
            return [];
        }
        return (Array.isArray(data) ? data : []).filter(function (shelf) {
            return shelf && (shelf.type === 'highlights' || shelf.type === 'most-popular') &&
                !shelf.subtype;
        }).map(function (shelf) {
            var params = {};
            Object.keys(shelf).forEach(function (key) {
                if (key !== 'type' && typeof shelf[key] !== 'object') params[key] = String(shelf[key]);
            });
            return { type: shelf.type, title: String(shelf.title || ''), params: params };
        });
    }

    function shelfUrl(shelf) {
        if (!shelf || !/^[a-z-]+$/.test(shelf.type)) return '';
        var query = Object.keys(shelf.params || {}).map(function (key) {
            return encodeURIComponent(key) + '=' + encodeURIComponent(shelf.params[key]);
        }).join('&');
        return ORIGIN + '/play/shelf/' + shelf.type + (query ? '?' + query : '');
    }

    // A shelf is a row of <a class="item" href="/play/p<id>/<slug>" title="...">.
    function parseShelfProgrammes(html) {
        var re = /<a\b([^>]*)>/gi;
        var cards = [];
        var m;
        while ((m = re.exec(html || ''))) {
            var attrs = m[1];
            if (!/\bclass="[^"]*\bitem\b/i.test(attrs)) continue;
            var path = decodeEntities(firstMatch(attrs, /\bhref="([^"]+)"/i));
            var idMatch = /^\/play\/((?:zigzag\/)?)(p\d+)/i.exec(path);
            if (!isPlayPath(path) || !idMatch) continue;
            var slug = slugOf(path);
            var title = decodeEntities(firstMatch(attrs, /\btitle="([^"]+)"/i)).replace(/^Aceder a:?\s+/i, '');
            var after = String(html).slice(re.lastIndex, re.lastIndex + 900);
            cards.push({
                id: idMatch[2],
                episodeId: '',
                path: '/play/' + idMatch[1] + idMatch[2] + (slug ? '/' + slug : ''),
                episodePath: '',
                name: cardName(path, title),
                episodeTitle: '',
                date: '',
                image: imageUrl(firstMatch(after, /\bdata-src="([^"]+)"/i) || imageSrc(after)),
                kind: 'video'
            });
        }
        return cards;
    }

    // The category rail on /play/programas:
    //   <a title="Programas de Informação" href="/play/programas/informacao/canal">
    //     <div class="meta-data"><h4>Informação</h4></div></a>
    function parseCategories(html) {
        var re = /<a\b[^>]*\bhref="\/play\/programas\/([a-z0-9-]+)\/canal"[^>]*>([\s\S]*?)<\/a>/gi;
        var out = [];
        var seen = {};
        var m;
        while ((m = re.exec(html || ''))) {
            var id = m[1];
            if (id === 'tema' || seen[id]) continue;
            var body = m[2];
            var label = stripTags(firstMatch(body, /<h4\b[^>]*>([\s\S]*?)<\/h4>/i))
                || decodeEntities(firstMatch(m[0], /<a\b[^>]*\btitle="Programas de ([^"]+)"/i));
            if (!label) continue;
            seen[id] = true;
            out.push({ id: id, label: label, url: categoryUrl(id) });
        }
        return out;
    }

    // The season <select> on a programme page repeats the programme at one
    // p-id per season: <option value="/play/p14285/jornal-2">Temporada 2025</option>.
    function parseSeasons(html) {
        var re = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
        var out = [];
        var seen = {};
        var m;
        while ((m = re.exec(html || ''))) {
            var attrs = m[1] || '';
            var path = decodeEntities(firstMatch(attrs, /\bvalue="([^"]+)"/i));
            if (!isPlayPath(path) || seen[path]) continue;
            var label = stripTags(m[2]);
            if (!label) continue;
            seen[path] = true;
            out.push({ path: path, label: label, selected: /\bselected\b/i.test(attrs) });
        }
        return out;
    }

    function parseLastId(text) {
        var value = firstMatch(text, /class=["'][^"']*\blast_id\b[^"']*["'][^>]*>\s*(\d+)/i);
        if (!value) {
            value = stripTags(firstMatch(text, /<div\b[^>]*\blast_id\b[^>]*>([\s\S]*?)<\/div>/i));
        }
        return /^\d+$/.test(value) ? value : '';
    }

    function parseTotalEpisodes(text) {
        var value = firstMatch(text,
            /getElementById\(["']totalEpisodes["']\)\.innerHTML\s*=\s*["']\s*(\d+)\s*["']/i);
        if (!value) {
            value = stripTags(firstMatch(text, /<span\b[^>]*\bid="totalEpisodes"[^>]*>([\s\S]*?)<\/span>/i));
        }
        return /^\d+$/.test(value) ? Number(value) : null;
    }

    function episodesFromCards(cards, programmeName) {
        var seen = {};
        var out = [];
        (cards || []).forEach(function (card) {
            if (!card.episodeId || seen[card.episodeId]) return;
            seen[card.episodeId] = true;
            var title = card.episodeTitle || '';
            // The card title is often the programme name again, not the
            // episode's own title; the date is the honest label then.
            if (!title || sameText(title, card.name) || sameText(title, programmeName)) title = '';
            out.push({
                id: card.episodeId,
                path: card.episodePath,
                title: title,
                date: card.date,
                image: card.image,
                kind: card.kind
            });
        });
        return out;
    }

    // One page from /play/bg_l_ep/: the next slice of a programme's episodes,
    // with the last id to ask for after it.
    function parseEpisodePage(html) {
        var text = html || '';
        return {
            episodes: episodesFromCards(parseCards(text), ''),
            lastId: parseLastId(text),
            total: parseTotalEpisodes(text)
        };
    }

    function episodePageUrl(programme, lastId, page) {
        var id = String((programme && programme.id) || '').replace(/^p/i, '');
        if (!/^\d+$/.test(id) || !/^\d+$/.test(String(lastId || ''))) return '';
        var kind = programme && programme.episodes && programme.episodes[0] &&
            programme.episodes[0].kind === 'audio' ? 'radio' : 'tv';
        return ORIGIN + '/play/bg_l_ep/?stamp=' + lastId + '&listDate=&listQuery=&listProgram=' +
            id + '&listcategory=&listchannel=&listtype=recent&page=' + (Number(page) || 2) +
            '&type=' + kind + '&currentItemSelected=0&listbroadcaster=';
    }

    // A programme page: title, description, image, seasons and its episode
    // cards. Radio pages use podcast cards instead of episode cards; both come
    // through parseCards.
    function parseProgramme(html) {
        var text = html || '';
        var canonical = decodeEntities(firstMatch(text, /<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/i));
        var canonicalPath = canonical.replace(/^https:\/\/www\.rtp\.pt/, '');
        var canonicalId = /^\/play\/(?:zigzag\/)?(p\d+)/i.exec(canonicalPath);
        var programmeId = canonicalId ? canonicalId[1] : '';
        var name = stripTags(firstMatch(text, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i));
        // A programme page can carry related-programme cards; keep only its
        // own episodes (or, without a canonical, the first card's programme).
        var cards = parseCards(text).filter(function (card) {
            return !!card.episodeId && (!programmeId || card.id === programmeId);
        });
        var episodes = episodesFromCards(cards, name);
        var programmePath = isPlayPath(canonicalPath) ? canonicalPath : (episodes.length ? episodes[0].path : '');
        var seasons = parseSeasons(text);
        seasons.forEach(function (season) {
            if (programmePath && season.path === programmePath) season.selected = true;
        });
        return {
            id: programmeId || (episodes.length ? episodes[0].id : ''),
            path: programmePath,
            name: name,
            description: programmeDescription(text),
            image: imageUrl(
                imgAttrByClass(text, 'program-img', 'src') ||
                imgAttrByClass(text, 'program-bg', 'src') ||
                firstMatch(text, /<img\b[^>]*\bclass="[^"]*\bprogram-img\b[^"]*"[^>]*\bsrc="([^"]+)"/i)
            ),
            seasons: seasons,
            lastId: parseLastId(text),
            total: parseTotalEpisodes(text),
            episodes: episodes
        };
    }

    function decodeFileField(text) {
        var parts = [];
        // The page can wrap the chunk array over several lines. `.` does not
        // match a newline, so use a class that does; otherwise the field
        // silently decodes to '' and the episode looks unavailable.
        var re = /(\w+)\s*:\s*(atob\(\s*decodeURIComponent\((\[[\s\S]*?\])\s*\.join\(""\)\)|"([^"]*)")/g;
        var m;
        while ((m = re.exec(text || ''))) {
            var value = m[3] ? decodeBase64Chunks(m[3]) : m[4];
            parts.push([m[1], value]);
        }
        return parts;
    }

    function decodeBase64Chunks(block) {
        try {
            var chunks = JSON.parse(block);
            var encoded = chunks.join('');
            encoded = decodeURIComponent(encoded);
            return atob(encoded);
        } catch (error) {
            return '';
        }
    }

    function decodeFileValue(value) {
        var text = String(value || '').trim();
        if (text.charAt(0) === '{') {
            var fields = {};
            decodeFileField(text).forEach(function (pair) { fields[pair[0]] = pair[1]; });
            return fields;
        }
        if (text.indexOf('atob') === 0) {
            var m = /atob\(\s*decodeURIComponent\((\[[\s\S]*?\])\s*\.join\(""\)\)/.exec(text);
            return m ? { url: decodeBase64Chunks(m[1]) } : {};
        }
        if (text.charAt(0) === '"') return { url: text.slice(1, -1) };
        return {};
    }

    // A brace inside a regex literal must not end the player config either.
    // Only treat a slash as the start of a regex where an expression may
    // begin, so division after a value does not swallow the rest of a line.
    function regexCanStart(text, index) {
        for (var i = index - 1; i >= 0; i--) {
            var ch = text.charAt(i);
            if (/\s/.test(ch)) continue;
            return /[([{=,:;!&|?+\-*%<>~^]/.test(ch);
        }
        return true;
    }

    function regexEnd(text, start) {
        var inClass = false;
        for (var i = start + 1; i < text.length; i++) {
            var ch = text.charAt(i);
            if (ch === '\\') { i++; continue; }
            if (ch === '\n' || ch === '\r') return -1;
            if (ch === '[') inClass = true;
            else if (ch === ']') inClass = false;
            else if (ch === '/' && !inClass) {
                var end = i + 1;
                while (/[a-z]/i.test(text.charAt(end))) end++;
                return end - 1;
            }
        }
        return -1;
    }

    // The object literal that starts at openIndex, cut at its matching close
    // brace. A fixed-size window used to run into later page script, where a
    // second player's drm or mediaType could win. Strings, comments and regex
    // literals are skipped so a brace inside one does not end the block early.
    function objectBlock(text, openIndex) {
        var depth = 0;
        var quote = '';
        for (var i = openIndex; i < text.length; i++) {
            var ch = text.charAt(i);
            if (quote) {
                if (ch === '\\') { i++; continue; }
                if (ch === quote) quote = '';
                continue;
            }
            if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
            if (ch === '/' && text.charAt(i + 1) === '/') {
                i = text.indexOf('\n', i);
                if (i < 0) return text.slice(openIndex);
                continue;
            }
            if (ch === '/' && text.charAt(i + 1) === '*') {
                i = text.indexOf('*/', i + 2);
                if (i < 0) return text.slice(openIndex);
                i++;
                continue;
            }
            if (ch === '/' && regexCanStart(text, i)) {
                var end = regexEnd(text, i);
                if (end > i) { i = end; continue; }
            }
            if (ch === '{') depth++;
            else if (ch === '}') {
                depth--;
                if (depth === 0) return text.slice(openIndex, i + 1);
            }
        }
        return text.slice(openIndex);
    }

    // The last real player config on an episode page. Pages carry decoys in
    // comments (an old 2021 URL), so take the last new RTPPlayer({...}) and the
    // `file` it refers to, never the first hls string on the page.
    function parseEpisode(html) {
        var text = html || '';
        var starts = [];
        var re = /new\s+RTPPlayer\s*\(\s*\{/g;
        var m;
        while ((m = re.exec(text))) starts.push(m.index);
        var block = '';
        if (starts.length) {
            var open = text.indexOf('{', starts[starts.length - 1]);
            block = open >= 0 ? objectBlock(text, open) : '';
        }

        var drmMatch = null;
        var drmRe = /\bdrm\s*:\s*(true|false)/g;
        while ((m = drmRe.exec(block))) drmMatch = m;
        var mediaMatch = null;
        var mediaRe = /\bmediaType\s*:\s*"([^"]+)"/g;
        while ((m = mediaRe.exec(block))) mediaMatch = m;
        var typeMatch = null;
        var typeRe = /\bstreamType\s*:\s*"([^"]+)"/g;
        while ((m = typeRe.exec(block))) typeMatch = m;

        var fileMatch = null;
        var fileRe = /\bfile\s*:\s*(\{[^}]*\}|"[^"]*"|[A-Za-z_$][\w$]*)/g;
        while ((m = fileRe.exec(block))) fileMatch = m;
        var value = '';
        if (fileMatch) {
            value = fileMatch[1];
            // file: someName points at an object declared above the player.
            if (!/^[{"]/.test(value.trim())) {
                var prefix = starts.length ? text.slice(0, starts[starts.length - 1]) : '';
                var varRe = /\b(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([\s\S]*?);/g;
                var found = null;
                while ((m = varRe.exec(prefix))) {
                    if (m[1] === value.trim()) found = m[2];
                }
                value = found || '';
            }
        }
        var fields = decodeFileValue(value);
        var candidates = [fields.hls, fields.url, fields.mp4].filter(Boolean);
        var clear = candidates.filter(function (url) {
            return isStreamUrl(url);
        })[0] || '';
        // A URL the page did send but the app will not load is a host problem,
        // not a missing episode: the screen should say so instead of offering
        // a retry that can never work.
        var hostBlocked = candidates.length > 0 && !clear;
        var drmHls = isStreamUrl(fields.fps) ? fields.fps : '';
        var dash = isStreamUrl(fields.dash) ? fields.dash : '';

        var drm = drmMatch ? drmMatch[1] === 'true' : false;
        // A protected URL wins over a missing or stale flag: never hand an
        // encrypted rendition to the clear player.
        if (drmHls || /\/drm-/.test(clear + dash)) drm = true;

        var episodeTitle = decodeEntities(firstMatch(block, /\bepisode\s*:\s*\{[^}]*?\btitle\s*:\s*"([^"]*)"/i));
        var episodeDate = decodeEntities(firstMatch(block, /\bepisode\s*:\s*\{[^}]*?\bdate\s*:\s*"([^"]*)"/i));
        var programmeTitle = decodeEntities(firstMatch(block, /\bprogram\s*:\s*\{[^}]*?\btitle\s*:\s*"([^"]*)"/i));

        return {
            drm: drm,
            mediaType: mediaMatch ? mediaMatch[1] : 'video',
            streamType: typeMatch ? typeMatch[1] : '',
            hls: clear,
            fps: drmHls,
            dash: dash,
            hostBlocked: hostBlocked,
            episodeTitle: episodeTitle,
            episodeDate: episodeDate,
            programmeTitle: programmeTitle,
            name: stripTags(firstMatch(text, /<h1\b[^>]*>([\s\S]*?)<\/h1>/i))
        };
    }

    function letterOf(name) {
        var text = String(name || '').trim();
        var plain = text.normalize ? text.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : text;
        var first = plain.charAt(0).toUpperCase();
        return /[A-Z]/.test(first) ? first : '#';
    }

    function filterByLetter(programmes, letter) {
        var list = programmes || [];
        if (!letter || letter === 'All') return list.slice();
        return list.filter(function (programme) { return letterOf(programme.name) === letter; });
    }

    // The letters a loaded list already holds, each once and in the row's own
    // order (A to Z, then #). The letter row is complete when this holds every
    // letter: no later page can add another one.
    var ALL_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#';

    function lettersPresent(programmes) {
        var present = {};
        (programmes || []).forEach(function (programme) {
            present[letterOf(programme && programme.name)] = true;
        });
        return ALL_LETTERS.split('').filter(function (letter) { return present[letter]; });
    }

    function hasAllLetters(programmes) {
        return lettersPresent(programmes).length === ALL_LETTERS.length;
    }

    // A category keeps loading pages while the chosen letter has no card yet
    // and RTP may still have more. Once it has a card, or the list is done,
    // there is nothing left to wait for.
    function letterNeedsMore(programmes, letter, done) {
        if (done || !letter || letter === 'All') return false;
        return !(programmes || []).some(function (programme) {
            return letterOf(programme && programme.name) === letter;
        });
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
        watchAgainPath: watchAgainPath,
        nowNext: nowNext,
        epgId: epgId,
        hasGuide: hasGuide,
        legacyUrl: legacyUrl,
        hasDvr: hasDvr,
        channelIndexByNumber: channelIndexByNumber,
        channelUrl: channelUrl,
        datePath: datePath,
        epgUrl: epgUrl,
        lisbonParts: lisbonParts,
        lisbonToDate: lisbonToDate,
        lisbonNow: lisbonNow,
        addDays: addDays,
        broadcastDate: broadcastDate,
        dayLabel: dayLabel,
        isPlayPath: isPlayPath,
        playUrl: playUrl,
        programmeUrl: programmeUrl,
        categoryUrl: categoryUrl,
        recentUrl: recentUrl,
        parseCards: parseCards,
        parseProgrammes: parseProgrammes,
        slugOf: slugOf,
        addProgrammes: addProgrammes,
        prependProgrammes: prependProgrammes,
        parseListing: parseListing,
        listingPageUrl: listingPageUrl,
        azUrl: azUrl,
        normaliseQuery: normaliseQuery,
        searchUrl: searchUrl,
        searchPageUrl: searchPageUrl,
        parseSearch: parseSearch,
        SEARCH_MAX_PAGES: SEARCH_MAX_PAGES,
        SECTIONS: SECTIONS,
        sectionUrl: sectionUrl,
        parseShelves: parseShelves,
        shelfUrl: shelfUrl,
        parseShelfProgrammes: parseShelfProgrammes,
        seasonOf: seasonOf,
        parseCategories: parseCategories,
        parseProgramme: parseProgramme,
        parseSeasons: parseSeasons,
        parseEpisodePage: parseEpisodePage,
        episodePageUrl: episodePageUrl,
        parseEpisode: parseEpisode,
        letterOf: letterOf,
        filterByLetter: filterByLetter,
        lettersPresent: lettersPresent,
        hasAllLetters: hasAllLetters,
        letterNeedsMore: letterNeedsMore
    };
}));
