import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  ImageOff,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import type HlsPlayer from 'hls.js';
import type { LangMode } from '../types/api';
import {
  LIVE_STREAMS,
  embedPlayerUrl,
  snapshotUrl,
  supportsLowData,
  type LiveStream,
} from '../data/streams';
import { atollAt } from '../utils/atollMap';
import { t } from '../utils/i18n';
import { useUserLocation } from '../utils/location';

// Snapshots are ~100 KB each, so only refresh while the tile is on screen and not playing live
const SNAPSHOT_REFRESH_MS = 10_000;
// Low data mode shows photos instead of video, refreshed a little faster
const LOW_DATA_REFRESH_MS = 5_000;
const LOW_DATA_KEY = 'mv-kaani-low-data';
// A tile has to stay off screen this long before its stream is paused/unloaded, so scrolling
// past (or a quick flick back) doesn't tear down and restart the video
const OFFSCREEN_GRACE_MS = 10_000;
// If YouTube never reports playing (e.g. autoplay blocked), stop covering its player after this
const YOUTUBE_THUMB_MAX_MS = 8_000;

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

// On screen as soon as the tile scrolls into view; off screen only after OFFSCREEN_GRACE_MS away
function useOnScreen<T extends Element>() {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(hideTimer);
        if (entry.isIntersecting) setVisible(true);
        else hideTimer = setTimeout(() => setVisible(false), OFFSCREEN_GRACE_MS);
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => {
      clearTimeout(hideTimer);
      io.disconnect();
    };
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
  // Player has shown video; until then its black loading screen stays hidden under the thumbnail
  const [ready, setReady] = useState(false);
  const playing = active && onScreen;
  const id = stream.youtube_id!;

  useEffect(() => {
    if (playing) setMounted(true);
  }, [playing]);

  // The embed reports state changes over postMessage once we've said we're listening
  useEffect(() => {
    if (!mounted || ready) return;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow || typeof e.data !== 'string') return;
      try {
        const msg = JSON.parse(e.data);
        const state = msg.event === 'onStateChange' ? msg.info : msg.info?.playerState;
        if (state === 1) setReady(true); // 1 = playing
      } catch {
        // not a player message
      }
    };
    window.addEventListener('message', onMessage);
    const fallback = setTimeout(() => setReady(true), YOUTUBE_THUMB_MAX_MS);
    return () => {
      window.removeEventListener('message', onMessage);
      clearTimeout(fallback);
    };
  }, [mounted, ready]);

  // enablejsapi=1 lets us pause/resume the embed with postMessage commands
  const sendState = () => {
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func: playing ? 'playVideo' : 'pauseVideo', args: [] }),
      YOUTUBE_ORIGIN,
    );
  };
  useEffect(sendState, [playing]);

  const onFrameLoad = () => {
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'listening', id: stream.id, channel: 'widget' }),
      YOUTUBE_ORIGIN,
    );
    sendState();
  };

  return (
    <div ref={ref} className="absolute inset-0">
      {mounted && (
        <iframe
          ref={frameRef}
          className="absolute inset-0 h-full w-full"
          src={`${YOUTUBE_ORIGIN}/embed/${id}?autoplay=1&mute=1&playsinline=1&rel=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`}
          title={stream.name}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={onFrameLoad}
        />
      )}
      <img
        src={`https://i.ytimg.com/vi/${id}/hqdefault.jpg`}
        alt=""
        loading="lazy"
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
          ready ? 'opacity-0' : ''
        }`}
      />
    </div>
  );
}

// Twitch and other framed players. They can't be paused from outside, so the frame is only
// mounted while the tile is on screen and the page is active; the thumbnail covers it until it loads
function EmbedTile({ stream, active }: { stream: LiveStream; active: boolean }) {
  const [ref, onScreen] = useOnScreen<HTMLDivElement>();
  const [loaded, setLoaded] = useState(false);
  const mounted = active && onScreen;
  const thumb = snapshotUrl(stream);

  useEffect(() => {
    if (!mounted) setLoaded(false);
  }, [mounted]);

  return (
    <div ref={ref} className="absolute inset-0">
      {mounted && (
        <iframe
          className="absolute inset-0 h-full w-full"
          src={embedPlayerUrl(stream)}
          title={stream.name}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          onLoad={() => setLoaded(true)}
        />
      )}
      {thumb && (
        <img
          src={thumb}
          alt=""
          loading="lazy"
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            loaded ? 'opacity-0' : ''
          }`}
        />
      )}
      {mounted && !loaded && !thumb && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[#7d8590]">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      )}
    </div>
  );
}

// After a stream error, try the live video again after this long (snapshots show meanwhile)
const LIVE_RETRY_MS = 30_000;

// Live HLS video over a refreshing photo; in low data mode (or with no HLS) it's just the photo,
// which is also how YouTube and Twitch streams render in low data mode
function HlsTile({
  stream,
  lang,
  active,
  lowData,
  controls = true,
}: {
  stream: LiveStream;
  lang: LangMode;
  active: boolean;
  lowData: boolean;
  controls?: boolean;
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
  // Safari/iOS play .m3u8 natively; other browsers need hls.js, which only works where the host
  // allows CORS (kaani.io doesn't, so those tiles fall back to refreshing snapshots)
  const canPlayLive = NATIVE_HLS || Boolean(stream.hls_cors);
  const live =
    !lowData &&
    canPlayLive &&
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
    const video = videoRef.current;
    if (!video) return;
    let cancelled = false;
    let hls: HlsPlayer | undefined;
    const reveal = () => {
      if (!cancelled) setPlaying(true);
    };
    let frameHandle: number | undefined;
    const onTime = () => {
      if (video.currentTime > 0) reveal();
    };
    // 'playing' can fire before the first frame is on screen (iOS shows black for a few
    // seconds), so keep the photo up until a frame has been presented / time has moved
    const watchFrame = () => {
      // Older Safari/Firefox lack requestVideoFrameCallback
      if (typeof video.requestVideoFrameCallback === 'function') {
        frameHandle = video.requestVideoFrameCallback(reveal);
      } else {
        video.addEventListener('timeupdate', onTime);
      }
    };
    const start = () => {
      video.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'NotAllowedError') setNeedsTap(true);
      });
    };
    if (NATIVE_HLS) {
      start();
      watchFrame();
    } else {
      // hls.js is ~150 KB, so it's only pulled in on the browsers that actually need it
      import('hls.js')
        .then(({ default: Hls }) => {
          if (cancelled) return;
          if (!Hls.isSupported()) {
            setVideoFailed(true);
            return;
          }
          hls = new Hls({ enableWorker: true, lowLatencyMode: true });
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (!cancelled) start();
          });
          hls.on(Hls.Events.ERROR, (_e, data) => {
            if (data.fatal && !cancelled) setVideoFailed(true);
          });
          hls.loadSource(stream.hls_url!);
          hls.attachMedia(video);
          watchFrame();
        })
        .catch(() => {
          if (!cancelled) setVideoFailed(true);
        });
    }
    return () => {
      cancelled = true;
      if (frameHandle !== undefined) video.cancelVideoFrameCallback(frameHandle);
      video.removeEventListener('timeupdate', onTime);
      hls?.destroy();
    };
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
          src={`${photoUrl}${photoUrl.includes('?') ? '&' : '?'}t=${Math.floor(tick / 1000)}`}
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
          src={NATIVE_HLS ? stream.hls_url : undefined}
          autoPlay
          muted
          playsInline
          controls={controls}
          onError={() => setVideoFailed(true)}
        />
      )}
      {/* No photo to cover the wait (e.g. SAR Link's camera): show that it's loading */}
      {live && !playing && !photoUrl && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[#7d8590]">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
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

function LowDataSwitch({
  lang,
  on,
  onToggle,
}: {
  lang: LangMode;
  on: boolean;
  onToggle: () => void;
}) {
  const isDv = lang === 'dv';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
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
          on ? 'border-emerald-500 bg-emerald-500' : 'border-[#343c4a] bg-[#222834]'
        }`}
        aria-hidden="true"
      >
        {/* Knob position is physical (left/right), so it reads the same in Dhivehi's RTL layout */}
        <span
          className={`absolute left-0.5 h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
            on ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
}

// The full-screen wall has its own page (live/index.html). BASE_URL is relative in builds, so
// this works under the GitHub Pages project subpath too
export const LIVE_PAGE_URL = `${import.meta.env.BASE_URL}live/`;

// Height of the wall's top bar, taken out of the grid's share of the screen
const WALL_BAR_PX = 44;
// Space between wall tiles and around the edge of the wall
const WALL_GAP_PX = 4;

// Full-screen wall layout: every tile stays 16:9, and we pick the column count that makes the
// tiles as large as possible in the available area
function wallLayout(count: number, width: number, height: number) {
  let best = { cols: 1, tileW: 0, tileH: 0 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const maxW = (width - WALL_GAP_PX * (cols - 1)) / cols;
    const maxH = (height - WALL_GAP_PX * (rows - 1)) / rows;
    // Whole pixels, so the row never wraps one tile early
    const tileW = Math.floor(Math.min(maxW, (maxH * 16) / 9));
    if (tileW > best.tileW) best = { cols, tileW, tileH: Math.floor((tileW * 9) / 16) };
  }
  return best;
}

function StreamCard({
  stream,
  lang,
  active,
  lowData,
  wallSize,
}: {
  stream: LiveStream;
  lang: LangMode;
  active: boolean;
  lowData: boolean;
  /** Set on the wall: a fixed-size tile with the caption over the picture */
  wallSize?: { w: number; h: number };
}) {
  const isDv = lang === 'dv';
  const wall = Boolean(wallSize);
  const name = displayName(stream, isDv);
  const label = stream.label ? pick(stream.label, stream.label_dv, isDv) : null;
  return (
    <div
      className={
        wall
          ? 'relative shrink-0 overflow-hidden bg-black'
          : 'overflow-hidden rounded-md border border-[#242933] bg-[#0c1016]'
      }
      style={wallSize ? { width: wallSize.w, height: wallSize.h } : undefined}
    >
      <div className={wall ? 'absolute inset-0 bg-black' : 'relative aspect-video bg-black'}>
        {lowData && !supportsLowData(stream) ? (
          <LowDataUnsupported lang={lang} />
        ) : lowData && stream.kind !== 'hls' && stream.kind !== 'link' ? (
          <HlsTile stream={stream} lang={lang} active={active} lowData />
        ) : stream.kind === 'youtube' ? (
          <YouTubeTile stream={stream} active={active} />
        ) : stream.kind === 'twitch' || stream.kind === 'embed' ? (
          <EmbedTile stream={stream} active={active} />
        ) : stream.kind === 'hls' ? (
          <HlsTile
            stream={stream}
            lang={lang}
            active={active}
            lowData={lowData}
            controls={!wall}
          />
        ) : (
          <LinkTile stream={stream} lang={lang} />
        )}
      </div>
      {/* On the wall the caption sits along the bottom: CCTV feeds burn their own date,
          time and location into the top of the picture */}
      <div
        className={
          wall
            ? 'pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-black/70 to-transparent px-2.5 pt-4 pb-1.5'
            : 'flex items-center justify-between gap-2 px-3 py-2'
        }
      >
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
          {/* Wall cells can be small, so the caption there is just the name */}
          {label && !wall && (
            <div
              className={`truncate text-[#7d8590] ${label.dv ? 'font-dv text-xs' : 'text-[11px]'}`}
              dir={label.dv ? 'rtl' : 'ltr'}
            >
              {label.text}
            </div>
          )}
        </div>
        <span className="pointer-events-auto">
          <SourceCredit source={stream.source} isDv={isDv} />
        </span>
      </div>
    </div>
  );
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
        <div className="flex items-center gap-4">
          <a
            href={LIVE_PAGE_URL}
            title={t(lang, 'fullscreen')}
            aria-label={t(lang, 'fullscreen')}
            className="inline-flex items-center gap-1.5 text-[#c9d1d9] hover:text-white transition"
          >
            <Maximize2 className="h-4 w-4" />
            <span className={`hidden sm:inline ${isDv ? 'font-dv text-xs' : 'text-[11px]'}`}>
              {t(lang, 'fullscreen')}
            </span>
          </a>
          <LowDataSwitch lang={lang} on={lowData} onToggle={toggleLowData} />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {streams.map((stream) => (
          <StreamCard
            key={stream.id}
            stream={stream}
            lang={lang}
            active={active}
            lowData={lowData}
          />
        ))}
      </div>
    </section>
  );
}

// Back to the cameras on the main page. When we came from there, going back in history keeps
// its scroll position instead of reloading it
function exitWall(appUrl: string) {
  const app = new URL(appUrl, location.href);
  let cameFromApp = false;
  try {
    const from = new URL(document.referrer);
    cameFromApp = from.origin === app.origin && from.pathname === app.pathname;
  } catch {
    // no referrer (opened directly or from a bookmark)
  }
  if (cameFromApp && history.length > 1) history.back();
  else location.href = appUrl;
}

/** Full-screen "multiplexer" wall: every camera at once, always live, never paused for focus */
export function LiveCameraWall({ lang, appUrl }: { lang: LangMode; appUrl: string }) {
  const [viewport, setViewport] = useState(() => ({
    w: window.innerWidth,
    h: window.innerHeight,
  }));
  // iPhone Safari has no element fullscreen; the page alone already covers the screen there
  const canFullscreen = typeof document.documentElement.requestFullscreen === 'function';
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  // The wall never asks, but a reader who already shared their location gets their atoll's
  // cameras first
  const { location } = useUserLocation();
  const streams = useMemo(() => {
    const atoll = location ? normalize(atollAt(location)?.code) : '';
    if (!atoll) return LIVE_STREAMS;
    return [...LIVE_STREAMS].sort(
      (a, b) => Number(normalize(b.atoll) === atoll) - Number(normalize(a.atoll) === atoll),
    );
  }, [location]);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    const onFullscreenChange = () => setFullscreen(Boolean(document.fullscreenElement));
    // Esc in browser fullscreen only leaves fullscreen and never reaches the page
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitWall(appUrl);
    };
    window.addEventListener('resize', onResize);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKey);
    };
  }, [appUrl]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen().catch(() => {});
  };

  const layout = wallLayout(
    streams.length,
    viewport.w - WALL_GAP_PX * 2,
    viewport.h - WALL_BAR_PX - WALL_GAP_PX,
  );

  return (
    <div className="fixed inset-0 flex flex-col bg-black">
      <div
        className="flex shrink-0 items-center justify-between gap-3 px-3"
        style={{ height: WALL_BAR_PX }}
      >
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#f1f3f5]">
          <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
          {t(lang, 'liveCameras')}
        </span>
        <div className="flex items-center gap-1">
          {canFullscreen && (
            <button
              type="button"
              onClick={toggleFullscreen}
              title={t(lang, fullscreen ? 'exitFullscreen' : 'fullscreen')}
              aria-label={t(lang, fullscreen ? 'exitFullscreen' : 'fullscreen')}
              className="rounded p-1 text-[#c9d1d9] hover:bg-white/10 hover:text-white transition cursor-pointer"
            >
              {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}
          <a
            href={appUrl}
            onClick={(e) => {
              e.preventDefault();
              exitWall(appUrl);
            }}
            title={t(lang, 'close')}
            aria-label={t(lang, 'close')}
            className="rounded p-1 text-[#c9d1d9] hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </a>
        </div>
      </div>
      {/* Fixed-size 16:9 tiles wrapped and centred, so a short last row sits in the middle */}
      <div
        className="flex min-h-0 flex-1 flex-wrap content-center justify-center"
        style={{
          gap: WALL_GAP_PX,
          paddingBottom: WALL_GAP_PX,
          // Exactly `cols` tiles wide, so a wide screen can't squeeze extra tiles into a row
          width: layout.cols * layout.tileW + (layout.cols - 1) * WALL_GAP_PX,
          alignSelf: 'center',
        }}
      >
        {streams.map((stream) => (
          <StreamCard
            key={stream.id}
            stream={stream}
            lang={lang}
            active
            lowData={false}
            wallSize={{ w: layout.tileW, h: layout.tileH }}
          />
        ))}
      </div>
    </div>
  );
}
