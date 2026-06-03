import type { ShareInfo } from '../lib/types'
import {
  ICON_PLAY, ICON_PAUSE, ICON_PREV, ICON_NEXT,
  ICON_VOL, ICON_DOWNLOAD, ICON_BURST,
} from './icons'

interface RenderArgs {
  id: string
  info: ShareInfo
  publicHost: string
  musicHost: string
  siteName: string
  fun: boolean
}

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  } as Record<string, string>)[c]!)
}
const escAttr = escHtml

const safeName = (s: string) =>
  s.replace(/[\/\\:*?"<>|\x00-\x1f]+/g, '').slice(0, 96).trim() || 'track'

// Splits a string into <span class="char">…</span> for each visible char so the
// physics layer can rip individual letters off the title on a drop.
// Whitespace stays as a non-letter span so spacing is preserved.
function splitChars(s: string): string {
  return [...s].map(ch => {
    if (ch === ' ') return `<span class="char char-space"> </span>`
    return `<span class="char">${escHtml(ch)}</span>`
  }).join('')
}

function fmtDuration(seconds: number): string {
  const s = Math.round(seconds)
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

export function renderTemplate({ id, info, publicHost, musicHost, siteName, fun }: RenderArgs): string {
  const t0 = info.tracks[0]
  const multi = info.tracks.length > 1

  const pageTitle    = multi ? `${t0.album} — ${t0.artist}` : `${t0.title} — ${t0.artist}`
  const ogTitle      = multi ? t0.album : t0.title
  const cleanAlbum   = (t0.album && t0.album !== '[Unknown Album]') ? t0.album : ''
  const ogDescription = multi
    ? `${t0.artist} · ${info.tracks.length} tracks`
    : (cleanAlbum ? `${t0.artist} · ${cleanAlbum}` : t0.artist)

  // og:image — same origin as og:url (WhatsApp + some Discord variants reject
  // cross-origin images), kept under ~300KB (WhatsApp soft cap). At size=500
  // Navidrome returns ~277KB PNG (500×500) which is exactly within the safe
  // window. We previously used 1200 (373KB) on the music host — that's what
  // WhatsApp was rejecting.
  const ogImage   = `${publicHost}/img/${t0.id}?size=500&square=true`
  const audioUrl  = `${publicHost}/audio/${t0.id}`
  const audioOg   = `${musicHost}/share/s/${t0.id}`
  const coverUrl  = `${publicHost}/img/${t0.id}?size=800&square=true`
  const bgUrl     = `${publicHost}/img/${t0.id}?size=600&square=true`
  const canonical = `${publicHost}/${id}`

  const downloadFilename = `${safeName(t0.artist)} - ${safeName(t0.title)}.opus`
  const downloadUrl = `${publicHost}/audio/${t0.id}?dl=${encodeURIComponent(downloadFilename)}`

  const clientData = JSON.stringify({
    tracks: info.tracks.map(t => ({
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: (t.album && t.album !== '[Unknown Album]') ? t.album : '',
      duration: t.duration,
      streamUrl:   `${publicHost}/audio/${t.id}`,
      downloadUrl: `${publicHost}/audio/${t.id}?dl=${encodeURIComponent(`${safeName(t.artist)} - ${safeName(t.title)}.opus`)}`,
      coverUrl:    `${publicHost}/img/${t.id}?size=800&square=true`,
      bgUrl:       `${publicHost}/img/${t.id}?size=600&square=true`,
      downloadName: `${safeName(t.artist)} - ${safeName(t.title)}.opus`,
    })),
    downloadable: info.downloadable,
    fun,
  })

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
<title>${escHtml(pageTitle)}</title>
<meta name="description" content="${escAttr(ogDescription)}" />
<meta name="theme-color" content="#0a0a0f" id="theme-color-meta" />
<link rel="canonical" href="${escAttr(canonical)}" />

<!-- Open Graph -->
<meta property="og:type" content="${multi ? 'music.album' : 'music.song'}" />
<meta property="og:site_name" content="${escAttr(siteName)}" />
<meta property="og:title" content="${escAttr(ogTitle)}" />
<meta property="og:description" content="${escAttr(ogDescription)}" />
<meta property="og:url" content="${escAttr(canonical)}" />
<meta property="og:locale" content="en_US" />
<meta property="og:image" content="${escAttr(ogImage)}" />
<meta property="og:image:secure_url" content="${escAttr(ogImage)}" />
<meta property="og:image:type" content="image/png" />
<meta property="og:image:width" content="500" />
<meta property="og:image:height" content="500" />
<meta property="og:image:alt" content="${escAttr(ogTitle + ' album art')}" />
<meta property="og:audio" content="${escAttr(audioOg)}" />
<meta property="og:audio:secure_url" content="${escAttr(audioOg)}" />
<meta property="og:audio:type" content="audio/ogg" />

<!-- music: namespace (Facebook + Mastodon + some Discord variants) -->
<meta property="music:musician" content="${escAttr(t0.artist)}" />
<meta property="music:duration" content="${Math.round(t0.duration)}" />
${cleanAlbum ? `<meta property="music:album" content="${escAttr(cleanAlbum)}" />` : ''}

<!-- Twitter / X — summary_large_image gives a big card. (twitter:player would
     allow an inline player but requires CSP/X-Frame-Options gymnastics and
     Twitter's player-card whitelist process. Not worth it for this size.) -->
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escAttr(ogTitle)}" />
<meta name="twitter:description" content="${escAttr(ogDescription)}" />
<meta name="twitter:image" content="${escAttr(ogImage)}" />
<meta name="twitter:image:alt" content="${escAttr(ogTitle + ' album art')}" />

<!-- oEmbed discovery — Slack, Discord, Reddit, WordPress, etc. probe for this -->
<link rel="alternate" type="application/json+oembed"
      href="${escAttr(`${publicHost}/oembed.json?url=${encodeURIComponent(canonical)}`)}"
      title="${escAttr(ogTitle)}" />

<!-- JSON-LD MusicRecording (Schema.org) — Google Knowledge Graph + other tools -->
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': multi ? 'MusicAlbum' : 'MusicRecording',
  name: ogTitle,
  byArtist: { '@type': 'MusicGroup', name: t0.artist },
  ...(cleanAlbum && !multi ? { inAlbum: { '@type': 'MusicAlbum', name: cleanAlbum } } : {}),
  duration: `PT${Math.floor(t0.duration / 60)}M${Math.round(t0.duration % 60)}S`,
  image: ogImage,
  url: canonical,
  ...(multi ? { numTracks: info.tracks.length } : {}),
})}</script>

<link rel="preconnect" href="${escAttr(musicHost)}" />
<link rel="preload" href="/static/vendor/inter/InterVariable.woff2" as="font" type="font/woff2" crossorigin />

<!-- Favicons are the album cover, sized appropriately for each platform.
     controls.js updates these in place on track-change for multi-song shares. -->
<link rel="icon"             type="image/png" sizes="32x32"  id="favicon-32"  href="${escAttr(`${publicHost}/img/${t0.id}?size=64&square=true`)}" />
<link rel="icon"             type="image/png" sizes="192x192" id="favicon-192" href="${escAttr(`${publicHost}/img/${t0.id}?size=192&square=true`)}" />
<link rel="apple-touch-icon"                  sizes="180x180" id="favicon-apple" href="${escAttr(`${publicHost}/img/${t0.id}?size=180&square=true`)}" />
<link rel="stylesheet" href="/static/vendor/plyr.css" />
<link rel="stylesheet" href="/static/style.css" />
</head>
<body data-multi="${multi ? '1' : '0'}"${fun ? ' data-fun="1"' : ''}>

<!-- ambient layers (z: -3 .. -1) -->
<div class="backdrop" id="backdrop" style="background-image:url('${escAttr(bgUrl)}')"></div>
<div class="mesh"></div>
<div class="scrim"></div>

<!-- RGB-split / chromatic burst overlays (fun mode only — invisible otherwise) -->
<div class="rgb-r" aria-hidden="true"></div>
<div class="rgb-g" aria-hidden="true"></div>
<div class="rgb-b" aria-hidden="true"></div>
<div class="strobe" aria-hidden="true"></div>

<!-- Everything visible lives inside .shake-wrap so we can shake it via transform
     without making it the containing block for position:fixed physics clones
     (which live at body level). Spec: a transformed ancestor becomes the
     containing block for fixed descendants — that breaks viewport positioning. -->
<div class="shake-wrap">

<!-- Desktop hero pane.
     NOTE: the .art container is NOT a physics-target. Only its <img> child is.
     If we marked .art itself, we'd tear off the container (with halo + canvas
     inside) AND the cover img separately → two cover clones at once. -->
<section class="hero">
  <div class="art hero-art">
    <div class="halo" aria-hidden="true"></div>
    <canvas class="viz-canvas" id="vizCanvas" aria-hidden="true"></canvas>
    <img class="art-img" id="cover"
         src="${escAttr(coverUrl)}"
         alt="${escAttr(ogTitle + ' cover')}"
         crossorigin="anonymous"
         decoding="async" />
  </div>
</section>

<main class="stage">

  <!-- Mobile-only cover -->
  <div class="art art-mobile">
    <div class="halo" aria-hidden="true"></div>
    <canvas class="viz-canvas" id="vizCanvasMobile" aria-hidden="true"></canvas>
    <img class="art-img" id="coverMobile"
         src="${escAttr(coverUrl)}"
         alt=""
         crossorigin="anonymous"
         decoding="async" />
  </div>

  <header class="head">
    <h1 class="title" id="title" data-physics-target>${escHtml(t0.title)}</h1>
    <p class="artist" id="artist" data-physics-target>${escHtml(t0.artist)}</p>
    ${cleanAlbum
      ? `<p class="album" id="album" data-physics-target>${escHtml(cleanAlbum)}</p>`
      : `<p class="album" id="album" hidden></p>`}
  </header>

  <div class="primary-ctrls">
    ${multi
      ? `<button class="ctrl ctrl-side" id="prevBtn" type="button" aria-label="Previous track" data-physics-target>${ICON_PREV}</button>`
      : `<span class="ctrl-spacer"></span>`}

    <button class="ctrl ctrl-play" id="playBtn" type="button" aria-label="Play / pause" data-physics-target>
      <span class="halo-glow" aria-hidden="true"></span>
      ${ICON_PLAY}
      ${ICON_PAUSE}
    </button>

    ${multi
      ? `<button class="ctrl ctrl-side" id="nextBtn" type="button" aria-label="Next track" data-physics-target>${ICON_NEXT}</button>`
      : `<span class="ctrl-spacer"></span>`}
  </div>

  <!-- Analyzing pill — fun mode only; shown while offline-analysis is running -->
  <div class="analyzing" id="analyzing" aria-hidden="true">
    <span class="analyzing-spinner"></span>
    <span class="analyzing-text">analyzing…</span>
  </div>

  <div class="bar" data-physics-target>
    <span class="t-now" id="tNow">0:00</span>
    <div class="track-progress" id="progress">
      <div class="track-progress-buffer" id="progressBuf"></div>
      <div class="track-progress-fill"   id="progressFill"></div>
      <button class="track-progress-thumb" id="progressThumb" aria-label="Seek"></button>
    </div>
    <span class="t-end" id="tEnd">0:00</span>
  </div>

  <div class="controls">
    <div class="volume" id="volume">
      <button class="icon-btn" id="volBtn" type="button" aria-label="Mute / unmute" data-physics-target>
        <span id="volIcon">${ICON_VOL}</span>
      </button>
      <div class="vol-slider">
        <input class="vol-range" id="volRange" type="range" min="0" max="100" value="100" step="1" aria-label="Volume" />
      </div>
    </div>
    <div class="extras">
      ${fun
        ? `<button class="icon-btn fun-burst" id="burstBtn" type="button" aria-label="Trigger drop" data-physics-target>${ICON_BURST}</button>`
        : ''}
      ${info.downloadable
        ? `<a class="icon-btn download" id="downloadBtn" href="${escAttr(downloadUrl)}" download="${escAttr(downloadFilename)}" aria-label="Download" data-physics-target>${ICON_DOWNLOAD}</a>`
        : ''}
    </div>
  </div>

  ${multi ? `
  <ol class="tracklist" id="tracklist">
    ${info.tracks.map((t, i) => `
      <li class="track${i === 0 ? ' is-active' : ''}" data-index="${i}" data-physics-target>
        <span class="track-num">${String(i + 1).padStart(2, '0')}</span>
        <span class="track-meta">
          <span class="track-title">${escHtml(t.title)}</span>
          <span class="track-artist">${escHtml(t.artist)}</span>
        </span>
        <span class="track-duration">${fmtDuration(t.duration)}</span>
      </li>`).join('')}
  </ol>` : ''}

  <audio id="player" playsinline preload="metadata" crossorigin="anonymous">
    <source src="${escAttr(audioUrl)}" />
  </audio>

</main>

</div><!-- /.shake-wrap -->

<script type="application/json" id="share-data">${clientData}</script>

<!-- Vendored deps (UMD globals) -->
<script src="/static/vendor/plyr.js" defer></script>
<script src="/static/vendor/vibrant.js" defer></script>
${fun ? `<script src="/static/vendor/matter.min.js" defer></script>` : ''}

<!-- Our app — ES modules, native browser loading, no bundler -->
<script type="module" src="/static/app.js"></script>
</body>
</html>`
}
