# Couchdogs RTP Play

An unofficial, controller-first TV app for RTP Play's live channels and guide,
made for [Couchdogs](https://github.com/citizenjc/couchdogs). It is not made or
endorsed by RTP, and it uses RTP's public pages and streams the way a browser
does: no proxy, no DRM, no account and no bundled catalogue or guide data.

The app has three screens. **Live** is a grid of RTP's TV and radio channels
with the current and next programme. **Guide** shows one channel at a time,
today and the next two days. **Player** goes fullscreen with channel up/down,
number keys and an info overlay. Arrows/Enter/Escape and the Gamepad API (the
virtual Xbox pad Couchdogs gives each app) drive the same focus ring.

This repository holds the app source and its releases. The Couchdogs store's
recipe, icon and Dockerfile live in the
[couchdogs-store](https://github.com/citizenjc/couchdogs-store) repo under
`apps/rtp-play/`.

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
`http://localhost:8080/app/?demo=1` (the fixtures supply the channel list and
guide; playback still needs Electron).

## How the data works

Every parser is in `app/rtp.js`; the screens in `app/renderer.js` only paint
what it returns. The app reads:

| What | Where | Notes |
|---|---|---|
| Live channel list | `https://www.rtp.pt/play/direto` | One block per channel with its key, logo and current programme. 13 TV and 12 radio entries on 2026-11-28. |
| Clear live HLS | `let hls_url` on `/play/direto/<key>` | All channels except RTP1/RTP2 are clear. RTP Notícias uses the DVR path, radio uses `/liveradio/`. |
| Guide | `https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/<id>/<D-M-YYYY>/lis` | RTP's own EPG JSON, 8 channels, today and the next days. Channel ids are not the page's ids; see `EPG_IDS` in `rtp.js`. |
| RTP1/RTP2 | `smil:rtp1HD.smil` and `smil:rtp2.smil` | The site's own RTP1/RTP2 HLS is FairPlay and the DASH is Widevine. These older clear renditions still answer; they are undocumented, so the app health-checks the master playlist and shows "This channel is not available right now" instead of a blank player. |

Requests carry a normal Chrome user agent and `Referer: https://www.rtp.pt/play/direto`.
The stream hosts answer 204 without a browser user agent, and also when the
Referer is a foreign origin: a request from a local page with its own Referer
was refused, while the same request with RTP's page as the Referer played. The
live HLS URLs carry a short-lived `tk` token, so the app fetches the channel
page each time it starts a stream rather than caching a stream URL.

The app never bundles channels, logos, guide data or keys. It fetches once per
screen and caches the guide for the session; it does not poll.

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
