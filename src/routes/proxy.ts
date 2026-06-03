// Same-origin proxies for cover art + audio.
//
// Why proxy at all? Two reasons:
//   1. node-vibrant samples cover-art pixels via <canvas>. That requires the
//      image response to carry CORS headers. Navidrome's /share/img/<jwt>
//      doesn't, so the canvas would be "tainted" and pixel sampling fails.
//   2. The Web Audio API's AnalyserNode requires the audio element be loaded
//      with crossorigin="anonymous" AND the response carry CORS headers.
//      Again, Navidrome's /share/s/<jwt> doesn't.
//
// We also use the audio proxy to inject Content-Disposition: attachment when
// ?dl=<filename> is requested — same-origin lets the HTML <a download> attr
// actually work, whereas a cross-origin link is silently ignored by browsers.

import { Hono } from 'hono'
import { config } from '../lib/config'

export const proxy = new Hono()

const JWT_RE = /^[A-Za-z0-9._-]{20,}$/

// ---- cover art ----
proxy.get('/img/:jwt', async (c) => {
  const jwt = c.req.param('jwt')
  if (!JWT_RE.test(jwt)) return c.notFound()
  const size   = c.req.query('size')   ?? '600'
  const square = c.req.query('square') ?? 'true'
  const r = await fetch(`${config.upstreamUrl}/share/img/${jwt}?size=${encodeURIComponent(size)}&square=${encodeURIComponent(square)}`)
  if (!r.ok) return c.notFound()
  // Build a clean response — we DON'T forward upstream headers like
  // Referrer-Policy, X-Frame-Options, Permissions-Policy that Caddy may have
  // added; some social-media scrapers (WhatsApp, Discord, Telegram) treat
  // those as signals to reject the preview.
  return new Response(r.body, {
    status: 200,
    headers: {
      'Content-Type':                r.headers.get('Content-Type') ?? 'image/png',
      'Cache-Control':               'public, max-age=86400, immutable',
      'Access-Control-Allow-Origin': '*',
      'X-Robots-Tag':                'all',
    },
  })
})

// ---- audio (with Range pass-through + optional download) ----
proxy.get('/audio/:jwt', async (c) => {
  const jwt = c.req.param('jwt')
  if (!JWT_RE.test(jwt)) return c.notFound()

  const headers: Record<string, string> = {}
  const range = c.req.header('Range')
  if (range) headers['Range'] = range

  const r = await fetch(`${config.upstreamUrl}/share/s/${jwt}`, { headers })
  if (!r.ok && r.status !== 206) return c.notFound()

  const out: Record<string, string> = {
    'Content-Type':                 r.headers.get('Content-Type')   ?? 'audio/ogg',
    'Accept-Ranges':                r.headers.get('Accept-Ranges')  ?? 'bytes',
    'Cache-Control':                'public, max-age=3600',
    'Access-Control-Allow-Origin':  '*',
    'Access-Control-Expose-Headers':'Content-Length, Content-Range, Accept-Ranges',
  }
  const cl = r.headers.get('Content-Length'); if (cl) out['Content-Length'] = cl
  const cr = r.headers.get('Content-Range');  if (cr) out['Content-Range']  = cr

  const dl = c.req.query('dl')
  if (dl) {
    const safe = dl.replace(/[\/\\:*?"<>|\x00-\x1f]+/g, '').slice(0, 96).trim() || 'track.opus'
    out['Content-Disposition'] = `attachment; filename="${safe.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(safe)}`
  }
  return new Response(r.body, { status: r.status, headers: out })
})
