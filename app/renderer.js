// The app's screens and input. All RTP parsing is in rtp.js; this file only
// paints it, moves the orange focus ring and drives the player.
'use strict';

(function () {
    var RTP = window.RTP;
    var escapeHtml = RTP.escapeHtml;
    var T = window.TEXT.t;

    // Favourites and playback positions live in this app's own storage. A
    // browser with storage disabled still gets every screen, just not memory.
    var storage = null;
    try { storage = window.localStorage; } catch (error) { /* no profile */ }
    var profile = window.LocalStore.create(storage);

    function programmeFavouriteKey(path) {
        var slug = RTP.slugOf(path);
        return 'programme:' + (slug || path);
    }

    function channelFavouriteKey(key) {
        return 'channel:' + key;
    }

    function isFavouriteProgramme(path) {
        return profile.isFavourite('programme', programmeFavouriteKey(path));
    }

    function isFavouriteChannel(channel) {
        return !!channel && profile.isFavourite('channel', channelFavouriteKey(channel.key));
    }

    // Episodes are keyed by their own id, which does not change when a
    // programme moves to a new season's p-id.
    function episodeIdOf(path) {
        var m = /\/e(\d+)(?:\/|$)/.exec(String(path || ''));
        return m ? m[1] : '';
    }

    function applyStaticText() {
        Array.prototype.forEach.call(document.querySelectorAll('[data-text]'), function (node) {
            node.textContent = T(node.dataset.text);
        });
    }

    // A browser preview with the saved fixtures: /app/?demo=1. Electron always
    // has window.rtp, so this cannot be reached in the real app.
    function demoBridge() {
        var map = {
            'https://www.rtp.pt/play/direto': 'test/fixtures/direto.html',
            'https://www.rtp.pt/play/direto/rtp1': 'test/fixtures/channel-rtp1.html',
            'https://www.rtp.pt/play/direto/rtpmemoria': 'test/fixtures/channel-rtpmemoria.html',
            'https://www.rtp.pt/play/programas': 'test/fixtures/programas.html',
            'https://www.rtp.pt/play/p16194/e970893/jornal-2': 'test/fixtures/episode-clear.html',
            'https://www.rtp.pt/play/p16194/e970760/jornal-2': 'test/fixtures/episode-drm.html',
            'https://www.rtp.pt/play/p16194/e970480/jornal-2': 'test/fixtures/episode-drm-inline.html',
            'https://www.rtp.pt/play/p16194/e970219/jornal-2': 'test/fixtures/episode-audio.html'
        };
        return {
            get: function (url) {
                if (RTP.legacyUrl('rtp1') === url || RTP.legacyUrl('rtp2') === url) {
                    return Promise.resolve('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nchunklist.m3u8\n');
                }
                var file = map[url];
                if (!file && /^https:\/\/www\.rtp\.pt\/play\/programas\/[a-z0-9-]+\/canal$/.test(url)) {
                    file = 'test/fixtures/programas.html';
                }
                if (!file && /^https:\/\/www\.rtp\.pt\/play\/p\d+\/[a-z0-9-]+\/?$/.test(url)) {
                    file = 'test/fixtures/programme.html';
                }
                if (!file && url.indexOf('/EPG/json/') >= 0) {
                    var id = Number((/\/tv\/(\d+)\//.exec(url) || [])[1]);
                    if (id === 1) file = url.indexOf('/29-11-2026/') >= 0 ?
                        'test/fixtures/epg-rtp1-late.json' : 'test/fixtures/epg-rtp1.json';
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
        guideProgrammes: [],
        guideDetail: null,
        guideFocusIndex: null,
        guideFocusNow: false,
        channelIndex: 0,
        playerChannel: null,
        playerToken: 0,
        returnScreen: 'live',
        liveEpg: new Map(),
        guideCache: new Map(),
        guidePending: new Map(),
        hls: null,
        shaka: null,
        directMedia: false,
        videoStarted: false,
        overlay: false,
        focused: null,
        focusMemory: {},
        lastItem: {},
        holdTabs: false,
        inputKind: 'pad',
        todayKey: RTP.datePath(new Date()),
        playerKind: 'live',
        playerEpisode: null,
        playerDvr: false,
        pendingResume: 0,
        od: {
            loaded: false,
            loading: false,
            categories: [],
            lists: {},
            category: 'recent',
            programmes: [],
            letter: 'All',
            programme: null,
            programmeKey: '',
            episodeKey: '',
            focusCat: '',
            focusFirstEpisode: false,
            focusMore: false,
            focusEpisode: '',
            moreBusy: false,
            moreError: false,
            pendingCategory: '',
            searchQuery: '',
            searchBusy: false,
            searchError: false,
            focusSearchResult: false,
            landAtTop: false,
            token: 0
        }
    };

    var els = {
        view: document.getElementById('view'),
        nav: document.getElementById('nav'),
        backchip: document.getElementById('backchip'),
        clock: document.getElementById('clock'),
        hints: document.getElementById('hints'),
        player: document.getElementById('player'),
        video: document.getElementById('video'),
        poverlay: document.getElementById('poverlay'),
        pnow: document.getElementById('pnow'),
        pnext: document.getElementById('pnext'),
        pscrub: document.getElementById('pscrub'),
        pmessage: document.getElementById('pmessage'),
        pcontrols: document.getElementById('pcontrols'),
        toast: document.getElementById('toast')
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
            ? timeText(programme.start) + ' - ' + timeText(programme.end)
            : timeText(programme.start);
    }

    // ----- focus -------------------------------------------------------------

    function visible(node) {
        return !!(node && (node.offsetWidth || node.offsetHeight || node.getClientRects().length));
    }

    function focusables() {
        // The player covers the page behind it. A message owns focus; with no
        // message only the visible playback controls are reachable.
        var scope;
        if (state.screen === 'player') {
            if (els.pmessage.classList.contains('show')) scope = els.pmessage;
            else if (state.overlay) scope = els.poverlay;
            else return [];
        } else {
            scope = document.getElementById('app');
        }
        return Array.prototype.slice.call(scope.querySelectorAll('[data-focus]')).filter(visible);
    }

    // The tab row is the way into every screen. While the viewer is moving
    // along it (holdTabs), a screen that finishes loading must not pull focus
    // into its content: it only notes where focus would have gone, and the
    // Down press lands there unless the viewer left an item for the tabs.
    function currentTab() {
        return els.nav.querySelector('.navchip.sel') || els.nav.querySelector('.navchip');
    }

    function rememberItem(node, list, force) {
        var region = regionOf(node);
        var peers = list.filter(function (item) { return regionOf(item) === region; });
        var index = peers.indexOf(node);
        if (index < 0) return;
        if (force || !state.lastItem[state.screen]) {
            state.lastItem[state.screen] = { region: region, index: index };
        }
    }

    function setFocus(node, scroll) {
        var list = focusables();
        if (state.holdTabs && node && state.screen !== 'player' && regionOf(node) !== 'nav') {
            rememberItem(node, list, false);
            node = currentTab();
            scroll = false;
        }
        if (state.focused) {
            state.focused.classList.remove('focus');
            // A search box keeps the caret only while it has the focus ring;
            // otherwise a letter typed on a card would land in a hidden input.
            if (state.focused.dataset && state.focused.dataset.searchinput !== undefined &&
                    state.focused !== node) {
                state.focused.blur();
            }
        }
        state.focused = node && list.indexOf(node) >= 0 ? node : null;
        if (!state.focused) return;
        state.focused.classList.add('focus');
        if (state.focused.dataset && state.focused.dataset.searchinput !== undefined) {
            try { state.focused.focus({ preventScroll: true }); } catch (e) { /* old engine */ }
        }
        var region = regionOf(state.focused);
        var peers = list.filter(function (item) { return regionOf(item) === region; });
        var index = peers.indexOf(state.focused);
        if (index >= 0) state.focusMemory[region] = index;
        if (state.screen === 'guide' && region === 'programmes') {
            state.guideRowMemory = { key: state.guideKey, day: state.guideDay, node: state.focused.dataset.guideProgramme };
        }
        if (scroll !== false && state.focused.dataset.day !== undefined) {
            showDayChip(Number(state.focused.dataset.day), false);
        } else if (scroll !== false) {
            try { state.focused.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* old engine */ }
        }
        if (state.screen === 'guide' && state.focused.dataset.guideKey &&
                state.focused.dataset.guideKey !== state.guideKey) {
            selectGuideChannel(state.focused.dataset.guideKey);
        }
        if (state.screen === 'ondemand') maybeLoadMore();
        else if (state.screen === 'programme') maybeLoadMoreEpisodes();
    }

    function firstFocus() {
        var list = focusables();
        return list.length ? list[0] : null;
    }

    function clearFocus() {
        if (state.focused) state.focused.classList.remove('focus');
        state.focused = null;
    }

    // Focusable items belong to a named region (nav, live, days, channels,
    // programmes, odCategories, odLetters, odGrid, seasons, episodes,
    // actions, player). Arrows stay in the region first; only at its edge do
    // they move to the region next to it and land on the nearest item, or the
    // item last focused there.
    function regionOf(node) {
        return node && node.dataset && node.dataset.region ? node.dataset.region : 'main';
    }

    // Distance along the axis perpendicular to a move. Overlapping spans have
    // no gap: a full-width episode row overlaps a narrow chip even when their
    // centres are far apart, and overlap must beat centre distance.
    function crossGap(from, rect, horizontal) {
        if (horizontal) {
            if (rect.top >= from.bottom) return rect.top - from.bottom;
            if (from.top >= rect.bottom) return from.top - rect.bottom;
            return 0;
        }
        if (rect.left >= from.right) return rect.left - from.right;
        if (from.left >= rect.right) return from.left - rect.right;
        return 0;
    }

    function directionalInfo(from, rect, direction) {
        var fx = from.left + from.width / 2;
        var fy = from.top + from.height / 2;
        var dx = (rect.left + rect.width / 2) - fx;
        var dy = (rect.top + rect.height / 2) - fy;
        var primary;
        var secondary;
        var cross;
        if (direction === 'left' || direction === 'right') {
            if (direction === 'left') {
                if (dx > -2) return null;
                primary = -dx;
            } else {
                if (dx < 2) return null;
                primary = dx;
            }
            cross = from.top < rect.bottom && from.bottom > rect.top;
            secondary = cross ? 0 : crossGap(from, rect, true);
        } else {
            if (direction === 'up') {
                if (dy > -2) return null;
                primary = -dy;
            } else {
                if (dy < 2) return null;
                primary = dy;
            }
            cross = from.left < rect.right && from.right > rect.left;
            secondary = cross ? 0 : crossGap(from, rect, false);
        }
        return { primary: primary, secondary: secondary, cross: cross, score: primary + secondary * 1.8 };
    }

    function scanDirection(current, nodes, direction, requireCross) {
        var from = current.getBoundingClientRect();
        var best = null;
        var bestScore = Infinity;
        nodes.forEach(function (node) {
            if (node === current) return;
            var info = directionalInfo(from, node.getBoundingClientRect(), direction);
            if (!info || (requireCross && !info.cross)) return;
            if (info.score < bestScore) { bestScore = info.score; best = node; }
        });
        return best;
    }

    function landingIn(current, members, direction) {
        var region = regionOf(members[0]);
        if (state.screen === 'guide' && region === 'programmes') {
            // Into a channel's programme list: the row the viewer last had in
            // this very list, else the one on air, else the first. Never the
            // row beside the rail item, nor a position remembered from
            // another channel or day.
            var memory = state.guideRowMemory;
            if (memory && memory.key === state.guideKey && memory.day === state.guideDay) {
                var remembered = members.filter(function (node) {
                    return node.dataset.guideProgramme === memory.node;
                })[0];
                if (remembered) return remembered;
            }
            return members.filter(function (node) { return node.classList.contains('current'); })[0] || members[0];
        }
        var remembered = state.focusMemory[region];
        if (remembered != null && members[remembered]) return members[remembered];
        var from = current.getBoundingClientRect();
        var best = members[0] || null;
        var bestCross = Infinity;
        members.forEach(function (node) {
            var rect = node.getBoundingClientRect();
            var cross = crossGap(from, rect, direction === 'left' || direction === 'right');
            if (cross < bestCross) { bestCross = cross; best = node; }
        });
        return best;
    }

    var REGION_NEIGHBORS = {
        channels: { right: ['programmes'] },
        programmes: { left: ['channels'] },
        odGrid: { left: ['odCategories'] },
        odCategories: { right: ['odGrid'] }
    };

    function navChips() {
        return Array.prototype.slice.call(els.nav.querySelectorAll('.navchip'));
    }

    // Down from a tab goes back to the item the viewer left on this screen.
    function enterContent() {
        state.holdTabs = false;
        var list = focusables().filter(function (node) { return regionOf(node) !== 'nav'; });
        var memory = state.lastItem[state.screen];
        var target = null;
        if (memory) {
            var peers = list.filter(function (node) { return regionOf(node) === memory.region; });
            if (peers.length) target = peers[Math.min(memory.index, peers.length - 1)];
        }
        setFocus(target || list[0] || null);
    }

    // Left and Right on the tab row change screen at once: the content follows
    // focus, and focus stays on the tab so the next press keeps going.
    function switchTab(chip) {
        showScreen(chip.dataset.nav, true);
        setFocus(chip, false);
    }

    function moveOnTabs(current, direction) {
        if (direction === 'down') { enterContent(); return; }
        if (direction === 'up') return;
        var chips = navChips();
        var next = chips[chips.indexOf(current) + (direction === 'left' ? -1 : 1)];
        if (next) switchTab(next);
    }

    var TWO_COLUMN = { odGrid: true, odCategories: true, channels: true, programmes: true };

    function moveFocus(direction) {
        var list = focusables();
        if (!list.length) return;
        var current = state.focused && list.indexOf(state.focused) >= 0 ? state.focused : null;
        if (!current) { setFocus(list[0]); return; }
        if (state.screen !== 'player' && regionOf(current) === 'nav') {
            moveOnTabs(current, direction);
            return;
        }
        state.holdTabs = false;

        var region = regionOf(current);
        // Left and Right along the day chips change the day: the programmes
        // follow focus, as the tabs do.
        if (state.screen === 'guide' && region === 'days' && (direction === 'left' || direction === 'right')) {
            var days = list.filter(function (node) { return regionOf(node) === 'days'; });
            var step = days[days.indexOf(current) + (direction === 'left' ? -1 : 1)];
            if (step) {
                setFocus(step);
                setGuideDay(Number(step.dataset.day));
            }
            return;
        }
        var same = list.filter(function (node) {
            return node !== current && regionOf(node) === region;
        });
        var best = scanDirection(current, same, direction, false);
        if (best) { setFocus(best); return; }

        // Known neighbours come first. This is what makes the Guide a grid:
        // Right from any channel row enters the programme list even when the
        // list is shorter than the rail.
        var preferred = REGION_NEIGHBORS[region] && REGION_NEIGHBORS[region][direction];
        if (preferred) {
            for (var i = 0; i < preferred.length; i++) {
                var members = list.filter(function (node) { return regionOf(node) === preferred[i]; });
                if (members.length) {
                    setFocus(landingIn(current, members, direction));
                    return;
                }
            }
        }

        var others = list.filter(function (node) { return regionOf(node) !== region; });
        var horizontal = direction === 'left' || direction === 'right';
        var next = null;
        if (!horizontal && TWO_COLUMN[region]) {
            // Up and Down in one column of a two-column screen stay in it: the
            // nearest focusable of the other column (the rail beside the
            // grid) is not "above" or "below". Past the end of a list that is
            // still loading, Down asks for more instead. Only the tabs are
            // reachable from above.
            var column = others.filter(function (node) {
                var other = regionOf(node);
                if (direction === 'up' && other === 'nav') return true;
                return !TWO_COLUMN[other] && other !== 'nav' && node.getBoundingClientRect().left < current.getBoundingClientRect().right &&
                    node.getBoundingClientRect().right > current.getBoundingClientRect().left;
            });
            next = scanDirection(current, column, direction, true);
            if (!next && direction === 'down' && state.screen === 'ondemand') maybeLoadMore();
        } else {
            // Content regions come before the tab row: a move back up (or
            // down) must reach the list it came from even when the tabs score
            // nearer, or that list becomes unreachable. A region that lies
            // directly above or below comes first, then the nearest one.
            var content = others.filter(function (node) { return regionOf(node) !== 'nav'; });
            next = scanDirection(current, content, direction, true);
            if (!next && !horizontal) next = scanDirection(current, content, direction, false);
            if (!next) next = scanDirection(current, others, direction, true);
            if (!next && !horizontal) next = scanDirection(current, others, direction, false);
        }
        if (!next) return;
        // Up past the first row lands on the tab of this screen, not on
        // whichever tab is geometrically nearest.
        if (regionOf(next) === 'nav') {
            rememberItem(current, list, true);
            setFocus(currentTab());
            return;
        }
        var otherRegion = regionOf(next);
        var otherMembers = list.filter(function (node) { return regionOf(node) === otherRegion; });
        setFocus(landingIn(current, otherMembers, direction) || next);
    }

    // LB/RB move about one screen in a list or grid, staying in the same
    // column where possible. At the end they fall back to a normal move, so
    // the next region is still reachable.
    function pageMove(direction) {
        var list = focusables();
        if (!list.length) return;
        var current = state.focused && list.indexOf(state.focused) >= 0 ? state.focused : null;
        if (!current) { setFocus(list[0]); return; }
        var region = regionOf(current);
        if (region === 'nav') { moveFocus(direction); return; }
        var peers = list.filter(function (node) { return regionOf(node) === region; });
        if (peers.length < 2) { moveFocus(direction); return; }

        var from = current.getBoundingClientRect();
        var distance = Math.max(12 * window.innerHeight / 100, els.view.clientHeight * 0.75);
        var best = null;
        var bestScore = Infinity;
        peers.forEach(function (node) {
            if (node === current) return;
            var rect = node.getBoundingClientRect();
            var dx = (rect.left + rect.width / 2) - (from.left + from.width / 2);
            var dy = (rect.top + rect.height / 2) - (from.top + from.height / 2);
            if (direction === 'down' && dy < distance * 0.35) return;
            if (direction === 'up' && dy > -distance * 0.35) return;
            var forward = direction === 'down' ? dy : -dy;
            var score = Math.abs(forward - distance) + Math.abs(dx) * 0.6;
            if (score < bestScore) { bestScore = score; best = node; }
        });
        if (best) setFocus(best);
        else moveFocus(direction);
    }

    function activate(node) {
        if (!node) return;
        if (node.dataset.nav) {
            // A tap opens the screen; A on the focused tab steps into it.
            if (state.inputKind === 'pointer') showScreen(node.dataset.nav);
            else enterContent();
            return;
        }
        state.holdTabs = false;
        if (node.dataset.action === 'retry') { boot(); return; }
        if (node.dataset.action === 'odretry') { retryOndemand(); return; }
        if (node.dataset.action === 'odretryprogramme') { openProgramme(state.od.programmeKey); return; }
        if (node.dataset.action === 'odback') { cancelOndemandWait(); renderOndemand(); return; }
        if (node.dataset.odsearch !== undefined) { runSearch(state.od.searchQuery); return; }
        if (node.dataset.odsearchretry !== undefined) { runSearch(state.od.searchQuery); return; }
        if (node.dataset.action === 'odbacklive') { cancelOndemandWait(); renderLive(); return; }
        if (node.dataset.action === 'guidedetailback') { closeGuideDetails(); return; }
        if (node.dataset.odcat !== undefined) { selectOdCategory(node.dataset.odcat); return; }
        if (node.dataset.odletter !== undefined) { selectOdLetter(node.dataset.odletter); return; }
        if (node.dataset.odseason !== undefined) {
            state.od.focusFirstEpisode = true;
            openProgramme(node.dataset.odseason);
            return;
        }
        if (node.dataset.odmore !== undefined) { loadMoreEpisodes(); return; }
        if (node.dataset.odfavourite !== undefined) { toggleProgrammeFavourite(); return; }
        if (node.dataset.odloadmore !== undefined) { loadMoreList(); return; }
        if (node.dataset.odprogramme) { openProgramme(node.dataset.odprogramme); return; }
        if (node.dataset.odeepisode) { playEpisode(node.dataset.odeepisode); return; }
        if (node.dataset.day !== undefined) { setGuideDay(Number(node.dataset.day)); return; }
        if (node.dataset.guideProgramme !== undefined) {
            activateGuideProgramme(Number(node.dataset.guideProgramme));
            return;
        }
        if (node.dataset.guideKey) { playChannelByKey(node.dataset.guideKey); return; }
        if (node.dataset.key) { playChannelByKey(node.dataset.key); return; }
        if (node.dataset.paction) { playerAction(node.dataset.paction); return; }
    }

    // ----- hints and navigation ---------------------------------------------

    // One level back exists on a programme page and on a Guide programme's
    // details. The three top-level screens have none: leaving the app from
    // touch is the console's own menu badge.
    function canGoBack() {
        if (state.screen === 'programme') return true;
        if (state.screen === 'guide' && state.guideDetail) return true;
        return false;
    }

    function updateBackChip() {
        els.backchip.classList.toggle('on', canGoBack());
        els.player.classList.toggle('ovl', state.overlay);
        els.player.classList.toggle('msg', els.pmessage.classList.contains('show'));
    }

    function setHints(items) {
        updateBackChip();
        els.hints.innerHTML = items.map(function (item) {
            return '<span class="hint"><span class="key">' + escapeHtml(item[0]) +
                '</span>' + escapeHtml(item[1]) + '</span>';
        }).join('');
    }

    var toastTimer = null;

    function showToast(text, ms) {
        if (toastTimer) clearTimeout(toastTimer);
        els.toast.textContent = text;
        els.toast.classList.add('show');
        toastTimer = setTimeout(function () {
            toastTimer = null;
            els.toast.classList.remove('show');
        }, ms || 3000);
    }

    var quitArmedUntil = 0;

    function quitApp() {
        if (bridge.quit) bridge.quit().catch(function () { /* the window is going */ });
        else showToast(T('exit.quit'), 1500);
    }

    // Back on Live ends the app. A first press warns, a second within three
    // seconds quits, so a stray press does not leave the household at Home.
    function confirmQuit() {
        var now = Date.now();
        if (now < quitArmedUntil) { quitApp(); return; }
        quitArmedUntil = now + 3000;
        showToast(T('exit.confirm'), 3000);
    }

    function liveHints() {
        setHints([['A', T('hint.watch')], ['←↑↓→', T('hint.move')], ['LB / RB', T('hint.page')], ['B', T('hint.quit')]]);
    }

    function guideHints() {
        setHints([['A', T('hint.guideOpen')], ['←↑↓→', T('hint.move')], ['LT / RT', T('hint.day')],
            ['LB / RB', T('hint.page')], ['B', T('hint.live')]]);
    }

    function playerHints() {
        if (state.playerKind === 'ondemand') {
            setHints([['A', T('hint.playPause')], ['← →', T('hint.seek')], ['Y', T('hint.info')], ['B', T('hint.back')]]);
            return;
        }
        if (state.playerDvr) {
            setHints([['A', T('hint.info')], ['← →', T('hint.seek')], ['LB / RB', T('hint.channel')], ['B', T('hint.back')]]);
            return;
        }
        setHints([['A', T('hint.info')], ['LB / RB', T('hint.channel')], ['B', T('hint.back')]]);
    }

    function ondemandHints() {
        setHints([['A', T('hint.open')], ['←↑↓→', T('hint.move')], ['LB / RB', T('hint.page')], ['B', T('hint.live')]]);
    }

    function programmeHints() {
        setHints([['A', T('hint.choose')], ['←↑↓→', T('hint.move')], ['LB / RB', T('hint.page')], ['B', T('hint.programmes')]]);
    }

    function messageHints() {
        setHints([['A', T('hint.choose')], ['B', T('hint.back')]]);
    }

    function setNav(name) {
        updateBackChip();
        els.view.classList.remove('fill');
        var section = name === 'programme' ? 'ondemand' : name;
        Array.prototype.forEach.call(els.nav.querySelectorAll('.navchip'), function (chip) {
            chip.classList.toggle('sel', chip.dataset.nav === section);
        });
    }

    // ----- live --------------------------------------------------------------

    function tileHtml(channel) {
        var nextDefault = RTP.hasGuide(channel.key) ? T('live.guideNext') :
            (channel.kind === 'radio' ? T('live.radio') : T('live.live'));
        var on = isFavouriteChannel(channel);
        return '<div class="tile" data-focus data-region="live" data-key="' + escapeHtml(channel.key) + '" role="button">' +
            '<span class="favstar' + (on ? ' on' : '') + '" data-favchannel="' + escapeHtml(channel.key) +
            '" role="button" aria-label="' + escapeHtml(on ? T('fav.channelRemove') : T('fav.channelAdd')) +
            '">' + (on ? '★' : '☆') + '</span>' +
            '<span class="num">' + channel.number + '</span>' +
            '<div class="logo">' + (channel.logo
                ? '<img src="' + escapeHtml(channel.logo) + '" alt="">' : '') + '</div>' +
            '<div class="cname">' + escapeHtml(channel.name) + '</div>' +
            '<div class="now" data-now>' + escapeHtml(channel.current || T('live.live')) + '</div>' +
            '<div class="next" data-next>' + escapeHtml(nextDefault) + '</div>' +
            '</div>';
    }

    function liveFavouritesHtml() {
        var favourites = state.channels.filter(isFavouriteChannel);
        if (!favourites.length) return '';
        return '<h2 class="group">' + T('live.favourites') + '</h2><div class="grid">' +
            favourites.map(tileHtml).join('') + '</div>';
    }

    // Marking a channel from its card must show or drop the Favoritos row at
    // once. Only that row is repainted; the tile the viewer was on stays, and
    // its focus with it. If the focused tile was in the row being replaced,
    // focus returns to the same channel (in the row or in its own group).
    function refreshLiveFavourites() {
        if (state.screen !== 'live') return;
        var focused = state.focused;
        var focusedKey = focused && focused.dataset ? focused.dataset.key : '';
        var inRow = !!(focused && focused.closest && focused.closest('#livefavourites'));
        var section = document.getElementById('livefavourites');
        var html = liveFavouritesHtml();
        if (!html) {
            if (section) section.remove();
            if (inRow && focusedKey) {
                var gone = findByData('[data-key]', 'key', focusedKey);
                if (gone) setFocus(gone, false);
            }
            return;
        }
        if (!section) {
            section = document.createElement('section');
            section.id = 'livefavourites';
            els.view.insertBefore(section, els.view.firstChild);
        }
        section.innerHTML = html;
        if (inRow && focusedKey) {
            var keep = findByData('#livefavourites [data-key]', 'key', focusedKey) ||
                findByData('[data-key]', 'key', focusedKey);
            if (keep) setFocus(keep, false);
        }
        refreshLiveTiles();
    }

    function actionTile(action, title, hint) {
        return '<div class="tile action" data-focus data-region="actions" data-action="' + action + '" role="button">' +
            '<div class="cname">' + escapeHtml(title) + '</div>' +
            '<div class="hintline">' + escapeHtml(hint) + '</div></div>';
    }

    function renderLive() {
        state.screen = 'live';
        quitArmedUntil = 0;
        cancelOndemandWait();
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('live');
        liveHints();

        if (!state.channels.length) { renderOffline(); return; }

        var tv = state.channels.filter(function (c) { return c.kind === 'tv'; });
        var radio = state.channels.filter(function (c) { return c.kind === 'radio'; });
        var favourites = liveFavouritesHtml();
        els.view.innerHTML =
            (favourites ? '<section id="livefavourites">' + favourites + '</section>' : '') +
            '<h2 class="group">' + T('group.tv') + '</h2><div class="grid">' + tv.map(tileHtml).join('') + '</div>' +
            (radio.length ? '<h2 class="group">' + T('group.radio') + '</h2><div class="grid">' +
                radio.map(tileHtml).join('') + '</div>' : '');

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
            actionTile('retry', T('action.tryAgain'), T('hint.fetchLive')) +
            '</div>';
        setFocus(els.view.querySelector('[data-action="retry"]'), false);
    }

    function renderOffline() {
        renderProblem(T('error.channelsOffline'));
    }

    function renderChanged() {
        renderProblem(T('error.channelsChanged'));
    }

    function todayKey() {
        return RTP.datePath(RTP.broadcastDate(new Date()));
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

    function tilesForKey(key) {
        return Array.prototype.filter.call(els.view.querySelectorAll('[data-key]'), function (node) {
            return node.dataset.key === key;
        });
    }

    // A channel can be in the Favoritos row and its own group at once. Both
    // tiles are the same channel, so both get its now/next.
    function updateTile(key, guide) {
        var tiles = tilesForKey(key);
        if (!tiles.length) return;
        var next = RTP.nowNext(guide.programmes, new Date());
        var nowText = next.now ? timeText(next.now.start) + ' · ' + next.now.name : '';
        var nextText = next.next
            ? T('live.next') + ' ' + timeText(next.next.start) + ' · ' + next.next.name : '';
        tiles.forEach(function (tile) {
            var nowLine = tile.querySelector('[data-now]');
            var nextLine = tile.querySelector('[data-next]');
            if (nowLine && nowText) nowLine.textContent = nowText;
            if (nextLine) nextLine.textContent = nextText;
        });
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
            '" data-focus data-region="channels" data-guide-key="' + escapeHtml(channel.key) + '" role="button">' +
            (channel.logo ? '<img src="' + escapeHtml(channel.logo) + '" alt="">' : '') +
            '<span class="cname">' + escapeHtml(channel.name) + '</span>' +
            '<span class="cnum">' + channel.number + '</span></div>';
    }

    // The guide reaches back a week (RTP keeps a week of "watch again") and a
    // couple of days ahead.
    var GUIDE_PAST = 7;
    var GUIDE_AHEAD = 2;

    function guideDayLabel(offset) {
        if (offset === 0) return T('day.today');
        if (offset === -1) return T('day.yesterday');
        // pt-PT's "short" weekday is the whole word ("segunda, 30/11"), which a
        // chip cuts short; the first three letters ("seg 30/11") always fit.
        var parts = {};
        new Intl.DateTimeFormat('pt-PT', {
            timeZone: 'Europe/Lisbon', weekday: 'long', day: 'numeric', month: 'numeric'
        }).formatToParts(RTP.addDays(RTP.broadcastDate(new Date()), offset)).forEach(function (part) {
            parts[part.type] = part.value;
        });
        return parts.weekday.slice(0, 3) + ' ' + parts.day + '/' + parts.month;
    }

    function dayOffsets() {
        var offsets = [];
        for (var offset = -GUIDE_PAST; offset <= GUIDE_AHEAD; offset++) offsets.push(offset);
        return offsets;
    }

    // The day strip is as wide as a whole number of chips and always scrolls
    // by whole chips, so no chip is ever cut at either edge.
    function dayPitch(strip) {
        var chips = strip.querySelectorAll('.day');
        return chips.length > 1
            ? chips[1].getBoundingClientRect().left - chips[0].getBoundingClientRect().left : 0;
    }

    function fitDayStrip() {
        var strip = els.view.querySelector('.tabs');
        if (!strip) return;
        var pitch = dayPitch(strip);
        var first = strip.querySelector('.day');
        if (!pitch || !first) return;
        var room = first.offsetLeft;
        var gap = pitch - first.getBoundingClientRect().width;
        strip.style.width = '';
        var count = Math.max(1, Math.floor((strip.clientWidth - 2 * room + gap) / pitch));
        strip.style.width = (count * pitch - gap + 2 * room) + 'px';
        strip.dataset.count = String(count);
    }

    function showDayChip(offset, center) {
        var chip = dayChip(offset);
        var strip = chip && chip.parentNode;
        if (!strip) return;
        var pitch = dayPitch(strip);
        var count = Number(strip.dataset.count) || 1;
        var total = strip.querySelectorAll('.day').length;
        var index = offset + GUIDE_PAST;
        var first = Math.round(strip.scrollLeft / pitch);
        if (center) first = index - Math.floor(count / 2);
        else if (index < first) first = index;
        else if (index >= first + count) first = index - count + 1;
        first = Math.max(0, Math.min(first, total - count));
        strip.scrollLeft = first * pitch;
    }

    function dayChip(offset) {
        return findByData('[data-day]', 'day', String(offset));
    }

    function renderGuide() {
        state.screen = 'guide';
        state.guideFocusNow = state.guideFocusIndex == null;
        cancelOndemandWait();
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('guide');
        guideHints();

        var withGuide = state.channels.filter(function (c) { return RTP.hasGuide(c.key); });
        if (!withGuide.length) {
            els.view.innerHTML = '<p class="note">' + escapeHtml(T('error.guideUnavailable')) + '</p>';
            setFocus(firstFocus(), false);
            return;
        }
        if (!state.guideKey || !withGuide.some(function (c) { return c.key === state.guideKey; })) {
            state.guideKey = withGuide[0].key;
        }

        els.view.innerHTML =
            '<div class="tabs">' + dayOffsets().map(function (offset) {
                return '<div class="day' + (offset === state.guideDay ? ' sel' : '') +
                    '" data-focus data-region="days" data-day="' + offset + '" role="button">' +
                    escapeHtml(guideDayLabel(offset)) + '</div>';
            }).join('') + '</div>' +
            '<div class="guide"><div class="rail">' + withGuide.map(chanRow).join('') + '</div>' +
            '<div class="programmes" id="programmes"><p class="note">' +
            escapeHtml(T('loading.guide')) + '</p></div></div>' +
            '<p class="about">' + escapeHtml(T('guide.about')) + '</p>';

        var row = findByData('.chan[data-guide-key]', 'guideKey', state.guideKey);
        setFocus(row || firstFocus(), false);
        fitDayStrip();
        showDayChip(state.guideDay, true);
        // A finger or wheel may leave the strip between chips: settle on one.
        var settle = null;
        els.view.querySelector('.tabs').addEventListener('scroll', function (event) {
            var strip = event.currentTarget;
            clearTimeout(settle);
            settle = setTimeout(function () {
                var pitch = dayPitch(strip);
                if (pitch && Math.abs(strip.scrollLeft / pitch - Math.round(strip.scrollLeft / pitch)) > 0.01) {
                    strip.scrollLeft = Math.round(strip.scrollLeft / pitch) * pitch;
                }
            }, 150);
        });
        loadGuidePanel();
    }

    function selectGuideChannel(key) {
        state.guideKey = key;
        state.guideFocusIndex = null;
        state.guideFocusNow = false;
        Array.prototype.forEach.call(els.view.querySelectorAll('.chan[data-guide-key]'), function (row) {
            row.classList.toggle('sel', row.dataset.guideKey === key);
        });
        loadGuidePanel();
    }

    function setGuideDay(offset) {
        state.guideDay = offset;
        state.guideFocusIndex = null;
        state.guideFocusNow = false;
        Array.prototype.forEach.call(els.view.querySelectorAll('[data-day]'), function (chip) {
            chip.classList.toggle('sel', Number(chip.dataset.day) === offset);
        });
        showDayChip(offset, false);
        loadGuidePanel();
    }

    // LT / RT, or [ and ], change the day from anywhere in the Guide.
    function stepGuideDay(delta) {
        if (state.screen !== 'guide') return;
        var next = state.guideDay + delta;
        if (next < -GUIDE_PAST || next > GUIDE_AHEAD) return;
        setGuideDay(next);
    }

    // A programme that has finished, as opposed to the one on air or one to come.
    function guideProgrammeIsPast(programme) {
        return programme.start < new Date() && !guideProgrammeIsNow(programme);
    }

    function loadGuide(key, offset) {
        var day = RTP.addDays(RTP.broadcastDate(new Date()), offset);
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

    function guideProgrammeIsNow(programme) {
        var next = RTP.nowNext(state.guideProgrammes, new Date());
        return programme === next.now;
    }

    function activateGuideProgramme(index) {
        var programme = state.guideProgrammes[index];
        if (!programme) return;
        if (guideProgrammeIsNow(programme)) {
            state.guideFocusIndex = index;
            playChannelByKey(state.guideKey);
            return;
        }
        // A finished one that RTP lets the viewer watch again plays its
        // episode; anything else shows its details.
        if (guideProgrammeIsPast(programme) && programme.watchAgain) {
            state.guideFocusIndex = index;
            playEpisode(programme.watchAgain, { fromGuide: true, title: programme.name, date: dateText(programme.start) });
            return;
        }
        showGuideDetails(programme, index);
    }

    function dateText(date) {
        return new Intl.DateTimeFormat('pt-PT', {
            timeZone: 'Europe/Lisbon', day: 'numeric', month: 'short', year: 'numeric'
        }).format(date);
    }

    function showGuideDetails(programme, index) {
        state.guideDetail = { programme: programme, index: index };
        updateBackChip();
        var panel = document.getElementById('programmes');
        if (!panel) return;
        panel.innerHTML =
            '<div class="gdetail">' +
            '<h3>' + escapeHtml(T('guide.details')) + '</h3>' +
            '<div class="gtime">' + escapeHtml(rangeText(programme)) + '</div>' +
            '<div class="gname">' + escapeHtml(programme.name) + '</div>' +
            (programme.description
                ? '<p class="gdesc">' + escapeHtml(programme.description) + '</p>' : '') +
            (guideProgrammeIsPast(programme)
                ? '<p class="gdesc">' + escapeHtml(T('guide.noReplay')) + '</p>' : '') +
            '</div>' +
            '<div class="grid"><div class="tile action" data-focus data-region="guideDetail"' +
            ' data-action="guidedetailback" role="button"><div class="cname">' +
            escapeHtml(T('action.back')) + '</div></div></div>';
        setFocus(panel.querySelector('[data-action="guidedetailback"]'), false);
    }

    function closeGuideDetails() {
        var index = state.guideDetail ? state.guideDetail.index : null;
        state.guideDetail = null;
        updateBackChip();
        state.guideFocusIndex = index;
        loadGuidePanel();
    }

    function loadGuidePanel() {
        var token = ++state.guideToken;
        var panel = document.getElementById('programmes');
        if (!panel || !state.guideKey) return;
        var hadFocus = !!(state.focused && panel.contains(state.focused));
        var key = state.guideKey;
        state.guideDetail = null;
        updateBackChip();
        panel.innerHTML = '<p class="note">' + escapeHtml(T('loading.guide')) + '</p>';

        loadGuide(key, state.guideDay).then(function (guide) {
            if (token !== state.guideToken) return;
            state.guideProgrammes = guide.programmes;
            if (!guide.programmes.length) {
                panel.innerHTML = '<p class="note">' + escapeHtml(T('error.guideEmpty')) + '</p>';
                recoverGuideFocus(panel, hadFocus);
                return;
            }
            if (state.guideDay === 0) {
                state.liveEpg.set(key, { dateKey: todayKey(), guide: guide });
            }
            var next = RTP.nowNext(guide.programmes, new Date());
            panel.innerHTML = guide.programmes.map(function (programme, index) {
                var current = programme === next.now;
                return '<div class="prow' + (current ? ' current' : '') +
                    '" data-focus data-region="programmes" data-guide-key="' + escapeHtml(key) +
                    '" data-guide-programme="' + index + '"' +
                    (current ? ' data-guide-current="1"' : '') + ' role="button">' +
                    '<div class="ptime">' + escapeHtml(rangeText(programme)) + '</div>' +
                    '<div><div class="pname">' +
                    (programme.watchAgain && programme.start < new Date() && programme !== next.now
                        ? '<span class="pplay" title="' + escapeHtml(T('guide.canPlay')) + '">▶</span> ' : '') +
                    escapeHtml(programme.name) + '</div>' +
                    (programme.description
                        ? '<div class="pdesc">' + escapeHtml(programme.description) + '</div>' : '') +
                    '</div></div>';
            }).join('');
            // The programme on air sits in the top third of the list on every
            // paint of today, whether or not focus is in the list (opened from
            // the tabs, focus is not).
            var onAir = panel.querySelector('.prow.current');
            if (onAir && state.guideFocusIndex == null) {
                panel.scrollTop = Math.max(0, onAir.offsetTop - panel.clientHeight / 3);
            }
            var focusIndex = state.guideFocusIndex;
            var focusNow = state.guideFocusNow;
            state.guideFocusIndex = null;
            state.guideFocusNow = false;
            if (focusIndex != null) {
                var rows = panel.querySelectorAll('.prow');
                if (rows[focusIndex]) {
                    setFocus(rows[focusIndex]);
                } else {
                    recoverGuideFocus(panel, hadFocus);
                }
            } else if (focusNow && panel.querySelector('.prow.current')) {
                setFocus(panel.querySelector('.prow.current'));
            } else {
                var current = panel.querySelector('.prow.current');
                if (current) {
                    try { current.scrollIntoView({ block: 'center' }); } catch (e) { /* old engine */ }
                }
                recoverGuideFocus(panel, hadFocus);
            }
        }).catch(function () {
            if (token !== state.guideToken) return;
            state.guideProgrammes = [];
            panel.innerHTML = '<p class="note">' + escapeHtml(T('error.guideNow')) + '</p>';
            recoverGuideFocus(panel, hadFocus);
        });
    }

    // ----- on demand ---------------------------------------------------------

    function odAbout() {
        return '<p class="about">' + escapeHtml(T('od.about')) + '</p>';
    }

    function odCategoryChip(category) {
        var selected = category.id === state.od.category ||
            (category.id === 'search' && isSearchCategory());
        return '<div class="odcat' + (selected ? ' sel' : '') +
            '" data-focus data-region="odCategories" data-odcat="' + escapeHtml(category.id) + '" role="button">' +
            escapeHtml(category.label) + '</div>';
    }

    function odLetterChip(letter) {
        var label = letter === 'All' ? T('od.all') : letter;
        return '<div class="letter' + (letter === state.od.letter ? ' sel' : '') +
            '" data-focus data-region="odLetters" data-odletter="' + escapeHtml(letter) + '" role="button">' +
            escapeHtml(label) + '</div>';
    }

    // The rail: Recentes, the A-Z index, the site's own sections (its top
    // navigation), then RTP's categories. A category that shares a name with a
    // section keeps its own entry, told apart.
    function odRail() {
        var rail = [{ id: 'search', label: T('od.search') },
            { id: 'favourites', label: T('od.favourites') },
            { id: 'recent', label: T('od.recent') }, { id: 'az', label: T('od.az') }];
        var taken = {};
        RTP.SECTIONS.forEach(function (section) {
            rail.push({ id: 'sec:' + section.id, label: section.label });
            taken[section.label.toLowerCase()] = true;
        });
        state.od.categories.forEach(function (category) {
            var label = taken[category.label.toLowerCase()]
                ? T('od.categoryOf', { label: category.label }) : category.label;
            rail.push({ id: category.id, label: label });
        });
        return rail;
    }

    // One rule for every tile: the season when the card names one, otherwise
    // nothing. Never the section's name as filler.
    function programmeSubtitle(programme) {
        var season = programme.season || RTP.seasonOf(programme.date);
        return season;
    }

    function odProgrammeTile(programme) {
        var subtitle = programmeSubtitle(programme);
        var on = isFavouriteProgramme(programme.path);
        var star = '<span class="favstar' + (on ? ' on' : '') + '" data-favprogramme="' +
            escapeHtml(programme.path) + '" role="button" aria-label="' +
            escapeHtml(on ? T('od.unfavourite') : T('od.favourite')) + '">' + (on ? '★' : '☆') + '</span>';
        return '<div class="ptile" data-focus data-region="odGrid" data-odprogramme="' + escapeHtml(programme.path) + '" role="button">' +
            star +
            '<div class="poster">' + (programme.image
                ? '<img src="' + escapeHtml(programme.image) + '" alt="" loading="lazy">' : '') + '</div>' +
            '<div class="cname">' + escapeHtml(programme.name) + '</div>' +
            (subtitle ? '<div class="next">' + escapeHtml(subtitle) + '</div>' : '') +
            '</div>';
    }

    function renderOndemandProblem(text) {
        state.screen = 'ondemand';
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('ondemand');
        ondemandHints();
        els.view.innerHTML =
            '<h2 class="group">' + escapeHtml(T('od.heading')) + '</h2>' +
            '<p class="note">' + escapeHtml(text) + '</p>' +
            '<div class="grid">' +
            actionTile('odretry', T('action.tryAgain'), T('hint.fetchList')) +
            (state.od.loaded
                ? actionTile('odback', T('action.backList'), T('hint.keepLoaded')) : '') +
            '</div>' + odAbout();
        setFocus(els.view.querySelector('[data-action="odretry"]'), false);
    }

    function renderOdLoading() {
        state.screen = 'ondemand';
        setNav('ondemand');
        ondemandHints();
        els.view.innerHTML =
            '<p class="note">' + escapeHtml(T('loading.programmes')) + '</p>' +
            '<div class="grid">' +
            actionTile('odbacklive', T('action.backLive'), T('hint.leaveLoad')) +
            '</div>' + odAbout();
        setFocus(els.view.querySelector('[data-action="odbacklive"]'), false);
    }

    // ----- listings ----------------------------------------------------------
    //
    // A listing is one list of programmes with the way to ask RTP for more of
    // it: a category or the A-Z index (pages of cards), a section that is a
    // list (Podcasts), or a hub (a page of shelves, one request each). It
    // lives for a few minutes so going back to it is instant.

    var OD_CACHE_MS = 10 * 60 * 1000;
    var OD_MAX_PAGES = 400;

    // A category's letter row is only complete once its pages are read. Real
    // categories run to a few dozen pages (measured: 47 for Desporto, 137 for
    // Informação, 400+ for Tema), but every letter they have shows up well
    // before the end: Tema has all of them by page 73. Read the rest in the
    // background up to this cap, or until every letter is known, and no
    // further. A letter the viewer asks for still keeps loading past it.
    var OD_LETTER_SCAN_PAGES = 96;

    function listingDefinition(id) {
        if (id === 'recent') return { url: RTP.recentUrl(), kind: 'list' };
        if (id === 'az') return { url: RTP.azUrl(), kind: 'list' };
        if (id.indexOf('search:') === 0) {
            var query = RTP.normaliseQuery(id.slice('search:'.length));
            var url = RTP.searchUrl(query);
            return url ? { url: url, kind: 'search', query: query, maxPages: RTP.SEARCH_MAX_PAGES } : null;
        }
        if (id.indexOf('sec:') === 0) {
            var found = RTP.SECTIONS.filter(function (section) { return 'sec:' + section.id === id; })[0];
            if (found) return { url: RTP.sectionUrl(found), kind: found.kind, endpoint: found.endpoint || '' };
            return null;
        }
        var url = RTP.categoryUrl(id);
        return url ? { url: url, kind: 'list' } : null;
    }

    function newListing(id) {
        var definition = listingDefinition(id);
        if (!definition) return null;
        return {
            id: id, url: definition.url, kind: definition.kind, endpoint: definition.endpoint || '',
            query: definition.query || '', maxPages: definition.maxPages || OD_MAX_PAGES,
            programmes: [], seen: {}, lastId: '', category: '', listType: 'recent', page: 1,
            done: false, busy: false, error: false, shelves: [], shelfIndex: 0, at: Date.now(),
            scanning: false, scanDone: false, wantLetter: '', lettersKnown: false
        };
    }

    // The first page's HTML in, the programmes it holds out (a promise: a hub
    // needs a few more requests before it has a screenful).
    function startListing(listing, html) {
        if (listing.kind === 'hub') {
            listing.shelves = RTP.parseShelves(html);
            return loadHubShelves(listing, 8);
        }
        var page = listing.kind === 'search'
            ? RTP.parseSearch(html)
            : RTP.parseListing(html);
        listing.lastId = page.lastId;
        if (listing.kind === 'search') {
            listing.category = '';
            listing.listType = 'search';
        } else {
            listing.category = page.category;
            listing.listType = page.listType;
        }
        listing.stamp0 = page.lastId;
        listing.pageStart = 1;
        var added = RTP.addProgrammes(listing.programmes, listing.seen, page.cards);
        if (!page.cards.length) listing.done = true;
        return Promise.resolve(added);
    }

    // Shelves one at a time, until there are `want` new programmes or none are
    // left. A shelf that fails is skipped; three failures end the load.
    function loadHubShelves(listing, want) {
        var added = [];
        function next(failures) {
            if (listing.shelfIndex >= listing.shelves.length) {
                listing.done = true;
                return Promise.resolve(added);
            }
            if (added.length >= want) return Promise.resolve(added);
            var url = RTP.shelfUrl(listing.shelves[listing.shelfIndex++]);
            if (!url) return next(failures);
            return bridge.get(url).then(function (html) {
                RTP.addProgrammes(listing.programmes, listing.seen, RTP.parseShelfProgrammes(html))
                    .forEach(function (programme) { added.push(programme); });
                return next(failures);
            }, function (error) {
                if (failures + 1 >= 3) throw error;
                return next(failures + 1);
            });
        }
        return next(0);
    }

    function loadListPage(listing) {
        var url = listing.kind === 'search'
            ? RTP.searchPageUrl(listing.query, listing.lastId, listing.page + 1)
            : RTP.listingPageUrl(listing, listing.page + 1);
        if (!url) { listing.done = true; return Promise.resolve([]); }
        return bridge.get(url).then(function (html) {
            var page = listing.kind === 'search'
                ? RTP.parseSearch(html)
                : RTP.parseListing(html);
            var added = RTP.addProgrammes(listing.programmes, listing.seen, page.cards);
            listing.page++;
            if (page.lastId) listing.lastId = page.lastId;
            if (!page.cards.length || listing.page >= listing.maxPages) listing.done = true;
            return added;
        });
    }

    // Pages until `want` new programmes arrive (a page of dates and seasons of
    // programmes already listed adds none) or RTP has no more.
    function listingMore(listing, want, enough) {
        if (listing.kind === 'hub') return loadHubShelves(listing, want);
        var added = [];
        function next(guard) {
            if (listing.done || guard <= 0) return Promise.resolve(added);
            return loadListPage(listing).then(function (page) {
                page.forEach(function (programme) { added.push(programme); });
                if (enough ? enough(added) : added.length >= want) return added;
                return next(guard - 1);
            });
        }
        return next(8);
    }

    function currentListing() {
        return state.od.lists[state.od.category] || null;
    }

    function listingFresh(id) {
        var listing = state.od.lists[id];
        if (!listing) return null;
        if (Date.now() - listing.at > OD_CACHE_MS && !listing.busy) {
            delete state.od.lists[id];
            return null;
        }
        return listing;
    }

    // Leaving a list request behind means its answer must not paint over the
    // screen the viewer chose next. Bumping the token also releases a loading
    // flag that a cancelled request would otherwise leave set.
    function cancelOndemandWait() {
        state.od.token++;
        state.od.loading = false;
        state.od.pendingCategory = '';
        state.od.moreBusy = false;
    }

    function retryOndemand() {
        var id = state.od.pendingCategory;
        if (id && id !== 'recent') selectOdCategory(id);
        else loadOndemand();
    }

    function loadOndemand() {
        if (state.od.loading) return;
        var token = ++state.od.token;
        state.od.loading = true;
        state.od.pendingCategory = 'recent';
        renderOdLoading();
        bridge.get(RTP.recentUrl()).then(function (html) {
            if (token !== state.od.token) return null;
            var categories = RTP.parseCategories(html);
            var listing = newListing('recent');
            return startListing(listing, html).then(function () {
                if (token !== state.od.token) return;
                state.od.categories = categories;
                state.od.loading = false;
                if (!listing.programmes.length) {
                    state.od.loaded = false;
                    if (state.screen === 'ondemand') {
                        renderOndemandProblem(T('error.programmesChanged'));
                    }
                    return;
                }
                state.od.lists = { recent: listing };
                state.od.pendingCategory = '';
                state.od.category = 'recent';
                state.od.programmes = listing.programmes;
                state.od.letter = 'All';
                state.od.loaded = true;
                if (state.screen === 'ondemand') renderOndemand();
            });
        }).catch(function () {
            if (token !== state.od.token) return;
            state.od.loading = false;
            state.od.loaded = false;
            state.od.pendingCategory = 'recent';
            if (state.screen === 'ondemand') {
                renderOndemandProblem(T('error.programmesOffline'));
            }
        });
    }

    var LETTER_RANK = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ';

    function odLettersFor(listing) {
        // The A-Z index offers every letter: a letter loads pages until it
        // arrives. Any other list offers the letters it has, except a category
        // that is still being read: seed every letter so the row is complete
        // from the first frame, then narrow it once the pages say which ones
        // the category really has.
        if (listing && listing.id === 'az') return LETTER_RANK.split('');
        var present = RTP.lettersPresent(state.od.programmes);
        if (listing && isLetterScanCategory(listing) && !listing.lettersKnown) {
            return ['All'].concat('ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split(''));
        }
        return ['All'].concat(present);
    }

    function odStatusHtml(listing) {
        if (!listing || listing.done) return '';
        if (listing.error) {
            return '<div class="odstatus"><div class="tile action" data-focus data-region="odGrid"' +
                ' data-odloadmore="1" role="button"><div class="cname">' + escapeHtml(T('action.tryAgain')) +
                '</div><div class="hintline">' + escapeHtml(T('od.moreError')) + '</div></div></div>';
        }
        return '<div class="odstatus note">' + escapeHtml(listing.busy ? T('loading.more') : '') + '</div>';
    }

    // ----- search ------------------------------------------------------------
    //
    // The search box is a plain text input: a TV remote's number pad types into
    // it the way it types anywhere else, a USB keyboard types, a finger taps it
    // and the pad reaches it with the arrows. Enter (or the Pesquisar chip)
    // asks RTP; the results are the same programme cards as a listing.

    function isSearchCategory() {
        return state.od.category === 'search' || state.od.category.indexOf('search:') === 0;
    }

    function searchBoxHtml() {
        return '<div class="searchbox">' +
            '<input class="searchinput" data-focus data-region="search" data-searchinput="1"' +
            ' type="text" inputmode="text" autocomplete="off" autocorrect="off" spellcheck="false"' +
            ' aria-label="' + escapeHtml(T('od.searchPlaceholder')) + '"' +
            ' placeholder="' + escapeHtml(T('od.searchPlaceholder')) + '"' +
            ' value="' + escapeHtml(state.od.searchQuery) + '">' +
            '<div class="odcat odsearch" data-focus data-region="search" data-odsearch="1" role="button">' +
            escapeHtml(T('od.searchGo')) + '</div></div>';
    }

    function searchResultsHtml(listing) {
        if (state.od.searchBusy && !state.od.programmes.length) {
            return '<p class="note">' + escapeHtml(T('od.searching')) + '</p>';
        }
        if (state.od.searchError && !state.od.programmes.length) {
            return '<p class="note">' + escapeHtml(T('od.searchError')) + '</p>' +
                '<div class="grid"><div class="tile action" data-focus data-region="actions"' +
                ' data-odsearchretry="1" role="button"><div class="cname">' +
                escapeHtml(T('action.tryAgain')) + '</div></div></div>';
        }
        if (!state.od.programmes.length) {
            return '<p class="note">' + escapeHtml(state.od.searchQuery
                ? T('od.searchEmpty') : T('od.searchPrompt')) + '</p>';
        }
        return '<div class="grid odgrid">' +
            state.od.programmes.map(odProgrammeTile).join('') + odStatusHtml(listing) + '</div>';
    }

    function runSearch(query) {
        var q = RTP.normaliseQuery(query);
        if (!q) { showToast(T('od.searchEmptyInput'), 2000); return; }
        state.od.searchQuery = q;
        state.od.letter = 'All';
        state.od.programmeKey = '';
        state.od.focusCat = 'search';
        state.od.searchError = false;
        var id = 'search:' + q;
        var cached = listingFresh(id);
        if (cached && cached.programmes.length) {
            state.od.category = id;
            state.od.programmes = cached.programmes;
            state.od.searchBusy = false;
            state.od.focusSearchResult = true;
            renderOndemand();
            return;
        }
        var listing = newListing(id);
        if (!listing) return;
        var token = ++state.od.token;
        state.od.category = id;
        state.od.programmes = [];
        state.od.searchBusy = true;
        state.od.pendingCategory = id;
        renderOndemand();
        bridge.get(listing.url).then(function (html) {
            if (token !== state.od.token) return null;
            return startListing(listing, html).then(function () {
                if (token !== state.od.token) return;
                state.od.searchBusy = false;
                state.od.lists[id] = listing;
                state.od.pendingCategory = '';
                state.od.category = id;
                state.od.programmes = listing.programmes;
                state.od.focusCat = 'search';
                state.od.focusSearchResult = true;
                if (state.screen === 'ondemand') renderOndemand();
            });
        }).catch(function () {
            if (token !== state.od.token) return;
            state.od.searchBusy = false;
            state.od.searchError = true;
            state.od.pendingCategory = id;
            if (state.screen === 'ondemand') renderOndemand();
        });
    }

    function renderOndemand() {
        state.screen = 'ondemand';
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('ondemand');
        ondemandHints();

        if (!state.od.loaded) {
            if (state.od.loading) { renderOdLoading(); return; }
            loadOndemand();
            return;
        }

        var listing = currentListing();
        var search = isSearchCategory();
        var favourites = state.od.category === 'favourites';
        var az = !!listing && listing.id === 'az';
        var letters = search || favourites ? [] : odLettersFor(listing);
        var visible = favourites
            ? profile.favourites().filter(function (entry) { return entry.kind === 'programme'; })
            : (search ? state.od.programmes
                : (az ? state.od.programmes : RTP.filterByLetter(state.od.programmes, state.od.letter)));
        var empty = favourites ? T('od.emptyFavourites')
            : (state.od.letter === 'All' || az
                ? T('od.emptyAll')
                : T('od.emptyLetter', { letter: state.od.letter }));
        var grid = visible.length
            ? '<div class="grid odgrid">' + visible.map(odProgrammeTile).join('') + odStatusHtml(listing) + '</div>'
            : '<p class="note">' + escapeHtml(empty) + '</p>';
        var browse = search
            ? searchBoxHtml() + searchResultsHtml(listing)
            : '<div class="letters">' + letters.map(odLetterChip).join('') + '</div>' + grid;
        els.view.innerHTML =
            '<div class="od">' +
            '<div class="odrail">' + odRail().map(odCategoryChip).join('') + '</div>' +
            '<div class="odbrowse">' + browse + '</div></div>' + odAbout();
        els.view.classList.add('fill');

        var keep = state.od.programmeKey &&
            findByData('[data-odprogramme]', 'odprogramme', state.od.programmeKey);
        var catChip = state.od.focusCat &&
            findByData('[data-odcat]', 'odcat', state.od.focusCat);
        var firstTile = search
            ? els.view.querySelector('.odgrid [data-odprogramme]') ||
                els.view.querySelector('[data-odsearchretry]')
            : els.view.querySelector('[data-odprogramme]');
        var searchInput = search && els.view.querySelector('[data-searchinput]');
        var focusResult = search && state.od.focusSearchResult && firstTile;
        setFocus(focusResult || keep || firstTile || searchInput || catChip || firstFocus(), !!keep);
        // A letter jump asked for the chosen programme to be the first thing
        // on screen, so put it at the top once the grid exists rather than
        // leaving it wherever "nearest" scrolling found room.
        if (keep && state.od.landAtTop) scrollTileToTop(keep);
        state.od.programmeKey = '';
        state.od.focusCat = '';
        state.od.focusSearchResult = false;
        state.od.landAtTop = false;
        if (listing && !listing.done && !listing.busy && visible.length < 8) loadMoreList();
    }

    function selectOdCategory(id) {
        state.od.letter = 'All';
        state.od.programmeKey = '';
        state.od.focusCat = id;
        state.od.pendingCategory = '';
        if (id === 'search') {
            state.od.category = 'search';
            state.od.programmes = [];
            state.od.searchBusy = false;
            state.od.searchError = false;
            renderOndemand();
            return;
        }
        if (id === 'favourites') {
            state.od.category = 'favourites';
            state.od.programmes = [];
            renderOndemand();
            return;
        }
        var cached = listingFresh(id);
        if (cached && cached.programmes.length) {
            state.od.category = id;
            state.od.programmes = cached.programmes;
            renderOndemand();
            startLetterScan(cached);
            return;
        }
        var listing = newListing(id);
        if (!listing) return;
        var token = ++state.od.token;
        setNav('ondemand');
        ondemandHints();
        els.view.innerHTML = '<p class="note">' + escapeHtml(T('loading.programmes')) + '</p>' +
            '<div class="grid">' + actionTile('odback', T('action.back'), T('hint.leaveLoad')) + '</div>' + odAbout();
        setFocus(els.view.querySelector('[data-action="odback"]'), false);
        bridge.get(listing.url).then(function (html) {
            if (token !== state.od.token) return null;
            return startListing(listing, html).then(function () {
                if (token !== state.od.token) return;
                if (!listing.programmes.length) {
                    state.od.pendingCategory = id;
                    if (state.screen === 'ondemand') {
                        renderOndemandProblem(T('error.categoryEmpty'));
                    }
                    return;
                }
                state.od.lists[id] = listing;
                state.od.pendingCategory = '';
                state.od.category = id;
                state.od.focusCat = id;
                state.od.programmes = listing.programmes;
                if (state.screen === 'ondemand') {
                    renderOndemand();
                    startLetterScan(listing);
                }
            });
        }).catch(function () {
            if (token !== state.od.token) return;
            state.od.pendingCategory = id;
            if (state.screen === 'ondemand') {
                renderOndemandProblem(T('error.categoryOffline'));
            }
        });
    }

    // ----- more of a list ----------------------------------------------------

    function gridTiles() {
        return Array.prototype.slice.call(els.view.querySelectorAll('.odgrid [data-odprogramme]'));
    }

    // A letter jump must show the letter's first programme, not the page before
    // it: the window keeps that page so the list can grow upwards, so scroll it
    // out of the way. Align to the grid's padding edge so the focus ring keeps
    // the room the padding is for.
    function scrollTileToTop(tile) {
        var grid = tile.parentNode;
        while (grid && !(grid.classList && grid.classList.contains('odgrid'))) grid = grid.parentNode;
        if (!grid) return;
        var pad = parseFloat(getComputedStyle(grid).paddingTop) || 0;
        grid.scrollTop += tile.getBoundingClientRect().top - grid.getBoundingClientRect().top - pad;
    }

    function gridColumns(tiles) {
        if (!tiles.length) return 1;
        var top = tiles[0].offsetTop;
        var count = 0;
        while (count < tiles.length && tiles[count].offsetTop === top) count++;
        return Math.max(1, count);
    }

    // Focus within one row of the end of the loaded tiles asks RTP for more.
    function maybeLoadMore() {
        if (state.screen !== 'ondemand' || !state.focused) return;
        var listing = currentListing();
        if (!listing || listing.busy || listing.error) return;
        var tiles = gridTiles();
        var index = tiles.indexOf(state.focused);
        if (index < 0) return;
        var columns = gridColumns(tiles);
        if (listing.id === 'az' && listing.pageStart > 1 && Math.floor(index / columns) <= 1) {
            loadPreviousAz(listing);
            return;
        }
        if (listing.done) return;
        var rowsBelow = Math.floor((tiles.length - 1 - index) / columns);
        if (rowsBelow <= 1) loadMoreList();
    }

    function refreshListStatus(preferTile) {
        var grid = els.view.querySelector('.odgrid');
        var listing = currentListing();
        if (!grid || !listing) return;
        var old = grid.querySelector('.odstatus');
        var focusedInside = !!old && !!state.focused && old.contains(state.focused);
        if (focusedInside && listing.busy) {
            // The viewer is on the retry tile: keep it (and focus) while the
            // retry runs, and move focus to the first new card when it ends.
            var title = old.querySelector('.cname');
            var hint = old.querySelector('.hintline');
            if (title) title.textContent = T('loading.more');
            if (hint) hint.textContent = '';
            return;
        }
        if (old) old.remove();
        grid.insertAdjacentHTML('beforeend', odStatusHtml(listing));
        if (focusedInside) {
            state.focused = null;
            var retry = grid.querySelector('[data-odloadmore]');
            var tiles = gridTiles();
            setFocus(retry || preferTile || tiles[tiles.length - 1] || null);
        }
    }

    function refreshLetters(listing) {
        var row = els.view.querySelector('.letters');
        if (!row || !listing || listing.id === 'az') return;
        // A category still being read already shows every letter; rebuild only
        // once the pages say which ones it really has.
        if (isLetterScanCategory(listing) && !listing.lettersKnown) return;
        if (state.focused && row.contains(state.focused)) return;
        row.innerHTML = odLettersFor(listing).map(odLetterChip).join('');
    }

    function appendTiles(added) {
        var listing = currentListing();
        var grid = els.view.querySelector('.odgrid');
        if (!grid) { renderOndemand(); return; }
        var show = listing && listing.id === 'az' ? added : RTP.filterByLetter(added, state.od.letter);
        var status = grid.querySelector('.odstatus');
        var html = show.map(odProgrammeTile).join('');
        if (status) status.insertAdjacentHTML('beforebegin', html);
        else grid.insertAdjacentHTML('beforeend', html);
        refreshLetters(listing);
        var first = null;
        if (show.length) {
            var tilesNow = gridTiles();
            first = tilesNow[tilesNow.length - show.length] || null;
        }
        refreshListStatus(first);
    }

    // The next page of the current list, or the next shelves of a hub.
    function loadMoreList(enough) {
        var listing = currentListing();
        if (!listing || listing.done || listing.busy) return Promise.resolve([]);
        listing.busy = true;
        listing.error = false;
        refreshListStatus();
        return listingMore(listing, 8, enough).then(function (added) {
            listing.busy = false;
            if (state.screen === 'ondemand' && currentListing() === listing) {
                appendTiles(added);
                // A page that left the grid short (a letter filter, a page of
                // programmes already listed) must not leave it stuck there.
                // MaybeLoadMore already stops at the end, on an error, and when
                // the focused card has a full screen of cards below it.
                if (!enough) maybeLoadMore();
            }
            return added;
        }).catch(function () {
            listing.busy = false;
            listing.error = true;
            if (state.screen === 'ondemand' && currentListing() === listing) refreshListStatus();
            return [];
        });
    }

    // ----- a category's letter row -------------------------------------------
    //
    // A category is paged, so its letter row would otherwise only grow as the
    // viewer scrolls. Seed the row with every letter at once, read the rest of
    // the category in the background page by page, and narrow the row to the
    // letters the pages really hold once they are known. Stop as soon as every
    // letter is present: pages after that cannot add a chip.

    // One page only, so the letter row can grow page by page.
    function loadOnePage(listing) {
        listing.busy = true;
        listing.error = false;
        return loadListPage(listing).then(function (added) {
            listing.busy = false;
            if (state.screen === 'ondemand' && currentListing() === listing) appendTiles(added);
            return added;
        }).catch(function () {
            listing.busy = false;
            listing.error = true;
            if (state.screen === 'ondemand' && currentListing() === listing) refreshListStatus();
            return [];
        });
    }

    // Only a paged list is read ahead. Recentes is the whole catalogue, so its
    // scan would cost far more traffic than a category; the A-Z index has its
    // own way in; a hub loads shelves, not pages, and keeps its own behaviour.
    function isLetterScanCategory(listing) {
        return !!listing && listing.kind === 'list' &&
            listing.id !== 'recent' && listing.id !== 'az';
    }

    function startLetterScan(listing) {
        if (!isLetterScanCategory(listing) || listing.scanning || listing.scanDone) return;
        listing.scanning = true;
        step();

        function step() {
            if (!listing.scanning) return;
            if (state.screen !== 'ondemand' || currentListing() !== listing) {
                listing.scanning = false;
                return;
            }
            // A wanted letter may be past the normal cap: the viewer is
            // waiting for that letter, so read to the list's own limit.
            var cap = listing.wantLetter ? listing.maxPages : OD_LETTER_SCAN_PAGES;
            if (listing.done || listing.error || listing.page >= cap ||
                    (!listing.wantLetter && RTP.hasAllLetters(listing.programmes))) {
                listing.scanning = false;
                listing.scanDone = true;
                // The pages now say which letters the category really has, so
                // the seeded row can drop the ones it does not.
                listing.lettersKnown = listing.done || RTP.hasAllLetters(listing.programmes);
                if (listing.wantLetter) {
                    if (listing.error) {
                        listing.wantLetter = '';
                        showToast(T('od.moreError'), 3000);
                    } else {
                        showWantedLetter(listing);
                    }
                } else if (listing.lettersKnown) {
                    refreshLetters(listing);
                }
                return;
            }
            if (listing.busy) { setTimeout(step, 120); return; }
            loadOnePage(listing).then(function () {
                if (!listing.scanning) return;
                // Show the wanted letter as soon as it has a card; the scan
                // still finishes the row in the background.
                if (listing.wantLetter &&
                        !RTP.letterNeedsMore(listing.programmes, listing.wantLetter, listing.done)) {
                    showWantedLetter(listing);
                }
                step();
            });
        }
    }

    // The viewer picked a letter that has no card in the pages read so far.
    // The scan keeps reading for it and this shows it once one arrives.
    function showWantedLetter(listing) {
        var letter = listing.wantLetter;
        if (!letter) return;
        listing.wantLetter = '';
        landOnLetter(letter);
    }

    // The chosen letter's first programme, focused and at the top of the grid,
    // the same landing the A-Z jump uses.
    function landOnLetter(letter) {
        var first = RTP.filterByLetter(state.od.programmes, letter)[0];
        state.od.letter = letter;
        state.od.programmeKey = first ? first.path : '';
        state.od.landAtTop = !!first;
        renderOndemand();
    }

    // ----- A-Z ---------------------------------------------------------------
    //
    // RTP's A-Z index is a long listing sorted by title. Its page number is an
    // offset, so a letter is found by bisecting page numbers (a dozen requests
    // at most), not by loading every page before it. The list then holds a
    // window of pages: more load below as focus nears the end and above as it
    // nears the start.

    function azRank(card) {
        return LETTER_RANK.indexOf(RTP.letterOf((card && card.listTitle) || ''));
    }

    // The cards of one A-Z page, cached (page 1 is the page itself).
    function azPage(listing, page) {
        listing.azCache = listing.azCache || {};
        if (listing.azCache[page]) return Promise.resolve(listing.azCache[page]);
        var url = page === 1 ? listing.url
            : RTP.listingPageUrl({ category: '', listType: 'az', lastId: listing.stamp0 || '', endpoint: '' }, page);
        return bridge.get(url).then(function (html) {
            var cards = RTP.parseListing(html).cards;
            listing.azCache[page] = cards;
            return cards;
        });
    }

    // The first page whose last card is at or past the letter; a letter past
    // the end gives the last page with cards.
    function findAzPage(listing, rank) {
        var end = 2;
        function grow() {
            return azPage(listing, end).then(function (cards) {
                if (cards.length && end < 4096) { end *= 2; return grow(); }
                return end;
            });
        }
        return grow().then(function (empty) {
            var low = 1;
            var high = empty;
            function step() {
                if (low >= high) return Promise.resolve(low);
                var mid = Math.floor((low + high) / 2);
                return azPage(listing, mid).then(function (cards) {
                    if (!cards.length || azRank(cards[cards.length - 1]) >= rank) high = mid;
                    else low = mid + 1;
                    return step();
                });
            }
            return step();
        }).then(function (page) {
            return azPage(listing, page).then(function (cards) { return cards.length ? page : Math.max(1, page - 1); });
        });
    }

    function rebuildAz(listing, page) {
        var from = Math.max(1, page - 1);
        return azPage(listing, from).then(function (first) {
            return (page > from ? azPage(listing, page) : Promise.resolve([])).then(function (second) {
                listing.programmes.length = 0;
                listing.seen = {};
                RTP.addProgrammes(listing.programmes, listing.seen, first.concat(second));
                listing.pageStart = from;
                listing.page = Math.max(from, page);
                listing.done = false;
                listing.error = false;
            });
        });
    }

    function jumpToLetter(letter) {
        var listing = currentListing();
        if (!listing) return;
        state.od.letter = letter;
        var rank = LETTER_RANK.indexOf(letter);
        function firstWith() {
            var programmes = state.od.programmes;
            for (var i = 0; i < programmes.length; i++) {
                if (azRank(programmes[i]) >= rank) return i;
            }
            return -1;
        }
        function land() {
            var index = firstWith();
            var programmes = state.od.programmes;
            var target = programmes[index >= 0 ? index : programmes.length - 1];
            state.od.programmeKey = target ? target.path : '';
            state.od.landAtTop = true;
            listing.jumping = false;
            renderOndemand();
        }
        // Already in the window: the loaded part starts strictly before the
        // letter and holds it (or RTP has no more). A window that starts on
        // the letter itself may be missing its very first page, so it is
        // rebuilt from the page before instead of landing part way in.
        var startsBefore = (listing.pageStart || 1) <= 1 || azRank(state.od.programmes[0]) < rank;
        if (startsBefore && (firstWith() >= 0 || listing.done)) { land(); return; }
        if (listing.jumping) return;
        listing.jumping = true;
        showToast(T('od.findingLetter', { letter: letter }), 2500);
        findAzPage(listing, rank).then(function (page) {
            return rebuildAz(listing, page);
        }).then(function () {
            if (state.screen !== 'ondemand' || currentListing() !== listing) { listing.jumping = false; return; }
            land();
        }).catch(function () {
            listing.jumping = false;
            showToast(T('od.moreError'), 3000);
        });
    }

    // Above the window: the page before the first one, put in front without
    // moving the card the viewer is on.
    function loadPreviousAz(listing) {
        if (listing.busy || !listing.pageStart || listing.pageStart <= 1) return;
        listing.busy = true;
        azPage(listing, listing.pageStart - 1).then(function (cards) {
            listing.busy = false;
            listing.pageStart--;
            var added = RTP.prependProgrammes(listing.programmes, listing.seen, cards);
            if (state.screen !== 'ondemand' || currentListing() !== listing) return;
            var grid = els.view.querySelector('.odgrid');
            if (!grid || !added.length) { maybeLoadMore(); return; }
            var anchor = state.focused && grid.contains(state.focused) ? state.focused : null;
            var before = anchor ? anchor.getBoundingClientRect().top : 0;
            grid.insertAdjacentHTML('afterbegin', added.map(odProgrammeTile).join(''));
            if (anchor) grid.scrollTop += anchor.getBoundingClientRect().top - before;
            maybeLoadMore();
        }).catch(function () { listing.busy = false; });
    }

    function selectOdLetter(letter) {
        var listing = currentListing();
        if (listing && listing.id === 'az') { jumpToLetter(letter); return; }
        state.od.focusCat = '';
        if (letter === 'All') {
            if (listing) listing.wantLetter = '';
            state.od.letter = 'All';
            state.od.programmeKey = '';
            renderOndemand();
            var all = findByData('[data-odletter]', 'odletter', 'All');
            if (all) setFocus(all, false);
            return;
        }
        var has = RTP.filterByLetter(state.od.programmes, letter).length > 0;
        if (!has && listing && !listing.done && isLetterScanCategory(listing)) {
            // Keep the current grid while pages for the letter are read; an
            // empty grid would claim the letter has nothing when it may not.
            listing.wantLetter = letter;
            showToast(T('od.findingLetter', { letter: letter }), 2500);
            listing.scanDone = false;
            startLetterScan(listing);
            return;
        }
        if (listing) listing.wantLetter = '';
        landOnLetter(letter);
    }

    function renderProgrammeProblem(text) {
        state.screen = 'programme';
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('ondemand');
        programmeHints();
        els.view.innerHTML =
            '<p class="note">' + escapeHtml(text) + '</p>' +
            '<div class="grid">' +
            actionTile('odretryprogramme', T('action.tryAgain'), T('hint.fetchProgramme')) +
            actionTile('odback', T('action.backProgrammes'), T('hint.chooseOther')) +
            '</div>' + odAbout();
        setFocus(els.view.querySelector('[data-action="odretryprogramme"]'), false);
    }

    function openProgramme(path) {
        if (!RTP.isPlayPath(path)) { renderProgrammeProblem(T('error.programmeLink')); return; }
        var token = ++state.od.token;
        state.od.programmeKey = path;
        state.od.programme = null;
        state.od.moreBusy = false;
        state.od.moreError = false;
        state.screen = 'programme';
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('ondemand');
        programmeHints();
        els.view.innerHTML = '<p class="note">' + escapeHtml(T('loading.programme')) + '</p>' +
            '<div class="grid">' + actionTile('odback', T('action.backProgrammes'), T('hint.leaveProgrammeLoad')) +
            '</div>' + odAbout();
        setFocus(els.view.querySelector('[data-action="odback"]'), false);
        bridge.get(RTP.playUrl(path)).then(function (html) {
            if (token !== state.od.token || state.screen !== 'programme') return;
            var programme = RTP.parseProgramme(html);
            if (!programme.name || !programme.episodes.length) {
                renderProgrammeProblem(T('error.programmeUnreadable'));
                return;
            }
            state.od.programme = programme;
            renderProgramme();
        }).catch(function () {
            if (token !== state.od.token || state.screen !== 'programme') return;
            renderProgrammeProblem(T('error.programmeOffline'));
        });
    }

    function odSeasonChip(season, current) {
        return '<div class="season' + (season.path === current ? ' sel' : '') +
            '" data-focus data-region="seasons" data-odseason="' + escapeHtml(season.path) + '" role="button">' +
            escapeHtml(season.label) + '</div>';
    }

    function episodeKindLabel(episode) {
        return episode.kind === 'audio' ? T('od.radioEpisode') : T('od.videoEpisode');
    }

    function episodeProgress(episode) {
        var record = profile.progress(episode.id);
        if (!record) return { text: '', watched: false };
        if (record.watched) return { text: T('od.watched'), watched: true };
        var percent = Math.max(1, Math.min(99, Math.round(record.position / record.duration * 100)));
        return {
            text: T('od.watchedUntil', { percent: percent, time: timecode(record.position) }),
            watched: false
        };
    }

    function episodeRow(episode, programmeName, programmeImage) {
        var kind = episodeKindLabel(episode);
        var title = episode.title || programmeName || T('od.episodeFallback', { date: episode.date || '' });
        var date = episode.date || '';
        var image = episode.image || programmeImage || '';
        var progress = episodeProgress(episode);
        return '<div class="eprow" data-focus data-region="episodes" data-odeepisode="' + escapeHtml(episode.path) + '" role="button">' +
            '<div class="ptime">' + escapeHtml(date) + '</div>' +
            '<div class="thumb">' + (image
                ? '<img src="' + escapeHtml(image) + '" alt="">' : '') + '</div>' +
            '<div><div class="pname">' + escapeHtml(title) + '</div>' +
            '<div class="pdesc">' + escapeHtml(kind) +
            (progress.text ? ' · <span class="eprogress' + (progress.watched ? ' watched' : '') + '">' +
                escapeHtml(progress.text) + '</span>' : '') +
            '</div></div></div>';
    }

    function episodeCountText(programme) {
        var loaded = programme.episodes.length;
        var total = programme.total;
        if (!total) return T('od.showingCount', { loaded: loaded });
        if (loaded >= total) return T('od.available', { total: total });
        return T('od.showing', { loaded: loaded, total: total });
    }

    function moreEpisodesTile() {
        var title = state.od.moreBusy ? T('loading.older') : T('od.loadOlder');
        var hint = state.od.moreError ? T('od.pageError') : T('od.addPage');
        return '<div class="tile action" data-focus data-region="actions" data-odmore="1" role="button">' +
            '<div class="cname">' + escapeHtml(title) + '</div>' +
            '<div class="hintline">' + escapeHtml(hint) + '</div></div>';
    }

    // The favourite action belongs beside the programme's name, not after the
    // episode list and "load older": a long archive buried it.
    function programmeFavouriteButton(programme) {
        var on = isFavouriteProgramme(programme.path);
        return '<div class="progfav' + (on ? ' on' : '') + '" data-focus data-region="programmeHeader"' +
            ' data-odfavourite="1" role="button" aria-label="' +
            escapeHtml(on ? T('od.unfavourite') : T('od.favourite')) + '">' +
            '<span class="favstar-inline">' + (on ? '★' : '☆') + '</span>' +
            '<span class="favlabel">' + escapeHtml(on ? T('od.unfavourite') : T('od.favourite')) + '</span></div>';
    }

    function updateProgrammeFavouriteButton(on) {
        Array.prototype.forEach.call(document.querySelectorAll('[data-odfavourite]'), function (button) {
            button.classList.toggle('on', on);
            button.setAttribute('aria-label', on ? T('od.unfavourite') : T('od.favourite'));
            var star = button.querySelector('.favstar-inline');
            var label = button.querySelector('.favlabel');
            if (star) star.textContent = on ? '★' : '☆';
            if (label) label.textContent = on ? T('od.unfavourite') : T('od.favourite');
        });
    }

    function toggleProgrammeFavourite() {
        var programme = state.od.programme;
        if (!programme || !programme.path) return;
        var on = profile.toggleFavourite({
            kind: 'programme',
            key: programmeFavouriteKey(programme.path),
            name: programme.name || '',
            path: programme.path,
            image: programme.image || ''
        });
        updateProgrammeFavouriteButton(on);
        showToast(on ? T('fav.added') : T('fav.removed'), 2000);
    }

    function renderProgramme() {
        var programme = state.od.programme;
        if (!programme) { renderProgrammeProblem(T('error.noProgramme')); return; }
        state.screen = 'programme';
        stopPlayback();
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        setNav('ondemand');
        programmeHints();

        programme.page = programme.page || 1;
        programme.seasons = programme.seasons || [];
        var rows = programme.episodes.map(function (episode) {
            return episodeRow(episode, programme.name, programme.image);
        }).join('');
        var seasons = programme.seasons.length > 1
            ? '<div class="seasons">' + programme.seasons.map(function (season) {
                return odSeasonChip(season, programme.path);
            }).join('') + '</div>'
            : '';
        var more = programme.lastId && (!programme.total || programme.episodes.length < programme.total)
            ? moreEpisodesTile() : '';

        els.view.innerHTML =
            '<div class="proghead">' + (programme.image
                ? '<img src="' + escapeHtml(programme.image) + '" alt="">' : '') +
            '<div class="proginfo"><h2 class="progname">' + escapeHtml(programme.name) + '</h2>' +
            (programme.description ? '<p class="pdesc">' + escapeHtml(programme.description) + '</p>' : '') +
            '<p class="note">' + escapeHtml(episodeCountText(programme)) + '</p>' +
            programmeFavouriteButton(programme) + '</div></div>' +
            seasons +
            (rows ? '<div class="episodes">' + rows + '</div>'
                : '<p class="note">' + escapeHtml(T('od.noEpisodes')) + '</p>') +
            (more ? '<div class="grid">' + more + '</div>' : '') +
            '<div class="grid">' +
            actionTile('odback', T('action.backProgrammes'), T('hint.chooseOther')) + '</div>' +
            odAbout();

        var keep = state.od.episodeKey &&
            findByData('[data-odeepisode]', 'odeepisode', state.od.episodeKey);
        var newRow = state.od.focusEpisode &&
            findByData('[data-odeepisode]', 'odeepisode', state.od.focusEpisode);
        var firstRow = els.view.querySelector('[data-odeepisode]');
        var firstFromSeason = state.od.focusFirstEpisode && firstRow;
        var moreTile = state.od.focusMore && els.view.querySelector('[data-odmore]');
        setFocus(newRow || firstFromSeason || keep || moreTile ||
            firstRow ||
            els.view.querySelector('[data-odmore]') ||
            els.view.querySelector('[data-action="odback"]') || firstFocus(), false);
        state.od.focusFirstEpisode = false;
        state.od.focusEpisode = '';
        state.od.focusMore = false;
    }

    // Focus within one row of the last loaded episode asks for the next page.
    function maybeLoadMoreEpisodes() {
        var programme = state.od.programme;
        if (state.screen !== 'programme' || !programme || !programme.lastId) return;
        if (state.od.moreBusy || state.od.moreError || !state.focused) return;
        if (programme.total && programme.episodes.length >= programme.total) return;
        var rows = Array.prototype.slice.call(els.view.querySelectorAll('[data-odeepisode]'));
        var index = rows.indexOf(state.focused);
        if (index >= 0 && rows.length - 1 - index <= 1) loadMoreEpisodes(true);
    }

    function updateMoreTile() {
        var tile = els.view.querySelector('[data-odmore]');
        if (!tile) return;
        var programme = state.od.programme;
        var exhausted = !programme.lastId || (programme.total && programme.episodes.length >= programme.total);
        if (exhausted) {
            if (state.focused === tile) setFocus(els.view.querySelector('[data-action="odback"]'), false);
            if (tile.parentNode) tile.parentNode.remove();
            return;
        }
        tile.querySelector('.cname').textContent = state.od.moreBusy ? T('loading.older') : T('od.loadOlder');
        tile.querySelector('.hintline').textContent = state.od.moreError ? T('od.pageError') : T('od.addPage');
    }

    function loadMoreEpisodes(auto) {
        var programme = state.od.programme;
        if (!programme || !programme.lastId || state.od.moreBusy) return;
        var token = state.od.token;
        var url = RTP.episodePageUrl(programme, programme.lastId, (programme.page || 1) + 1);
        if (!url) return;
        state.od.moreBusy = true;
        state.od.moreError = false;
        if (auto) {
            updateMoreTile();
        } else {
            state.od.focusMore = true;
            renderProgramme();
        }
        bridge.get(url).then(function (html) {
            // The viewer may have started an episode while this was in flight.
            // Accept the page as long as this is still the same programme, and
            // only repaint when the programme screen is the current one.
            if (token !== state.od.token || state.od.programme !== programme) return;
            var page = RTP.parseEpisodePage(html);
            state.od.moreBusy = false;
            var seen = {};
            programme.episodes.forEach(function (episode) { seen[episode.id] = true; });
            var firstNew = '';
            var fresh = [];
            page.episodes.forEach(function (episode) {
                if (!seen[episode.id]) {
                    seen[episode.id] = true;
                    if (!firstNew) firstNew = episode.path;
                    programme.episodes.push(episode);
                    fresh.push(episode);
                }
            });
            programme.page = (programme.page || 1) + 1;
            programme.lastId = page.lastId || '';
            if (page.total) programme.total = page.total;
            if (!page.episodes.length) programme.lastId = '';
            if (state.screen !== 'programme') return;
            var list = els.view.querySelector('.episodes');
            if (auto && list) {
                // In place: the viewer is moving down the list and must not
                // lose their row or their scroll position.
                list.insertAdjacentHTML('beforeend', fresh.map(function (episode) {
                    return episodeRow(episode, programme.name, programme.image);
                }).join(''));
                var count = els.view.querySelector('.proginfo .note');
                if (count) count.textContent = episodeCountText(programme);
                updateMoreTile();
                maybeLoadMoreEpisodes();
                return;
            }
            state.od.focusEpisode = firstNew;
            state.od.focusMore = !firstNew;
            renderProgramme();
        }).catch(function () {
            if (token !== state.od.token || state.od.programme !== programme) return;
            state.od.moreBusy = false;
            state.od.moreError = true;
            if (state.screen !== 'programme') return;
            if (auto) { updateMoreTile(); return; }
            state.od.focusMore = true;
            renderProgramme();
        });
    }

    // ----- player ------------------------------------------------------------

    function showScreen(name, keepTabs) {
        state.holdTabs = !!keepTabs;
        if (state.screen === 'player') { state.returnScreen = name; }
        if (name === 'guide') renderGuide();
        else if (name === 'ondemand') renderOndemand();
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
        state.playerKind = 'live';
        state.playerEpisode = null;
        state.playerDvr = false;
        state.channelIndex = index;
        state.playerChannel = channel;
        var token = ++state.playerToken;

        els.player.classList.add('on');
        els.player.setAttribute('aria-hidden', 'false');
        setNav(null);
        renderPlayerControls();
        playerHints();
        hideMessage();
        setOverlay(true);
        stopPlayback();
        clearFocus();

        resolveStream(channel).then(function (plan) {
            if (token !== state.playerToken) return;
            if (!plan) { unavailable(); return; }
            playPlan(plan, token);
        }).catch(function () {
            if (token === state.playerToken) unavailable();
        });
    }

    function resolveStream(channel) {
        var legacy = RTP.legacyUrl(channel.key);
        function fromLegacy() {
            if (!legacy) return Promise.resolve(null);
            return healthyLegacy(legacy).then(function (ok) {
                return ok && RTP.isStreamUrl(legacy) ? { kind: 'hls', url: legacy } : null;
            });
        }
        // RTP1/RTP2 carry both a FairPlay HLS and a Widevine DASH. The page's
        // DASH is preferred; the older clear rendition is the fallback when
        // the CDM is missing or refuses it.
        return bridge.get(RTP.channelUrl(channel)).then(function (html) {
            var plan = DRM.plan(RTP.parseStream(html));
            if (plan.kind !== 'none' && plan.kind !== 'protected') {
                // A bridge without drmReady is the browser preview's fake one:
                // no CDM there, so the clear rendition is the honest choice.
                if (plan.kind === 'dash' && !bridge.drmReady) {
                    return fromLegacy().then(function (fallback) { return fallback || plan; });
                }
                return plan;
            }
            return fromLegacy();
        }).catch(function () {
            return fromLegacy();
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

    function playPlan(plan, token) {
        if (!plan || plan.kind === 'none') {
            if (state.playerKind === 'ondemand') episodeUnavailable();
            else unavailable();
            return;
        }
        if (plan.kind === 'protected') { protectedPlayback(); return; }
        if (plan.kind === 'dash') { playDash(plan.url, token); return; }
        playUrl(plan.url, token);
    }

    function armResume() {
        if (state.playerKind !== 'ondemand') return;
        var video = els.video;
        if (resumeHandler) video.removeEventListener('loadedmetadata', resumeHandler);
        resumeHandler = function () { applyResume(); };
        video.addEventListener('loadedmetadata', resumeHandler);
    }

    // RTP1/RTP2's older clear HLS still answers. If the CDM is missing or the
    // DASH fails, keep the channel watchable instead of a dead end.
    function playLegacyFallback(token) {
        var channel = state.playerChannel;
        var legacy = state.playerKind === 'live' && channel && RTP.legacyUrl(channel.key);
        if (!legacy) return false;
        healthyLegacy(legacy).then(function (ok) {
            if (token !== state.playerToken) return;
            if (ok && RTP.isStreamUrl(legacy)) {
                stopPlayback();
                hideMessage();
                playUrl(legacy, token);
            } else {
                unavailable();
            }
        });
        return true;
    }

    // Protected playback: wait for the CDM (the first launch downloads it),
    // then hand the DASH manifest to shaka-player with RTP's licence request.
    function playDash(url, token) {
        if (!RTP.isStreamUrl(url)) {
            showMessage(T('error.streamHost'), {
                retry: false,
                backText: state.playerKind === 'ondemand' ? T('back.programme') : T('back.back')
            });
            messageHints();
            return;
        }
        // A live DASH has no timeshift here.
        if (state.playerDvr) {
            state.playerDvr = false;
            renderPlayerControls();
            playerHints();
        }
        armResume();
        showMessage(T('loading.protected'), {
            retry: false,
            backText: state.playerKind === 'ondemand' ? T('back.programme') : T('back.back')
        });
        messageHints();
        var ready = bridge.drmReady ? bridge.drmReady() : Promise.resolve({ supported: false });
        ready.then(function (status) {
            if (token !== state.playerToken) return;
            if (!status || !status.supported || !status.ready ||
                    !window.DRM || !DRM.supported(window.shaka)) {
                if (!playLegacyFallback(token)) protectedPlayback();
                return;
            }
            hideMessage();
            playerHints();
            setOverlay(true);
            if (state.playerKind === 'ondemand') renderPlayerOverlay();
            var player = new window.shaka.Player();
            state.shaka = player;
            DRM.configure(window.shaka, player);
            player.addEventListener('error', function (event) {
                if (token !== state.playerToken) return;
                var detail = event && event.detail;
                var drmError = detail && window.shaka.util && window.shaka.util.Error &&
                    detail.category === window.shaka.util.Error.Category.DRM;
                if (playLegacyFallback(token)) return;
                if (drmError) protectedPlayback();
                else if (state.playerKind === 'ondemand') episodeUnavailable();
                else unavailable();
            });
            player.attach(els.video).then(function () {
                if (token !== state.playerToken) return null;
                return player.load(url);
            }).then(function () {
                if (token !== state.playerToken) return;
                els.video.play().catch(function () { /* a key press got us here */ });
                setTimeout(applyResume, 0);
            }).catch(function () {
                if (token !== state.playerToken) return;
                if (playLegacyFallback(token)) return;
                if (state.playerKind === 'ondemand') episodeUnavailable();
                else unavailable();
            });
        }).catch(function () {
            if (token !== state.playerToken) return;
            if (!playLegacyFallback(token)) protectedPlayback();
        });
    }

    function playUrl(url, token) {
        // Last line of defence: the player never loads a host RTP's page did
        // not own, even if a future parser path missed the check.
        if (!RTP.isStreamUrl(url)) {
            showMessage(T('error.streamHost'), {
                retry: false,
                backText: state.playerKind === 'ondemand' ? T('back.programme') : T('back.back')
            });
            messageHints();
            return;
        }
        var video = els.video;
        var dvr = state.playerKind === 'live' && RTP.hasDvr(url);
        if (dvr !== state.playerDvr) {
            state.playerDvr = dvr;
            renderPlayerControls();
            playerHints();
        }
        // An episode watched part way resumes once its length is known. The
        // listener is one per playback and is dropped by stopPlayback.
        armResume();
        // Radio episodes are plain MP3 and a stray MP4 is a file too: give any
        // non-playlist URL to the video element, which plays both.
        if (url.indexOf('.m3u8') < 0) {
            state.directMedia = true;
            video.src = url;
            video.play().catch(function () {});
            setTimeout(applyResume, 0);
            return;
        }
        state.directMedia = false;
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
                setTimeout(applyResume, 0);
            });
            hls.on(window.Hls.Events.ERROR, function (_event, data) {
                if (token !== state.playerToken || !data || !data.fatal) return;
                if (state.playerKind === 'ondemand') episodeUnavailable();
                else unavailable();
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
        if (state.playerKind === 'ondemand') episodeUnavailable();
        else unavailable();
    }

    function stopPlayback() {
        state.directMedia = false;
        state.videoStarted = false;
        clearOverlayHide();
        if (resumeHandler) {
            els.video.removeEventListener('loadedmetadata', resumeHandler);
            resumeHandler = null;
        }
        if (state.hls) {
            state.hls.destroy();
            state.hls = null;
        }
        if (state.shaka) {
            try { state.shaka.destroy(); } catch (e) { /* nothing playing */ }
            state.shaka = null;
        }
        try {
            els.video.pause();
            els.video.removeAttribute('src');
            els.video.load();
        } catch (e) { /* nothing playing */ }
    }

    // On-demand controls only apply while the player is open and no error
    // message owns the buttons. A live channel has no pause or seek here.
    function ondemandActive() {
        return state.screen === 'player' && state.playerKind === 'ondemand' &&
            !els.pmessage.classList.contains('show');
    }

    function playerOverlayActive() {
        return state.screen === 'player' && !els.pmessage.classList.contains('show');
    }

    function playerControlFocused() {
        return !!state.focused && !!state.focused.dataset.paction &&
            els.poverlay.contains(state.focused);
    }

    var overlayTimer = null;
    var resumeHandler = null;
    var lastProgressSave = 0;

    // Where an on-demand episode got to. Saved at most every five seconds,
    // and at once when pausing or leaving, so a power cut loses little.
    function saveEpisodeProgress(force) {
        if (state.screen !== 'player' || state.playerKind !== 'ondemand' || !state.playerEpisode) return;
        var video = els.video;
        if (!isFinite(video.duration) || video.duration <= 0) return;
        var now = Date.now();
        if (!force && now - lastProgressSave < 5000) return;
        lastProgressSave = now;
        profile.saveProgress(episodeIdOf(state.playerEpisode.path), video.currentTime, video.duration);
    }

    function applyResume() {
        if (state.screen !== 'player' || state.playerKind !== 'ondemand' || !state.pendingResume) return;
        var video = els.video;
        if (!isFinite(video.duration) || video.duration <= 0) return;
        var at = state.pendingResume;
        state.pendingResume = 0;
        if (at < 3 || at >= video.duration - 3) return;
        video.currentTime = at;
        if (state.overlay) renderPlayerOverlay();
    }

    function clearOverlayHide() {
        if (overlayTimer) {
            clearTimeout(overlayTimer);
            overlayTimer = null;
        }
    }

    // The overlay is useful after a press, not for the whole programme or
    // channel. Hide it four seconds later. On demand it stays up while paused
    // so the paused frame still says where it is.
    function armOverlayHide() {
        clearOverlayHide();
        if (!playerOverlayActive()) return;
        if (state.playerKind === 'ondemand' && els.video.paused) return;
        overlayTimer = setTimeout(function () {
            overlayTimer = null;
            if (!playerOverlayActive()) return;
            if (state.playerKind === 'ondemand' && els.video.paused) return;
            setOverlay(false);
        }, 4000);
    }

    function showPlayerOverlay() {
        if (playerOverlayActive()) setOverlay(true);
    }

    function toggleOverlay() {
        if (!playerOverlayActive()) return;
        setOverlay(!state.overlay);
    }

    function togglePlayback() {
        if (!ondemandActive()) return;
        if (els.video.paused) els.video.play().catch(function () { /* not ready yet */ });
        else els.video.pause();
        setOverlay(true);
    }

    function seekBy(seconds) {
        if (!ondemandActive()) return;
        var video = els.video;
        var duration = video.duration;
        var next = video.currentTime + seconds;
        if (isFinite(duration) && duration > 0) next = Math.min(duration - 0.25, next);
        video.currentTime = Math.max(0, next);
        setOverlay(true);
    }

    // Only the live channels on RTP's DVR path keep enough past segments to
    // seek. The rest carry a short sliding window (20 four-second segments on
    // 2026-11-29), which is not a timeshift, so they stay live-only.
    function liveDvrActive() {
        return state.screen === 'player' && state.playerKind === 'live' && state.playerDvr &&
            !els.pmessage.classList.contains('show');
    }

    function liveSeekable() {
        var ranges = els.video.seekable;
        if (!ranges || !ranges.length) return null;
        var start = ranges.start(0);
        var end = ranges.end(ranges.length - 1);
        if (!isFinite(start) || !isFinite(end) || end <= start) return null;
        return { start: start, end: end };
    }

    function seekLiveBy(seconds) {
        var range = liveSeekable();
        if (!range) return;
        var next = els.video.currentTime + seconds;
        next = Math.max(range.start, Math.min(range.end - 0.5, next));
        els.video.currentTime = next;
        setOverlay(true);
    }

    function jumpToLive() {
        var range = liveSeekable();
        if (!range) return;
        var target = range.end - 0.5;
        if (state.hls && isFinite(state.hls.liveSyncPosition) &&
                state.hls.liveSyncPosition > range.start && state.hls.liveSyncPosition < range.end) {
            target = state.hls.liveSyncPosition;
        }
        els.video.currentTime = target;
        if (els.video.paused) els.video.play().catch(function () { /* not ready yet */ });
        setOverlay(true);
    }

    function seekStep(seconds) {
        if (ondemandActive()) seekBy(seconds);
        else if (liveDvrActive()) seekLiveBy(seconds);
    }

    // The scrub bar spans an on-demand episode's whole length, or a DVR
    // channel's retained window. Live without DVR has none.
    function scrubRange() {
        if (ondemandActive()) {
            var duration = els.video.duration;
            if (!isFinite(duration) || duration <= 0) return null;
            return { start: 0, end: duration, position: els.video.currentTime };
        }
        if (liveDvrActive()) {
            var range = liveSeekable();
            if (!range) return null;
            return { start: range.start, end: range.end, position: els.video.currentTime };
        }
        return null;
    }

    function renderScrub() {
        var range = scrubRange();
        if (!range) {
            els.pscrub.classList.remove('show');
            els.pscrub.setAttribute('aria-hidden', 'true');
            return;
        }
        var span = range.end - range.start;
        var ratio = span > 0 ? (range.position - range.start) / span : 0;
        ratio = Math.max(0, Math.min(1, ratio));
        els.pscrub.classList.add('show');
        els.pscrub.setAttribute('aria-hidden', 'false');
        els.pscrub.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
        var fill = els.pscrub.querySelector('.scrubfill');
        var knob = els.pscrub.querySelector('.scrubknob');
        if (fill) fill.style.width = (ratio * 100) + '%';
        if (knob) knob.style.left = (ratio * 100) + '%';
    }

    function scrubTo(clientX) {
        var range = scrubRange();
        if (!range) return;
        var rect = els.pscrub.getBoundingClientRect();
        if (rect.width <= 0) return;
        var ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        var target = range.start + (range.end - range.start) * ratio;
        if (state.playerKind === 'ondemand') {
            var duration = els.video.duration;
            if (!isFinite(duration) || duration <= 0) return;
            els.video.currentTime = Math.max(0, Math.min(duration - 0.25, target));
        } else {
            els.video.currentTime = Math.max(range.start, Math.min(range.end - 0.5, target));
        }
        setOverlay(true);
        renderPlayerOverlay();
    }

    function timecode(seconds) {
        if (!isFinite(seconds) || seconds < 0) return '--:--';
        var total = Math.floor(seconds);
        var minutes = Math.floor(total / 60);
        var rest = total % 60;
        return minutes + ':' + (rest < 10 ? '0' : '') + rest;
    }

    function ondemandPosition() {
        return timecode(els.video.currentTime) + ' / ' + timecode(els.video.duration);
    }

    function unavailable() {
        stopPlayback();
        showMessage(T('error.channelUnavailable'), {
            detail: T('error.channelUnavailableDetail')
        });
        messageHints();
    }

    function episodeUnavailable() {
        stopPlayback();
        showMessage(T('error.episodeUnavailable'), {
            backText: T('back.programme'),
            detail: T('error.episodeUnavailableDetail')
        });
        messageHints();
    }

    function protectedPlayback() {
        stopPlayback();
        showMessage(T('error.protected'), {
            retry: false,
            backText: state.playerKind === 'ondemand' ? T('back.programme') : T('back.back'),
            detail: T('error.protectedDetail')
        });
        messageHints();
    }

    function showMessage(text, options) {
        options = options || {};
        els.pmessage.classList.add('show');
        updateBackChip();
        els.pmessage.querySelector('h2').textContent = text;
        var detail = els.pmessage.querySelector('p');
        if (detail) detail.textContent = options.detail || '';
        var retry = els.pmessage.querySelector('[data-paction="retry"]');
        var back = els.pmessage.querySelector('[data-paction="back"]');
        if (retry) retry.style.display = options.retry === false ? 'none' : '';
        if (back) back.textContent = options.backText || T('back.back');
        setFocus(options.retry === false ? back : retry, false);
        setOverlay(false);
    }

    function hideMessage() {
        els.pmessage.classList.remove('show');
        updateBackChip();
        clearFocus();
    }

    // options.fromGuide: a Guide programme watched again. It names itself (the
    // programme page behind the viewer, if any, is another programme) and B
    // returns to the Guide.
    function playEpisode(path, options) {
        if (!RTP.isPlayPath(path)) return;
        options = options || {};
        if (state.screen !== 'player') state.returnScreen = state.screen;
        state.screen = 'player';
        state.playerKind = 'ondemand';
        renderPlayerControls();
        var programme = options.fromGuide ? null : state.od.programme;
        if (!options.fromGuide) state.od.episodeKey = path;
        state.playerEpisode = {
            path: path,
            title: options.title || (programme && programme.name) || T('od.episode'),
            programme: options.title || (programme && programme.name) || '',
            date: options.date || '',
            fromGuide: !!options.fromGuide,
            mediaType: ''
        };
        var token = ++state.playerToken;

        els.player.classList.add('on');
        els.player.setAttribute('aria-hidden', 'false');
        setNav(null);
        playerHints();
        stopPlayback();
        var saved = profile.progress(episodeIdOf(path));
        state.pendingResume = saved && !saved.watched ? saved.position : 0;
        clearFocus();
        showMessage(T('loading.episode'), { retry: false, backText: T('back.back') });
        messageHints();

        bridge.get(RTP.playUrl(path)).then(function (html) {
            if (token !== state.playerToken || state.screen !== 'player' || state.playerKind !== 'ondemand') return;
            var episode = RTP.parseEpisode(html);
            state.playerEpisode = {
                path: path,
                title: episode.episodeTitle || options.title || episode.name || (programme && programme.name) || T('od.episode'),
                programme: options.title || (programme && programme.name) || episode.programmeTitle || '',
                date: episode.episodeDate || options.date || '',
                fromGuide: !!options.fromGuide,
                mediaType: episode.mediaType
            };
            var plan = DRM.plan(episode);
            if (plan.kind === 'protected') { protectedPlayback(); return; }
            if (episode.hostBlocked) {
                showMessage(T('error.streamHost'), {
                    retry: false,
                    backText: T('back.programme'),
                    detail: T('error.streamHostDetail')
                });
                messageHints();
                return;
            }
            if (plan.kind === 'none') { episodeUnavailable(); return; }
            hideMessage();
            playerHints();
            setOverlay(true);
            renderPlayerOverlay();
            playPlan(plan, token);
        }).catch(function () {
            if (token === state.playerToken && state.screen === 'player' && state.playerKind === 'ondemand') {
                episodeUnavailable();
            }
        });
    }

    function setOverlay(show) {
        state.overlay = !!show;
        els.poverlay.classList.toggle('show', state.overlay);
        updateBackChip();
        if (state.overlay && state.screen === 'player') {
            renderPlayerOverlay();
            armOverlayHide();
        } else {
            clearOverlayHide();
            if (state.focused && els.poverlay.contains(state.focused)) clearFocus();
        }
    }

    function pcontrol(action, label) {
        return '<div class="pcontrol" data-focus data-region="playerControls" data-paction="' + action + '">' +
            escapeHtml(label) + '</div>';
    }

    function renderPlayerControls() {
        var focusedAction = state.focused && state.focused.dataset.paction &&
            els.pcontrols.contains(state.focused) ? state.focused.dataset.paction : '';
        var html = '';
        if (state.playerKind === 'ondemand') {
            html =
                pcontrol('back', T('action.back')) +
                pcontrol('seekback', T('player.replay10')) +
                pcontrol('playpause', T('hint.playPause')) +
                pcontrol('seekforward', T('player.forward30'));
        } else if (state.playerChannel) {
            var on = isFavouriteChannel(state.playerChannel);
            html = pcontrol('fav', on ? T('fav.channelRemove') : T('fav.channelAdd'));
            if (state.playerDvr) {
                html += pcontrol('seekback', T('player.replay30')) +
                    pcontrol('seekforward', T('player.forward30')) +
                    pcontrol('live', T('player.backToLive'));
            }
        }
        els.pcontrols.innerHTML = html;
        els.pcontrols.classList.toggle('show', !!html);
        if (focusedAction) {
            var again = els.pcontrols.querySelector('[data-paction="' + focusedAction + '"]');
            if (again) setFocus(again, false);
        }
    }

    function toggleChannelFavourite(channel) {
        if (!channel) return false;
        var on = profile.toggleFavourite({
            kind: 'channel',
            key: channelFavouriteKey(channel.key),
            name: channel.name || '',
            path: channel.path || '',
            image: channel.logo || ''
        });
        Array.prototype.forEach.call(document.querySelectorAll('[data-favchannel]'), function (star) {
            if (star.dataset.favchannel !== channel.key) return;
            star.classList.toggle('on', on);
            star.textContent = on ? '★' : '☆';
            star.setAttribute('aria-label', on ? T('fav.channelRemove') : T('fav.channelAdd'));
        });
        if (state.screen === 'live') refreshLiveFavourites();
        renderPlayerControls();
        showToast(on ? T('fav.added') : T('fav.removed'), 2000);
        return on;
    }

    function toggleProgrammeCard(star) {
        var path = star.dataset.favprogramme;
        var tile = star.closest ? star.closest('.ptile') : null;
        var image = tile && tile.querySelector('.poster img');
        var name = tile && tile.querySelector('.cname') ? tile.querySelector('.cname').textContent : '';
        var on = profile.toggleFavourite({
            kind: 'programme',
            key: programmeFavouriteKey(path),
            name: name,
            path: path,
            image: image ? image.getAttribute('src') || '' : ''
        });
        Array.prototype.forEach.call(document.querySelectorAll('[data-favprogramme]'), function (other) {
            if (other.dataset.favprogramme !== path) return;
            other.classList.toggle('on', on);
            other.textContent = on ? '★' : '☆';
            other.setAttribute('aria-label', on ? T('od.unfavourite') : T('od.favourite'));
        });
        showToast(on ? T('fav.added') : T('fav.removed'), 2000);
        // Removing the last card of the Favourites tab should empty the tab,
        // not leave a star-only tile behind.
        if (!on && state.od.category === 'favourites') renderOndemand();
    }

    function renderPlayerOverlay() {
        renderScrub();
        if (state.playerKind === 'ondemand') {
            var episode = state.playerEpisode;
            if (!episode) return;
            els.pnow.textContent = episode.title;
            var bits = [];
            if (episode.programme && episode.programme !== episode.title) bits.push(episode.programme);
            if (episode.date) bits.push(episode.date);
            if (state.videoStarted && els.video.paused && !els.video.ended) bits.push(T('player.paused'));
            bits.push(ondemandPosition());
            els.pnext.textContent = bits.join(' · ');
            return;
        }
        var channel = state.playerChannel;
        if (!channel) return;
        var cached = state.liveEpg.get(channel.key);
        if (cached && cached.dateKey === todayKey()) {
            var next = RTP.nowNext(cached.guide.programmes, new Date());
            els.pnow.textContent = channel.name + (next.now ? ' · ' + next.now.name : '');
            els.pnext.textContent = next.next
                ? T('live.next') + ' ' + timeText(next.next.start) + ' · ' + next.next.name
                : '';
            return;
        }
        els.pnow.textContent = channel.name;
        els.pnext.textContent = channel.kind === 'radio' ? T('player.liveRadio') : T('player.live');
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
        if (action === 'retry') {
            if (state.playerKind === 'ondemand' && state.playerEpisode) {
                var again = state.playerEpisode;
                playEpisode(again.path, again.fromGuide
                    ? { fromGuide: true, title: again.programme, date: again.date } : undefined);
            } else {
                openChannel(state.channelIndex);
            }
            return;
        }
        if (action === 'back') { leavePlayer(); return; }
        if (action === 'fav') { toggleChannelFavourite(state.playerChannel); return; }
        if (action === 'live') { jumpToLive(); return; }
        if (action === 'seekback') { seekStep(state.playerKind === 'live' ? -30 : -10); return; }
        if (action === 'playpause') { togglePlayback(); return; }
        if (action === 'seekforward') { seekStep(30); return; }
    }

    function leavePlayer() {
        saveEpisodeProgress(true);
        var wasOnDemand = state.playerKind === 'ondemand';
        var fromGuide = !!(state.playerEpisode && state.playerEpisode.fromGuide);
        state.playerToken++;
        stopPlayback();
        hideMessage();
        setOverlay(false);
        els.player.classList.remove('on');
        els.player.setAttribute('aria-hidden', 'true');
        state.screen = state.returnScreen || 'live';
        state.playerKind = 'live';
        state.playerEpisode = null;
        state.playerDvr = false;
        clearFocus();
        if (wasOnDemand && !fromGuide && state.od.programme) {
            renderProgramme();
            return;
        }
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

    function setInputKind(kind) {
        state.inputKind = kind;
        document.body.classList.toggle('pointer', kind === 'pointer');
        updateBackChip();
    }

    function searchInputFocused() {
        var active = document.activeElement;
        return !!(active && active.dataset && active.dataset.searchinput !== undefined);
    }

    function ok() {
        if (state.focused && state.focused.dataset && state.focused.dataset.searchinput !== undefined) {
            runSearch(state.focused.value);
            return;
        }
        if (state.screen === 'player') {
            if (els.pmessage.classList.contains('show')) {
                activate(state.focused);
                return;
            }
            if (state.focused && state.focused.dataset.paction) {
                activate(state.focused);
                return;
            }
            if (state.playerKind === 'ondemand') {
                togglePlayback();
                return;
            }
            setOverlay(!state.overlay);
            return;
        }
        activate(state.focused);
    }

    function back() {
        state.holdTabs = false;
        if (state.screen === 'player') { leavePlayer(); return; }
        if (state.screen === 'guide' && state.guideDetail) { closeGuideDetails(); return; }
        if (state.screen === 'programme') { cancelOndemandWait(); renderOndemand(); return; }
        if (state.screen === 'ondemand') { cancelOndemandWait(); renderLive(); return; }
        if (state.screen === 'guide') { renderLive(); return; }
        confirmQuit();
    }

    document.addEventListener('keydown', function (event) {
        var key = event.key;
        setInputKind('key');
        // Typing in the search box: letters, digits and spaces belong to it.
        // Only Enter (search), Escape (leave the box) and Up/Down (go to the
        // results) are ours, so the number pad and a keyboard both type.
        if (searchInputFocused()) {
            if (key === 'Enter') {
                event.preventDefault();
                runSearch(document.activeElement.value);
                return;
            }
            if (key === 'Escape') {
                event.preventDefault();
                document.activeElement.blur();
                setFocus(els.view.querySelector('[data-odsearch]') || currentTab());
                return;
            }
            if (key === 'ArrowDown' || key === 'ArrowUp') {
                event.preventDefault();
                var direction = key === 'ArrowDown' ? 'down' : 'up';
                document.activeElement.blur();
                var firstResult = direction === 'down' && (els.view.querySelector('.odgrid [data-odprogramme]') ||
                    els.view.querySelector('[data-odsearchretry]'));
                if (firstResult) setFocus(firstResult);
                else moveFocus(direction);
                return;
            }
            return;
        }
        if (state.screen === 'player' && key.indexOf('Arrow') === 0) showPlayerOverlay();
        if (state.screen === 'player' && state.playerKind === 'live' && /^[1-9]$/.test(key)) {
            jumpToNumber(key);
            event.preventDefault();
            return;
        }
        if (playerControlFocused() && (key === 'ArrowLeft' || key === 'ArrowRight')) {
            moveFocus(key === 'ArrowLeft' ? 'left' : 'right');
            event.preventDefault();
            return;
        }
        if ((ondemandActive() || liveDvrActive()) && (key === 'ArrowLeft' || key === 'ArrowRight')) {
            seekStep(key === 'ArrowLeft' ? (state.playerKind === 'live' ? -30 : -10) : 30);
            event.preventDefault();
            return;
        }
        if (key === 'ArrowLeft') { moveFocus('left'); event.preventDefault(); }
        else if (key === 'ArrowRight') { moveFocus('right'); event.preventDefault(); }
        else if (key === 'ArrowUp') { moveFocus('up'); event.preventDefault(); }
        else if (key === 'ArrowDown') { moveFocus('down'); event.preventDefault(); }
        else if (key === 'Enter' || key === ' ') { ok(); event.preventDefault(); }
        else if (key === 'Escape' || key === 'Backspace') { back(); event.preventDefault(); }
        else if (key === 'PageUp') {
            if (state.screen === 'player' && state.playerKind === 'live') channelStep(-1);
            else if (state.screen !== 'player') pageMove('up');
            event.preventDefault();
        }
        else if (key === 'PageDown') {
            if (state.screen === 'player' && state.playerKind === 'live') channelStep(1);
            else if (state.screen !== 'player') pageMove('down');
            event.preventDefault();
        }
        else if (key === '[' || key === ']') { stepGuideDay(key === '[' ? -1 : 1); event.preventDefault(); }
        else if (key === 'g' || key === 'G') { if (state.screen !== 'player') showScreen('guide'); event.preventDefault(); }
        else if (key === 'l' || key === 'L') { if (state.screen !== 'player') showScreen('live'); event.preventDefault(); }
        else if (key === 'i' || key === 'I') { if (state.screen === 'player') toggleOverlay(); event.preventDefault(); }
    });

    document.addEventListener('pointerdown', function () {
        setInputKind('pointer');
    }, true);

    // A search box is typed into, not repainted: keep the query in state so a
    // later paint (or the Pesquisar chip) uses what is on screen.
    document.addEventListener('input', function (event) {
        if (event.target && event.target.dataset && event.target.dataset.searchinput !== undefined) {
            state.od.searchQuery = event.target.value;
        }
    });

    Array.prototype.forEach.call(document.querySelectorAll('.backchip, .playerback'), function (button) {
        button.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopPropagation();
            setInputKind('pointer');
            back();
        });
    });

    // The scrub bar is dragged with a finger or a mouse. It is not a focus
    // stop: the pad and the remote use Left/Right, which already seek.
    var scrubbing = false;
    els.pscrub.addEventListener('pointerdown', function (event) {
        event.preventDefault();
        event.stopPropagation();
        setInputKind('pointer');
        scrubbing = true;
        try { els.pscrub.setPointerCapture(event.pointerId); } catch (error) { /* old engine */ }
        scrubTo(event.clientX);
    });
    els.pscrub.addEventListener('pointermove', function (event) {
        if (!scrubbing) return;
        event.preventDefault();
        event.stopPropagation();
        scrubTo(event.clientX);
    });
    ['pointerup', 'pointercancel'].forEach(function (name) {
        els.pscrub.addEventListener(name, function (event) {
            if (!scrubbing) return;
            scrubbing = false;
            event.stopPropagation();
            try { els.pscrub.releasePointerCapture(event.pointerId); } catch (error) { /* old engine */ }
        });
    });
    els.pscrub.addEventListener('click', function (event) {
        event.stopPropagation();
    });

    // The TV sends a touch as an X mouse click (mousemove, mousedown, mouseup,
    // click at one point), and some Electron builds deliver that without the
    // pointer events above. Handle the mouse events as well; a duplicate seek
    // to the same point is harmless.
    els.pscrub.addEventListener('mousedown', function (event) {
        event.preventDefault();
        event.stopPropagation();
        setInputKind('pointer');
        scrubbing = true;
        scrubTo(event.clientX);
    });
    els.pscrub.addEventListener('mousemove', function (event) {
        if (!scrubbing) return;
        event.preventDefault();
        event.stopPropagation();
        scrubTo(event.clientX);
    });
    ['mouseup', 'mouseleave'].forEach(function (name) {
        els.pscrub.addEventListener(name, function () { scrubbing = false; });
    });
    els.pscrub.addEventListener('click', function (event) {
        event.stopPropagation();
        // A plain click that never produced a usable down event still seeks.
        if (!scrubbing) scrubTo(event.clientX);
    });

    // Moving the mouse over the scrub bar brings the overlay back; while it is
    // over the overlay, the four-second release must not take the bar away
    // just as the click arrives. A click elsewhere on the video still toggles
    // the overlay, as before.
    function overScrubBand(event) {
        var rect = els.pscrub.getBoundingClientRect();
        if (!rect.width || !rect.height) return false;
        var slack = Math.max(24, rect.height);
        return event.clientX >= rect.left && event.clientX <= rect.right &&
            event.clientY >= rect.top - slack && event.clientY <= rect.bottom + slack;
    }
    function hoverOverlay(event) {
        if (state.screen !== 'player') return;
        if (!state.overlay) {
            if (overScrubBand(event)) setOverlay(true);
            return;
        }
        if (event && els.poverlay.contains(event.target)) clearOverlayHide();
    }
    els.player.addEventListener('pointermove', hoverOverlay);
    els.player.addEventListener('mousemove', hoverOverlay);
    els.poverlay.addEventListener('pointerenter', function () { clearOverlayHide(); });
    els.poverlay.addEventListener('pointerleave', function () { if (state.overlay) armOverlayHide(); });
    els.poverlay.addEventListener('mouseenter', function () { clearOverlayHide(); });
    els.poverlay.addEventListener('mouseleave', function () { if (state.overlay) armOverlayHide(); });

    document.addEventListener('click', function (event) {
        if (event.target.closest && event.target.closest('.backchip, .playerback')) return;
        if (event.target.closest && event.target.closest('#pscrub')) return;
        var star = event.target.closest ? event.target.closest('.favstar') : null;
        if (star) {
            event.preventDefault();
            event.stopPropagation();
            setInputKind('pointer');
            if (star.dataset.favchannel !== undefined) {
                var channel = state.channels.find(function (c) { return c.key === star.dataset.favchannel; });
                if (channel) toggleChannelFavourite(channel);
            } else if (star.dataset.favprogramme !== undefined) {
                toggleProgrammeCard(star);
            }
            return;
        }
        var node = event.target.closest ? event.target.closest('[data-focus]') : null;
        if (!node) {
            if (state.screen === 'player' && !els.pmessage.classList.contains('show')) {
                setOverlay(!state.overlay);
            }
            return;
        }
        setFocus(node);
        activate(node);
    });

    var gamepad = {
        buttons: new Map(),
        axisDirection: '',
        axisAt: 0
    };

    function buttonDown(index) {
        setInputKind('pad');
        if (state.screen === 'player' && index >= 12 && index <= 15) showPlayerOverlay();
        if (index === 0) ok();
        else if (index === 1) back();
        else if (index === 3) toggleOverlay();
        else if (index === 4) {
            if (state.screen === 'player' && state.playerKind === 'live') channelStep(-1);
            else if (state.screen !== 'player') pageMove('up');
        }
        else if (index === 5) {
            if (state.screen === 'player' && state.playerKind === 'live') channelStep(1);
            else if (state.screen !== 'player') pageMove('down');
        }
        else if (index === 6) stepGuideDay(-1);
        else if (index === 7) stepGuideDay(1);
        else if (index === 12) moveFocus('up');
        else if (index === 13) moveFocus('down');
        else if (index === 14) {
            if ((ondemandActive() || liveDvrActive()) && !playerControlFocused()) seekStep(state.playerKind === 'live' ? -30 : -10);
            else moveFocus('left');
        }
        else if (index === 15) {
            if ((ondemandActive() || liveDvrActive()) && !playerControlFocused()) seekStep(30);
            else moveFocus('right');
        }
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
                    setInputKind('pad');
                    if (state.screen === 'player') showPlayerOverlay();
                    if ((ondemandActive() || liveDvrActive()) && !playerControlFocused() &&
                            (direction === 'left' || direction === 'right')) {
                        seekStep(direction === 'left' ? (state.playerKind === 'live' ? -30 : -10) : 30);
                    } else {
                        moveFocus(direction);
                    }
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
        applyStaticText();
        setHints([['←↑↓→', T('hint.move')], ['A', T('hint.watch')]]);
        els.view.innerHTML = '<p class="note">' + escapeHtml(T('loading.channels')) + '</p>';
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

    // The overlay's position line follows playback while it is open; the
    // 15-second tick is too coarse for a seek to feel like it worked.
    els.video.addEventListener('timeupdate', function () {
        if (state.screen === 'player' && state.playerKind === 'ondemand') {
            saveEpisodeProgress(false);
            if (state.overlay) renderPlayerOverlay();
        }
    });

    els.video.addEventListener('playing', function () {
        state.videoStarted = true;
        if (state.screen === 'player' && state.overlay) {
            if (state.playerKind === 'ondemand') renderPlayerOverlay();
            armOverlayHide();
        }
    });

    els.video.addEventListener('pause', function () {
        clearOverlayHide();
        if (state.videoStarted) saveEpisodeProgress(true);
        if (state.screen === 'player' && state.playerKind === 'ondemand' && state.overlay) {
            renderPlayerOverlay();
        }
    });

    // The last frame counts as watched, even when the last timeupdate came a
    // few seconds before it.
    els.video.addEventListener('ended', function () {
        if (state.screen !== 'player' || state.playerKind !== 'ondemand' || !state.playerEpisode) return;
        var duration = els.video.duration;
        if (isFinite(duration) && duration > 0) {
            profile.saveProgress(episodeIdOf(state.playerEpisode.path), duration, duration);
        }
        if (state.overlay) renderPlayerOverlay();
    });

    // A plain MP3/MP4 cannot report a problem through hls.js, so the element
    // itself says when it gave up. hls.js errors are handled above.
    els.video.addEventListener('error', function () {
        if (state.screen !== 'player' || !state.directMedia) return;
        state.directMedia = false;
        if (state.playerKind === 'ondemand') episodeUnavailable();
        else unavailable();
    });

    // The browser checks (scripts/browser) drive the real screens through a fake
    // bridge that sets rtp.test. The real Electron bridge never has it.
    if (window.rtp && window.rtp.test) {
        window.__rtpApp = {
            state: state,
            focusables: focusables,
            setFocus: setFocus,
            moveFocus: moveFocus,
            showScreen: showScreen,
            openChannel: openChannel,
            selectOdCategory: selectOdCategory,
            selectOdLetter: selectOdLetter
        };
    }

    tick();
    setInterval(tick, 15000);
    window.requestAnimationFrame(pollGamepads);
    boot();
})();
