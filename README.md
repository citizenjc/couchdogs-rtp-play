# Couchdogs RTP Play

An unofficial, controller-first TV app for RTP Play's live channels and guide,
made for [Couchdogs](https://github.com/citizenjc/couchdogs). It is not made or
endorsed by RTP, and it uses RTP's public pages and streams the way a browser
does: no proxy, no DRM, no account and no bundled catalogue or guide data.

The interface is European Portuguese; the strings live in app/text.js so a
second locale can be added later. The app has five screens. **Live** is a
grid of RTP's TV and radio channels with the current and next programme.
**Guide** shows one channel at a time, today and the next two days. **On
demand** lists RTP Play's programmes by recent items and category, with a
letter filter that only shows letters in the loaded list. **Programme** shows
one programme's description, its season chips and its episodes, with a way to
load older episodes. **Player** goes
fullscreen with channel up/down and number keys for live, an info overlay for
both, play/pause and seek for on demand, and B always goes back.
Arrows/Enter/Escape and the Gamepad API (the virtual Xbox pad Couchdogs gives
each app) drive the same focus ring.

The app plays RTP's clear streams. It has no DRM: a protected (Widevine or
FairPlay) episode says so when chosen and B returns to the programme, rather
than failing silently.

This repository holds the app source and its releases. The Couchdogs store's
recipe, icon and Dockerfile live in the
[couchdogs-store](https://github.com/citizenjc/couchdogs-store) repo under
`apps/rtp-play/`.

## Focus and keys

Focus is grouped into regions: the header tabs; the live grids; the guide's
day tabs, channel rail and programme list; the on-demand category rail, letter
row and programme grid; a programme's season chips and episode list; action
tiles; and the player's message buttons. An arrow first moves to the nearest
focusable in that direction inside the current region. At the region edge it
crosses to the region next to it and lands on the item nearest the one it
came from, or on the item last focused in that region. Horizontal moves only
cross into a region whose vertical span overlaps the current item, so a
right press from a card does not jump into the letter row. Vertical moves may
fall back to the nearest region above or below.

The Guide follows that model directly: days across the top, channels down the
left, and the selected channel's programmes on the right. Up and Down move
inside the rail or the programme list, Left and Right cross between them, and
moving to a channel row loads its programmes for that day. A on a channel row
or a now-airing programme opens that channel; A on a future programme opens
its details, and B returns to the row.

Every move scrolls the focused item fully into view with about one row of
context around it. LB/RB, or PageUp/PageDown, move about one screen in the
current list or grid; the hint bar shows the key while a TV-style list is open.

With a mouse or touch, every tab, chip, card and row is tappable. A round
back button appears after pointer input and hides on the next pad or keyboard
press. Tapping the player toggles its overlay; on demand the overlay has
Back, -10 s, play/pause and +30 s controls, also reachable with the pad.

B leaves the player, then the list, then the tab. On Live its first press
shows a short confirmation and a second press within three seconds closes the
app, which is how the Couchdogs runner returns Home.

## Run it for development

Without building anything:

```bash
npm test                                  # parser tests, saved fixtures
node --test app/test/*.test.js            # the same, on Node 22
```

For the real app, use Electron 45 (the version the store image pins). A system
Electron works:

```bash
electron .                                # if electron is on PATH
# or, with a temporary dev install (nothing is added to the app at runtime):
npm install --no-save electron@45.3.2
npx electron .
```

There is no runtime dependency and no build step. `app/` is plain HTML, CSS and
JS; `app/vendor/` carries hls.js 1.7.4 and Quicksand Bold with their licences.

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
| Guide | `https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/<id>/<D-M-YYYY>/lis` | RTP's own EPG JSON, 8 channels, today and the next days. Channel ids are not the page's ids; see `EPG_IDS` in `rtp.js`. |
| RTP1/RTP2 | `smil:rtp1HD.smil` and `smil:rtp2.smil` | The site's own RTP1/RTP2 HLS is FairPlay and the DASH is Widevine. These older clear renditions still answer; they are undocumented, so the app health-checks the master playlist and shows "This channel is not available right now" instead of a blank player. |
| On-demand catalogue | `https://www.rtp.pt/play/programas` and `/play/programas/<category>/canal` | Listings are server-rendered cards, one per episode (`/play/p<id>/e<epid>/<slug>`). The programme name comes from the slug, and each programme appears once even when two seasons use different p-ids. |
| Programme and episodes | `https://www.rtp.pt/play/p<id>/<slug>` | `<h1>`, description, image, the season `<select>` and the current season's episode cards. `/play/bg_l_ep/` returns the next page, keyed by the page's `last_id`. Radio pages use podcast cards with their own titles and dates. |
| On-demand stream | `https://www.rtp.pt/play/p<id>/e<epid>/<slug>` | The inline player config holds the stream URL: `hls` for clear video, `fps` + `dash` for FairPlay/Widevine, or a plain MP3 for radio. |

Requests carry a normal Chrome user agent and `Referer: https://www.rtp.pt/` (the origin only: Chromium cancels a cross-origin request whose Referer has a path, and the stream hosts are other origins).
The stream hosts answer 204 without a browser user agent, and also when the
Referer is a foreign origin: a request from a local page with its own Referer
was refused, while the same request with RTP's page as the Referer played. The
live HLS URLs carry a short-lived `tk` token, so the app fetches the channel
page each time it starts a stream rather than caching a stream URL.

On demand uses the same data path. The catalogue and programme pages are read
when selected; an episode page is read only when an episode is chosen, because
the stream URL and the DRM flag live there. The catalogue shows RTP's first
page for Recent and for each category, and the letter row only offers letters
that occur in that list. A programme shows its season chips and the current
season's first page of episodes; "Load older episodes" follows the page's
`last_id` for the next page, so a daily news archive is reachable without a
mouse. The count says how many episodes are loaded and, when RTP publishes it,
the real total, for example "Showing 12 of 327 episodes". Clear video goes
through the same hls.js player, and a radio episode is a plain MP3 in the same
video element. On demand, A pauses or resumes, Left/Right seek back ten or
forward thirty seconds, and Y toggles the info overlay, which hides itself
after four seconds while playing and stays up while paused. The parser takes
the last real player block on the page, cut at its own closing brace: RTP
pages also carry older, commented-out configs and a later block must not
override the one being played. Stream URLs must be https on `rtp.pt`, and the
last check before playback refuses anything else.

An episode marked `drm: true` (or carrying `fps` / `drm-dash` URLs) is not
attempted. The player says "This one needs protected playback, not supported
yet" and B returns to the programme. The 2026-11-29 measurement of 23 video
episodes found 7 clear (news and a few kids/sport items) and 16 protected
(most series, films, docs and premium sport); radio episodes were clear MP3.
That is RTP's choice of DRM, not something this app bundles or bypasses.

The app never bundles channels, programmes, logos, guide data or keys. It
fetches once per screen and caches a list for ten minutes and the guide for
the session; it does not poll.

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
(`app/vendor/hls.js/LICENSE`). Quicksand Bold is SIL OFL 1.1
(`app/vendor/Quicksand-OFL.txt`). The app is an unofficial client for RTP's
public service; RTP's content and marks belong to RTP.
