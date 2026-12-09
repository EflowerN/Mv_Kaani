import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Play, Video, VideoOff } from 'lucide-react';
import type { LangMode } from '../types/api';
import { LIVE_STREAMS, type LiveStream } from '../data/streams';
import { t } from '../utils/i18n';

// Snapshots are ~100 KB each, so only refresh while the tile is on screen
const SNAPSHOT_REFRESH_MS = 10_000;

// kaani.io sends no CORS headers, so hls.js can't fetch its playlists; browsers with native
// HLS (Safari/iOS, Android, newer Chromium) play live video, the rest get refreshing photos
const NATIVE_HLS =
  typeof document !== 'undefined' &&
  document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';

function normalize(s: string | undefined): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ']/g, '')
    .toLowerCase()
    .trim();
}

// Maldivian convention: atoll code then island, e.g. "K. Hulhumalé" / "ކ. ހުޅުމާލެ"
function displayName(s: LiveStream, isDv: boolean): string {
  if (isDv && s.name_dv) return s.atoll_dv ? `${s.atoll_dv}. ${s.name_dv}` : s.name_dv;
  return s.atoll ? `${s.atoll}. ${s.name}` : s.name;
}

function useOnScreen<T extends Element>() {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      rootMargin: '200px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, visible] as const;
}

function SourceCredit({ source }: { source: LiveStream['source'] }) {
  if (!source.url) {
    return (
      <span dir="ltr" className="text-[11px] text-[#7d8590] shrink-0">
        {source.name}
      </span>
    );
  }
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      dir="ltr"
      className="inline-flex items-center gap-1 text-[11px] text-[#8b949e] hover:text-white transition shrink-0"
    >
      {source.name}
      <ExternalLink className="h-3 w-3" />
    </a>
  );
}

function PlayPill({ lang }: { lang: LangMode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3.5 py-2 text-xs font-semibold text-white transition group-hover:bg-black/90">
      <Play className="h-3.5 w-3.5 fill-current" />
      {t(lang, 'playLive')}
    </span>
  );
}

function YouTubeTile({ stream, lang }: { stream: LiveStream; lang: LangMode }) {
  const [playing, setPlaying] = useState(false);
  const id = stream.youtube_id!;

  if (playing) {
    return (
      <iframe
        className="absolute inset-0 h-full w-full"
        src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&playsinline=1&rel=0`}
        title={stream.name}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    );
  }

  // Facade: the YouTube player is ~1 MB of script, so it only loads on tap
  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      className="group absolute inset-0 cursor-pointer"
      aria-label={`${t(lang, 'playLive')}: ${stream.name}`}
    >
      <img
        src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover opacity-80 group-hover:opacity-100 transition"
      />
      <span className="absolute inset-0 flex items-center justify-center">
        <PlayPill lang={lang} />
      </span>
    </button>
  );
}

function HlsTile({ stream, lang }: { stream: LiveStream; lang: LangMode }) {
  const [ref, onScreen] = useOnScreen<HTMLDivElement>();
  const [live, setLive] = useState(false);
  const [tick, setTick] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);
  const canPlayInline = NATIVE_HLS && Boolean(stream.hls_url);

  useEffect(() => {
    if (!onScreen || live || !stream.snapshot_url) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') setTick(Date.now());
    };
    refresh();
    const timer = setInterval(refresh, SNAPSHOT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [onScreen, live, stream.snapshot_url]);

  return (
    <div ref={ref} className="absolute inset-0">
      {live && stream.hls_url ? (
        <video
          className="h-full w-full bg-black object-contain"
          src={stream.hls_url}
          autoPlay
          muted
          playsInline
          controls
          onError={() => setLive(false)}
        />
      ) : (
        <>
          {stream.snapshot_url && onScreen && (
            <img
              src={`${stream.snapshot_url}?t=${Math.floor(tick / 1000)}`}
              alt=""
              className={`h-full w-full object-cover ${failed ? 'hidden' : ''}`}
              onLoad={() => setFailed(false)}
              onError={() => setFailed(true)}
            />
          )}
          {failed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-xs text-[#7d8590]">
              <VideoOff className="h-5 w-5" />
              {t(lang, 'cameraOffline')}
            </div>
          )}
          {/* The whole photo is the play target, same as the YouTube facade */}
          {canPlayInline && !failed && (
            <button
              type="button"
              onClick={() => setLive(true)}
              className="group absolute inset-0 flex items-center justify-center cursor-pointer"
              aria-label={`${t(lang, 'playLive')}: ${stream.name}`}
            >
              <PlayPill lang={lang} />
            </button>
          )}
        </>
      )}
    </div>
  );
}

function LinkTile({ stream, lang }: { stream: LiveStream; lang: LangMode }) {
  return (
    <a
      href={stream.source.url!}
      target="_blank"
      rel="noopener noreferrer"
      className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-[#c9d1d9] hover:text-white"
    >
      <Video className="h-6 w-6" />
      <span className="inline-flex items-center gap-1">
        {t(lang, 'playLive')}
        <ExternalLink className="h-3 w-3" />
      </span>
    </a>
  );
}

interface LiveStreamsSectionProps {
  lang: LangMode;
  /** Streams for this island (then its atoll) are listed first */
  islandName?: string;
  atollCode?: string;
}

export function LiveStreamsSection({ lang, islandName, atollCode }: LiveStreamsSectionProps) {
  const isDv = lang === 'dv';

  const streams = useMemo(() => {
    // Weather tab labels carry the atoll prefix ("K. Malé")
    const island = normalize(islandName?.replace(/^[^.\s]+\.\s*/, ''));
    const atoll = normalize(atollCode);
    const score = (s: LiveStream) =>
      island && normalize(s.name) === island ? 2 : atoll && normalize(s.atoll) === atoll ? 1 : 0;
    return [...LIVE_STREAMS].sort((a, b) => score(b) - score(a));
  }, [islandName, atollCode]);

  const sources = useMemo(() => {
    const seen = new Map<string, LiveStream['source']>();
    for (const s of LIVE_STREAMS) if (!seen.has(s.source.name)) seen.set(s.source.name, s.source);
    return [...seen.values()];
  }, []);

  if (!streams.length) return null;

  return (
    <section className="surface rounded-lg p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-[#f1f3f5]">
          <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
          {t(lang, 'liveCameras')}
        </h3>
        <p className="text-[11px] text-[#7d8590]">
          {t(lang, 'liveCamerasCredit')}{' '}
          {sources.map((src, i) => (
            <span key={src.name}>
              {i > 0 && ', '}
              {src.url ? (
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="text-[#c9d1d9] underline decoration-[#3a4250] underline-offset-2 hover:text-white"
                >
                  {src.name}
                </a>
              ) : (
                <span dir="ltr" className="text-[#c9d1d9]">
                  {src.name}
                </span>
              )}
            </span>
          ))}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {streams.map((stream) => {
          const name = displayName(stream, isDv);
          return (
            <div
              key={stream.id}
              className="overflow-hidden rounded-md border border-[#242933] bg-[#0c1016]"
            >
              <div className="relative aspect-video bg-black">
                {stream.kind === 'youtube' ? (
                  <YouTubeTile stream={stream} lang={lang} />
                ) : stream.kind === 'hls' ? (
                  <HlsTile stream={stream} lang={lang} />
                ) : (
                  <LinkTile stream={stream} lang={lang} />
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <div
                    className={`truncate ${
                      isDv && stream.name_dv
                        ? 'font-dv text-sm text-[#f1f3f5]'
                        : 'text-xs font-semibold text-[#f1f3f5]'
                    }`}
                  >
                    {name}
                  </div>
                  {stream.label && (
                    <div className="truncate text-[11px] text-[#7d8590]" dir="ltr">
                      {stream.label}
                    </div>
                  )}
                </div>
                <SourceCredit source={stream.source} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
