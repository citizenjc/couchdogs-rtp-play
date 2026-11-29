// The one place that decides what the app may fetch and how redirects go.
//
// Kept free of Electron so node --test covers it: main.js passes net.fetch in.
'use strict';

const MAX_REDIRECTS = 3;
const REDIRECT_STATUS = [301, 302, 303, 307, 308];

function allowed(url) {
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return false;
    }
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname;
    return host === 'rtp.pt' || host.endsWith('.rtp.pt');
}

// RTP's listing pages load their next page with an XHR to /play/bg_l_*. They
// answer a plain request with an empty body, so ask the way the page does.
function headersFor(url, headers) {
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return headers;
    }
    if (!/^\/play\/bg_l_[a-z_]+\/?$/.test(parsed.pathname)) return headers;
    return Object.assign({}, headers, {
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': parsed.origin + '/play/programas'
    });
}

// A redirect used to be refused outright (redirect: 'error'), which broke
// every programme RTP had moved, such as the ZigZag ones. Follow up to three,
// and only to https on rtp.pt: each hop is vetted before it is requested.
async function fetchText(fetchImpl, url, options) {
    options = options || {};
    let target = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        if (!allowed(target)) throw new Error('couchdogs: refusing a URL outside https://rtp.pt');
        const response = await fetchImpl(target, {
            headers: headersFor(target, options.headers || {}),
            cache: 'no-store',
            redirect: 'manual',
            signal: options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined
        });
        if (REDIRECT_STATUS.indexOf(response.status) >= 0) {
            const location = response.headers && response.headers.get('location');
            if (!location) throw new Error('HTTP ' + response.status + ' without a Location');
            let next;
            try {
                next = new URL(location, target).href;
            } catch {
                throw new Error('couchdogs: unreadable redirect');
            }
            target = next;
            continue;
        }
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.text();
    }
    throw new Error('couchdogs: too many redirects');
}

module.exports = { allowed, fetchText, headersFor, MAX_REDIRECTS };
