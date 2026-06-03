import type { Config } from './types'

export const config: Config = {
  // Internal Navidrome address (e.g. the docker service name on a shared network).
  upstreamUrl: process.env.UPSTREAM_URL    ?? 'http://navidrome:4533',
  // Public origin this sidecar is served from (used to build same-origin asset URLs).
  publicHost:  process.env.PUBLIC_HOST     ?? 'http://localhost:3000',
  // Public Navidrome origin (used for og:image source + the landing link).
  musicHost:   process.env.MUSIC_HOST      ?? 'http://localhost:4533',
  // Branding shown in og:site_name / oEmbed provider.
  siteName:    process.env.SITE_NAME       ?? 'Navidrome Share',
  cacheTtlMs:  Number(process.env.CACHE_TTL_MS ?? 5 * 60 * 1000),
}
