'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RTP = require('../rtp.js');

function fixture(name) {
    return fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
}

test('the programmes page gives decoded categories, skipping the all-programs tab', () => {
    const categories = RTP.parseCategories(fixture('programas.html'));
    const ids = categories.map((c) => c.id);

    assert.ok(ids.includes('informacao'));
    assert.ok(ids.includes('ficcao'));
    assert.ok(ids.includes('infantis-e-juvenis'));
    assert.ok(ids.includes('desporto'));
    assert.equal(ids.includes('tema'), false);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(categories.find((c) => c.id === 'informacao').label, 'Informação');
    assert.equal(categories.find((c) => c.id === 'ficcao').label, 'Ficção');
    assert.ok(categories.every((c) => c.url.startsWith('https://www.rtp.pt/play/programas/')));
});

test('the recent list becomes one programme per id, keeping the latest card', () => {
    const programmes = RTP.parseProgrammes(fixture('programas.html'));

    assert.ok(programmes.length >= 5);
    assert.equal(new Set(programmes.map((p) => p.id)).size, programmes.length);
    const jornal = programmes.find((p) => p.id === 'p16194');
    assert.equal(jornal.name, 'Jornal 2');
    assert.equal(jornal.path, '/play/p16194/jornal-2');
    assert.equal(jornal.episodePath, '/play/p16194/e970893/jornal-2');
    assert.equal(jornal.kind, 'video');
    assert.ok(jornal.image.startsWith('https://cdn-images.rtp.pt/'));
    const radio = programmes.find((p) => p.id === 'p7496');
    assert.equal(radio.kind, 'audio');
});

test('a programme page gives its name, description, image and episodes', () => {
    const programme = RTP.parseProgramme(fixture('programme.html'));

    assert.equal(programme.name, 'Jornal 2');
    assert.match(programme.description, /Hugo Gilberto/);
    assert.equal(programme.path, '/play/p16194/jornal-2');
    assert.ok(programme.image.startsWith('https://cdn-images.rtp.pt/'));
    assert.equal(programme.episodes.length, 4);
    assert.deepEqual(programme.episodes.map((e) => e.id), ['970893', '970760', '970480', '970219']);
    assert.ok(programme.episodes.every((e) => RTP.isPlayPath(e.path)));
    assert.equal(programme.episodes[0].date, '28 nov. 2026');
});

test('a programme page gives its seasons, last id and honest total', () => {
    const programme = RTP.parseProgramme(fixture('programme-seasons.html'));

    assert.equal(programme.name, 'Jornal 2');
    assert.deepEqual(programme.seasons.map((s) => s.path), [
        '/play/p16194/jornal-2',
        '/play/p14285/jornal-2',
        '/play/p12676/jornal-2'
    ]);
    assert.deepEqual(programme.seasons.map((s) => s.label), [
        'Temporada 2026', 'Temporada 2025', 'Temporada 2024'
    ]);
    assert.equal(programme.seasons[0].selected, true);
    assert.equal(programme.seasons[1].selected, false);
    assert.equal(programme.lastId, '968392');
    assert.equal(programme.total, 327);
    assert.equal(programme.episodes.length, 2);
    assert.equal(programme.episodes[0].title, '');
    assert.equal(programme.episodes[0].date, '28 nov. 2026');
});

test('a radio programme page gives podcast titles and dates', () => {
    const programme = RTP.parseProgramme(fixture('programme-radio.html'));

    assert.equal(programme.name, 'Noticiário Nacional');
    assert.equal(programme.description, '');
    assert.equal(programme.seasons.length, 0);
    assert.equal(programme.lastId, '970814');
    assert.equal(programme.total, 28626);
    assert.equal(programme.episodes.length, 2);
    assert.equal(programme.episodes[0].kind, 'audio');
    assert.match(programme.episodes[0].title, /23h Abel Ferreira/);
    assert.match(programme.episodes[1].title, /Alterações ao ISP/);
    assert.equal(programme.episodes[0].date, '28 nov. 2026');
});

test('a programme description stays inside its own block', () => {
    const html = `
        <link rel="canonical" href="https://www.rtp.pt/play/p10/show">
        <div class="program-info-detail">
          <h1>Show</h1>
          <div class="program-stamp-container"></div>
          <p>Real <b>description</b></p>
        </div>
        <div class="tabs"><p>também disponível</p></div>`;
    assert.equal(RTP.parseProgramme(html).description, 'Real description');
});

test('the next episode page gives more episodes and the next last id', () => {
    const html = `
        <article class="episode-article"><a href="/play/p16194/e968144/jornal-2" title="Aceder a Jornal 2">
            <div class="episode-date">16 nov. 2026</div></a></article>
        <div class='last_id sr-only'>965675</div>
        <script>document.getElementById("totalEpisodes").innerHTML = "327 ";</script>`;
    const page = RTP.parseEpisodePage(html);

    assert.deepEqual(page.episodes.map((e) => e.id), ['968144']);
    assert.equal(page.episodes[0].title, '');
    assert.equal(page.lastId, '965675');
    assert.equal(page.total, 327);
});

test('the episode page URL carries the programme id, last id and media kind', () => {
    const tv = { id: 'p16194', episodes: [{ kind: 'video' }] };
    const radio = { id: 'p7496', episodes: [{ kind: 'audio' }] };
    const url = RTP.episodePageUrl(tv, '968392', 2);

    assert.match(url, /^https:\/\/www\.rtp\.pt\/play\/bg_l_ep\/\?/);
    assert.match(url, /[?&]stamp=968392&/);
    assert.match(url, /[?&]listProgram=16194&/);
    assert.match(url, /[?&]type=tv&/);
    assert.match(RTP.episodePageUrl(radio, '970814', 3), /[?&]type=radio&/);
    assert.equal(RTP.episodePageUrl(tv, '', 2), '');
});

test('a programme with two season p-ids appears once in the catalogue', () => {
    const html = `
        <article class="episode-article"><a href="/play/p17271/e1/conversas-e-controversias" title="Aceder a Conversas e Controvérsias - Com Pedro">
            <p class="episode-title">Conversas e Controvérsias</p></a></article>
        <article class="episode-article"><a href="/play/p9000/e2/conversas-e-controversias" title="Aceder a Conversas e Controvérsias - Outro">
            <p class="episode-title">Conversas e Controvérsias</p></a></article>
        <article class="episode-article"><a href="/play/p10/e3/show" title="Aceder a Show">
            <p class="episode-title">Show</p></a></article>`;
    const programmes = RTP.parseProgrammes(html);

    assert.equal(programmes.length, 2);
    assert.deepEqual(programmes.map((p) => p.name), ['Conversas e Controvérsias', 'Show']);
});

test('catalogue tiles use the programme name from the slug, not the episode title', () => {
    const cards = RTP.parseCards(fixture('programas.html'));
    const radio = cards.find((c) => c.id === 'p7496');
    const jornal = cards.find((c) => c.id === 'p16194');

    assert.equal(radio.name, 'Noticiário Nacional');
    assert.equal(jornal.name, 'Jornal 2');
    const accented = RTP.parseProgrammes(`
        <article class="episode-article"><a href="/play/p1/e1/a-espera-da-festa" title="Aceder a &quot;À Espera da Festa&quot; - Especial">
            <p class="episode-title">A Espera da Festa</p></a></article>`)[0];
    assert.equal(accented.name, 'À Espera da Festa');
});

test('a programme page keeps only its own episodes, not related-programme cards', () => {
    const html = `
        <link rel="canonical" href="https://www.rtp.pt/play/p10/show">
        <h1>Show</h1>
        <article class="episode-article"><a href="/play/p10/e1/show"><p class="episode-title">Show</p></a></article>
        <article class="episode-article"><a href="/play/p11/e2/other"><p class="episode-title">Other</p></a></article>`;
    const programme = RTP.parseProgramme(html);

    assert.equal(programme.id, 'p10');
    assert.deepEqual(programme.episodes.map((e) => e.path), ['/play/p10/e1/show']);
});

test('a clear episode gives a clear HLS and DASH URL from the last player block', () => {
    const episode = RTP.parseEpisode(fixture('episode-clear.html'));

    assert.equal(episode.drm, false);
    assert.equal(episode.mediaType, 'video');
    assert.equal(episode.streamType, 'ondemand');
    assert.match(episode.hls, /^https:\/\/streaming-vod\.rtp\.pt\/hls\/nas2\.share,/);
    assert.match(episode.dash, /^https:\/\/streaming-vod\.rtp\.pt\/dash\/nas2\.share,/);
    assert.equal(episode.fps, '');
    assert.equal(episode.name, 'Jornal 2');
    assert.equal(episode.episodeDate, '28 nov. 2026');
});

test('a protected episode is marked DRM and gives the FairPlay HLS and Widevine DASH URLs', () => {
    const episode = RTP.parseEpisode(fixture('episode-drm.html'));

    assert.equal(episode.drm, true);
    assert.equal(episode.mediaType, 'video');
    assert.equal(episode.hls, '');
    assert.match(episode.fps, /^https:\/\/streaming-vod\.rtp\.pt\/drm-fps\/nas2\.share,/);
    assert.match(episode.dash, /^https:\/\/streaming-vod\.rtp\.pt\/drm-dash\/nas2\.share,/);
});

test('a protected episode with an inline fps field is still DRM', () => {
    const episode = RTP.parseEpisode(fixture('episode-drm-inline.html'));

    assert.equal(episode.drm, true);
    assert.equal(episode.hls, '');
    assert.match(episode.fps, /drm-fps/);
    assert.match(episode.dash, /drm-dash/);
});

test('a radio episode is clear audio with a plain MP3 URL', () => {
    const episode = RTP.parseEpisode(fixture('episode-audio.html'));

    assert.equal(episode.drm, false);
    assert.equal(episode.mediaType, 'audio');
    assert.match(episode.hls, /^https:\/\/cdn-ondemand\.rtp\.pt\/.*\.mp3$/);
    assert.equal(episode.dash, '');
    assert.match(episode.episodeTitle, /Principezinho/);
});

test('a clear episode with an inline hls string parses without a var f', () => {
    const episode = RTP.parseEpisode(fixture('episode-clear-inline.html'));

    assert.equal(episode.drm, false);
    assert.match(episode.hls, /^https:\/\/streaming-vod\.rtp\.pt\/hls\//);
    assert.equal(episode.dash, '');
});

test('a chunk array split over lines still decodes, with fps and hls together', () => {
    const html = `<script>
        var f = {
            hls : atob(decodeURIComponent([
                "aHR0cHM6Ly9zdHJlYW1pbmctdm9k",
                "LnJ0cC5wdC9obHMvdGVzdC9tYXN0ZXIubTN1OA=="
            ].join(""))),
            fps : "https://streaming-vod.rtp.pt/drm-fps/test/master.m3u8"
        };
        new RTPPlayer({ file: f, drm: false, mediaType: "video" });
    </script>`;
    const episode = RTP.parseEpisode(html);

    assert.equal(episode.hls, 'https://streaming-vod.rtp.pt/hls/test/master.m3u8');
    assert.match(episode.fps, /drm-fps/);
    assert.equal(episode.drm, true);
});

test('drm true with only a DASH URL stays protected and gives no clear HLS', () => {
    const html = `<script>
        var f = {dash : "https://streaming-vod.rtp.pt/drm-dash/test/master.mpd"};
        new RTPPlayer({ file: f, drm: true, mediaType: "video" });
    </script>`;
    const episode = RTP.parseEpisode(html);

    assert.equal(episode.drm, true);
    assert.equal(episode.hls, '');
    assert.match(episode.dash, /drm-dash/);
    assert.equal(episode.fps, '');
});

test('the last player block wins when a page carries a preview after the real one', () => {
    const html = `<script>
        var real = {hls : "https://streaming-vod.rtp.pt/hls/real/master.m3u8"};
        new RTPPlayer({ file: real, drm: false, mediaType: "video" });

        var preview = {hls : "https://streaming-vod.rtp.pt/hls/preview/master.m3u8"};
        new RTPPlayer({ file: preview, drm: false, mediaType: "video" });
    </script>`;
    const episode = RTP.parseEpisode(html);

    assert.match(episode.hls, /\/hls\/preview\//);
});

test('a regex literal with a brace does not end the player config', () => {
    const html = `<script>
        var f = {hls : "https://streaming-vod.rtp.pt/hls/regex/master.m3u8"};
        new RTPPlayer({ pattern: /[}]+/, file: f, drm: false, mediaType: "video" });
    </script>`;
    const episode = RTP.parseEpisode(html);

    assert.match(episode.hls, /\/hls\/regex\//);
    assert.equal(episode.drm, false);
});

test('a protected URL is treated as DRM even if the page says false', () => {
    const html = `<script>
        var f = {hls : "https://streaming-vod.rtp.pt/drm-fps/x/master.m3u8"};
        var player1 = new RTPPlayer({ file: f, drm: false, mediaType: "video" });
    </script>`;
    assert.equal(RTP.parseEpisode(html).drm, true);
});

test('a plain-http clear URL is a host problem, not a missing episode', () => {
    const html = `<script>
        var f = {hls : "http://cdn-ondemand.rtp.pt/audio/x.mp3"};
        new RTPPlayer({ file: f, drm: false, mediaType: "audio" });
    </script>`;
    const episode = RTP.parseEpisode(html);

    assert.equal(episode.hls, '');
    assert.equal(episode.hostBlocked, true);
    const safe = RTP.parseEpisode(`<script>
        var f = {hls : "https://streaming-vod.rtp.pt/hls/test/master.m3u8"};
        new RTPPlayer({ file: f, drm: false, mediaType: "video" });
    </script>`);
    assert.equal(safe.hostBlocked, false);
});

test('stream URLs that leave https rtp.pt are dropped, never handed to the player', () => {
    const episode = RTP.parseEpisode(fixture('episode-hostile.html'));

    assert.equal(episode.hls, '');
    assert.equal(episode.fps, '');
    assert.equal(episode.dash, '');
});

test('a slugless or underscored episode path still becomes a card', () => {
    const [bare] = RTP.parseCards(
        '<article class="episode-article"><a href="/play/p1/e5" title="Aceder a Broadcast"></a></article>');
    assert.equal(bare.id, 'p1');
    assert.equal(bare.episodeId, '5');
    assert.equal(bare.path, '/play/p1');
    assert.equal(bare.name, 'Broadcast');

    const [underscored] = RTP.parseCards(
        '<article class="episode-article"><a href="/play/p2/e6/some_slug"></a></article>');
    assert.equal(underscored.path, '/play/p2/some_slug');
    assert.equal(underscored.name, 'Some Slug');
});

test('an upper-case card title only restores accents, not its case', () => {
    const [card] = RTP.parseCards(
        '<article class="episode-article"><a href="/play/p3/e7/o-preco-certo" title="Aceder a O PREÇO CERTO">' +
        '<p class="episode-title">O PREÇO CERTO</p></a></article>');
    assert.equal(card.name, 'O Preço Certo');
});

test('an out-of-range HTML entity stays as text and never throws', () => {
    assert.equal(RTP.decodeEntities('a &#99999999; b'), 'a &#99999999; b');
    assert.equal(RTP.decodeEntities('a &#x110000; b'), 'a &#x110000; b');
    assert.equal(RTP.decodeEntities('a &#xD800; b'), 'a &#xD800; b');
    assert.equal(RTP.decodeEntities('A&#231;&#227;o'), 'Ação');

    const html = `
        <article class="episode-article"><a href="/play/p1/e1/bad" title="Aceder a Bad">
            <p class="episode-title">Bad &#99999999; title</p></a></article>
        <article class="episode-article"><a href="/play/p2/e2/good" title="Aceder a Good">
            <p class="episode-title">Good</p></a></article>`;
    const cards = RTP.parseCards(html);
    assert.equal(cards.length, 2);
    assert.equal(cards[1].name, 'Good');
});

test('card images can come from data-src, srcset or background-image', () => {
    function card(markup) {
        return RTP.parseCards(
            '<article class="episode-article"><a href="/play/p1/e1/show">' + markup +
            '<p class="episode-title">Show</p></a></article>')[0];
    }
    assert.equal(card('<img data-src="https://cdn-images.rtp.pt/a.jpg">').image,
        'https://cdn-images.rtp.pt/a.jpg');
    assert.equal(card('<img srcset="https://cdn-images.rtp.pt/s.jpg 1x, https://cdn-images.rtp.pt/l.jpg 2x">').image,
        'https://cdn-images.rtp.pt/l.jpg');
    assert.equal(card('<div style="background-image: url(&quot;https://cdn-images.rtp.pt/bg.jpg&quot;)"></div>').image,
        'https://cdn-images.rtp.pt/bg.jpg');
});

test('programme and card images outside https rtp.pt are dropped', () => {
    const html = `
        <link rel="canonical" href="https://www.rtp.pt/play/p10/show">
        <h1>Show</h1>
        <img class="program-img" src="http://cdn-images.rtp.pt/show.png">
        <article class="episode-article"><a href="/play/p10/e1/show">
            <img src="https://tracker.example/pixel.png" alt="Imagem do Programa / Episiódio - Show"></a></article>`;
    const programme = RTP.parseProgramme(html);

    assert.equal(programme.image, '');
    assert.equal(programme.episodes[0].image, '');
});

test('only /play/p paths are fetched', () => {
    assert.equal(RTP.isPlayPath('/play/p16194/jornal-2'), true);
    assert.equal(RTP.isPlayPath('/play/p16194/e970893/jornal-2'), true);
    assert.equal(RTP.isPlayPath('/play/p16194/e970893'), true);
    assert.equal(RTP.isPlayPath('/play/p1/e5'), true);
    assert.equal(RTP.isPlayPath('/play/p1/some_slug'), true);
    assert.equal(RTP.isPlayPath('/play/p1/ação'), true);
    assert.equal(RTP.isPlayPath('/play/p253'), true);
    for (const bad of [
        '//evil.example/play/p1/x',
        'https://www.rtp.pt/play/p1/x',
        '/play/direto/rtp1',
        '/play/p1/e1/x?next=https://evil.example',
        '/play/p1/../secret',
        '/play/p1/a×b',
        '/play/p1/a÷b',
        '',
        null
    ]) {
        assert.equal(RTP.isPlayPath(bad), false, String(bad));
    }
    assert.equal(RTP.playUrl('/play/p1/x'), 'https://www.rtp.pt/play/p1/x');
    assert.equal(RTP.playUrl('//evil.example/x'), '');
});

test('programme letters ignore accents and keep numbers together', () => {
    assert.equal(RTP.letterOf('Árvore'), 'A');
    assert.equal(RTP.letterOf('jornal 2'), 'J');
    assert.equal(RTP.letterOf('Órgão'), 'O');
    assert.equal(RTP.letterOf('24 Horas'), '#');
    assert.equal(RTP.letterOf(''), '#');
    assert.equal(RTP.letterOf(null), '#');
});

test('the letter filter keeps the loaded list when All is selected', () => {
    const list = [
        { name: 'Jornal 2' },
        { name: 'Árvore' },
        { name: '24 Horas' }
    ];
    assert.equal(RTP.filterByLetter(list, 'All').length, 3);
    assert.deepEqual(RTP.filterByLetter(list, 'A').map((p) => p.name), ['Árvore']);
    assert.deepEqual(RTP.filterByLetter(list, '#').map((p) => p.name), ['24 Horas']);
    assert.deepEqual(RTP.filterByLetter(list, 'Z'), []);
});
