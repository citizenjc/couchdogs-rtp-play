'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const RTP = require('../rtp.js');

const programme = (name) => ({ name: name });

test('the letters a list holds are each named once, A to Z then #', () => {
    const letters = RTP.lettersPresent([
        programme('Zorro'),
        programme('Água Viva'),
        programme('A Outra'),
        programme('1 Minuto'),
        programme('Zorro'),
        programme('  ')
    ]);
    assert.deepEqual(letters, ['A', 'Z', '#']);
    assert.deepEqual(RTP.lettersPresent([]), []);
    assert.deepEqual(RTP.lettersPresent(null), []);
});

test('a letter row is complete only when every letter is present', () => {
    const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').map((letter) => programme(letter + ' programa'));
    assert.equal(RTP.hasAllLetters(all), true);
    assert.equal(RTP.hasAllLetters(all.slice(0, -1)), false);
    assert.equal(RTP.hasAllLetters([]), false);
});

test('a letter with no card needs more pages only while the list may have more', () => {
    const list = [programme('Jornal 2'), programme('Telejornal')];
    assert.equal(RTP.letterNeedsMore(list, 'J', false), false);
    assert.equal(RTP.letterNeedsMore(list, 'M', false), true);
    assert.equal(RTP.letterNeedsMore(list, 'M', true), false);
    assert.equal(RTP.letterNeedsMore(list, 'All', false), false);
    assert.equal(RTP.letterNeedsMore([], '', false), false);
});

test('filtering by a letter keeps the list order, and All keeps everything', () => {
    const list = [programme('Jornal da Tarde'), programme('A Outra'), programme('Jornal 2')];
    assert.deepEqual(RTP.filterByLetter(list, 'J').map((p) => p.name),
        ['Jornal da Tarde', 'Jornal 2']);
    assert.deepEqual(RTP.filterByLetter(list, 'All'), list);
    assert.deepEqual(RTP.filterByLetter(list, ''), list);
});
