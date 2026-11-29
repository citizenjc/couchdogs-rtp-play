// The app's user-visible text, in European Portuguese.
//
// One flat table per locale so a second language can be added without
// touching the screens. Placeholders are {name}; t() fills them.
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.TEXT = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var pt = {
        'nav.live': 'Direto',
        'nav.guide': 'Guia',
        'nav.ondemand': 'Programas',
        'group.tv': 'TV',
        'group.radio': 'Rádio',

        'hint.watch': 'Ver',
        'hint.guideOpen': 'Ver / detalhes',
        'hint.move': 'Mover',
        'hint.back': 'Voltar',
        'hint.guide': 'Guia',
        'hint.day': 'Dia',
        'hint.channel': 'Canal',
        'hint.playPause': 'Reproduzir / pausar',
        'hint.seek': 'Recuar / avançar',
        'hint.info': 'Informação',
        'hint.open': 'Abrir',
        'hint.choose': 'Escolher',
        'hint.programmes': 'Programas',
        'hint.jump': 'Ir para',
        'hint.page': 'Página',
        'hint.live': 'Direto',
        'hint.quit': 'Sair',

        'back.live': 'Direto',
        'back.programmes': 'Programas',
        'back.programme': 'Ao programa',
        'back.list': 'Voltar à lista',
        'back.back': 'Voltar',

        'live.guideNext': 'Guia…',
        'live.radio': 'Rádio em direto',
        'live.live': 'Em direto',
        'live.next': 'A seguir',

        'loading.channels': 'A carregar os canais…',
        'loading.guide': 'A carregar o guia…',
        'loading.programmes': 'A carregar os programas…',
        'loading.programme': 'A carregar o programa…',
        'loading.episode': 'A carregar o episódio…',
        'loading.more': 'A carregar mais…',
        'loading.older': 'A carregar episódios mais antigos…',

        'error.channelsOffline': 'A lista de canais não respondeu. Verifique a rede e tente novamente.',
        'error.channelsChanged': 'A página da RTP Play mudou, por isso não foi possível ler a lista de canais. A aplicação precisa de uma atualização; tente novamente.',
        'error.programmesOffline': 'A lista de programas não respondeu. Verifique a rede e tente novamente.',
        'error.programmesChanged': 'A página de programas da RTP Play mudou, por isso não foi possível lê-la. A aplicação precisa de uma atualização; tente novamente.',
        'error.categoryEmpty': 'Esta categoria veio vazia. A RTP pode estar a mudar a página; tente novamente.',
        'error.categoryOffline': 'Esta categoria não respondeu. Verifique a rede e tente novamente.',
        'error.guideUnavailable': 'O guia não está disponível. Use o Direto para ver os canais.',
        'error.guideNow': 'O guia não está disponível de momento.',
        'error.guideEmpty': 'Não há programas para este dia.',
        'error.programmeUnreadable': 'A página do programa da RTP Play mudou, por isso não foi possível lê-la.',
        'error.programmeOffline': 'Este programa não respondeu. Verifique a rede e tente novamente.',
        'error.programmeLink': 'Este link de programa não é utilizável.',
        'error.noProgramme': 'Não há nenhum programa carregado.',
        'error.noEpisodes': 'Não há episódios disponíveis de momento.',
        'error.streamHost': 'O servidor do fluxo mudou',
        'error.streamHostDetail': 'A RTP enviou este episódio a partir de um servidor que a aplicação não carrega.',
        'error.episodeUnavailable': 'Este episódio não está disponível de momento',
        'error.episodeUnavailableDetail': 'O fluxo da RTP não respondeu. Tente novamente ou escolha outro episódio com B.',
        'error.channelUnavailable': 'Este canal não está disponível de momento',
        'error.channelUnavailableDetail': 'O fluxo da RTP não respondeu. Tente novamente ou escolha outro canal com B.',
        'error.protected': 'Este conteúdo precisa de reprodução protegida, ainda não suportada',
        'error.protectedDetail': 'A RTP usa Widevine ou FairPlay neste episódio. Por agora, a aplicação reproduz os episódios livres.',

        'action.tryAgain': 'Tentar novamente',
        'action.back': 'Voltar',
        'action.backList': 'Voltar à lista',
        'action.backLive': 'Voltar ao Direto',
        'action.backProgrammes': 'Voltar aos programas',
        'hint.fetchLive': 'Voltar a pedir a lista de canais',
        'hint.fetchList': 'Voltar a pedir esta lista',
        'hint.keepLoaded': 'Manter os programas já carregados',
        'hint.leaveLoad': 'Sair de Programas enquanto carrega',
        'hint.chooseOther': 'Escolher outro programa',
        'hint.fetchProgramme': 'Voltar a pedir este programa',
        'hint.leaveProgrammeLoad': 'Sair enquanto carrega',

        'od.heading': 'Programas',
        'od.search': 'Pesquisar',
        'od.recent': 'Recentes',
        'od.az': 'A-Z',
        'od.favourites': 'Favoritos',
        'od.favourite': 'Adicionar aos favoritos',
        'od.unfavourite': 'Remover dos favoritos',
        'od.favouriteHint': 'Marcar este programa',
        'od.unfavouriteHint': 'Já está nos favoritos',
        'od.emptyFavourites': 'Ainda não há programas favoritos. Abra um programa e escolha Adicionar aos favoritos.',
        'fav.added': 'Adicionado aos favoritos.',
        'fav.removed': 'Removido dos favoritos.',
        'fav.channelAdd': 'Favoritar canal',
        'fav.channelRemove': 'Remover canal dos favoritos',
        'live.favourites': 'Favoritos',
        'od.searchPlaceholder': 'Nome do programa',
        'od.searchPrompt': 'Escreva o nome do programa e confirme com Enter.',
        'od.searchGo': 'Pesquisar',
        'od.searching': 'A procurar programas…',
        'od.searchEmpty': 'Não há programas para estes termos de pesquisa.',
        'od.searchEmptyInput': 'Escreva primeiro o nome do programa.',
        'od.searchError': 'A pesquisa não respondeu. Verifique a rede e tente novamente.',
        'od.categoryOf': '{label} (programas)',
        'od.moreError': 'Não foi possível carregar mais. Tente novamente.',
        'od.findingLetter': 'A procurar a letra {letter}…',
        'od.all': 'Tudo',
        'od.emptyAll': 'Não há programas nesta categoria de momento.',
        'od.emptyLetter': 'Não há programas começados por {letter} nesta lista.',
        'od.about': 'Programas da RTP Play. Um episódio protegido (DRM) avisa quando tenta reproduzi-lo; a aplicação reproduz os episódios livres.',
        'od.showing': 'A mostrar {loaded} de {total} episódios',
        'od.showingCount': 'A mostrar {loaded} episódios',
        'od.available': '{total} episódios disponíveis',
        'od.loadOlder': 'Carregar episódios mais antigos',
        'od.addPage': 'Adicionar a página seguinte desta temporada',
        'od.pageError': 'Essa página não respondeu. Tente novamente.',
        'od.noEpisodes': 'Não há episódios disponíveis de momento.',
        'od.videoEpisode': 'Episódio de vídeo',
        'od.radioEpisode': 'Episódio de rádio',
        'od.watched': 'Visto',
        'od.watchedUntil': 'Visto até {percent}% · retomar aos {time}',
        'od.episode': 'Episódio',
        'od.episodeFallback': 'Episódio {date}',
        'od.paused': 'Em pausa',

        'guide.about': 'Guia a partir do EPG da RTP. Os canais sem guia veem-se no Direto.',
        'guide.details': 'Detalhes do programa',
        'guide.now': 'A decorrer',
        'guide.future': 'Programa futuro',
        'day.today': 'Hoje',
        'day.tomorrow': 'Amanhã',
        'day.yesterday': 'Ontem',
        'guide.noReplay': 'Este programa já terminou e a RTP não o disponibiliza para rever.',
        'guide.canPlay': 'Pode ser visto outra vez',

        'player.next': 'A seguir',
        'player.liveRadio': 'Rádio em direto',
        'player.live': 'Em direto',
        'player.paused': 'Em pausa',
        'player.replay10': '-10 s',
        'player.forward30': '+30 s',
        'player.replay30': '-30 s',
        'player.backToLive': 'Voltar ao direto',

        'exit.confirm': 'Pressione B outra vez para sair.',
        'exit.quit': 'Sair da aplicação'
    };

    var locales = { 'pt-PT': pt };
    var current = 'pt-PT';

    function t(key, vars) {
        var value = locales[current] && locales[current][key];
        if (value == null) value = key;
        return String(value).replace(/\{(\w+)\}/g, function (whole, name) {
            return vars && vars[name] != null ? String(vars[name]) : whole;
        });
    }

    function setLocale(locale) {
        if (locales[locale]) current = locale;
    }

    return {
        t: t,
        setLocale: setLocale,
        locales: locales,
        current: function () { return current; }
    };
}));
