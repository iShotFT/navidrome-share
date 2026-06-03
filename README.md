# navidrome-share

A Bun + Hono SSR sidecar that renders **beautiful recipient-facing share pages** for [Navidrome](https://www.navidrome.org/). Public, no auth — the share token in the URL is the only credential (same model as Navidrome's own shares).

## Why it exists

Navidrome's built-in share page is functional but bare-bones. PR [#4814](https://github.com/navidrome/navidrome/pull/4814) (APlayer share endpoint) would improve this upstream but is stalled.

This sidecar reads Navidrome's already-existing `__SHARE_INFO__` JSON (embedded in every `/share/<id>` HTML response) and renders a Plyr-based, glassmorphism-styled, dynamically-themed page with proper OG/Twitter unfurl metadata for Discord / iMessage / WhatsApp / Slack.

## Architecture

```
recipient -> this sidecar (Bun + Hono SSR)
                 |
                 |  same docker network
                 v
        http://navidrome:4533/share/<id>
                 |
                 |  extract __SHARE_INFO__ JSON
                 v
        inject into template with OG tags
                 |
                 v
        serve HTML; browser loads Plyr + custom CSS/JS
                 |
                 |  audio/cover requests (proxied, same-origin, CORS-enabled)
                 v
        <MUSIC_HOST>/share/{s,img}/<token>
```

**SSR is mandatory:** Discord / iMessage / WhatsApp / Slack unfurl by reading static `<meta property="og:*">` from the initial HTML. A pure SPA can't do per-share previews.

## Configuration

All via environment variables (see `compose.yml`):

| Var | Default | Purpose |
|-----|---------|---------|
| `UPSTREAM_URL` | `http://navidrome:4533` | Internal Navidrome address (the sidecar must share a network with it). |
| `PUBLIC_HOST`  | `http://localhost:3000` | Public origin this sidecar is served from (used to build same-origin asset URLs). |
| `MUSIC_HOST`   | `http://localhost:4533` | Public Navidrome origin (og:image source + landing link). |
| `SITE_NAME`    | `Navidrome Share` | Branding shown in `og:site_name` and the oEmbed provider. |
| `CACHE_TTL_MS` | `300000` | In-memory cache TTL for parsed share JSON (5 min). |

## Run

```bash
docker compose build
docker compose up -d
docker compose logs -f
curl -fsS http://localhost:3000/-/healthz
```

The container listens on `:3000`. Put it behind your own reverse proxy for TLS, and ensure it shares a Docker network with your Navidrome container (referenced as `navidrome` by default).

### Point Navidrome at it

Set `ND_SHAREHOST=https://<your PUBLIC_HOST>` in Navidrome's environment and restart it. From then on, every share created in the Navidrome UI generates a URL served by this sidecar. Existing `…/share/<id>` URLs keep working (Navidrome serves them as before).

## Visual design

Plyr is used as the **control bar only**; everything around it is custom:

- Blurred giant cover backdrop (`backdrop-filter: blur(60px)`)
- Glassmorphism floating card (semi-translucent, blurred background)
- Large rounded cover that scales subtly while playing
- `node-vibrant` extracts the dominant color from the cover -> sets `--accent` CSS var, Plyr progress color, and `<meta theme-color>` for browser chrome
- Multi-track shares get a clickable tracklist below the player; auto-advance on track end
- Inter variable font, semi-tabular numerals on durations
- Mobile-first responsive, safe-area-inset honoured for notched phones

## Plyr configuration

- Vendored at build time (reproducible — no runtime CDN dependency)
- Controls slimmed to: play, progress, current-time, duration, mute, volume, download
- ~25 CSS variables overridden to make it transparent + use the dynamic accent color
- No fullscreen, PiP, airplay (audio-only share page)

## Known caveats

- **Plyr is on slow maintenance** with public migration plans to Vidstack. Stable for now; if it goes archived, Vidstack's Plyr Layout is a swap-in.
- **No lyrics support** — Navidrome does not expose lyrics on any unauthenticated `/share/...` endpoint.
- **node-vibrant adds ~30 KB** to the client bundle. Acceptable for a single-page visual experience.
- **Schema fragility** — the share metadata is parsed from `window.__SHARE_INFO__` in upstream HTML via regex (Navidrome has no `/share/<id>.json` endpoint). If Navidrome changes the embed format the parser needs updating; the error path returns 404 and logs the upstream response.

## Cache

In-memory cache keyed by share ID, 5-min TTL (configurable via `CACHE_TTL_MS`). Shares are immutable until expiry — no invalidation problem. Static assets are served `Cache-Control: public, max-age=31536000, immutable`.

## Test endpoints

```bash
# health
curl http://localhost:3000/-/healthz

# render a known-good share (replace with a real share id)
curl http://localhost:3000/<shareId> | head

# unfurl check: paste a public share URL into https://www.opengraph.xyz/
# Should show: title = track title, big image, theme-color tint
```
