import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  CloudSun,
  Compass,
  Newspaper,
  PhoneCall,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import { api } from './api/client';
import { AlertsBanner } from './components/AlertsBanner';
import { fetchSituationRooms, mergeTrackers } from './data/situationrooms';
import { CycloneTrackMap } from './components/CycloneTrackMap';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HotlinesModal } from './components/HotlinesModal';
import { NewswireView, TweetCard } from './components/NewswireView';
import { PwaUpdater } from './components/PwaUpdater';
import { ResourcesStatusView } from './components/ResourcesStatusView';
import { SeverityTimeline } from './components/SeverityTimeline';
import { VolunteerBanner } from './components/VolunteerBanner';
import { WeatherView } from './components/WeatherView';
import type {
  HealthResponse,
  Hotline,
  KaaniResponse,
  LangMode,
  MetResponse,
  Sim,
  SourceStatus,
  SpeedUnit,
  TweetItem,
  VolunteerItem,
} from './types/api';
import { formatMvtTime, formatRelativeTime } from './utils/format';
import { defaultStormDay, mvtDayProgress, trackFixTimeMs } from './utils/stormClock';
import { t } from './utils/i18n';
import { useUserLocation } from './utils/location';

// Every section is on one scrolling page, in this order; the bottom nav jumps between them
type SectionId = 'overview' | 'weather' | 'services' | 'news';
const SECTIONS: SectionId[] = ['overview', 'weather', 'services', 'news'];

// Hashes from when each section was its own page still land on the matching section
const HASH_ALIASES: Record<string, SectionId> = {
  islands: 'weather',
  newswire: 'news',
  resources: 'services',
  hotlines: 'services',
};

// Element id the URL hash points at (a section, or anything inside one like #volunteers-section)
function hashTarget(): string | null {
  let raw = window.location.hash.slice(1);
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // malformed escape; use it as-is
  }
  if (!raw) return null;
  return HASH_ALIASES[raw] ?? raw;
}

function sectionOf(id: string | null): SectionId {
  if (!id) return 'overview';
  if (SECTIONS.includes(id as SectionId)) return id as SectionId;
  const section = document.getElementById(id)?.closest('[data-section]');
  return (section?.getAttribute('data-section') as SectionId | null) ?? 'overview';
}

function sectionUrl(id: SectionId): string {
  const { pathname, search } = window.location;
  return id === 'overview' ? `${pathname}${search}` : `${pathname}${search}#${id}`;
}

function scrollToElement(id: string, behavior: ScrollBehavior) {
  if (id === 'overview') window.scrollTo({ top: 0, behavior });
  else document.getElementById(id)?.scrollIntoView({ behavior, block: 'start' });
}

// Last good API snapshot, so the app paints instantly and still works with no connection
const SNAPSHOT_KEY = 'mv-kaani-snapshot-v1';

interface CachedSnapshot {
  health?: HealthResponse;
  kaani?: KaaniResponse;
  met?: MetResponse;
  tweets?: TweetItem[];
  hotlines?: Hotline[];
  sims?: Sim[];
  situationRooms?: Sim[];
  volunteers?: VolunteerItem[];
  sources?: SourceStatus[];
}

function readSnapshot(): CachedSnapshot {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return raw ? (JSON.parse(raw) as CachedSnapshot) : {};
  } catch {
    return {};
  }
}

function writeSnapshot(snapshot: CachedSnapshot) {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore quota / private-mode storage failures
  }
}

const initialSnapshot = readSnapshot();

function SectionHeading({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2 border-t border-[#242933] pt-6 text-[#f1f3f5]">
      {icon}
      <h2 className="font-display text-base font-semibold">{label}</h2>
    </div>
  );
}

export default function App() {
  const [activeSection, setActiveSection] = useState<SectionId>(() => {
    const target = hashTarget();
    return target && SECTIONS.includes(target as SectionId) ? (target as SectionId) : 'overview';
  });
  // A new object each time, so asking for the same sub-tab again still switches back to it
  const [newswireRequest, setNewswireRequest] = useState<{ subTab: 'news' | 'tweets' } | null>(
    null,
  );
  const [lang, setLang] = useState<LangMode>(() => {
    try {
      const saved = localStorage.getItem('mv-kaani-lang');
      return saved === 'dv' ? 'dv' : 'en';
    } catch {
      return 'en';
    }
  });
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>(() => {
    try {
      const saved = localStorage.getItem('mv-kaani-unit');
      return saved === 'mph' ? 'mph' : 'kmph';
    } catch {
      return 'kmph';
    }
  });
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  // Moment the map's wind layer shows; null = now
  const [selectedTime, setSelectedTime] = useState<number | null>(null);
  // Coarse clock driving "today" and the interpolated storm position
  const [now, setNow] = useState(() => Date.now());
  const [hotlinesOpen, setHotlinesOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);

  const openLightbox = (images: string[], index: number) => setLightbox({ images, index });
  const lightboxOpen = lightbox !== null;

  const [health, setHealth] = useState<HealthResponse | null>(initialSnapshot.health ?? null);
  const [kaani, setKaani] = useState<KaaniResponse | null>(initialSnapshot.kaani ?? null);
  const [met, setMet] = useState<MetResponse | null>(initialSnapshot.met ?? null);
  const [latestTweets, setLatestTweets] = useState<TweetItem[]>(initialSnapshot.tweets ?? []);
  const [hotlines, setHotlines] = useState<Hotline[]>(initialSnapshot.hotlines ?? []);
  const [sims, setSims] = useState<Sim[]>(initialSnapshot.sims ?? []);
  const [situationRooms, setSituationRooms] = useState<Sim[]>(
    initialSnapshot.situationRooms ?? [],
  );
  const [volunteers, setVolunteers] = useState<VolunteerItem[]>(
    initialSnapshot.volunteers ?? [],
  );
  const [sources, setSources] = useState<SourceStatus[]>(initialSnapshot.sources ?? []);
  const [online, setOnline] = useState(() => navigator.onLine);
  // Only asked for from the track map's location button; Malé is the reference until then
  const {
    location: userLocation,
    status: locationStatus,
    locate: requestLocation,
  } = useUserLocation();

  const [initialLoading, setInitialLoading] = useState(!initialSnapshot.kaani);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fingerprintsRef = useRef<Record<string, string>>({});
  const snapshotRef = useRef<CachedSnapshot>(initialSnapshot);
  const mainRef = useRef<HTMLElement | null>(null);
  const tweetsRailRef = useRef<HTMLDivElement | null>(null);
  const lightboxRef = useRef<HTMLDivElement | null>(null);
  const lightboxReturnFocusRef = useRef<HTMLElement | null>(null);

  // Scroll to a section (or an element inside it) and point the URL at that section
  const goTo = (section: SectionId, scrollToId?: string) => {
    setActiveSection(section);
    window.history.replaceState(window.history.state, '', sectionUrl(section));
    scrollToElement(scrollToId ?? section, 'smooth');
  };

  // Swipe the official-dispatches rail by one card (handles RTL scroll direction)
  const scrollTweetsRail = (direction: -1 | 1) => {
    const el = tweetsRailRef.current;
    if (!el) return;
    const firstCard = el.firstElementChild as HTMLElement | null;
    const amount = (firstCard?.offsetWidth ?? el.clientWidth) + 12;
    const rtl = lang === 'dv';
    el.scrollBy({ left: direction * (rtl ? -1 : 1) * amount, behavior: 'smooth' });
  };

  // A linked section (#weather, #news, …) is only on the page once data has rendered. Land on it
  // then, and keep it in place while content above it (map, images) finishes sizing, until the
  // user scrolls on their own
  useEffect(() => {
    if (initialLoading) return;
    const target = hashTarget();
    if (!target || target === 'overview') return;
    const hold = () => scrollToElement(target, 'auto');
    hold();
    setActiveSection(sectionOf(target));

    const main = mainRef.current;
    const observer =
      main && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(hold) : null;
    if (main) observer?.observe(main);
    const userEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      observer?.disconnect();
      clearTimeout(timer);
      userEvents.forEach((e) => window.removeEventListener(e, release));
    };
    userEvents.forEach((e) => window.addEventListener(e, release, { passive: true }));
    timer = setTimeout(release, 3000);
    return release;
  }, [initialLoading]);

  // Highlight the section being read in the bottom nav and keep the URL hash on it. Waits for
  // scrolling to pause, so a smooth jump doesn't flick through every section on the way
  useEffect(() => {
    if (initialLoading) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const line = Math.max(96, window.innerHeight * 0.35);
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      let current: SectionId = 'overview';
      for (const id of SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      if (atBottom) current = SECTIONS[SECTIONS.length - 1];
      setActiveSection(current);
      const url = sectionUrl(current);
      if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== url) {
        window.history.replaceState(window.history.state, '', url);
      }
    };
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(update, 150);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
    };
  }, [initialLoading]);

  // Lightbox: keep keyboard focus inside it, close on Escape and restore focus afterwards
  useEffect(() => {
    if (!lightboxOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    lightboxReturnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusables = () =>
      Array.from(
        lightboxRef.current?.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true');

    focusables()[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setLightbox(null);
        return;
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        event.preventDefault();
        setLightbox((cur) =>
          cur && cur.images.length > 1
            ? { ...cur, index: (cur.index + delta + cur.images.length) % cur.images.length }
            : cur,
        );
        return;
      }
      if (event.key !== 'Tab') return;

      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      const target = lightboxReturnFocusRef.current;
      if (target?.isConnected) target.focus();
    };
  }, [lightboxOpen]);

  // Sync document dir="rtl"/"ltr" and lang="dv"/"en"
  useEffect(() => {
    try {
      localStorage.setItem('mv-kaani-lang', lang);
    } catch {
      // ignore storage restrictions in iOS private browsing / WebViews
    }
    document.documentElement.dir = lang === 'dv' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem('mv-kaani-unit', speedUnit);
    } catch {
      // ignore storage restrictions
    }
  }, [speedUnit]);

  // In-page links, a typed hash, and Back / Forward between hashes scroll to that section
  useEffect(() => {
    const onHashChange = () => {
      const target = hashTarget() ?? 'overview';
      setActiveSection(sectionOf(target));
      scrollToElement(target, 'smooth');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const updateIfChanged = useCallback(
    <T,>(key: string, value: T, setter: (v: T) => void) => {
      const serialized = JSON.stringify(value);
      if (fingerprintsRef.current[key] !== serialized) {
        fingerprintsRef.current[key] = serialized;
        setter(value);
      }
    },
    [],
  );

  const loadSnapshot = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);

      const results = await Promise.allSettled([
        api.getHealth(),
        api.getKaani(),
        api.getMet(),
        api.getTweets({ limit: 6 }),
        api.getHotlines(),
        api.getSims(),
        api.getVolunteers(),
        api.getSources(),
      ]);

      let successCount = 0;
      const errors: string[] = [];

      const [rHealth, rKaani, rMet, rTweets, rHotlines, rSims, rVolunteers, rSources] = results;

      if (rHealth.status === 'fulfilled') {
        updateIfChanged('health', rHealth.value, setHealth);
        successCount++;
      } else errors.push(rHealth.reason?.message || 'health');

      if (rKaani.status === 'fulfilled') {
        updateIfChanged('kaani', rKaani.value, setKaani);
        successCount++;
      } else errors.push(rKaani.reason?.message || 'kaani');

      if (rMet.status === 'fulfilled') {
        updateIfChanged('met', rMet.value, setMet);
        successCount++;
      } else errors.push(rMet.reason?.message || 'met');

      if (rTweets.status === 'fulfilled') {
        updateIfChanged('tweets', rTweets.value.items, setLatestTweets);
        successCount++;
      } else errors.push(rTweets.reason?.message || 'tweets');

      if (rHotlines.status === 'fulfilled') {
        updateIfChanged('hotlines', rHotlines.value.hotlines, setHotlines);
        successCount++;
      }

      if (rSims.status === 'fulfilled') {
        updateIfChanged('sims', rSims.value.sims, setSims);
        successCount++;
      }

      if (rVolunteers.status === 'fulfilled') {
        updateIfChanged('volunteers', rVolunteers.value.volunteers, setVolunteers);
        successCount++;
      }

      if (rSources.status === 'fulfilled') {
        updateIfChanged('sources', rSources.value.sources, setSources);
        successCount++;
      }

      if (successCount === 0) {
        setLoadError(`Unable to reach API (${errors[0] || 'network error'}).`);
      } else {
        setLoadError(null);
        const next = { ...snapshotRef.current };
        if (rHealth.status === 'fulfilled') next.health = rHealth.value;
        if (rKaani.status === 'fulfilled') next.kaani = rKaani.value;
        if (rMet.status === 'fulfilled') next.met = rMet.value;
        if (rTweets.status === 'fulfilled') next.tweets = rTweets.value.items;
        if (rHotlines.status === 'fulfilled') next.hotlines = rHotlines.value.hotlines;
        if (rSims.status === 'fulfilled') next.sims = rSims.value.sims;
        if (rVolunteers.status === 'fulfilled') next.volunteers = rVolunteers.value.volunteers;
        if (rSources.status === 'fulfilled') next.sources = rSources.value.sources;
        snapshotRef.current = next;
        writeSnapshot(next);
      }

      setInitialLoading(false);
      if (isManual) setRefreshing(false);
    },
    [updateIfChanged],
  );

  useEffect(() => {
    loadSnapshot(false);
    const interval = setInterval(() => loadSnapshot(false), 60_000);
    return () => clearInterval(interval);
  }, [loadSnapshot]);

  // Hand-curated situation rooms merge into the API's sims. The file is static, so
  // fetch it once; a failure just leaves the API list as-is.
  useEffect(() => {
    const controller = new AbortController();
    fetchSituationRooms(controller.signal)
      .then((rooms) => {
        setSituationRooms(rooms);
        const next = { ...snapshotRef.current, situationRooms: rooms };
        snapshotRef.current = next;
        writeSnapshot(next);
      })
      .catch(() => {
        // optional directory; keep whatever the API returned
      });
    return () => controller.abort();
  }, []);

  // Track connectivity and pull fresh data as soon as the connection returns
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      loadSnapshot(false);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [loadSnapshot]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const todayDay = mvtDayProgress(now).day;
  const activeDay = selectedDay ?? defaultStormDay(kaani, now);

  // Picking a day shows that day's track fix (today shows now); picking a point on the
  // track line shows that exact moment and selects its day
  const selectDay = (day: number) => {
    setSelectedDay(day);
    setSelectedTime(day === todayDay ? null : trackFixTimeMs(day, now));
  };
  const selectTime = (time: number) => {
    setSelectedTime(time);
    setSelectedDay(mvtDayProgress(time).day);
  };

  const activeAlertCount = (met?.alerts ?? []).filter((a) => a.active).length;

  const navItems: { id: SectionId; label: string; icon: React.ReactNode; dot?: boolean }[] = [
    { id: 'overview', label: t(lang, 'navOverview'), icon: <Compass className="h-[18px] w-[18px]" /> },
    {
      id: 'weather',
      label: t(lang, 'navWeather'),
      icon: <CloudSun className="h-[18px] w-[18px]" />,
      dot: activeAlertCount > 0,
    },
    { id: 'services', label: t(lang, 'navServices'), icon: <PhoneCall className="h-[18px] w-[18px]" /> },
    { id: 'news', label: t(lang, 'navNews'), icon: <Newspaper className="h-[18px] w-[18px]" /> },
  ];

  const isHealthy = health?.status === 'ok';
  const trackerLinks = mergeTrackers(sims, situationRooms);

  return (
    <div dir={lang === 'dv' ? 'rtl' : 'ltr'} className="min-h-screen flex flex-col bg-[#0d0f12] pb-20">
      {/* Compact Mobile-First Masthead */}
      <header className="sticky top-0 z-30 border-b border-[#242933] bg-[#0d0f12]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-13 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => goTo('overview')}
            className="flex items-center gap-2.5 text-start cursor-pointer min-w-0"
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                health === null
                  ? 'bg-[#6e7681]'
                  : isHealthy
                    ? 'bg-emerald-500'
                    : 'bg-[#d97736]'
              }`}
              title={isHealthy ? 'Feed active' : 'Feed degraded'}
            />
            <span className="font-display text-[15px] font-semibold text-[#f1f3f5] truncate">
              {t(lang, 'brand')}
            </span>
            <span className="hidden sm:inline text-xs text-[#7d8590]">
              · {t(lang, 'subtitle')}
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            {/* Segmented EN / Faruma DV Switch */}
            <div dir="ltr" className="flex items-center rounded border border-[#242933] bg-[#13161b] p-0.5 text-[11px] sm:text-xs">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-1.5 sm:px-2 py-0.5 rounded-sm font-sans transition cursor-pointer ${
                  lang === 'en' ? 'bg-[#222834] text-white font-medium' : 'text-[#8b949e]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('dv')}
                className={`px-1.5 sm:px-2 py-0.5 rounded-sm transition cursor-pointer font-dv text-[11px] sm:text-xs leading-tight ${
                  lang === 'dv' ? 'bg-[#222834] text-white' : 'text-[#8b949e]'
                }`}
              >
                ދިވެހި
              </button>
            </div>

            {/* Segmented kmph / mph Switch */}
            <div
              dir="ltr"
              role="group"
              aria-label="Wind speed units"
              className="flex items-center rounded border border-[#242933] bg-[#13161b] p-0.5 text-[11px] sm:text-xs font-sans"
            >
              <button
                type="button"
                onClick={() => setSpeedUnit('kmph')}
                className={`px-1.5 sm:px-2 py-0.5 rounded-sm transition cursor-pointer ${
                  speedUnit === 'kmph' ? 'bg-[#222834] text-white font-medium' : 'text-[#8b949e]'
                }`}
              >
                kmph
              </button>
              <button
                type="button"
                onClick={() => setSpeedUnit('mph')}
                className={`px-1.5 sm:px-2 py-0.5 rounded-sm transition cursor-pointer ${
                  speedUnit === 'mph' ? 'bg-[#222834] text-white font-medium' : 'text-[#8b949e]'
                }`}
              >
                mph
              </button>
            </div>

            {/* Telegram Channel Link */}
            <a
              href="https://t.me/mvkaani"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded border border-[#242933] bg-[#13161b] px-2 py-1 text-xs text-[#9aa4b2] hover:border-[#343c4a] hover:text-white transition"
              title="MV Kaani Telegram — t.me/mvkaani"
            >
              <Send className="h-3.5 w-3.5 text-[#58a6ff]" />
              <span dir="ltr" className="hidden sm:inline font-sans">
                t.me/mvkaani
              </span>
            </a>

            {/* Quick 115 Emergency Button */}
            <button
              type="button"
              onClick={() => setHotlinesOpen(true)}
              className="inline-flex items-center gap-1 rounded border border-[#d94848]/40 bg-[#1a1315] px-2.5 py-1 text-xs font-semibold text-[#f28b8b] hover:bg-[#241619] transition cursor-pointer num"
            >
              115
            </button>

            {/* Manual Refresh */}
            <button
              type="button"
              onClick={() => loadSnapshot(true)}
              disabled={refreshing}
              className="rounded border border-[#242933] bg-[#13161b] p-1.5 text-[#8b949e] hover:text-white transition cursor-pointer disabled:opacity-50"
              aria-label="Refresh data"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        ref={mainRef}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 sm:px-6 sm:py-6 space-y-5"
      >
        {!online && (
          <div
            role="status"
            className="rounded-lg border border-[#d9a336]/40 bg-[#1b1810] px-3.5 py-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
          >
            <CloudOff className="h-3.5 w-3.5 shrink-0 text-[#e0b456]" />
            <span className="font-semibold text-[#f0d28a]">{t(lang, 'offlineTitle')}</span>
            <span className="text-[#b9a77a]">
              · {t(lang, 'offlineBody')}
              {health?.last_successful_poll_at && (
                <>
                  {' '}
                  {t(lang, 'dataAsOf')}{' '}
                  <span dir="ltr" className="num">
                    {formatMvtTime(health.last_successful_poll_at, { withDate: true })} (
                    {formatRelativeTime(health.last_successful_poll_at)})
                  </span>
                </>
              )}
            </span>
          </div>
        )}

        {loadError && online && (
          <div className="rounded-lg border border-[#d94848]/40 bg-[#1c1315] p-3.5 flex items-center justify-between gap-3 text-xs text-[#f28b8b]">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => loadSnapshot(true)}
              className="rounded border border-[#d94848]/50 px-2.5 py-1 font-medium text-white cursor-pointer"
            >
              {t(lang, 'retry')}
            </button>
          </div>
        )}

        {initialLoading ? (
          <div className="space-y-4">
            <div className="h-10 rounded-lg bg-[#13161b] border border-[#242933] animate-pulse" />
            <div className="h-[360px] rounded-lg bg-[#13161b] border border-[#242933] animate-pulse" />
            <div className="h-40 rounded-lg bg-[#13161b] border border-[#242933] animate-pulse" />
          </div>
        ) : (
          <>
            <div id="overview" data-section="overview" className="space-y-5 scroll-mt-16">
              <AlertsBanner
                alerts={met?.alerts ?? []}
                lang={lang}
                capturedAt={met?.captured_at}
                userLocation={userLocation}
              />

              <VolunteerBanner
                volunteers={volunteers}
                lang={lang}
                onViewAll={() => goTo('services', 'volunteers-section')}
              />

              {/* Official Dispatches — swipeable horizontal rail, above the map */}
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#f1f3f5]">
                    {t(lang, 'officialDispatches')}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => scrollTweetsRail(-1)}
                      aria-label={t(lang, 'previous')}
                      className="rounded border border-[#242933] bg-[#13161b] p-1.5 text-[#8b949e] hover:text-white transition cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollTweetsRail(1)}
                      aria-label={t(lang, 'next')}
                      className="rounded border border-[#242933] bg-[#13161b] p-1.5 text-[#8b949e] hover:text-white transition cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNewswireRequest({ subTab: 'tweets' });
                        goTo('news');
                      }}
                      className="inline-flex items-center gap-1 text-xs text-[#89b4d9] hover:text-white cursor-pointer"
                    >
                      {t(lang, 'seeAll')}{' '}
                      <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                    </button>
                  </div>
                </div>
                <div
                  ref={tweetsRailRef}
                  className="flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1"
                >
                  {latestTweets.map((tweet) => {
                    const hasImages =
                      tweet.media.some((m) => m.url || m.thumbnail_url) ||
                      Boolean(tweet.image_url);
                    return (
                      <TweetCard
                        key={tweet.id}
                        tweet={tweet}
                        lang={lang}
                        onOpenImage={openLightbox}
                        className={`w-[86vw] max-w-[360px] sm:max-w-[400px] shrink-0 snap-start ${
                          hasImages ? 'h-[440px]' : ''
                        }`}
                      />
                    );
                  })}
                </div>
              </section>

              <ErrorBoundary fallbackTitle="Map temporarily unavailable">
                <CycloneTrackMap
                  kaani={kaani}
                  lang={lang}
                  speedUnit={speedUnit}
                  now={now}
                  selectedDay={activeDay}
                  selectedTime={selectedTime}
                  onSelectDay={selectDay}
                  onSelectTime={selectTime}
                  userLocation={userLocation}
                  locationStatus={locationStatus}
                  onLocate={requestLocation}
                />
              </ErrorBoundary>

              <SeverityTimeline
                storm={kaani?.storm ?? null}
                lang={lang}
                speedUnit={speedUnit}
                selectedDay={activeDay}
                todayDay={todayDay}
                onSelectDay={selectDay}
              />
            </div>

            <section id="weather" data-section="weather" className="space-y-4 scroll-mt-16">
              <SectionHeading
                icon={<CloudSun className="h-4 w-4 text-[#8b949e]" />}
                label={t(lang, 'navWeather')}
              />
              <ErrorBoundary fallbackTitle="Weather temporarily unavailable">
                <WeatherView
                  kaani={kaani}
                  met={met}
                  lang={lang}
                  speedUnit={speedUnit}
                  userLocation={userLocation}
                />
              </ErrorBoundary>
            </section>

            <section id="services" data-section="services" className="space-y-4 scroll-mt-16">
              <SectionHeading
                icon={<PhoneCall className="h-4 w-4 text-[#8b949e]" />}
                label={t(lang, 'navServices')}
              />
              <ErrorBoundary fallbackTitle="Services temporarily unavailable">
                <ResourcesStatusView
                  hotlines={hotlines}
                  sims={trackerLinks}
                  volunteers={volunteers}
                  sources={sources}
                  lang={lang}
                />
              </ErrorBoundary>
            </section>

            {/* At least a screen tall, so jumping here always brings its top up to the header */}
            <section
              id="news"
              data-section="news"
              className="space-y-4 scroll-mt-16 min-h-[calc(100dvh-8rem)]"
            >
              <SectionHeading
                icon={<Newspaper className="h-4 w-4 text-[#8b949e]" />}
                label={t(lang, 'navNews')}
              />
              <ErrorBoundary fallbackTitle="News temporarily unavailable">
                <NewswireView
                  sources={sources}
                  lang={lang}
                  subTabRequest={newswireRequest}
                  onOpenImage={openLightbox}
                />
              </ErrorBoundary>
            </section>
          </>
        )}
      </main>

      <PwaUpdater lang={lang} />

      {/* Fixed Mobile-First Bottom Navigation Bar */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-[#242933] bg-[#0d0f12]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto max-w-2xl grid grid-cols-4 h-15">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'location' : undefined}
                onClick={() => goTo(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                  active ? 'text-[#f1f3f5]' : 'text-[#7d8590] hover:text-[#c9d1d9]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-5 h-[2px] bg-[#f1f3f5]" />
                )}
                <span className="relative">
                  {item.icon}
                  {item.dot && (
                    <span className="absolute -top-0.5 -end-1 h-2 w-2 rounded-full bg-[#d94848]" />
                  )}
                </span>
                <span
                  className={`text-[11px] leading-none ${active ? 'font-semibold' : 'font-normal'}`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Emergency Hotlines Modal */}
      <HotlinesModal
        open={hotlinesOpen}
        onClose={() => setHotlinesOpen(false)}
        hotlines={hotlines}
        lang={lang}
      />

      {/* Image Lightbox */}
      {lightbox && (
        <div
          ref={lightboxRef}
          role="dialog"
          aria-modal="true"
          aria-label={t(lang, 'imageViewer')}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label={t(lang, 'close')}
            className="absolute top-4 end-4 z-10 rounded-full bg-[#13161b] border border-[#2a313e] p-2 text-[#d0d7de] hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>

          {lightbox.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((cur) =>
                    cur
                      ? {
                          ...cur,
                          index: (cur.index - 1 + cur.images.length) % cur.images.length,
                        }
                      : cur,
                  );
                }}
                aria-label={t(lang, 'previous')}
                className="absolute start-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/70 p-2.5 text-white hover:bg-black/90 transition cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5 rtl:rotate-180" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightbox((cur) =>
                    cur ? { ...cur, index: (cur.index + 1) % cur.images.length } : cur,
                  );
                }}
                aria-label={t(lang, 'next')}
                className="absolute end-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/70 p-2.5 text-white hover:bg-black/90 transition cursor-pointer"
              >
                <ChevronRight className="h-5 w-5 rtl:rotate-180" />
              </button>
            </>
          )}

          <img
            src={lightbox.images[lightbox.index]}
            alt="Full size official advisory"
            draggable={false}
            className="relative z-0 max-h-[90vh] max-w-[92vw] select-none rounded border border-[#242933] object-contain"
            onClick={(e) => e.stopPropagation()}
          />

          {lightbox.images.length > 1 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-4 inset-x-0 flex justify-center gap-1.5"
            >
              {lightbox.images.map((src, i) => (
                <span
                  key={`${src}-${i}`}
                  className={`h-1.5 w-1.5 rounded-full ${
                    i === lightbox.index ? 'bg-white' : 'bg-white/40'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
