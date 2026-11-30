// RTP Play's protected playback: which stream goes to which player, and the
// licence handshake RTP's own player uses.
//
// rtp.js says whether a stream is protected and which DASH/HLS renditions the
// page carries. This module turns that into a playback plan, and holds the
// DRMtoday request details so the renderer and the tests use one copy. It has
// no dependency on Electron or the DOM; only the shaka-player helpers need the
// browser, and node --test covers the rest.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.DRM = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // RTP's RTPDRM module (rtp-player 9.16.7) POSTs the CDM challenge to
    // DRMtoday's Widevine proxy with this static header. The response is JSON
    // whose `license` field is the base64 licence. It carries no user or asset
    // token; it is a constant in RTP's public player script.
    var WIDEVINE_SERVER = 'https://lic.drmtoday.com/license-proxy-widevine/cenc/';
    var CUSTOM_DATA = JSON.stringify({ userId: 'purchase', sessionId: 'p0', merchant: 'mog_rtp' });
    var KEY_SYSTEM = 'com.widevine.alpha';

    function base64Encode(text) {
        if (typeof btoa === 'function') return btoa(text);
        return Buffer.from(text, 'utf8').toString('base64');
    }

    function base64ToBytes(text) {
        if (typeof atob === 'function') {
            var raw = atob(text);
            var bytes = new Uint8Array(raw.length);
            for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
            return bytes;
        }
        return new Uint8Array(Buffer.from(text, 'base64'));
    }

    function utf8(data) {
        if (typeof data === 'string') return data;
        if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(data);
        return Buffer.from(data).toString('utf8');
    }

    var WIDEVINE_CUSTOM_DATA = base64Encode(CUSTOM_DATA);

    // A protected stream with a DASH rendition is Widevine. A protected one
    // without DASH is FairPlay (RTP sends `fps` instead), which this app does
    // not play, so it keeps the existing message. Clear video stays on hls.js
    // and a radio episode is a plain MP3 in the video element.
    function plan(source) {
        var item = source || {};
        var hls = item.hls || '';
        var dash = item.dash || '';
        if (item.drm) {
            if (dash) return { kind: 'dash', drm: 'widevine', url: dash };
            return { kind: 'protected', drm: hls ? 'fairplay' : 'unknown', url: hls };
        }
        if (hls) {
            return { kind: item.mediaType === 'audio' ? 'direct' : 'hls', drm: null, url: hls };
        }
        return { kind: 'none', drm: null, url: '' };
    }

    // The header RTP's licence POST carries. Built per request so a caller
    // cannot change the shared value by accident.
    function licenseHeaders() {
        return { 'x-dt-custom-data': WIDEVINE_CUSTOM_DATA };
    }

    // DRMtoday answers {"status": ..., "license": "<base64>"}; shaka wants the
    // licence bytes. Anything else (a raw licence body) is left untouched.
    function parseLicenseResponse(data) {
        var text = utf8(data);
        try {
            var json = JSON.parse(text);
            if (json && typeof json.license === 'string' && json.license) {
                return base64ToBytes(json.license);
            }
        } catch (e) { /* not JSON: pass the body through */ }
        return null;
    }

    function supported(shaka) {
        return !!(shaka && shaka.Player && shaka.net && shaka.net.NetworkingEngine);
    }

    // Point shaka at RTP's Widevine service and add the two filters RTP's own
    // player uses: the static DRMtoday header on every licence request, and
    // the JSON envelope unwrapped before the CDM sees the licence.
    function configure(shaka, player) {
        var servers = {};
        servers[KEY_SYSTEM] = WIDEVINE_SERVER;
        player.configure({ drm: { servers: servers } });

        var networking = player.getNetworkingEngine && player.getNetworkingEngine();
        if (!networking) return player;
        var types = shaka.net.NetworkingEngine.RequestType;
        networking.registerRequestFilter(function (type, request) {
            if (type !== types.LICENSE) return;
            var headers = licenseHeaders();
            Object.keys(headers).forEach(function (name) {
                request.headers[name] = headers[name];
            });
        });
        networking.registerResponseFilter(function (type, response) {
            if (type !== types.LICENSE) return;
            var license = parseLicenseResponse(response.data);
            if (license) response.data = license;
        });
        return player;
    }

    return {
        WIDEVINE_SERVER: WIDEVINE_SERVER,
        WIDEVINE_CUSTOM_DATA: WIDEVINE_CUSTOM_DATA,
        KEY_SYSTEM: KEY_SYSTEM,
        plan: plan,
        licenseHeaders: licenseHeaders,
        parseLicenseResponse: parseLicenseResponse,
        supported: supported,
        configure: configure
    };
}));
