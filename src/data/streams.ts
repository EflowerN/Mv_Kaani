import raw from './streams.json';

// Edit streams.json to add or remove cameras; see "Live camera streams" in README.md
export type LiveStreamKind = 'youtube' | 'hls' | 'link';

export interface LiveStream {
  id: string;
  name: string;
  name_dv?: string;
  /** Optional sub-label, e.g. the road or harbour the camera faces */
  label?: string;
  /** Atoll code shown before the name ("K" → "K. Hulhumalé"); also used to sort */
  atoll?: string;
  atoll_dv?: string;
  kind: LiveStreamKind;
  youtube_id?: string;
  hls_url?: string;
  snapshot_url?: string;
  /** Credit shown on the tile; the name is only linked when a url is given */
  source: { name: string; url?: string };
}

function isValid(s: LiveStream): boolean {
  if (!s.id || !s.name || !s.source?.name) return false;
  if (s.kind === 'youtube') return Boolean(s.youtube_id);
  if (s.kind === 'hls') return Boolean(s.hls_url || s.snapshot_url);
  return s.kind === 'link' && Boolean(s.source.url);
}

// A malformed entry is skipped rather than breaking the whole Weather tab
export const LIVE_STREAMS: LiveStream[] = (raw.streams as LiveStream[]).filter((s) => {
  const ok = isValid(s);
  if (!ok && import.meta.env.DEV) console.warn('streams.json: skipping invalid entry', s);
  return ok;
});
