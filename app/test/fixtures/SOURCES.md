# Fixtures

All captured on 2026-11-28 (Lisbon) with a normal Chrome user agent. Each file
carries the URL it came from in its first line. They are trimmed copies, kept
small: the HTML keeps only the channel blocks or the player config the parsers
read, and the EPG keeps two programmes per day part. Nothing here is bundled
into the app.

| File | From |
|---|---|
| `direto.html` | `https://www.rtp.pt/play/direto` |
| `channel-rtp1.html` | `https://www.rtp.pt/play/direto/rtp1` |
| `channel-rtpmemoria.html` | `https://www.rtp.pt/play/direto/rtpmemoria` |
| `epg-rtp1.json` | `https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/1/28-11-2026/lis` |
| `epg-rtp1-late.json` | `https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/1/29-11-2026/lis` (captured 2026-11-29 01:42 Lisbon; includes the after-midnight rows) |
| `epg-rtpacores.json` | `https://www.rtp.pt/EPG/json/rtp-channels-page/list-grid/tv/3/28-11-2026/lis` |

The on-demand fixtures were captured on 2026-11-29 (Lisbon), also with a normal
Chrome user agent and `Referer: https://www.rtp.pt/play/`. They keep only the
category rail, programme/episode cards or player config the parsers read.

| File | From |
|---|---|
| `programas.html` | `https://www.rtp.pt/play/programas` (category rail and six cards) |
| `programme.html` | `https://www.rtp.pt/play/p16194/jornal-2` (header and four episodes) |
| `programme-seasons.html` | `https://www.rtp.pt/play/p16194/jornal-2` (season select, two episodes, last id and total) |
| `programme-radio.html` | `https://www.rtp.pt/play/p7496/noticiario-nacional` (two podcast cards, last id and total) |
| `episode-clear.html` | `https://www.rtp.pt/play/p16194/e970893/jornal-2` (clear HLS + DASH, plus the older decoy) |
| `episode-drm.html` | `https://www.rtp.pt/play/p13192/e970707/cinco-dias-cinco-noites` (FairPlay HLS + Widevine DASH) |
| `episode-drm-inline.html` | `https://www.rtp.pt/play/p11658/e970663/nefertine-no-nilo` (inline `fps`) |
| `episode-audio.html` | `https://www.rtp.pt/play/p17429/e968781/o-principezinho` (clear MP3) |
| `episode-clear-inline.html` | `https://www.rtp.pt/play/p9395/e970649/power-players` (inline `hls`) |
| `episode-hostile.html` | Synthetic: a player config pointing off https RTP (URL-validation test) |
