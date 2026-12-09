import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, ImageOff, Play, Video, VideoOff } from 'lucide-react';
import type { LangMode } from '../types/api';
import { LIVE_STREAMS, snapshotUrl, supportsLowData, type LiveStream } from '../data/streams';
import { t } from '../utils/i18n';

// Snapshots are ~100 KB each, so only refresh while the tile is on screen and not playing live
const SNAPSHOT_REFRESH_MS = 10_000;
// Low data mode shows photos instead of video, refreshed a little faster
const LOW_DATA_REFRESH_MS = 5_000;
const LOW_DATA_KEY = 'mv-kaani-low-data';

function readLowData(): boolean {
  try {
    const saved = localStorage.getItem(LOW_DATA_KEY);
    if (saved !== null) return saved === '1';
  } catch {
    // storage blocked: fall through to the browser's data saver hint
  }
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return Boolean(conn?.saveData);
}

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

// True while the tab is visible and the window has focus. Focus moving into one of our own iframes
// (the YouTube player) still counts as focused.
function usePageActive() {
  const read = () =>
    document.visibilityState === 'visible' &&
    (document.hasFocus() || document.activeElement?.tagName === 'IFRAME');
  const [active, setActive] = useState(read);
  useEffect(() => {
    // On blur, activeElement only points at the iframe after the event, so check on the next tick
    const update = () => setTimeout(() => setActive(read()), 0);
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return active;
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

// Dhivehi text when we're in Dhivehi mode and have it, English otherwise; `dv` drives font and direction
function pick(en: string, dv: string | undefined, isDv: boolean) {
  return isDv && dv ? { text: dv, dv: true } : { text: en, dv: false };
}

function SourceCredit({ source, isDv }: { source: LiveStream['source']; isDv: boolean }) {
  const name = pick(source.name, source.name_dv, isDv);
  const textClass = name.dv ? 'font-dv text-xs' : 'text-[11px]';
  if (!source.url) {
    return (
      <span dir={name.dv ? 'rtl' : 'ltr'} className={`${textClass} text-[#7d8590] shrink-0`}>
        {name.text}
      </span>
    );
  }
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      dir={name.dv ? 'rtl' : 'ltr'}
      className={`inline-flex items-center gap-1 ${textClass} text-[#8b949e] hover:text-white transition shrink-0`}
    >
      {name.text}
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

const YOUTUBE_ORIGIN = 'https://www.youtube-nocookie.com';

function YouTubeTile({ stream, active }: { stream: LiveStream; active: boolean }) {
  const [ref, onScreen] = useOnScreen<HTMLDivElement>();
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // The player is ~1 MB of script, so it isn't loaded until the tile first scrolls into view
  const [mounted, setMounted] = useState(false);
  const playing = active && onScreen;
  const id = stream.youtube_id!;

  useEffect(() => {
    if (playing) setMounted(true);
  }, [playing]);

  // enablejsapi=1 lets us pause/resume the embed with postMessage commands
  const sendState = () => {
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func: playing ? 'playVideo' : 'pauseVideo', args: [] }),
      YOUTUBE_ORIGIN,
    );
  };
  useEffect(sendState, [playing]);

  return (
    <div ref={ref} className="absolute inset-0">
      {mounted ? (
        <iframe
          ref={frameRef}
          className="absolute inset-0 h-full w-full"
          src={`${YOUTUBE_ORIGIN}/embed/${id}?autoplay=1&mute=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`}
          title={stream.name}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={sendState}
        />
      ) : (
        <img
          src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}

// After a stream error, try the live video again after this long (snapshots show meanwhile)
const LIVE_RETRY_MS = 30_000;

// Live HLS video over a refreshing photo; in low data mode (or with no HLS) it's just the photo,
// which is also how YouTube streams render in low data mode
function HlsTile({
  stream,
  lang,
  active,
  lowData,
}: {
  stream: LiveStream;
  lang: LangMode;
  active: boolean;
  lowData: boolean;
}) {
  const [ref, onScreen] = useOnScreen<HTMLDivElement>();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  const [snapFailed, setSnapFailed] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  // Autoplay can still be refused (e.g. iOS Low Power Mode); then a tap starts it
  const [needsTap, setNeedsTap] = useState(false);
  const photoUrl = snapshotUrl(stream);

  // The video is unmounted while paused, which stops the download and rejoins the live edge on resume
  const live =
    !lowData &&
    NATIVE_HLS &&
    Boolean(stream.hls_url) &&
    onScreen &&
    active &&
    !videoFailed &&
    !snapFailed;

  useEffect(() => {
    if (!live) {
      setPlaying(false);
      setNeedsTap(false);
      return;
    }
    videoRef.current?.play().catch((err: unknown) => {
      if (err instanceof DOMException && err.name === 'NotAllowedError') setNeedsTap(true);
    });
  }, [live]);

  useEffect(() => {
    if (!videoFailed) return;
    const id = setTimeout(() => setVideoFailed(false), LIVE_RETRY_MS);
    return () => clearTimeout(id);
  }, [videoFailed]);

  // Refreshing photo whenever live video isn't on screen (loading, unsupported, or failed)
  useEffect(() => {
    if (!onScreen || !active || playing || !photoUrl) return;
    setTick(Date.now());
    const timer = setInterval(
      () => setTick(Date.now()),
      lowData ? LOW_DATA_REFRESH_MS : SNAPSHOT_REFRESH_MS,
    );
    return () => clearInterval(timer);
  }, [onScreen, active, playing, lowData, photoUrl]);

  return (
    <div ref={ref} className="absolute inset-0">
      {photoUrl && onScreen && (
        <img
          src={`${photoUrl}?t=${Math.floor(tick / 1000)}`}
          alt=""
          className={`h-full w-full object-cover ${snapFailed ? 'hidden' : ''}`}
          onLoad={() => setSnapFailed(false)}
          onError={() => setSnapFailed(true)}
        />
      )}
      {snapFailed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-xs text-[#7d8590]">
          <VideoOff className="h-5 w-5" />
          {t(lang, 'cameraOffline')}
        </div>
      )}
      {live && (
        <video
          ref={videoRef}
          className={`absolute inset-0 h-full w-full bg-black object-contain ${
            playing ? '' : 'opacity-0'
          }`}
          src={stream.hls_url}
          autoPlay
          muted
          playsInline
          controls
          onPlaying={() => setPlaying(true)}
          onError={() => setVideoFailed(true)}
        />
      )}
      {live && needsTap && (
        <button
          type="button"
          onClick={() =>
            videoRef.current
              ?.play()
              .then(() => setNeedsTap(false))
              .catch(() => {})
          }
          className="group absolute inset-0 flex items-center justify-center cursor-pointer"
          aria-label={`${t(lang, 'playLive')}: ${stream.name}`}
        >
          <PlayPill lang={lang} />
        </button>
      )}
    </div>
  );
}

function LowDataUnsupported({ lang }: { lang: LangMode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center text-xs text-[#7d8590]">
      <ImageOff className="h-5 w-5" />
      {t(lang, 'lowDataUnsupported')}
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
  // Streams autoplay muted and pause whenever the page is hidden or loses focus
  const active = usePageActive();
  const [lowData, setLowData] = useState(readLowData);

  const toggleLowData = () => {
    setLowData((prev) => {
      try {
        localStorage.setItem(LOW_DATA_KEY, prev ? '0' : '1');
      } catch {
        // not persisted; still applies for this visit
      }
      return !prev;
    });
  };

  const streams = useMemo(() => {
    // Weather tab labels carry the atoll prefix ("K. Malé")
    const island = normalize(islandName?.replace(/^[^.\s]+\.\s*/, ''));
    const atoll = normalize(atollCode);
    const score = (s: LiveStream) =>
      island && normalize(s.name) === island ? 2 : atoll && normalize(s.atoll) === atoll ? 1 : 0;
    return [...LIVE_STREAMS].sort((a, b) => score(b) - score(a));
  }, [islandName, atollCode]);

  if (!streams.length) return null;

  return (
    <section className="surface rounded-lg p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-[#f1f3f5]">
          <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
          {t(lang, 'liveCameras')}
        </h3>
        <button
          type="button"
          role="switch"
          aria-checked={lowData}
          onClick={toggleLowData}
          title={t(lang, 'lowDataHint')}
          className="group inline-flex items-center gap-2 cursor-pointer"
        >
          <span
            className={`text-[#c9d1d9] group-hover:text-white transition ${
              isDv ? 'font-dv text-xs' : 'text-[11px]'
            }`}
          >
            {t(lang, 'lowData')}
          </span>
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
              lowData ? 'border-emerald-500 bg-emerald-500' : 'border-[#343c4a] bg-[#222834]'
            }`}
            aria-hidden="true"
          >
            {/* Knob position is physical (left/right), so it reads the same in Dhivehi's RTL layout */}
            <span
              className={`absolute left-0.5 h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                lowData ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {streams.map((stream) => {
          const name = displayName(stream, isDv);
          const label = stream.label ? pick(stream.label, stream.label_dv, isDv) : null;
          return (
            <div
              key={stream.id}
              className="overflow-hidden rounded-md border border-[#242933] bg-[#0c1016]"
            >
              <div className="relative aspect-video bg-black">
                {lowData && !supportsLowData(stream) ? (
                  <LowDataUnsupported lang={lang} />
                ) : lowData && stream.kind === 'youtube' ? (
                  <HlsTile stream={stream} lang={lang} active={active} lowData />
                ) : stream.kind === 'youtube' ? (
                  <YouTubeTile stream={stream} active={active} />
                ) : stream.kind === 'hls' ? (
                  <HlsTile stream={stream} lang={lang} active={active} lowData={lowData} />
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
                  {label && (
                    <div
                      className={`truncate text-[#7d8590] ${label.dv ? 'font-dv text-xs' : 'text-[11px]'}`}
                      dir={label.dv ? 'rtl' : 'ltr'}
                    >
                      {label.text}
                    </div>
                  )}
                </div>
                <SourceCredit source={stream.source} isDv={isDv} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
