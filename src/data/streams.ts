import raw from './streams.json';

// Edit streams.json to add or remove cameras; see "Live camera streams" in README.md
export type LiveStreamKind = 'youtube' | 'hls' | 'twitch' | 'embed' | 'link';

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
  /** kind=twitch: channel name from twitch.tv/<channel> */
  twitch_channel?: string;
  /** kind=embed: a player page that allows being framed (e.g. rtsp.me/embed/…) */
  embed_url?: string;
  /** The HLS host sends CORS headers, so the live video can also play via hls.js in Firefox and
   *  desktop Chrome, not only browsers with native HLS. Leave off for hosts that block CORS (kaani.io). */
  hls_cors?: boolean;
  snapshot_url?: string;
  /** Can show a still photo every few seconds instead of video */
  low_data?: boolean;
  /** Credit shown on the tile; the name is only linked when a url is given */
  source: { name: string; name_dv?: string; url?: string };
}

/** Still image of the stream: snapshot_url, or YouTube's / Twitch's live thumbnail */
export function snapshotUrl(s: LiveStream): string | undefined {
  if (s.snapshot_url) return s.snapshot_url;
  if (s.kind === 'youtube' && s.youtube_id) return `https://i.ytimg.com/vi/${s.youtube_id}/hqdefault_live.jpg`;
  if (s.kind === 'twitch' && s.twitch_channel) {
    return `https://static-cdn.jtvnw.net/previews-ttv/live_user_${s.twitch_channel.toLowerCase()}-640x360.jpg`;
  }
  return undefined;
}

/** Player page for twitch/embed streams. Twitch only plays when framed by the `parent` host */
export function embedPlayerUrl(s: LiveStream): string | undefined {
  if (s.kind === 'twitch' && s.twitch_channel) {
    const params = new URLSearchParams({
      channel: s.twitch_channel,
      parent: location.hostname,
      muted: 'true',
      autoplay: 'true',
    });
    return `https://player.twitch.tv/?${params}`;
  }
  if (s.kind === 'embed') return s.embed_url;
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
  if (s.kind === 'twitch') return Boolean(s.twitch_channel);
  if (s.kind === 'embed') return Boolean(s.embed_url);
  return s.kind === 'link' && Boolean(s.source.url);
}

// A malformed entry is skipped rather than breaking the whole Weather tab
export const LIVE_STREAMS: LiveStream[] = (raw.streams as LiveStream[]).filter((s) => {
  const ok = isValid(s);
  if (!ok && import.meta.env.DEV) console.warn('streams.json: skipping invalid entry', s);
  return ok;
});
