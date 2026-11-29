// The viewer's own profile: favourites and where each episode got to.
//
// It lives in the app's own localStorage, with no account and nothing sent
// anywhere. Kept free of the DOM and of RTP so node --test can cover it with a
// fake storage object. Every read and write is guarded: a full or disabled
// store must not break a screen.
'use strict';

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LocalStore = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var FAVOURITES_KEY = 'couchdogs.rtp.favourites.v1';
    var PROGRESS_KEY = 'couchdogs.rtp.progress.v1';
    // An episode played this far counts as watched.
    var WATCHED_RATIO = 0.9;
    var MAX_FAVOURITES = 200;

    function memoryStorage() {
        return {
            getItem: function () { return null; },
            setItem: function () {}
        };
    }

    function read(storage, key, fallback) {
        try {
            var raw = storage.getItem(key);
            if (raw == null) return fallback;
            var value = JSON.parse(raw);
            return value == null ? fallback : value;
        } catch (error) {
            return fallback;
        }
    }

    function write(storage, key, value) {
        try {
            storage.setItem(key, JSON.stringify(value));
            return true;
        } catch (error) {
            return false;
        }
    }

    function validEntry(entry) {
        return !!entry && (entry.kind === 'programme' || entry.kind === 'channel') &&
            typeof entry.key === 'string' && entry.key !== '' &&
            typeof entry.name === 'string';
    }

    function cleanEntry(entry) {
        return {
            kind: entry.kind,
            key: entry.key,
            name: String(entry.name || ''),
            path: typeof entry.path === 'string' ? entry.path : '',
            image: typeof entry.image === 'string' ? entry.image : ''
        };
    }

    function validRecord(record) {
        return !!record && typeof record.position === 'number' &&
            typeof record.duration === 'number' &&
            isFinite(record.position) && isFinite(record.duration) &&
            record.duration > 0 && record.position >= 0;
    }

    function create(storage) {
        storage = storage || memoryStorage();

        function favourites() {
            var list = read(storage, FAVOURITES_KEY, []);
            return Array.isArray(list) ? list.filter(validEntry).map(cleanEntry) : [];
        }

        function isFavourite(kind, key) {
            return favourites().some(function (entry) {
                return entry.kind === kind && entry.key === key;
            });
        }

        function toggleFavourite(entry) {
            if (!validEntry(entry)) return false;
            var list = favourites();
            var index = -1;
            for (var i = 0; i < list.length; i++) {
                if (list[i].kind === entry.kind && list[i].key === entry.key) { index = i; break; }
            }
            if (index >= 0) {
                list.splice(index, 1);
                write(storage, FAVOURITES_KEY, list);
                return false;
            }
            list.unshift(cleanEntry(entry));
            write(storage, FAVOURITES_KEY, list.slice(0, MAX_FAVOURITES));
            return true;
        }

        function progress(id) {
            if (!id) return null;
            var all = read(storage, PROGRESS_KEY, {});
            var record = all && typeof all === 'object' ? all[id] : null;
            return validRecord(record) ? record : null;
        }

        function saveProgress(id, position, duration) {
            id = String(id || '');
            position = Number(position);
            duration = Number(duration);
            if (!id || !isFinite(position) || !isFinite(duration) || duration <= 0 || position < 0) {
                return null;
            }
            var all = read(storage, PROGRESS_KEY, {});
            if (!all || typeof all !== 'object' || Array.isArray(all)) all = {};
            var record = {
                position: Math.min(position, duration),
                duration: duration,
                watched: position / duration >= WATCHED_RATIO,
                at: Date.now()
            };
            all[id] = record;
            write(storage, PROGRESS_KEY, all);
            return record;
        }

        function clearProgress(id) {
            var all = read(storage, PROGRESS_KEY, {});
            if (!all || typeof all !== 'object' || !(String(id) in all)) return;
            delete all[id];
            write(storage, PROGRESS_KEY, all);
        }

        return {
            favourites: favourites,
            isFavourite: isFavourite,
            toggleFavourite: toggleFavourite,
            progress: progress,
            saveProgress: saveProgress,
            clearProgress: clearProgress
        };
    }

    return {
        create: create,
        WATCHED_RATIO: WATCHED_RATIO,
        keys: { favourites: FAVOURITES_KEY, progress: PROGRESS_KEY }
    };
}));
