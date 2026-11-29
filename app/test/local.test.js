'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const LocalStore = require('../local.js');

function memory() {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => { map.set(key, String(value)); },
        map
    };
}

test('a favourite can be added once, kept in newest-first order and removed', () => {
    const storage = memory();
    const profile = LocalStore.create(storage);
    assert.equal(profile.toggleFavourite({ kind: 'programme', key: 'programme:jornal-2', name: 'Jornal 2', path: '/play/p16194/jornal-2' }), true);
    assert.equal(profile.toggleFavourite({ kind: 'channel', key: 'channel:rtp1', name: 'RTP1' }), true);
    assert.deepEqual(profile.favourites().map((f) => f.key), ['channel:rtp1', 'programme:jornal-2']);
    assert.equal(profile.isFavourite('programme', 'programme:jornal-2'), true);
    assert.equal(profile.isFavourite('channel', 'channel:rtp1'), true);
    assert.equal(profile.isFavourite('channel', 'channel:rtp2'), false);

    assert.equal(profile.toggleFavourite({ kind: 'programme', key: 'programme:jornal-2', name: 'Jornal 2' }), false);
    assert.deepEqual(profile.favourites().map((f) => f.key), ['channel:rtp1']);
    assert.equal(profile.isFavourite('programme', 'programme:jornal-2'), false);
});

test('favourites survive a new store over the same storage', () => {
    const storage = memory();
    LocalStore.create(storage).toggleFavourite({ kind: 'channel', key: 'channel:rtp1', name: 'RTP1' });
    const next = LocalStore.create(storage);
    assert.equal(next.isFavourite('channel', 'channel:rtp1'), true);
});

test('bad entries and corrupt stored JSON never throw or reach the screen', () => {
    const storage = memory();
    storage.setItem(LocalStore.keys.favourites, '{not json');
    const profile = LocalStore.create(storage);
    assert.deepEqual(profile.favourites(), []);
    assert.equal(profile.toggleFavourite(null), false);
    assert.equal(profile.toggleFavourite({ kind: 'other', key: 'x', name: 'X' }), false);
    assert.equal(profile.toggleFavourite({ kind: 'channel', key: '', name: 'X' }), false);
    storage.setItem(LocalStore.keys.favourites, JSON.stringify([
        { kind: 'channel', key: 'channel:ok', name: 'Ok' },
        { kind: 'nonsense', key: 'nope', name: 'Nope' },
        null
    ]));
    assert.deepEqual(profile.favourites().map((f) => f.key), ['channel:ok']);
});

test('a partly played episode keeps its position and 90% counts as watched', () => {
    const profile = LocalStore.create(memory());
    const halfway = profile.saveProgress('970893', 600, 1200);
    assert.equal(halfway.position, 600);
    assert.equal(halfway.duration, 1200);
    assert.equal(halfway.watched, false);
    assert.equal(profile.progress('970893').position, 600);

    const almost = profile.saveProgress('970893', 1080, 1200);
    assert.equal(almost.watched, true);
    assert.equal(profile.progress('970893').watched, true);

    profile.clearProgress('970893');
    assert.equal(profile.progress('970893'), null);
});

test('progress ignores nonsense and a disabled storage object', () => {
    const profile = LocalStore.create(memory());
    assert.equal(profile.saveProgress('', 10, 100), null);
    assert.equal(profile.saveProgress('e1', -1, 100), null);
    assert.equal(profile.saveProgress('e1', 10, 0), null);
    assert.equal(profile.saveProgress('e1', 10, NaN), null);

    const broken = {
        getItem: () => { throw new Error('denied'); },
        setItem: () => { throw new Error('denied'); }
    };
    const off = LocalStore.create(broken);
    assert.deepEqual(off.favourites(), []);
    assert.equal(off.toggleFavourite({ kind: 'channel', key: 'channel:rtp1', name: 'RTP1' }), true);
    assert.equal(off.saveProgress('e1', 5, 10).position, 5);
    assert.equal(off.progress('e1'), null);
});
