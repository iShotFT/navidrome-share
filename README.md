<div align="center">

# navidrome-share

**Beautiful, recipient-facing share pages for [Navidrome](https://www.navidrome.org/) — live audio visualizer, dynamic theming from the cover art, and rich link unfurls for every chat app.**

[![Built with Bun](https://img.shields.io/badge/Built%20with-Bun-fbf0df?style=for-the-badge&logo=bun&logoColor=black)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Hono](https://img.shields.io/badge/Hono-E36002?style=for-the-badge&logo=hono&logoColor=white)](https://hono.dev)
[![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://www.docker.com/)
[![Self-hosted](https://img.shields.io/badge/self--hosted-0a0a0f?style=for-the-badge)](#quick-start)

<br/>

<img src=".github/assets/demo.webp" width="760" alt="navidrome-share: radial audio visualizer reacting to the music, then the whole page tipping into a physics engine in fun mode" />

<sub><i>Fun mode (<code>?f=1</code>): the live radial visualizer, then the page tips into a physics engine.</i></sub>

</div>

---

## About

> [!NOTE]
> Navidrome ships a functional but minimal built-in share page. **navidrome-share** is a tiny self-hosted **Bun + [Hono](https://hono.dev)** sidecar that sits next to your Navidrome container and renders a polished, animated, link-unfurl-ready page for every share you create — without touching Navidrome itself.

It reads the `window.__SHARE_INFO__` JSON that Navidrome already embeds in every `/share/<id>` page, then server-renders a themed page with full Open Graph / Twitter / oEmbed / JSON-LD metadata. The share token in the URL remains the only credential — same access model as Navidrome's native shares.

## Features

- 🎨 **Dynamic theming** — [`node-vibrant`](https://github.com/Vibrant-Colors/node-vibrant) extracts a multi-swatch palette from the cover and drives CSS custom properties, the player accent, and the browser `theme-color`.
- 📊 **Live audio visualizer** — a radial frequency display built on the Web Audio `AnalyserNode` (512-point FFT), with log/octave-band mapping and adaptive beat detection (bass-energy + spectral-flux).
- 🪩 **Fun mode** (`?f=1`) — a [Matter.js](https://brm.io/matter-js/) physics engine tears the DOM apart on the drop; RGB-split / chromatic overlays and beat-driven screen shake.
- 🔗 **Rich unfurls everywhere** — Open Graph (`music.song` / `music.album` + `og:audio`), the `music:` namespace, Twitter `summary_large_image`, an [oEmbed](https://oembed.com/) endpoint with discovery link, and Schema.org `MusicRecording` / `MusicAlbum` JSON-LD. Tested against Discord, iMessage, WhatsApp, Slack.
- 🖼️ **Album-art favicons** — the cover becomes the page favicon (and updates per track on multi-song shares).
- 🎚️ **Same-origin media proxy** — proxies cover + audio so `<canvas>` palette sampling and the Web Audio analyser get the CORS headers they need; HTTP `Range` is passed through for seeking, and `?dl=<name>` forces a clean download.
- 🧠 **Offline track analysis** — a Web Worker runs a custom STFT (radix-2 FFT, Hann window — no native deps) to pre-compute drops; results are cached permanently in IndexedDB keyed by the share token.
- 📑 **Multi-track shares** — a clickable tracklist with auto-advance.
- 📦 **Reproducible build** — Plyr, node-vibrant, Matter.js and the Inter font are vendored at build time, so the page has **no runtime CDN dependency**.

## Look

|  Default player  |  Live visualizer + tracklist  |
| :--------------: | :---------------------------: |
| <img src=".github/assets/player.png" width="380" alt="Default share page: large cover, glassmorphism card, slim Plyr control bar, accent color pulled from the artwork" /> | <img src=".github/assets/visualizer.png" width="380" alt="Multi-track share with the radial frequency visualizer active around the cover and a clickable tracklist" /> |

## Quick start

> [!IMPORTANT]
> The sidecar must share a Docker network with your Navidrome container (referenced as `navidrome` by default) so it can read `http://navidrome:4533`.

```bash
git clone https://github.com/iShotFT/navidrome-share.git
cd navidrome-share
# edit compose.yml — set PUBLIC_HOST / MUSIC_HOST / the shared network
docker compose up -d --build
curl -fsS http://localhost:3000/-/healthz   # -> ok
```

The container listens on `:3000`. Put your own reverse proxy / TLS in front of it.

**Point Navidrome at it:** set `ND_SHAREHOST=https://<your PUBLIC_HOST>` in Navidrome's environment and restart. Every share created in the Navidrome UI is then served by this sidecar; existing `…/share/<id>` links keep working.

## Configuration

All configuration is via environment variables (see `compose.yml`):

| Variable | Default | Description |
| --- | --- | --- |
| `UPSTREAM_URL` | `http://navidrome:4533` | Internal Navidrome address (must be reachable on the shared network). |
| `PUBLIC_HOST` | `http://localhost:3000` | Public origin this sidecar is served from; used to build same-origin asset URLs. |
| `MUSIC_HOST` | `http://localhost:4533` | Public Navidrome origin; used for the `og:audio` source and the landing link. |
| `SITE_NAME` | `Navidrome Share` | Branding shown in `og:site_name` and the oEmbed provider. |
| `CACHE_TTL_MS` | `300000` | In-memory TTL for parsed share metadata (5 min). |

## How it works

```
recipient ─▶ navidrome-share (Bun + Hono SSR)
                  │  1. fetch UPSTREAM_URL/share/<id>
                  │  2. extract window.__SHARE_INFO__ JSON  (cached, TTL)
                  │  3. render HTML with OG/Twitter/oEmbed/JSON-LD tags
                  ▼
            browser loads Plyr + visualizer + palette
                  │  cover & audio requested same-origin…
                  ▼
            /img/<token> · /audio/<token>  ─▶  proxied to Navidrome
                                                 (adds CORS, passes Range)
```

**Server-side rendering is required:** Discord / iMessage / WhatsApp / Slack unfurl by reading static `<meta property="og:*">` from the initial HTML response — a client-only SPA can't produce per-share previews.

### Routes

| Route | Purpose |
| --- | --- |
| `/:id`, `/share/:id` | The rendered share page (`?f=1` for fun mode). |
| `/img/:token` | Same-origin cover proxy (CORS-enabled). |
| `/audio/:token` | Same-origin audio proxy (Range pass-through; `?dl=<name>` to download). |
| `/oembed.json?url=…` | oEmbed provider response. |
| `/-/healthz` | Health check (`ok`). |
| `/static/*` | Vendored assets + client JS/CSS. |

## Caveats

- **Metadata is scraped, not API-fetched.** Navidrome exposes share metadata only as the `window.__SHARE_INFO__` blob inside the share HTML (there is no `/share/<id>.json`). The parser is defensive — on an unexpected format it returns `404` and logs the upstream response — but a future Navidrome change may require a parser update.
- **No lyrics.** Navidrome does not expose lyrics on any unauthenticated `/share/...` endpoint.
- **Plyr** is on slow maintenance with public plans to migrate to Vidstack; it's stable today and a Vidstack swap-in is straightforward if needed.

## Built with

[Bun](https://bun.sh) · [Hono](https://hono.dev) · [Plyr](https://plyr.io) · [node-vibrant](https://github.com/Vibrant-Colors/node-vibrant) · [Matter.js](https://brm.io/matter-js/) · [Inter](https://rsms.me/inter/). Visualizer technique inspired by [audioMotion-analyzer](https://github.com/hvianna/audioMotion-analyzer).

## License

No license has been chosen yet — until one is added, this is "all rights reserved" by default. If you'd like to use or contribute, please open an issue.
