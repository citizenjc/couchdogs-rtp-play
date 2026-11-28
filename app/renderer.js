// The app's screens and input. All RTP parsing is in rtp.js; this file only
// paints it, moves the orange focus ring and drives the player.
'use strict';

(function () {
    var RTP = window.RTP;
    var escapeHtml = RTP.escapeHtml;

    // A browser preview with the saved fixtures: /app/?demo=1. Electron always
    // has window.rtp, so this cannot be reached in the real app.
    function demoBridge() {
        var map = {
            'https://www.rtp.pt/play/direto': 'test/fixtures/direto.html',
            'https://www.rtp.pt/play/direto/rtp1': 'test/fixtures/channel-rtp1.html',
            'https://www.rtp.pt/play/direto/rtpmemoria': 'test/fixtures/channel-rtpmemoria.html'
        };
        return {
            get: function (url) {
                if (RTP.legacyUrl('rtp1') === url || RTP.legacyUrl('rtp2') === url) {
                    return Promise.resolve('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nchunklist.m3u8\n');
                }
                var file = map[url];
                if (!file && url.indexOf('/EPG/json/') >= 0) {
                    var id = Number((/\/tv\/(\d+)\//.exec(url) || [])[1]);
                    if (id === 1) file = 'test/fixtures/epg-rtp1.json';
                    if (id === 3) file = 'test/fixtures/epg-rtpacores.json';
                }
                if (!file) return Promise.reject(new Error('demo: no fixture for ' + url));
                return fetch(file).then(function (r) {
                    if (!r.ok) throw new Error('demo: HTTP ' + r.status);
                    return r.text();
                });
            }
        };
    }

    var demo = !window.rtp && /[?&]demo=1(?:&|$)/.test(window.location.search);
    var bridge = window.rtp || (demo ? demoBridge() : {
        // A plain browser has no main process for RTP's CORS-less pages. The
        // layout still runs; live data needs Electron. README explains it.
        get: function (url) {
            return fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }).then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.text();
            });
        }
    });

    var state = {
        screen: 'live',
        channels: [],
        guideKey: null,
        guideDay: 0,
        guideToken: 0,
        channelIndex: 0,
        playerChannel: null,
        playerToken: 0,
        returnScreen: 'live',
        liveEpg: new Map(),
        guideCache: new Map(),
        guidePending: new Map(),
        hls: null,
        overlay: false,
        focused: null,
        todayKey: RTP.datePath(new Date())
    };

    var els = {
        view: document.getElementById('view'),
        nav: document.getElementById('nav'),
        clock: document.getElementById('clock'),
        hints: document.getElementById('hints'),
        player: document.getElementById('player'),
        video: document.getElementById('video'),
        poverlay: document.getElementById('poverlay'),
        pnow: document.getElementById('pnow'),
        pnext: document.getElementById('pnext'),
        pmessage: document.getElementById('pmessage')
    };

    // Keys come from an entity-decoded href, so never build a selector out of
    // one: compare the dataset value the DOM actually holds instead.
    function findByData(selector, name, value) {
        var nodes = els.view.querySelectorAll(selector);
        for (var i = 0; i < nodes.length; i++) {
            if (nodes[i].dataset[name] === value) return nodes[i];
        }
        return null;
    }

    function clockText(date) {
        return new Intl.DateTimeFormat('pt-PT', {
            timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit'
        }).format(date);
    }

    function timeText(date) {
        if (!date) return '';
        return new Intl.DateTimeFormat('pt-PT', {
            timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit'
        }).format(date);
    }

    function rangeText(programme) {
        return programme.end
            ? timeText(programme.start) + '–' + timeText(programme.end)
            : timeText(programme.start);
    }

    // ----- focus -------------------------------------------------------------

    function visible(node) {
        return !!(node && (node.offsetWidth || node.offsetHeight || node.getClientRects().length));
    }

    function focusables() {
        // The player covers the page behind it; only its own message buttons
        // take focus while it is open.
        var scope = state.screen === 'player' ? els.pmessage : document.getElementById('app');
        return Array.prototype.slice.call(scope.querySelectorAll('[data-focus]')).filter(visible);
    }

    function setFocus(node, scroll) {
        var list = focusables();
        if (state.focused) state.focused.classList.remove('focus');
        state.focused = node && list.indexOf(node) >= 0 ? node : null;
        if (!state.focused) return;
        state.focused.classList.add('focus');
        if (scroll !== false) {
            try { state.focused.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* old engine */ }
        }
        if (state.screen === 'guide' && state.focused.dataset.guideKey &&
                state.focused.dataset.guideKey !== state.guideKey) {
            selectGuideChannel(state.focused.dataset.guideKey);
        }
    }

    function firstFocus() {
        var list = focusables();
        return list.length ? list[0] : null;
    }

    function clearFocus() {
        if (state.focused) state.focused.classList.remove('focus');
        state.focused = null;
    }

    function moveFocus(direction) {
        var list = focusables();
        if (!list.length) return;
        var current = state.focused && list.indexOf(state.focused) >= 0 ? state.focused : null;
        if (!current) { setFocus(list[0]); return; }

        var from = current.getBoundingClientRect();
        var fx = from.left + from.width / 2;
        var fy = from.top + from.height / 2;
        var best = null;
        var bestScore = Infinity;

        list.forEach(function (node) {
            if (node === current) return;
            var r = node.getBoundingClientRect();
            var x = r.left + r.width / 2;
            var y = r.top + r.height / 2;
            var dx = x - fx;
            var dy = y - fy;
            var primary;
            var secondary;
            if (direction === 'left') {
                if (dx > -2) return;
                primary = -dx; secondary = Math.abs(dy);
            } else if (direction === 'right') {
                if (dx < 2) return;
                primary = dx; secondary = Math.abs(dy);
            } else if (direction === 'up') {
                if (dy > -2) return;
                primary = -dy; secondary = Math.abs(dx);
            } else {
                if (dy < 2) return;
                primary = dy; secondary = Math.abs(dx);
            }
            var score = primary + secondary * 1.8;
            if (score < bestScore) { bestScore = score; best = node; }
        });

        if (best) setFocus(best);
    }

    function activate(node) {
        if (!node) return;
        if (node.dataset.nav) { showScreen(node.dataset.nav); return; }
        if (node.dataset.action === 'retry') { boot(); return; }
        if (node.dataset.day !== undefined) { setGuideDay(Number(node.dataset.day)); return; }
        if (node.dataset.guideKey) { playChannelByKey(node.dataset.guideKey); return; }
        if (node.dataset.key) { playChannelByKey(node.dataset.key); return; }
        if (node.dataset.paction) { playerAction(node.dataset.paction); return; }
    }

    // ----- hints and navigation ---------------------------------------------

    function setHints(items) {
        els.hints.innerHTML = items.map(function (item) {
            return '<span class="hint"><span class="key">' + escapeHtml(item[0]) +
                '</span>' + escapeHtml(item[1]) + '</span>';
        }).join('');
    }

    function liveHints() {
        setHints([['A / Enter', 'Watch'], ['←↑↓→', 'Move'], ['g', 'Guide'], ['B / Esc', 'Back']]);
    }

    function guideHints() {
        setHints([['A / Enter', 'Watch'], ['← →', 'Day'], ['↑ ↓', 'Channel'], ['B / Esc', 'Live']]);
    }

    function playerHints() {
        setHints([['A / Enter', 'Info'], ['B / Esc', 'Back'], ['LB / RB', 'Channel'], ['1–9', 'Jump']]);
    }

    function messageHints() {
        setHints([['A / Enter', 'Choose'], ['B / Esc', 'Back']]);
    }

    function setNav(name) {
        Array.prototype.forEach.call(els.nav.querySelectorAll('.navchip'), function (chip) {
            chip.classList.toggle('sel', chip.dataset.nav === name);
        });
    }

    // ----- live --------------------------------------------------------------

    function tileHtml(channel) {
        var nextDefault = RTP.hasGuide(channel.key) ? 'Guide…' : (channel.kind === 'radio' ? 'Live radio' : 'Live');
        return '<div class="tile" data-focus data-key="' + escapeHtml(channel.key) + '" role="button">' +
            '<span class="num">' + channel.number + '</span>' +
            '<div class="logo">' + (channel.logo
                ? '<img src="' + escapeHtml(channel.logo) + '" alt="">' : '') + '</div>' +
            '<div class="cname">' + escapeHtml(channel.name) + '</div>' +
            '<div class="now" data-now>' + escapeHtml(channel.current || 'Live') + '</div>' +
            '<div class="next" data-next>' + escapeHtml(nextDefault) + '</div>' +
            '</div>';
    }

    function actionTile(action, title, hint) {
        return '<div class="tile action" data-focus data-action="' + action + '" role="button">' +
            '<div class="cname">' + escapeHtml(title) + '</div>' +
            '<div class="hintline">' + escapeHtml(hint) + '</div></div>';
    }

    function renderLive() {
        state.screen = 'live';
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('live');
        liveHints();

        if (!state.channels.length) { renderOffline(); return; }

        var tv = state.channels.filter(function (c) { return c.kind === 'tv'; });
        var radio = state.channels.filter(function (c) { return c.kind === 'radio'; });
        els.view.innerHTML =
            '<h2 class="group">TV</h2><div class="grid">' + tv.map(tileHtml).join('') + '</div>' +
            (radio.length ? '<h2 class="group">Radio</h2><div class="grid">' + radio.map(tileHtml).join('') + '</div>' : '') +
            '<p class="about">Unofficial app for RTP Play\'s live channels; not made or endorsed by RTP.</p>';

        var keep = state.playerChannel && findByData('[data-key]', 'key', state.playerChannel.key);
        setFocus(keep || els.view.querySelector('[data-key]') || firstFocus(), false);
        hydrateLiveGuides();
    }

    function renderProblem(text) {
        state.screen = 'live';
        setNav('live');
        liveHints();
        els.view.innerHTML =
            '<h2 class="group">RTP Play</h2>' +
            '<p class="note">' + escapeHtml(text) + '</p>' +
            '<div class="grid">' +
            actionTile('retry', 'Try again', 'Fetch the live channel list once more') +
            '</div>' +
            '<p class="about">Unofficial app for RTP Play\'s live channels; not made or endorsed by RTP.</p>';
        setFocus(els.view.querySelector('[data-action="retry"]'), false);
    }

    function renderOffline() {
        renderProblem('The channel list did not answer. Check the network, then try again.');
    }

    function renderChanged() {
        renderProblem('RTP Play\'s page changed, so its channel list could not be read. ' +
            'The app needs an update; try again in case the page loaded only partly.');
    }

    function todayKey() {
        return RTP.datePath(new Date());
    }

    function hydrateLiveGuides() {
        var wanted = state.channels.filter(function (c) { return RTP.hasGuide(c.key); });
        // One request at a time, only once per channel per day. The tiles get
        // their now/next as each answer arrives; nothing blocks the screen.
        (function next(i) {
            if (i >= wanted.length || state.screen === 'player') return;
            var channel = wanted[i];
            var cached = state.liveEpg.get(channel.key);
            if (cached && cached.dateKey === todayKey()) {
                updateTile(channel.key, cached.guide);
                next(i + 1);
                return;
            }
            loadGuide(channel.key, 0).then(function (guide) {
                state.liveEpg.set(channel.key, { dateKey: todayKey(), guide: guide });
                updateTile(channel.key, guide);
            }).catch(function () {
                // Leave the page's own current programme, do not blank the tile.
            }).then(function () { next(i + 1); });
        })(0);
    }

    function updateTile(key, guide) {
        var tile = findByData('[data-key]', 'key', key);
        if (!tile) return;
        var next = RTP.nowNext(guide.programmes, new Date());
        var nowLine = tile.querySelector('[data-now]');
        var nextLine = tile.querySelector('[data-next]');
        if (next.now) nowLine.textContent = timeText(next.now.start) + ' · ' + next.now.name;
        if (next.next) nextLine.textContent = 'Next ' + timeText(next.next.start) + ' · ' + next.next.name;
        else nextLine.textContent = '';
    }

    function refreshLiveTiles() {
        if (todayKey() !== state.todayKey) {
            state.todayKey = todayKey();
            state.liveEpg.clear();
            hydrateLiveGuides();
        }
        state.liveEpg.forEach(function (entry, key) {
            if (entry.dateKey === todayKey()) updateTile(key, entry.guide);
        });
    }

    // ----- guide -------------------------------------------------------------

    function chanRow(channel) {
        return '<div class="chan' + (channel.key === state.guideKey ? ' sel' : '') +
            '" data-focus data-guide-key="' + escapeHtml(channel.key) + '" role="button">' +
            (channel.logo ? '<img src="' + escapeHtml(channel.logo) + '" alt="">' : '') +
            '<span class="cname">' + escapeHtml(channel.name) + '</span>' +
            '<span class="cnum">' + channel.number + '</span></div>';
    }

    function renderGuide() {
        state.screen = 'guide';
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('guide');
        guideHints();

        var withGuide = state.channels.filter(function (c) { return RTP.hasGuide(c.key); });
        if (!withGuide.length) {
            els.view.innerHTML = '<p class="note">The guide is not available. Use Live for the channels.</p>';
            setFocus(firstFocus(), false);
            return;
        }
        if (!state.guideKey || !withGuide.some(function (c) { return c.key === state.guideKey; })) {
            state.guideKey = withGuide[0].key;
        }

        els.view.innerHTML =
            '<div class="tabs">' + [0, 1, 2].map(function (offset) {
                return '<div class="day' + (offset === state.guideDay ? ' sel' : '') +
                    '" data-focus data-day="' + offset + '" role="button">' +
                    escapeHtml(RTP.dayLabel(offset)) + '</div>';
            }).join('') + '</div>' +
            '<div class="guide"><div class="rail">' + withGuide.map(chanRow).join('') + '</div>' +
            '<div class="programmes" id="programmes"><p class="note">Loading guide…</p></div></div>' +
            '<p class="about">Guide from RTP\'s own EPG. Channels without a guide play from Live.</p>';

        var row = findByData('.chan[data-guide-key]', 'guideKey', state.guideKey);
        setFocus(row || firstFocus(), false);
        loadGuidePanel();
    }

    function selectGuideChannel(key) {
        state.guideKey = key;
        Array.prototype.forEach.call(els.view.querySelectorAll('.chan[data-guide-key]'), function (row) {
            row.classList.toggle('sel', row.dataset.guideKey === key);
        });
        loadGuidePanel();
    }

    function setGuideDay(offset) {
        state.guideDay = offset;
        Array.prototype.forEach.call(els.view.querySelectorAll('[data-day]'), function (chip) {
            chip.classList.toggle('sel', Number(chip.dataset.day) === offset);
        });
        loadGuidePanel();
    }

    function loadGuide(key, offset) {
        var day = RTP.addDays(new Date(), offset);
        var dateKey = RTP.datePath(day);
        var cacheKey = key + '|' + dateKey;
        if (state.guideCache.has(cacheKey)) return Promise.resolve(state.guideCache.get(cacheKey));
        if (state.guidePending.has(cacheKey)) return state.guidePending.get(cacheKey);

        var url = RTP.epgUrl(key, day);
        if (!url) return Promise.reject(new Error('no guide for ' + key));

        var pending = bridge.get(url).then(function (text) {
            var guide = RTP.parseEpg(text);
            state.guideCache.set(cacheKey, guide);
            state.guidePending.delete(cacheKey);
            return guide;
        }).catch(function (error) {
            state.guidePending.delete(cacheKey);
            throw error;
        });
        state.guidePending.set(cacheKey, pending);
        return pending;
    }

    // The programme list can outgrow the screen, so its rows take focus too:
    // the arrows then scroll it like the channel rail, and B still leaves.
    function recoverGuideFocus(panel, hadFocus) {
        if (!hadFocus) return;
        var target = panel.querySelector('.prow.current') ||
            panel.querySelector('[data-focus]') ||
            els.view.querySelector('.chan.sel') || firstFocus();
        setFocus(target);
    }

    function loadGuidePanel() {
        var token = ++state.guideToken;
        var panel = document.getElementById('programmes');
        if (!panel || !state.guideKey) return;
        var hadFocus = !!(state.focused && panel.contains(state.focused));
        var key = state.guideKey;
        panel.innerHTML = '<p class="note">Loading guide…</p>';

        loadGuide(key, state.guideDay).then(function (guide) {
            if (token !== state.guideToken) return;
            if (!guide.programmes.length) {
                panel.innerHTML = '<p class="note">No programmes for this day.</p>';
                recoverGuideFocus(panel, hadFocus);
                return;
            }
            var next = RTP.nowNext(guide.programmes, new Date());
            panel.innerHTML = guide.programmes.map(function (programme) {
                return '<div class="prow' + (programme === next.now ? ' current' : '') +
                    '" data-focus data-guide-key="' + escapeHtml(key) + '" role="button">' +
                    '<div class="ptime">' + escapeHtml(rangeText(programme)) + '</div>' +
                    '<div><div class="pname">' + escapeHtml(programme.name) + '</div>' +
                    (programme.description
                        ? '<div class="pdesc">' + escapeHtml(programme.description) + '</div>' : '') +
                    '</div></div>';
            }).join('');
            var current = panel.querySelector('.prow.current');
            if (current) {
                try { current.scrollIntoView({ block: 'center' }); } catch (e) { /* old engine */ }
            }
            recoverGuideFocus(panel, hadFocus);
        }).catch(function () {
            if (token !== state.guideToken) return;
            panel.innerHTML = '<p class="note">The guide is not available right now.</p>';
            recoverGuideFocus(panel, hadFocus);
        });
    }

    // ----- player ------------------------------------------------------------

    function showScreen(name) {
        if (state.screen === 'player') { state.returnScreen = name; }
        if (name === 'guide') renderGuide();
        else renderLive();
    }

    function playChannelByKey(key) {
        var index = state.channels.findIndex(function (c) { return c.key === key; });
        if (index >= 0) openChannel(index);
    }

    function openChannel(index) {
        if (!state.channels.length) return;
        var channel = state.channels[index];
        if (!channel) return;

        if (state.screen !== 'player') state.returnScreen = state.screen;
        state.screen = 'player';
        state.channelIndex = index;
        state.playerChannel = channel;
        var token = ++state.playerToken;

        els.player.classList.add('on');
        els.player.setAttribute('aria-hidden', 'false');
        setNav(null);
        playerHints();
        hideMessage();
        setOverlay(true);
        stopPlayback();
        clearFocus();

        resolveStream(channel).then(function (url) {
            if (token !== state.playerToken) return;
            if (!url) { unavailable(); return; }
            playUrl(url, token);
        }).catch(function () {
            if (token === state.playerToken) unavailable();
        });
    }

    function resolveStream(channel) {
        var legacy = RTP.legacyUrl(channel.key);
        if (legacy) {
            return healthyLegacy(legacy).then(function (ok) {
                return ok && RTP.isStreamUrl(legacy) ? legacy : null;
            });
        }
        return bridge.get(RTP.channelUrl(channel)).then(function (html) {
            var stream = RTP.parseStream(html);
            // The site's RTP1/RTP2 HLS is FairPlay; their DASH is Widevine.
            // This app does not do DRM, so it does not offer them here.
            if (stream.drm || !stream.hls || !RTP.isStreamUrl(stream.hls)) return null;
            return stream.hls;
        });
    }

    function healthyLegacy(url) {
        return bridge.get(url).then(function (text) {
            var playlist = String(text).replace(/^\s+/, '');
            if (playlist.indexOf('#EXTM3U') !== 0) return false;
            if (/EXT-X-KEY:[^\n]*(SAMPLE-AES|com\.apple\.streamingkeydelivery)/i.test(playlist)) return false;
            return true;
        }).catch(function () { return false; });
    }

    function playUrl(url, token) {
        // Last line of defence: the player never loads a host RTP's page did
        // not own, even if a future parser path missed the check.
        if (!RTP.isStreamUrl(url)) {
            showMessage('The stream host changed');
            messageHints();
            return;
        }
        var video = els.video;
        if (window.Hls && window.Hls.isSupported()) {
            var hls = new window.Hls({
                enableWorker: true,
                backBufferLength: 60,
                maxBufferLength: 30
            });
            state.hls = hls;
            hls.on(window.Hls.Events.MANIFEST_PARSED, function () {
                if (token !== state.playerToken) return;
                video.play().catch(function () { /* a key press got us here; nothing else to do */ });
            });
            hls.on(window.Hls.Events.ERROR, function (_event, data) {
                if (token !== state.playerToken || !data || !data.fatal) return;
                unavailable();
            });
            hls.attachMedia(video);
            hls.loadSource(url);
            return;
        }
        if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = url;
            video.play().catch(function () {});
            return;
        }
        unavailable();
    }

    function stopPlayback() {
        if (state.hls) {
            state.hls.destroy();
            state.hls = null;
        }
        try {
            els.video.pause();
            els.video.removeAttribute('src');
            els.video.load();
        } catch (e) { /* nothing playing */ }
    }

    function unavailable() {
        stopPlayback();
        showMessage('This channel is not available right now');
        messageHints();
    }

    function showMessage(text) {
        els.pmessage.classList.add('show');
        els.pmessage.querySelector('h2').textContent = text;
        setFocus(els.pmessage.querySelector('[data-paction="retry"]'), false);
        setOverlay(false);
    }

    function hideMessage() {
        els.pmessage.classList.remove('show');
    }

    function setOverlay(show) {
        state.overlay = !!show;
        els.poverlay.classList.toggle('show', state.overlay);
        if (state.overlay && state.screen === 'player') renderPlayerOverlay();
    }

    function renderPlayerOverlay() {
        var channel = state.playerChannel;
        if (!channel) return;
        var cached = state.liveEpg.get(channel.key);
        if (cached && cached.dateKey === todayKey()) {
            var next = RTP.nowNext(cached.guide.programmes, new Date());
            els.pnow.textContent = channel.name + (next.now ? ' · ' + next.now.name : '');
            els.pnext.textContent = next.next
                ? 'Next ' + timeText(next.next.start) + ' · ' + next.next.name
                : '';
            return;
        }
        els.pnow.textContent = channel.name;
        els.pnext.textContent = channel.kind === 'radio' ? 'Live radio' : 'Live';
        if (RTP.hasGuide(channel.key)) {
            var token = state.playerToken;
            loadGuide(channel.key, 0).then(function (guide) {
                if (token !== state.playerToken || state.playerChannel !== channel) return;
                state.liveEpg.set(channel.key, { dateKey: todayKey(), guide: guide });
                renderPlayerOverlay();
            }).catch(function () { /* leave the channel name */ });
        }
    }

    function playerAction(action) {
        if (action === 'retry') { openChannel(state.channelIndex); return; }
        if (action === 'back') { leavePlayer(); return; }
    }

    function leavePlayer() {
        stopPlayback();
        hideMessage();
        setOverlay(false);
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        state.screen = state.returnScreen || 'live';
        clearFocus();
        if (state.screen === 'guide') renderGuide();
        else renderLive();
    }

    function channelStep(delta) {
        if (!state.channels.length) return;
        var index = (state.channelIndex + delta + state.channels.length) % state.channels.length;
        openChannel(index);
    }

    function jumpToNumber(digit) {
        var n = Number(digit);
        if (!n) return;
        var index = RTP.channelIndexByNumber(state.channels, n);
        if (index >= 0) openChannel(index);
    }

    // ----- input -------------------------------------------------------------

    function ok() {
        if (state.screen === 'player') {
            if (els.pmessage.classList.contains('show')) {
                activate(state.focused);
                return;
            }
            setOverlay(!state.overlay);
            return;
        }
        activate(state.focused);
    }

    function back() {
        if (state.screen === 'player') { leavePlayer(); return; }
        if (state.screen === 'guide') { renderLive(); return; }
        // On Live, B does nothing; the home list is where Back would go.
    }

    document.addEventListener('keydown', function (event) {
        var key = event.key;
        if (state.screen === 'player' && /^[1-9]$/.test(key)) {
            jumpToNumber(key);
            event.preventDefault();
            return;
        }
        if (key === 'ArrowLeft') { moveFocus('left'); event.preventDefault(); }
        else if (key === 'ArrowRight') { moveFocus('right'); event.preventDefault(); }
        else if (key === 'ArrowUp') { moveFocus('up'); event.preventDefault(); }
        else if (key === 'ArrowDown') { moveFocus('down'); event.preventDefault(); }
        else if (key === 'Enter' || key === ' ') { ok(); event.preventDefault(); }
        else if (key === 'Escape' || key === 'Backspace') { back(); event.preventDefault(); }
        else if (key === 'PageUp') { if (state.screen === 'player') channelStep(-1); event.preventDefault(); }
        else if (key === 'PageDown') { if (state.screen === 'player') channelStep(1); event.preventDefault(); }
        else if (key === 'g' || key === 'G') { if (state.screen !== 'player') showScreen('guide'); event.preventDefault(); }
        else if (key === 'l' || key === 'L') { if (state.screen !== 'player') showScreen('live'); event.preventDefault(); }
        else if (key === 'i' || key === 'I') { if (state.screen === 'player') setOverlay(!state.overlay); event.preventDefault(); }
    });

    document.addEventListener('click', function (event) {
        var node = event.target.closest ? event.target.closest('[data-focus]') : null;
        if (!node) return;
        setFocus(node);
        activate(node);
    });

    var gamepad = {
        buttons: new Map(),
        axisDirection: '',
        axisAt: 0
    };

    function buttonDown(index) {
        if (index === 0) ok();
        else if (index === 1) back();
        else if (index === 4) { if (state.screen === 'player') channelStep(-1); }
        else if (index === 5) { if (state.screen === 'player') channelStep(1); }
        else if (index === 12) moveFocus('up');
        else if (index === 13) moveFocus('down');
        else if (index === 14) moveFocus('left');
        else if (index === 15) moveFocus('right');
    }

    function pollGamepads() {
        var pads = navigator.getGamepads ? navigator.getGamepads() : [];
        for (var p = 0; p < pads.length; p++) {
            var pad = pads[p];
            if (!pad) continue;
            for (var b = 0; b < pad.buttons.length; b++) {
                var down = pad.buttons[b].pressed;
                var was = gamepad.buttons.get(b) || false;
                if (down && !was) buttonDown(b);
                gamepad.buttons.set(b, down);
            }
            var x = pad.axes[0] || 0;
            var y = pad.axes[1] || 0;
            var direction = '';
            if (Math.abs(x) > Math.abs(y) && Math.abs(x) > 0.55) direction = x < 0 ? 'left' : 'right';
            else if (Math.abs(y) > 0.55) direction = y < 0 ? 'up' : 'down';
            if (direction) {
                var now = performance.now();
                if (direction !== gamepad.axisDirection || now - gamepad.axisAt > 360) {
                    gamepad.axisDirection = direction;
                    gamepad.axisAt = now;
                    moveFocus(direction);
                }
            } else {
                gamepad.axisDirection = '';
            }
        }
        window.requestAnimationFrame(pollGamepads);
    }

    // ----- start -------------------------------------------------------------

    function tick() {
        els.clock.textContent = clockText(new Date());
        if (state.screen === 'live') refreshLiveTiles();
        if (state.screen === 'player' && state.overlay) renderPlayerOverlay();
    }

    function boot() {
        setHints([['←↑↓→', 'Move'], ['A / Enter', 'Watch']]);
        els.view.innerHTML = '<p class="note">Loading channels…</p>';
        bridge.get(RTP.ORIGIN + '/play/direto').then(function (html) {
            var channels = RTP.parseChannels(html);
            // An answer with no channels is a changed page, not a network
            // failure: saying "check the network" would send the household
            // after the wrong problem.
            if (!channels.length) { renderChanged(); return; }
            state.channels = channels;
            state.todayKey = todayKey();
            renderLive();
        }).catch(function () {
            renderOffline();
        });
    }

    tick();
    setInterval(tick, 15000);
    window.requestAnimationFrame(pollGamepads);
    boot();
})();
