# Couchdogs RTP Play

An unofficial, controller-first TV app for RTP Play's live channels and guide,
made for [Couchdogs](https://github.com/citizenjc/couchdogs). It is not made or
endorsed by RTP, and it uses RTP's public pages and streams the way a browser
does: no proxy, no account and no bundled catalogue or guide data.

The interface is European Portuguese; the strings live in app/text.js so a
second locale can be added later. The three tabs are RTP's own words:
**Direto** is a grid of RTP's TV and radio channels with the current and next
programme. **Guia** shows one channel at a time, a week back, today and two
days ahead; a finished programme that RTP lets you watch again carries a play
glyph and A plays it. **Programas** lists RTP Play's programmes by Recentes,
an A-Z index, the site's own sections (Séries, Desporto, DOCS, ZigZag, Palco,
Podcasts) and RTP's categories; every list loads the next page as focus nears
its end. **Pesquisar** is a text box at the top of the rail: a remote's number
pad or a keyboard types into it, Enter asks RTP and the matching programmes
open their pages. **Favoritos** is a tab of the programmes the household marked,
and Direto puts favourite channels in a row first. A **programme** shows one
programme's description, its season chips
and its episodes, which also load as you move down; a row says how far a
part-played episode got and Visto once it is nearly finished, and playing it
again resumes where it stopped. **Player** goes
fullscreen with channel up/down and number keys for live, an info overlay for
both, play/pause and seek for on demand, scrub and DVR seek for live, and B
always goes back.
Arrows/Enter/Escape and the Gamepad API (the virtual Xbox pad Couchdogs gives
each app) drive the same focus ring.

The app plays RTP's clear streams through hls.js. Protected Widevine episodes,
and RTP1/RTP2 whose site streams are Widevine DASH, play through shaka-player
when the build supplies castLabs' Electron for Content Security (the store
image does): it installs Google's Widevine CDM at first launch. Stock Electron
has no CDM, and a FairPlay-only item has no Widevine rendition, so those say
so when chosen and B returns, rather than failing silently.

This repository holds the app source and its releases. The Couchdogs store's
recipe, icon and Dockerfile live in the
[couchdogs-store](https://github.com/citizenjc/couchdogs-store) repo under
`apps/rtp-play/`.

## Focus and keys

The tabs: Up from the first row of any screen goes to the tab of that screen,
Left and Right on the tab row open the neighbouring screen at once (the content
follows focus; focus stays on the tab) and Down returns to the item you left.

Focus is grouped into regions: the header tabs; the live grids; the guide's
day tabs, channel rail and programme list; the on-demand category rail, letter
row and programme grid; a programme's season chips and episode list; action
tiles; and the player's message buttons. An arrow first moves to the nearest
focusable in that direction inside the current region. At the region edge it
crosses to the region next to it and lands on the item nearest the one it
came from, or on the item last focused in that region. Horizontal moves only
cross into a region whose vertical span overlaps the current item, so a
right press from a card does not jump into the letter row. Vertical moves may
fall back to the nearest region above or below. Overlapping spans come before
centre distance: a full-width episode row overlaps a season chip above it and
the buttons below it, so Up from the first episode reaches the season chips and
Down from a chip returns to the episodes. Choosing a season loads its episodes
and puts focus on the first one.

The Guide follows that model directly: days across the top (Left and Right on
a day change it, and so do LT/RT, or [ and ], from anywhere), channels down the
left, and the selected channel's programmes on the right. Up and Down move
inside the rail or the programme list, Left and Right cross between them, and
moving to a channel row loads its programmes for that day. A on a channel row
or a now-airing programme opens that channel; A on a finished programme with a
play glyph plays that episode (a protected one plays through Widevine, or says
so when the CDM is missing) and B returns to the
same day and row; A on any other finished or a future programme opens its
details, and B returns to the row.

Up and Down inside one column of a two-column screen (the grid or the rail on
Programas, the channels or the programmes in the Guide) stay in that column:
past the last loaded card Down asks for more and waits, and a failed load
leaves a retry tile that takes focus and hands it to the first new card.

Every move scrolls the focused item fully into view with about one row of
context around it. LB/RB, or PageUp/PageDown, move about one screen in the
current list or grid; the hint bar shows the key while a TV-style list is open.

On Programas, Enter on Pesquisar opens the search box with the focus ring and
the caret in it. Letters, digits and spaces go to the box, including the
letters that are shortcuts elsewhere (g, l, i). Enter or the Pesquisar chip
sends the query; Down from the box goes to the first result, and Escape leaves
the box. Results are ordinary programme cards and page on like any listing.

A programme page has an Adicionar aos favoritos button beside its name;
Up from the season chips reaches it, and so does a tap. Direto and Programas
mark a favourite with a filled star. A live channel's favourite action is in
the player overlay, reached with Down; the star on a card does the same with a
tap. Marking a channel from its card shows or drops the Favoritos row at once
and leaves focus on the card the viewer was on; a channel in both rows carries
the same now/next in both. Favourites are kept in the app's own profile (local
storage), with no account and nothing sent anywhere.

On demand, Left/Right seek (10 s back, 30 s forward) whether focus is on the
player or on a card behind it, and the overlay's scrub bar does the same with a
finger or a mouse. A TV touch is an X mouse click, so the bar takes a plain
mousedown/click, and moving to the bar brings back the overlay the four-second
release had hidden. A live channel seeks only when RTP serves it from the DVR
path; then the overlay has -30 s, +30 s and Voltar ao direto, and the scrub bar
spans the retained window. A live channel without DVR says nothing it cannot
do: no scrub, no seek, no Voltar ao direto.

With a mouse or touch, every tab, chip, card and row is tappable. A back
chip appears left of the tabs after pointer input, only on a programme page or
a Guide programme's details (never on the three top-level tabs, and never over
the logo), and hides on the next pad or keyboard press. Over the player it
shows only while the overlay does. Tapping the player toggles its overlay; on demand the overlay has
Back, -10 s, play/pause and +30 s controls, also reachable with the pad.

B leaves the player, then the list, then the tab. On Live its first press
shows a short confirmation and a second press within three seconds closes the
app, which is how the Couchdogs runner returns Home.

## Run it for development

Without building anything:

```bash
npm test                                  # parser and fetch tests, saved fixtures
node --test app/test/*.test.js            # the same, on Node 22
```

The screens have headless-Chromium checks (any playwright-core and Chromium;
point `PLAYWRIGHT_CORE` and `CHROMIUM` at them), each driving the real app
through a fake bridge that answers from the fixtures. A tap is driven as an X
mouse click, because that is what the TV sends for a touch:

```bash
for c in back-chip tabs focus-return focus-clip season-focus paging guide az scroll-focus search favourites seen seek; do node scripts/browser/$c.js; done
SMOOTH=1 node scripts/browser/focus-clip.js   # with smooth scrolling on
REQUEST_COUNTER=/tmp/n node scripts/browser/live-coverage.js Palco Saúde   # real rtp.pt, a few dozen requests
```

`focus-clip` focuses every focusable on every screen at 1920x1080 and
3840x2160 and requires its ring to lie inside every scrolling ancestor and the
viewport. `live-coverage` is the only check that touches rtp.pt.

For the real app, use Electron 45 (the version the store image pins). A system
Electron works:

```bash
electron .                                # if electron is on PATH
# or, with a temporary dev install (nothing is added to the app at runtime):
npm install --no-save electron@45.3.2
npx electron .
```

There is no runtime dependency and no build step. `app/` is plain HTML, CSS and
JS; `app/vendor/` carries hls.js 1.7.4, shaka-player 4.16.5 and Quicksand Bold
with their licences.

The layout can be opened in a normal browser with any static server, from the
repository root:

```bash
python3 -m http.server 8080
# open http://localhost:8080/app/
```

In a browser it shows the offline screen: RTP's pages send no CORS headers, so
live data needs the Electron main process, which fetches them and adds CORS
headers only for RTP's own responses. That is also why a browser visit cannot
play a channel. To preview the screens with the saved fixtures instead, open
`http://localhost:8080/app/?demo=1` (the fixtures supply the channel list,
guide, on-demand catalogue and a programme; the first Jornal 2 episode is
clear, the next two are protected and the fourth is radio). Playback still
needs Electron.

## How the data works

Every parser is in `app/rtp.js`; the screens in `app/renderer.js` only paint
what it returns. The app reads:

| What | Where | Notes |
|---|---|---|
| Live channel list | `https://www.rtp.pt/play/direto` | One block per channel with its key, logo and current programme. 13 TV and 12 radio entries on 2026-11-28. |
| Clear live HLS | `let hls_url` on `/play/direto/<key>` | All channels except RTP1/RTP2 are clear. RTP Notícias uses the DVR path, radio uses `/liveradio/`. |
| Guide | `https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/<id>/<D-M-YYYY>/lis` | RTP's own EPG JSON, 8 channels, a week back and the next days. Channel ids are not the page's ids; see `EPG_IDS` in `rtp.js`. An entry that can be watched again carries `watch_again_url`, the episode's own Play address (the `/programa/tv/p<id>` in `url` is the guide's id, not a Play id). |
| RTP1/RTP2 | `smil:rtp1HD.smil` and `smil:rtp2.smil` | The site's own RTP1/RTP2 HLS is FairPlay and the DASH is Widevine. The app plays the Widevine DASH when the CDM is available; these older clear renditions are the fallback, health-checked so the app shows "This channel is not available right now" instead of a blank player. |
| On-demand catalogue | `https://www.rtp.pt/play/programas` and `/play/programas/<category>/canal` | Listings are server-rendered cards, one per episode (`/play/p<id>/e<epid>/<slug>`). The programme name comes from the slug, and each programme appears once even when two seasons use different p-ids. |
| Search | `https://www.rtp.pt/play/pesquisa?q=<query>` | The site's own search page, with a Programas and an Episódios section. Both are programme cards to the app; `/play/bg_l_s/` returns page 2 onwards, keyed by the query and the page's `last_id`, up to the site's ten pages. |
| Programme and episodes | `https://www.rtp.pt/play/p<id>/<slug>` | `<h1>`, description, image, the season `<select>` and the current season's episode cards. `/play/bg_l_ep/` returns the next page, keyed by the page's `last_id`. Radio pages use podcast cards with their own titles and dates. |
| On-demand stream | `https://www.rtp.pt/play/p<id>/e<epid>/<slug>` | The inline player config holds the stream URL: `hls` for clear video, `fps` + `dash` for FairPlay/Widevine, or a plain MP3 for radio. |

Requests carry a normal Chrome user agent and `Referer: https://www.rtp.pt/` (the origin only: Chromium cancels a cross-origin request whose Referer has a path, and the stream hosts are other origins).
The stream hosts answer 204 without a browser user agent, and also when the
Referer is a foreign origin: a request from a local page with its own Referer
was refused, while the same request with RTP's page as the Referer played. The
live HLS URLs carry a short-lived `tk` token, so the app fetches the channel
page each time it starts a stream rather than caching a stream URL.

Live seek follows the evidence, not a guess. On 2026-11-29 only RTP Notícias
pointed at `livetvhlsDVR/rtpnHDdvr.smil/playlist.m3u8?DVR`; its media playlist
held 2680 segments of 2 seconds, about 90 minutes of retained past. Every other
channel's media playlist held 20 segments of 4 seconds, an 80-second sliding
window that is a buffer, not a timeshift, so those channels stay live-only and
the app offers no scrub or back-to-live there. A channel is on the DVR path
when its stream URL says so (`RTP.hasDvr`).

On demand uses the same data path. The catalogue and programme pages are read
when selected; an episode page is read only when an episode is chosen, because
the stream URL and the DRM flag live there. A listing is paged: the HTML page is page 1 and
`/play/bg_l_pg/` (`bg_l_pd/` for Podcasts) answers page 2, 3 and so on until it
is empty, asked with the `X-Requested-With` header the site's own script
sends (a plain request gets an empty body). Page numbers are the offset, so a
page does not need the one before it. The A-Z index is the same listing with
`listtype=az`, sorted by title with punctuation first; a letter is found by
bisecting page numbers (the page number is an offset, so about a dozen
requests reach any letter), and the list is then a window of pages that grows
downwards and upwards as focus nears either end. Séries, Desporto, DOCS, ZigZag and Palco are hub pages whose
rows ("shelves") are listed in a script (`homepageShelfs`) and fetched one
request each from `/play/shelf/<type>?...`. Programmes RTP has moved redirect
(ZigZag ones live under `/play/zigzag/p<id>/`): the main process follows up to
three redirects, each only to https on rtp.pt. The letter row of a category
only offers letters that occur in what is loaded. A programme shows its season chips and the current
season's first page of episodes; "Load older episodes" follows the page's
`last_id` for the next page, so a daily news archive is reachable without a
mouse. The count says how many episodes are loaded and, when RTP publishes it,
the real total, for example "Showing 12 of 327 episodes". Clear video goes
through hls.js, a protected DASH episode through shaka-player and Widevine, and
a radio episode is a plain MP3 in the same video element. On demand, A pauses or resumes, Left/Right seek back ten or
forward thirty seconds, and Y toggles the info overlay, which hides itself
after four seconds while playing and stays up while paused. The position is
saved every five seconds and at once on pause and on leaving; at 90% the
episode counts as watched, and a part-played one resumes there next time.
The parser takes
the last real player block on the page, cut at its own closing brace: RTP
pages also carry older, commented-out configs and a later block must not
override the one being played. Stream URLs must be https on `rtp.pt`, and the
last check before playback refuses anything else.

An episode marked `drm: true` with a `dash` URL is Widevine: the player hands
it to shaka-player with RTP's own DRMtoday licence request. That request is the
same one the site's player sends: a POST to
`https://lic.drmtoday.com/license-proxy-widevine/cenc/` with the static
`x-dt-custom-data` header, answered with JSON whose `license` field is the
licence. It carries no account, session or per-asset token. The CDM is Google's,
installed at first launch by castLabs' Electron for Content Security into the
app profile (21 MB), not bundled here. While it installs, the player says
"A preparar a reprodução protegida…" and retries; with stock Electron there is
no CDM, and a FairPlay-only item has no Widevine rendition, so those keep the
"protected playback not supported" message and B returns. The 2026-11-29
measurement of 23 video episodes found 7 clear (news and a few kids/sport
items) and 16 protected (most series, films, docs and premium sport); radio
episodes were clear MP3. That is RTP's choice of DRM: the app asks for the same
licence a browser does and does not bypass it.

The app never bundles channels, programmes, logos, guide data or keys. It
fetches once per screen and caches a list for ten minutes and the guide for
the session; it does not poll.

Favourites and how far each episode got to are the only things the app keeps
on the device. They sit in `localStorage` under `couchdogs.rtp.favourites.v1`
and `couchdogs.rtp.progress.v1`, in the app's own profile: no account, no
sync, nothing sent anywhere. Clearing the app's data clears them. `app/local.js`
holds that store and its tests; it is separate from the RTP parsers.

### Maintenance

The risk is RTP's website, not the player. The parsers are deliberately small
and covered by fixtures saved from the live pages (see
`app/test/fixtures/SOURCES.md` for the date and URL of each). If the site
changes, fix `app/rtp.js`, add a fresh fixture and run `npm test`. If a source
disappears entirely, the app says so on the screen that needed it and offers
"Try again"; it never sends the household to a page the controller cannot use.

## Releasing for the store

`scripts/release.sh` builds a reproducible tarball and prints its sha256. The
store image downloads that asset from a GitHub release, so:

1. Set `version` in `package.json`.
2. Run `scripts/release.sh`.
3. Tag the commit `v<version>` and create a GitHub release with
   `dist/couchdogs-rtp-play-<version>.tar.gz`.
4. Put the release URL and the printed sha256 into
   `apps/rtp-play/image/Dockerfile` in the store repo. Until then that line is
   a placeholder with a TODO.

## Licence

The app is MIT (`LICENSE`, Couchdogs contributors). hls.js is Apache-2.0
(`app/vendor/hls.js/LICENSE`), shaka-player is Apache-2.0
(`app/vendor/shaka-player/LICENSE`), and Quicksand Bold is SIL OFL 1.1
(`app/vendor/Quicksand-OFL.txt`). The Couchdogs image's Electron is castLabs'
Electron for Content Security, under its own terms; Google's Widevine CDM is
downloaded at first launch and is not distributed with the app. The app is an
unofficial client for RTP's public service; RTP's content and marks belong to
RTP.
