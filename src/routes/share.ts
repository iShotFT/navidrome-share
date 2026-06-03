import { Hono } from 'hono'
import { fetchShare } from '../lib/upstream'
import { renderTemplate } from '../view/template'
import { config } from '../lib/config'

export const share = new Hono()

// landing
share.get('/', c =>
  c.html(`<!doctype html><html><head><title>${config.siteName}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui;background:#0a0a0f;color:#aaa;display:grid;place-items:center;height:100vh;margin:0}a{color:#fff}</style>
</head><body><p>Navidrome share viewer · <a href="${config.musicHost}">${config.siteName}</a></p></body></html>`))

// Navidrome constructs share URLs as `${ND_SHAREURL}/share/${id}` — it always
// appends /share/ regardless of what ND_SHAREURL is set to. Rather than fight
// that, we accept BOTH /:id and /share/:id (same handler).
share.get('/share/:id', async (c) => renderShare(c))

// /:id — the share page (direct form, for old links + our own URLs)
share.get('/:id', async (c) => renderShare(c))

async function renderShare(c: any) {
  const id = c.req.param('id')
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(id)) return c.notFound()

  const info = await fetchShare(id)
  if (!info) return c.notFound()

  // ?f=1 — bonkers mode (physics, RGB split, screen shake)
  const fun = c.req.query('f') === '1'

  return c.html(renderTemplate({
    id, info, fun,
    publicHost: config.publicHost,
    musicHost:  config.musicHost,
    siteName:   config.siteName,
  }))
}
