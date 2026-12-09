import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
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
import { CycloneTrackMap } from './components/CycloneTrackMap';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HotlinesModal } from './components/HotlinesModal';
import { NewsCard, NewswireView, TweetCard } from './components/NewswireView';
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
  NewsItem,
  Sim,
  SourceStatus,
  SpeedUnit,
  TweetItem,
  VolunteerItem,
} from './types/api';
import { formatMvtTime, formatRelativeTime } from './utils/format';
import { defaultStormDay, mvtDayProgress, trackFixTimeMs } from './utils/stormClock';
import { t } from './utils/i18n';

type TabId = 'overview' | 'weather' | 'news' | 'services';

// Last good API snapshot, so the app paints instantly and still works with no connection
const SNAPSHOT_KEY = 'mv-kaani-snapshot-v1';

interface CachedSnapshot {
  health?: HealthResponse;
  kaani?: KaaniResponse;
  met?: MetResponse;
  news?: NewsItem[];
  tweets?: TweetItem[];
  hotlines?: Hotline[];
  sims?: Sim[];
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

const VALID_TABS: TabId[] = ['overview', 'weather', 'news', 'services'];

function getInitialTab(): TabId {
  const raw = window.location.hash.replace('#', '');
  if (raw === 'islands' || raw === 'weather') return 'weather';
  if (raw === 'newswire' || raw === 'news') return 'news';
  if (raw === 'resources' || raw === 'hotlines' || raw === 'services') return 'services';
  return VALID_TABS.includes(raw as TabId) ? (raw as TabId) : 'overview';
}

export default function App() {
  const [tab, setTab] = useState<TabId>(getInitialTab);
  const [newswireSubTab, setNewswireSubTab] = useState<'news' | 'tweets'>('news');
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
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResponse | null>(initialSnapshot.health ?? null);
  const [kaani, setKaani] = useState<KaaniResponse | null>(initialSnapshot.kaani ?? null);
  const [met, setMet] = useState<MetResponse | null>(initialSnapshot.met ?? null);
  const [latestNews, setLatestNews] = useState<NewsItem[]>(initialSnapshot.news ?? []);
  const [latestTweets, setLatestTweets] = useState<TweetItem[]>(initialSnapshot.tweets ?? []);
  const [hotlines, setHotlines] = useState<Hotline[]>(initialSnapshot.hotlines ?? []);
  const [sims, setSims] = useState<Sim[]>(initialSnapshot.sims ?? []);
  const [volunteers, setVolunteers] = useState<VolunteerItem[]>(
    initialSnapshot.volunteers ?? [],
  );
  const [sources, setSources] = useState<SourceStatus[]>(initialSnapshot.sources ?? []);
  const [online, setOnline] = useState(() => navigator.onLine);

  const [initialLoading, setInitialLoading] = useState(!initialSnapshot.kaani);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fingerprintsRef = useRef<Record<string, string>>({});
  const snapshotRef = useRef<CachedSnapshot>(initialSnapshot);
  const pendingScrollIdRef = useRef<string | null>(null);

  const switchTab = (next: TabId, scrollToId?: string) => {
    pendingScrollIdRef.current = scrollToId ?? null;
    if (next !== tab) {
      setTab(next);
      window.history.pushState({ tab: next, scrollToId: scrollToId ?? null }, '', `#${next}`);
      if (!scrollToId) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } else if (scrollToId) {
      document.getElementById(scrollToId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      pendingScrollIdRef.current = null;
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    const targetId = pendingScrollIdRef.current;
    if (!targetId) return;
    pendingScrollIdRef.current = null;
    const raf = requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(raf);
  }, [tab]);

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

  // Support native browser Back / Forward navigation and hash changes
  useEffect(() => {
    const syncFromLocation = () => {
      const state = window.history.state as { scrollToId?: unknown } | null;
      const stateScroll = typeof state?.scrollToId === 'string' ? state.scrollToId : null;
      pendingScrollIdRef.current = stateScroll;
      setTab(getInitialTab());
      if (!stateScroll) {
        window.scrollTo({ top: 0 });
      }
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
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
        api.getNews({ limit: 8 }),
        api.getTweets({ limit: 6 }),
        api.getHotlines(),
        api.getSims(),
        api.getVolunteers(),
        api.getSources(),
      ]);

      let successCount = 0;
      const errors: string[] = [];

      const [rHealth, rKaani, rMet, rNews, rTweets, rHotlines, rSims, rVolunteers, rSources] =
        results;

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

      if (rNews.status === 'fulfilled') {
        updateIfChanged('news', rNews.value.items, setLatestNews);
        successCount++;
      } else errors.push(rNews.reason?.message || 'news');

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
        if (rNews.status === 'fulfilled') next.news = rNews.value.items;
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

  const navItems: { id: TabId; label: string; icon: React.ReactNode; dot?: boolean }[] = [
    { id: 'overview', label: t(lang, 'navOverview'), icon: <Compass className="h-[18px] w-[18px]" /> },
    {
      id: 'weather',
      label: t(lang, 'navWeather'),
      icon: <CloudSun className="h-[18px] w-[18px]" />,
      dot: activeAlertCount > 0,
    },
    { id: 'news', label: t(lang, 'navNews'), icon: <Newspaper className="h-[18px] w-[18px]" /> },
    { id: 'services', label: t(lang, 'navServices'), icon: <PhoneCall className="h-[18px] w-[18px]" /> },
  ];

  const isHealthy = health?.status === 'ok';

  return (
    <div dir={lang === 'dv' ? 'rtl' : 'ltr'} className="min-h-screen flex flex-col bg-[#0d0f12] pb-20">
      {/* Compact Mobile-First Masthead */}
      <header className="sticky top-0 z-30 border-b border-[#242933] bg-[#0d0f12]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-13 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => switchTab('overview')}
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
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 sm:px-6 sm:py-6 space-y-5">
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
                    {formatMvtTime(health.last_successful_poll_at, { withDate: true })} MVT (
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
            {tab === 'overview' && (
              <div className="space-y-5">
                <AlertsBanner
                  alerts={met?.alerts ?? []}
                  lang={lang}
                  capturedAt={met?.captured_at}
                  compact
                />

                <VolunteerBanner
                  volunteers={volunteers}
                  lang={lang}
                  onViewAll={() => switchTab('services', 'volunteers-section')}
                />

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

                {/* Quick Snapshot Strip (Malé + Tide) */}
                {met?.primary?.current && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => switchTab('weather')}
                      className="surface rounded-lg p-3.5 text-start hover:border-[#343c4a] transition cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="text-xs text-[#7d8590]">
                          {lang === 'dv' && met.primary.current.location?.label_dv
                            ? met.primary.current.location.label_dv
                            : met.primary.label || met.primary.island}
                        </div>
                        <div className="mt-1 flex items-baseline gap-2">
                          <span dir="ltr" className="num text-xl font-semibold text-[#f1f3f5]">
                            {Math.round(met.primary.current.temperature ?? 0)}°C
                          </span>
                          <span className="text-xs text-[#c9d1d9]">
                            {met.primary.current.description}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[11px] text-[#7d8590]">
                          <span className="inline-flex items-baseline gap-1">
                            <span>{t(lang, 'humidity')}</span>
                            <span dir="ltr" className="num">
                              {met.primary.current.humidity ?? '—'}%
                            </span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-baseline gap-1">
                            <span>{t(lang, 'feelsLike')}</span>
                            <span dir="ltr" className="num">
                              {met.primary.current.feels_like ?? '—'}°C
                            </span>
                          </span>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 text-[#6e7681] shrink-0 rtl:rotate-180" />
                    </button>

                    <button
                      type="button"
                      onClick={() => switchTab('weather')}
                      className="surface rounded-lg p-3.5 text-start hover:border-[#343c4a] transition cursor-pointer flex items-center justify-between gap-3"
                    >
                      {(() => {
                        const maleTide =
                          met.tides.find((td) => td.id === 'hulhule') ?? met.tides[0];
                        return (
                          <div>
                            <div className="text-xs text-[#7d8590]">
                              {maleTide?.name || 'Malé'} · {t(lang, 'tideGauge')}
                            </div>
                            {maleTide?.latest ? (
                              <>
                                <div className="mt-1 flex items-baseline gap-1.5">
                                  <span dir="ltr" className="num text-xl font-semibold text-[#f1f3f5]">
                                    {maleTide.latest.level >= 0 ? '+' : ''}
                                    {maleTide.latest.level.toFixed(2)} m
                                  </span>
                                  <span className="text-xs text-[#7d8590] font-sans">MSL</span>
                                </div>
                                <div className="mt-0.5 inline-flex items-baseline gap-1.5 text-[11px] text-[#7d8590]">
                                  <span>{t(lang, 'nextHigh')}</span>
                                  <span dir="ltr" className="num">
                                    {maleTide.next_high
                                      ? `${formatMvtTime(maleTide.next_high.time)} (${maleTide.next_high.level.toFixed(2)}m)`
                                      : '—'}
                                  </span>
                                </div>
                              </>
                            ) : (
                              <div className="mt-1 text-xs text-[#8b949e]">{t(lang, 'navWeather')}</div>
                            )}
                          </div>
                        );
                      })()}
                      <ArrowRight className="h-4 w-4 text-[#6e7681] shrink-0 rtl:rotate-180" />
                    </button>
                  </div>
                )}

                {/* Live Dispatches & News */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                  <section className="xl:col-span-5 space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#f1f3f5]">
                        {t(lang, 'officialDispatches')}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setNewswireSubTab('tweets');
                          switchTab('news');
                        }}
                        className="inline-flex items-center gap-1 text-xs text-[#89b4d9] hover:text-white cursor-pointer"
                      >
                        {t(lang, 'seeAll')}{' '}
                        <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                      </button>
                    </div>
                    <div className="space-y-2.5">
                      {latestTweets.map((tweet) => (
                        <TweetCard
                          key={tweet.id}
                          tweet={tweet}
                          onOpenImage={setLightboxImage}
                        />
                      ))}
                    </div>
                  </section>

                  <section className="xl:col-span-7 space-y-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#f1f3f5]">
                        {t(lang, 'maldivianNews')}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setNewswireSubTab('news');
                          switchTab('news');
                        }}
                        className="inline-flex items-center gap-1 text-xs text-[#89b4d9] hover:text-white cursor-pointer"
                      >
                        {t(lang, 'seeAll')}{' '}
                        <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                      </button>
                    </div>
                    <div className="space-y-2.5">
                      {latestNews.map((item) => (
                        <NewsCard key={item.id} item={item} lang={lang} />
                      ))}
                    </div>
                  </section>
                </div>
              </div>
            )}

            {tab === 'weather' && (
              <WeatherView kaani={kaani} met={met} lang={lang} speedUnit={speedUnit} />
            )}

            {tab === 'news' && (
              <NewswireView
                sources={sources}
                lang={lang}
                initialSubTab={newswireSubTab}
                onOpenImage={setLightboxImage}
              />
            )}

            {tab === 'services' && (
              <ResourcesStatusView
                hotlines={hotlines}
                sims={sims}
                volunteers={volunteers}
                sources={sources}
                lang={lang}
              />
            )}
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
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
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
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 end-4 rounded-full bg-[#13161b] border border-[#2a313e] p-2 text-[#d0d7de] hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full size official advisory"
            className="max-h-[90vh] max-w-[92vw] rounded border border-[#242933] object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
