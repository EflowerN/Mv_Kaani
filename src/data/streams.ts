import raw from './streams.json';

// Edit streams.json to add or remove cameras; see "Live camera streams" in README.md
export type LiveStreamKind = 'youtube' | 'hls' | 'link';

export interface LiveStream {
  id: string;
  name: string;
  name_dv?: string;
  /** Optional sub-label, e.g. the road or harbour the camera faces */
  label?: string;
  label_dv?: string;
  /** Atoll code shown before the name ("K" → "K. Hulhumalé"); also used to sort */
  atoll?: string;
  atoll_dv?: string;
  kind: LiveStreamKind;
  youtube_id?: string;
  hls_url?: string;
  snapshot_url?: string;
  /** Can show a still photo every few seconds instead of video */
  low_data?: boolean;
  /** Credit shown on the tile; the name is only linked when a url is given */
  source: { name: string; name_dv?: string; url?: string };
}

/** Still image of the stream: snapshot_url, or YouTube's live thumbnail (~12 KB) */
export function snapshotUrl(s: LiveStream): string | undefined {
  if (s.snapshot_url) return s.snapshot_url;
  if (s.kind === 'youtube' && s.youtube_id) return `https://i.ytimg.com/vi/${s.youtube_id}/hqdefault_live.jpg`;
  return undefined;
}

/** Link tiles load nothing, so they're always fine in low data mode */
export function supportsLowData(s: LiveStream): boolean {
  return s.kind === 'link' || (Boolean(s.low_data) && Boolean(snapshotUrl(s)));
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
