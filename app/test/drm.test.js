'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const DRM = require('../drm.js');

test('a protected DASH stream goes to shaka with Widevine', () => {
    assert.deepEqual(DRM.plan({
        drm: true,
        hls: '',
        dash: 'https://streaming-vod.rtp.pt/drm-dash/x/manifest.mpd'
    }), {
        kind: 'dash',
        drm: 'widevine',
        url: 'https://streaming-vod.rtp.pt/drm-dash/x/manifest.mpd'
    });
});

test('clear video stays on hls.js and radio stays direct', () => {
    assert.deepEqual(DRM.plan({
        drm: false,
        hls: 'https://streaming-vod.rtp.pt/hls/x/master.m3u8'
    }), {
        kind: 'hls',
        drm: null,
        url: 'https://streaming-vod.rtp.pt/hls/x/master.m3u8'
    });
    assert.equal(DRM.plan({
        drm: false,
        mediaType: 'audio',
        hls: 'https://cdn-ondemand.rtp.pt/x.mp3'
    }).kind, 'direct');
});

test('a protected stream without DASH is FairPlay and keeps the message', () => {
    const plan = DRM.plan({
        drm: true,
        hls: 'https://streaming-vod.rtp.pt/drm-fps/x/master.m3u8'
    });
    assert.equal(plan.kind, 'protected');
    assert.equal(plan.drm, 'fairplay');
});

test('a protected page with no rendition is still protected, not clear', () => {
    assert.equal(DRM.plan({ drm: true, hls: '', dash: '' }).kind, 'protected');
});

test('an empty stream has nothing to play', () => {
    assert.equal(DRM.plan({ drm: false, hls: '', dash: '' }).kind, 'none');
    assert.equal(DRM.plan(null).kind, 'none');
});

test("the licence request carries RTP's static DRMtoday header", () => {
    assert.equal(DRM.WIDEVINE_SERVER, 'https://lic.drmtoday.com/license-proxy-widevine/cenc/');
    assert.equal(DRM.KEY_SYSTEM, 'com.widevine.alpha');
    assert.deepEqual(DRM.licenseHeaders(), { 'x-dt-custom-data': DRM.WIDEVINE_CUSTOM_DATA });
    const json = Buffer.from(DRM.WIDEVINE_CUSTOM_DATA, 'base64').toString('utf8');
    assert.deepEqual(JSON.parse(json), {
        userId: 'purchase',
        sessionId: 'p0',
        merchant: 'mog_rtp'
    });
});

test('the DRMtoday JSON envelope is unwrapped to licence bytes', () => {
    const licence = Buffer.from([0, 1, 2, 250, 255]);
    const body = Buffer.from(JSON.stringify({
        status: 'OK',
        license: licence.toString('base64')
    }));
    assert.deepEqual(Array.from(DRM.parseLicenseResponse(body)), Array.from(licence));
    assert.deepEqual(Array.from(DRM.parseLicenseResponse(body.toString('utf8'))), Array.from(licence));
});

test('a body that is not the DRMtoday envelope is left alone', () => {
    assert.equal(DRM.parseLicenseResponse(Buffer.from([1, 2, 3])), null);
    assert.equal(DRM.parseLicenseResponse('{"status":"KO"}'), null);
    assert.equal(DRM.parseLicenseResponse('not json'), null);
});

test('shaka is pointed at RTP licence service and only licence calls are filtered', () => {
    const filters = {};
    const player = {
        config: null,
        configure(value) { this.config = value; },
        getNetworkingEngine() {
            return {
                registerRequestFilter(fn) { filters.request = fn; },
                registerResponseFilter(fn) { filters.response = fn; }
            };
        }
    };
    const shaka = {
        Player: function () {},
        net: { NetworkingEngine: { RequestType: { MANIFEST: 'manifest', LICENSE: 'license' } } }
    };

    assert.equal(DRM.supported(shaka), true);
    DRM.configure(shaka, player);
    assert.deepEqual(player.config, {
        drm: { servers: { 'com.widevine.alpha': DRM.WIDEVINE_SERVER } }
    });

    const licenseRequest = { headers: {} };
    filters.request('license', licenseRequest);
    assert.equal(licenseRequest.headers['x-dt-custom-data'], DRM.WIDEVINE_CUSTOM_DATA);
    const manifestRequest = { headers: {} };
    filters.request('manifest', manifestRequest);
    assert.deepEqual(manifestRequest.headers, {});

    const licence = Buffer.from([4, 5, 6]);
    const response = {
        data: Buffer.from(JSON.stringify({ license: licence.toString('base64') }))
    };
    filters.response('license', response);
    assert.deepEqual(Array.from(response.data), Array.from(licence));
    const raw = { data: Buffer.from([7, 8]) };
    filters.response('license', raw);
    assert.deepEqual(Array.from(raw.data), [7, 8]);
});

test('stock Electron has no shaka support', () => {
    assert.equal(DRM.supported(null), false);
    assert.equal(DRM.supported({}), false);
});
