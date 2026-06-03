// oEmbed endpoint — Slack, Discord, Reddit, WordPress and many other unfurl
// tools probe for <link rel="alternate" type="application/json+oembed"> in
// HTML they fetch. When present, they call this URL instead of (or in addition
// to) OG-tag scraping, and get richer card data: thumbnail, author, title,
// embeddable HTML.
//
// Spec: https://oembed.com/

import { Hono } from 'hono'
import { fetchShare } from '../lib/upstream'
import { config } from '../lib/config'

export const oembed = new Hono()

oembed.get('/oembed.json', async (c) => {
  const url = c.req.query('url')
  if (!url) return c.text('?url= required', 400)

  // Pull share id out of the requested URL — supports both bare and ?f=1 form.
  const m = url.match(/\/([A-Za-z0-9_-]{4,32})(?:[/?#]|$)/)
  if (!m) return c.notFound()
  const id = m[1]

  const info = await fetchShare(id)
  if (!info) return c.notFound()

  const t0 = info.tracks[0]
  const multi = info.tracks.length > 1

  return c.json({
    version: '1.0',
    type: 'rich',
    provider_name: config.siteName,
    provider_url:  config.publicHost,
    title:         multi ? t0.album : t0.title,
    author_name:   t0.artist,
    author_url:    `${config.musicHost}`,
    thumbnail_url:    `${config.musicHost}/share/img/${t0.id}?size=600&square=true`,
    thumbnail_width:  600,
    thumbnail_height: 600,
    html: `<iframe src="${config.publicHost}/${id}" width="540" height="640" frameborder="0" allow="autoplay; encrypted-media" allowfullscreen></iframe>`,
    width:  540,
    height: 640,
  }, 200, {
    'Cache-Control': 'public, max-age=600',
    'Access-Control-Allow-Origin': '*',
  })
})
