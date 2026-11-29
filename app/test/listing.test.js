'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RTP = require('../rtp.js');

function fixture(name) {
    return fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
}

test('a ZigZag path is a play path and keeps its prefix on the programme', () => {
    assert.equal(RTP.isPlayPath('/play/zigzag/p12588/e970917/dinoster-os-herois-quanticos'), true);
    assert.equal(RTP.isPlayPath('/play/zigzag/p12588'), true);
    assert.equal(RTP.isPlayPath('/play/zigzag/../p1'), false);
    assert.equal(RTP.isPlayPath('/play/other/p12588/x'), false);
    const html = `<article class="col-xs-6 col-sm-4 col-md-3">
      <a href="/play/zigzag/p12588/e970917/dinoster-os-herois-quanticos" title="Aceder a Dinoster: Os Heróis Quânticos" class="episode-item ">
        <img src="https://cdn-images.rtp.pt/EPG/imagens/44860.jpg" alt="Imagem de Dinoster">
        <h4 class="program-name"> Dinoster: Os Heróis Quânticos</h4><span class="episode-date"></span>
      </a></article>`;
    const cards = RTP.parseCards(html);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].id, 'p12588');
    assert.equal(cards[0].path, '/play/zigzag/p12588/dinoster-os-herois-quanticos');
    assert.equal(cards[0].episodePath, '/play/zigzag/p12588/e970917/dinoster-os-herois-quanticos');
    assert.equal(RTP.playUrl(cards[0].path), 'https://www.rtp.pt/play/zigzag/p12588/dinoster-os-herois-quanticos');
});

test('programme cards without an episode (Podcasts) are cards too', () => {
    const cards = RTP.parseListing(fixture('listing-podcasts.html')).cards;
    assert.equal(cards.length, 12);
    assert.equal(cards[0].episodeId, '');
    assert.equal(cards[0].path, '/play/p7496/noticiario-nacional');
});

test('a season is shown only when the card names one', () => {
    assert.equal(RTP.seasonOf('temporada 9'), 'Temporada 9');
    assert.equal(RTP.seasonOf('Temporada 2026'), 'Temporada 2026');
    assert.equal(RTP.seasonOf('29 nov. 2026'), '');
    assert.equal(RTP.seasonOf(''), '');
    const programmes = RTP.parseProgrammes(fixture('listing-recent.html'));
    assert.ok(programmes.some((p) => p.season === 'Temporada 1'));
    assert.ok(programmes.every((p) => p.season === '' || /^Temporada \S+$/.test(p.season)));
});

test('a listing page gives its cards, the id to continue from and what the page says it is', () => {
    const recent = RTP.parseListing(fixture('listing-recent.html'));
    assert.equal(recent.lastId, '970617');
    assert.equal(recent.category, '');
    assert.equal(recent.listType, 'recent');
    const desporto = RTP.parseListing(fixture('listing-desporto.html'));
    assert.equal(desporto.category, '5');
    const az = RTP.parseListing(fixture('listing-az.html'));
    assert.equal(az.listType, 'az');
    assert.equal(az.lastId, '764810');
    // A later page is a fragment: no script, last id only.
    const next = RTP.parseListing(fixture('listing-recent-2.html'));
    assert.equal(next.cards.length, 12);
    assert.equal(next.lastId, '964847');
});

test('the next page is asked for the way the site asks, and nothing else is built', () => {
    const listing = { category: '5', listType: 'recent', lastId: '970165' };
    assert.equal(RTP.listingPageUrl(listing, 2),
        'https://www.rtp.pt/play/bg_l_pg/?stamp=970165&listDate=&listQuery=&listProgram=&listcategory=5' +
        '&listchannel=&listtype=recent&page=2&type=all&currentItemSelected=0&listbroadcaster=');
    assert.match(RTP.listingPageUrl({ endpoint: 'podcasts', category: '', listType: 'recent', lastId: '' }, 3),
        /^https:\/\/www\.rtp\.pt\/play\/bg_l_pd\/\?stamp=&.*&page=3&/);
    assert.match(RTP.listingPageUrl({ category: '', listType: 'az', lastId: '1' }, 2), /listtype=az&page=2/);
    assert.equal(RTP.listingPageUrl({ category: '5&x=1', listType: 'recent', lastId: '1' }, 2), '');
    assert.equal(RTP.listingPageUrl({ category: '', listType: 'recent', lastId: 'a b' }, 2), '');
    assert.equal(RTP.listingPageUrl(listing, 1), '');
});

test('pages add only programmes the list does not have, across pages', () => {
    const list = [];
    const seen = {};
    const first = RTP.addProgrammes(list, seen, RTP.parseListing(fixture('listing-recent.html')).cards);
    const second = RTP.addProgrammes(list, seen, RTP.parseListing(fixture('listing-recent-2.html')).cards);
    assert.equal(list.length, first.length + second.length);
    const again = RTP.addProgrammes(list, seen, RTP.parseListing(fixture('listing-recent-2.html')).cards);
    assert.equal(again.length, 0);
    assert.equal(new Set(list.map((p) => p.path)).size, list.length);
});

test('the A-Z index keeps the card title it is sorted by', () => {
    const cards = RTP.parseListing(fixture('listing-az.html')).cards;
    assert.equal(cards[1].listTitle, '"À Espera da Festa" - Especial São João');
    assert.equal(RTP.letterOf(cards[6].listTitle), '#');
    const later = RTP.parseListing(fixture('listing-az-2.html')).cards;
    assert.equal(later[later.length - 1].listTitle, '1 Ano de Guerra na Ucrânia');
});

test('the site sections are Séries, Desporto, DOCS, ZigZag, Palco and Podcasts', () => {
    assert.deepEqual(RTP.SECTIONS.map((s) => s.label),
        ['Séries', 'Desporto', 'DOCS', 'ZigZag', 'Palco', 'Podcasts']);
    assert.equal(RTP.sectionUrl(RTP.SECTIONS[0]), 'https://www.rtp.pt/play/hub/series');
    assert.equal(RTP.sectionUrl(RTP.SECTIONS[3]), 'https://www.rtp.pt/play/zigzag/');
});

test('a hub lists its rows of programmes and asks for each as the site does', () => {
    const shelves = RTP.parseShelves(fixture('hub-series.html'));
    assert.ok(shelves.length >= 20);
    assert.ok(shelves.every((s) => s.type === 'highlights' || s.type === 'most-popular'));
    assert.ok(shelves.every((s) => !s.params.type));
    const url = RTP.shelfUrl(shelves[0]);
    assert.match(url, /^https:\/\/www\.rtp\.pt\/play\/shelf\/highlights\?title=Micro%20S%C3%A9ries&/);
    assert.match(url, /filtertype=collection_336&key=[0-9a-f]{32}$/);
    assert.equal(RTP.shelfUrl({ type: 'a/../b', params: {} }), '');
    assert.deepEqual(RTP.parseShelves('<script>nothing here</script>'), []);
    assert.deepEqual(RTP.parseShelves('var homepageShelfs = [{broken'), []);
});

test('a shelf gives programme cards with their image, never an episode id', () => {
    const cards = RTP.parseShelfProgrammes(fixture('shelf-highlights.html'));
    assert.equal(cards.length, 5);
    assert.equal(cards[0].name, 'Além do Silêncio');
    assert.equal(cards[0].path, '/play/p16407/alem-do-silencio');
    assert.equal(cards[0].episodeId, '');
    assert.ok(cards[0].image.startsWith('https://cdn-images.rtp.pt/'));
    assert.equal(RTP.parseShelfProgrammes(fixture('shelf-most-popular.html')).length, 10);
});

test('a guide entry carries the episode RTP lets the viewer watch again, and only that', () => {
    const guide = RTP.parseEpg(fixture('epg-rtp1-past.json'));
    assert.equal(guide.programmes.length, 20);
    const telejornal = guide.programmes.find((p) => p.name === 'Telejornal');
    assert.equal(telejornal.watchAgain, '/play/p16048/e970193/telejornal');
    assert.equal(guide.programmes.filter((p) => p.watchAgain).length, 12);
    const none = guide.programmes.find((p) => p.name === 'Televendas');
    assert.equal(none.watchAgain, '');
});

test('the watch-again address must be an https rtp.pt play episode', () => {
    assert.equal(RTP.watchAgainPath('https://www.rtp.pt/play/p16048/e970193/telejornal'), '/play/p16048/e970193/telejornal');
    assert.equal(RTP.watchAgainPath('http://www.rtp.pt/play/p16048/e970193/telejornal'), '');
    assert.equal(RTP.watchAgainPath('https://evil.example/play/p16048/e970193/telejornal'), '');
    assert.equal(RTP.watchAgainPath('https://www.rtp.pt/play/p16048/telejornal'), '');
    assert.equal(RTP.watchAgainPath('https://www.rtp.pt/play/p1/e2/x/../../y'), '');
    assert.equal(RTP.watchAgainPath(''), '');
    // The guide's own programme id is not a Play id: the guide URL is not used.
    assert.equal(RTP.watchAgainPath('https://www.rtp.pt/programa/tv/p48335'), '');
});

test('a page before the first goes in front, in its own order, without repeating', () => {
    const list = [];
    const seen = {};
    const card = (n) => ({ id: 'p' + n, path: '/play/p' + n + '/prog-' + n, name: 'Prog ' + n, date: '' });
    RTP.addProgrammes(list, seen, [card(3), card(4)]);
    const added = RTP.prependProgrammes(list, seen, [card(1), card(2), card(3)]);
    assert.deepEqual(added.map((c) => c.id), ['p1', 'p2']);
    assert.deepEqual(list.map((c) => c.id), ['p1', 'p2', 'p3', 'p4']);
});

test('a search query is one short plain line in the site\'s own search URL', () => {
    assert.equal(RTP.normaliseQuery('  jornal   da   tarde '), 'jornal da tarde');
    assert.equal(RTP.normaliseQuery('a\u0000b\nc'), 'a b c');
    assert.equal(RTP.normaliseQuery('x'.repeat(150)).length, 100);
    assert.equal(RTP.searchUrl(' jornal '), 'https://www.rtp.pt/play/pesquisa?q=jornal');
    assert.equal(RTP.searchUrl('jornal 2'), 'https://www.rtp.pt/play/pesquisa?q=jornal%202');
    assert.equal(RTP.searchUrl(''), '');
    assert.equal(RTP.searchUrl('   '), '');
});

test('page 2 of a search is asked for the way the site asks, with the query and last id', () => {
    assert.equal(RTP.searchPageUrl('jornal', '694668', 2),
        'https://www.rtp.pt/play/bg_l_s/?stamp=694668&listDate=&listQuery=jornal&listProgram=' +
        '&listcategory=0&listchannel=0&listtype=&page=2&type=&currentItemSelected=0&listbroadcaster=');
    assert.equal(RTP.searchPageUrl('jornal da tarde', '1', 3), RTP.searchPageUrl('jornal da tarde', '1', 3));
    assert.match(RTP.searchPageUrl('jornal da tarde', '1', 3), /listQuery=jornal%20da%20tarde/);
    assert.equal(RTP.searchPageUrl('', '1', 2), '');
    assert.equal(RTP.searchPageUrl('jornal', '1', 1), '');
    assert.equal(RTP.searchPageUrl('jornal', 'a b', 2), '');
    assert.equal(RTP.SEARCH_MAX_PAGES, 10);
});

test('a search page gives programme cards from both result sections', () => {
    const first = RTP.parseSearch(fixture('search-jornal.html'));
    assert.equal(first.cards.length, 14);
    assert.equal(first.lastId, '694668');
    assert.equal(first.cards[0].path, '/play/p16047/jornal-da-tarde');
    assert.equal(first.cards[0].name, 'Jornal da Tarde');
    // Episode results still name their programme, which is what a tile opens.
    const episode = first.cards.find((c) => c.path === '/play/p3150/sociedade-civil');
    assert.ok(episode);
    assert.equal(episode.episodeId, '269853');
    const second = RTP.parseSearch(fixture('search-jornal-2.html'));
    assert.equal(second.cards.length, 8);
    assert.equal(second.lastId, '743503');
});
