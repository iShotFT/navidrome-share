// Talks to Navidrome. Parses the embedded __SHARE_INFO__ JSON from the share
// page HTML. Caches parsed objects in-memory with a TTL.
//
// Why HTML scrape vs proper API? Navidrome exposes share metadata only via
// this page; there's no dedicated `/share/<id>.json` endpoint as of 0.61.2.
// The embed format is stable enough to parse safely (verified on 0.60.x and
// 0.61.x); if it ever changes we surface that as a 404 and log a clear error.

import type { ShareInfo } from './types'
import { config } from './config'

interface CacheEntry { data: ShareInfo; exp: number }
const cache = new Map<string, CacheEntry>()

// v0.61.x emits:  window.__SHARE_INFO__ = "<escaped JSON string>"
// (no trailing semicolon — verified by curl 2026-06-02).
const SHARE_INFO_RE = /window\.__SHARE_INFO__\s*=\s*"((?:\\.|[^"\\])*)"/

export async function fetchShare(id: string): Promise<ShareInfo | null> {
  const hit = cache.get(id)
  if (hit && hit.exp > Date.now()) return hit.data

  const r = await fetch(`${config.upstreamUrl}/share/${id}`, {
    headers: { 'User-Agent': 'navidrome-share-sidecar' },
  })
  if (!r.ok) return null

  const html = await r.text()
  const m = html.match(SHARE_INFO_RE)
  if (!m) return null

  let info: ShareInfo
  try {
    // Two-stage decode: outer (JS string un-escape) → inner (the actual JSON).
    const inner = JSON.parse('"' + m[1] + '"') as string
    info = JSON.parse(inner) as ShareInfo
  } catch {
    return null
  }
  if (!info?.tracks?.length) return null

  cache.set(id, { data: info, exp: Date.now() + config.cacheTtlMs })
  return info
}
