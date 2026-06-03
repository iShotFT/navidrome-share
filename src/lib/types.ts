// Shared types for share data.
// (Schema confirmed empirically against Navidrome 0.61.2; see ../routes/share.ts
// for parser. If Navidrome ever adds fields we re-derive them here.)

export interface ShareTrack {
  id: string             // JWT used in /share/s/<jwt> and /share/img/<jwt>
  title: string
  artist: string
  album: string          // may equal "[Unknown Album]"
  duration: number       // seconds (float)
  updatedAt: string      // RFC 3339
}

export interface ShareInfo {
  id: string
  description: string
  downloadable: boolean
  tracks: ShareTrack[]
}

export interface Config {
  upstreamUrl: string
  publicHost: string
  musicHost: string
  siteName: string
  cacheTtlMs: number
}
