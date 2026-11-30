'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const TEXT = require('../text.js');

test('the string table is European Portuguese and fills named values', () => {
    const t = TEXT.t;

    assert.equal(t('nav.ondemand'), 'Programas');
    assert.equal(t('hint.watch'), 'Ver');
    assert.equal(t('od.showing', { loaded: 12, total: 14 }), 'A mostrar 12 de 14 episódios');
    assert.equal(t('od.emptyLetter', { letter: 'V' }), 'Não há programas começados por V nesta lista.');
    assert.equal(t('od.episodeFallback', { date: '28 nov. 2026' }), 'Episódio 28 nov. 2026');
    // The player's on-demand back button reads as an action, not a place.
    assert.equal(t('back.programme'), 'Voltar ao programa');
});

test('a missing string or value falls back without throwing', () => {
    assert.equal(TEXT.t('missing.key'), 'missing.key');
    assert.equal(TEXT.t('od.showing', { loaded: 1 }), 'A mostrar 1 de {total} episódios');
});

test('the active locale can be set and only known locales are accepted', () => {
    assert.equal(TEXT.current(), 'pt-PT');
    TEXT.setLocale('en');
    assert.equal(TEXT.current(), 'pt-PT');
    assert.deepEqual(Object.keys(TEXT.locales), ['pt-PT']);
});
