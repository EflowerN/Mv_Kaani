import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { api } from '../api/client';
import type {
  KaaniPoint,
  KaaniResponse,
  LangMode,
  MetArea,
  MetForecastResponse,
  MetResponse,
  RainfallStation,
  SpeedUnit,
} from '../types/api';
import {
  degToCompass,
  formatMvtTime,
  formatNumber,
  formatShortDate,
  formatSpeed,
  haversineKm,
  speedUnitLabel,
} from '../utils/format';
import { t } from '../utils/i18n';
import { nearestPlace, type UserLocation } from '../utils/location';
import { LiveStreamsSection } from './LiveStreamsSection';
import { WindArrow } from './WindArrow';

interface WeatherViewProps {
  kaani: KaaniResponse | null;
  met: MetResponse | null;
  lang: LangMode;
  speedUnit: SpeedUnit;
  /** The reader's position, once shared: their nearest island is selected */
  userLocation: UserLocation | null;
}

// Further than this from every listed island, and the reader is likely outside the Maldives
const NEAREST_ISLAND_MAX_KM = 150;
const DEFAULT_ISLAND_ID = 'K.Male';

interface UnifiedIsland {
  id: string;
  label: string;
  labelDv?: string;
  atollCode?: string;
  atoll?: string;
  atollDv?: string;
  lat: number;
  lon: number;
  kaaniPoint?: KaaniPoint;
  mmsArea?: MetArea;
}

const KAANI_TO_MMS: Record<string, string> = {
  male: 'K.Male',
  kulhudhuffushi: 'HDH.Kulhudhuffushi',
  thinadhoo: 'GDH.Thinadhoo',
  'addu city': 'S.Hithadhoo',
};

// Direct rainfall station IDs matching each island/atoll
const ISLAND_RAINFALL_IDS: Record<string, string[]> = {
  'K.Male': ['k-dhiffushi', 'k-kaashidhoo', 'k-gaafaru'],
  'HDH.Kulhudhuffushi': ['hanimaadhoo-international-airport'],
  'HDH.Hanimaadhoo': ['hanimaadhoo-international-airport'],
  'kaani:Laamu Gan': ['kadhdhoo-airport'],
  'GDH.Thinadhoo': ['gdh-thinadhoo', 'kaadedhdhoo-airport', 'gdh-faresmaathodaa'],
  'kaani:Fuvahmulah': ['fuvahmulah-airport'],
  'S.Hithadhoo': ['s-hithadhoo', 'gan-international-airport'],
  'ADH.Mahibadhoo': ['adh-mahibadhoo', 'villa-international-airport'],
  'V.Thinadhoo': ['v-rakeedhoo'],
  'M.Muli': ['m-muli'],
};

export function WeatherView({ kaani, met, lang, speedUnit, userLocation }: WeatherViewProps) {
  const [forecastList, setForecastList] = useState<MetForecastResponse[]>([]);
  // An island picked by hand; until then the reader's nearest, or Malé
  const [selectedIslandId, setSelectedIslandId] = useState<string | null>(null);
  const islandScrollerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .getMetForecastAll(controller.signal)
      .then((res) => {
        if (res.items?.length) setForecastList(res.items);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Unified island list (North-to-South & Kaani + MMS merged)
  const unifiedIslands = useMemo<UnifiedIsland[]>(() => {
    const mmsAreas: MetArea[] =
      forecastList.length > 0
        ? forecastList
        : [...(met?.primary ? [met.primary] : []), ...(met?.areas ?? [])];

    const mmsMap = new Map<string, MetArea>();
    for (const a of mmsAreas) mmsMap.set(a.island, a);

    const usedMms = new Set<string>();
    const list: UnifiedIsland[] = [];

    for (const pt of kaani?.points ?? []) {
      const mmsKey = KAANI_TO_MMS[pt.name.toLowerCase()];
      const mms = mmsKey ? mmsMap.get(mmsKey) : undefined;
      if (mms && mmsKey) usedMms.add(mmsKey);

      const lat = mms?.current?.location?.latitude ?? pt.latitude ?? 4.175;
      const lon = mms?.current?.location?.longitude ?? pt.longitude ?? 73.509;

      list.push({
        id: mms ? mms.island : `kaani:${pt.name}`,
        label: mms?.label || pt.name,
        labelDv: mms?.current?.location?.label_dv,
        atollCode: mms?.current?.location?.atoll,
        atoll: mms?.current?.location?.atoll_name,
        atollDv: mms?.current?.location?.atoll_name_dv,
        lat,
        lon,
        kaaniPoint: pt,
        mmsArea: mms,
      });
    }

    for (const a of mmsAreas) {
      if (usedMms.has(a.island)) continue;
      list.push({
        id: a.island,
        label: a.label || a.island,
        labelDv: a.current?.location?.label_dv,
        atollCode: a.current?.location?.atoll,
        atoll: a.current?.location?.atoll_name,
        atollDv: a.current?.location?.atoll_name_dv,
        lat: a.current?.location?.latitude ?? 4.175,
        lon: a.current?.location?.longitude ?? 73.509,
        mmsArea: a,
      });
    }

    return list;
  }, [kaani?.points, forecastList, met?.primary, met?.areas]);

  const nearestIsland = useMemo(
    () =>
      userLocation
        ? nearestPlace(unifiedIslands, (i) => i, userLocation, NEAREST_ISLAND_MAX_KM)
        : null,
    [unifiedIslands, userLocation],
  );

  // A fresh "my location" replaces whatever island was picked by hand
  useEffect(() => {
    if (userLocation) setSelectedIslandId(null);
  }, [userLocation]);

  const activeIsland =
    unifiedIslands.find((i) => i.id === selectedIslandId) ??
    nearestIsland ??
    unifiedIslands.find((i) => i.id === DEFAULT_ISLAND_ID) ??
    unifiedIslands[0] ??
    null;

  // Bring the reader's island into view in the chip strip (only the strip scrolls, not the page)
  const activeIslandId = activeIsland?.id;
  useEffect(() => {
    if (!nearestIsland || activeIslandId !== nearestIsland.id) return;
    const strip = islandScrollerRef.current;
    const chip = strip?.querySelector<HTMLElement>(`[data-island="${CSS.escape(nearestIsland.id)}"]`);
    if (!strip || !chip) return;
    const s = strip.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    strip.scrollBy({ left: c.left - s.left - (s.width - c.width) / 2, behavior: 'smooth' });
  }, [nearestIsland, activeIslandId]);

  // Resolve island-scoped Open-Meteo point (exact or nearest)
  const scopedKaani = useMemo<{ point: KaaniPoint | null; isNearest: boolean }>(() => {
    if (!activeIsland) return { point: null, isNearest: false };
    if (activeIsland.kaaniPoint) return { point: activeIsland.kaaniPoint, isNearest: false };
    const pts = (kaani?.points ?? []).filter(
      (p) => p.latitude !== null && p.longitude !== null,
    );
    if (!pts.length) return { point: null, isNearest: false };
    let best = pts[0];
    let bestDist = Infinity;
    for (const p of pts) {
      const d = haversineKm(activeIsland.lat, activeIsland.lon, p.latitude!, p.longitude!);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return { point: best, isNearest: true };
  }, [activeIsland, kaani?.points]);

  // Resolve local/nearby 24h rainfall stations for the selected island
  const scopedRainfall = useMemo<RainfallStation[]>(() => {
    const all = met?.rainfall?.stations ?? [];
    if (!activeIsland || !all.length) return [];
    const mappedIds = ISLAND_RAINFALL_IDS[activeIsland.id];
    if (mappedIds) {
      const matched = mappedIds
        .map((id) => all.find((s) => s.id === id))
        .filter((s): s is RainfallStation => Boolean(s));
      if (matched.length > 0) return matched;
    }
    if (activeIsland.atollCode) {
      const prefix = `${activeIsland.atollCode.toLowerCase()}-`;
      const byPrefix = all.filter((s) => s.id.toLowerCase().startsWith(prefix));
      if (byPrefix.length > 0) return byPrefix;
    }
    return all.slice(0, 3);
  }, [met?.rainfall?.stations, activeIsland]);

  // Scroll the island chip strip one page left/right (RTL-aware)
  const scrollIslands = (dir: -1 | 1) => {
    const el = islandScrollerRef.current;
    if (!el) return;
    const dirFactor = document.documentElement.dir === 'rtl' ? -1 : 1;
    el.scrollBy({ left: dirFactor * dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };

  const isDv = lang === 'dv';

  // Only surface rainfall stations that actually recorded rain
  const visibleRainfall = scopedRainfall.filter((s) => s.rainfall > 0);

  return (
    <div className="space-y-5">
      {/* Live cameras (src/data/streams.json), this island's first */}
      <LiveStreamsSection
        lang={lang}
        islandName={activeIsland?.label}
        atollCode={activeIsland?.atollCode}
      />

      {/* =========================================================
          STICKY SCROLLING ISLAND NAVBAR (scopes the island details below and orders the cameras above)
         ========================================================= */}
      <div className="sticky top-13 z-20 -mx-4 sm:-mx-6 bg-[#0d0f12]/95 backdrop-blur-sm border-y border-[#242933]">
        <div className="mx-auto max-w-6xl flex items-center gap-1 px-1.5 sm:px-3">
          <button
            type="button"
            aria-label="Scroll islands back"
            onClick={() => scrollIslands(-1)}
            className="shrink-0 rounded-md border border-[#242933] bg-[#13161b] p-1.5 text-[#8b949e] hover:text-white hover:border-[#343c4a] transition cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          </button>
          <div
            ref={islandScrollerRef}
            role="tablist"
            aria-label="Select island"
            className="flex items-center gap-1.5 overflow-x-auto py-2.5 no-scrollbar flex-1 min-w-0"
          >
            {unifiedIslands.map((isl) => {
              const isActive = isl.id === activeIsland?.id;
              const wind = isl.kaaniPoint?.current?.wind_speed_mph;
              const temp = isl.mmsArea?.current?.temperature;
              const displayLabel = isDv && isl.labelDv ? isl.labelDv : isl.label;

              return (
                <button
                  key={isl.id}
                  data-island={isl.id}
                  role="tab"
                  aria-selected={isActive}
                  type="button"
                  onClick={() => setSelectedIslandId(isl.id)}
                  className={`inline-flex items-baseline gap-2 rounded-md px-3 py-1.5 text-xs whitespace-nowrap transition cursor-pointer border shrink-0 ${
                    isActive
                      ? 'bg-[#222834] border-[#586375] text-white font-semibold'
                      : 'bg-[#13161b] border-[#242933] text-[#8b949e] hover:text-[#e6e9ee] hover:border-[#343c4a]'
                  }`}
                >
                  {isl === nearestIsland && (
                    <MapPin
                      className="h-3 w-3 shrink-0 self-center text-[#7dd3fc]"
                      aria-label={t(lang, 'nearYou')}
                    />
                  )}
                  <span className={isDv && isl.labelDv ? 'font-dv text-[13px]' : 'font-sans'}>
                    {displayLabel}
                  </span>
                  {wind !== undefined && wind !== null ? (
                    <span dir="ltr" className="num text-[11px] text-[#7d8590]">
                      {formatSpeed(wind, speedUnit, 0)} {speedUnitLabel(speedUnit)}
                    </span>
                  ) : temp !== undefined ? (
                    <span dir="ltr" className="num text-[11px] text-[#7d8590]">
                      {Math.round(temp)}°
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-label="Scroll islands forward"
            onClick={() => scrollIslands(1)}
            className="shrink-0 rounded-md border border-[#242933] bg-[#13161b] p-1.5 text-[#8b949e] hover:text-white hover:border-[#343c4a] transition cursor-pointer"
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" />
          </button>
        </div>
      </div>

      {activeIsland && (
        <>
          {/* =========================================================
              1. SELECTED ISLAND CURRENT CONDITIONS & FORECASTS
             ========================================================= */}
          <section className="surface rounded-lg p-4 sm:p-5 space-y-5">
            {/* Title & Coordinates */}
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="space-y-1">
                <h2
                  className={
                    isDv && activeIsland.labelDv
                      ? 'font-dv text-2xl text-[#f1f3f5]'
                      : 'text-xl font-semibold text-[#f1f3f5] font-sans'
                  }
                >
                  {isDv && activeIsland.labelDv ? activeIsland.labelDv : activeIsland.label}
                </h2>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-[#7d8590]">
                  {(isDv ? activeIsland.atollDv || activeIsland.atoll : activeIsland.atoll) && (
                    <span>
                      {isDv ? activeIsland.atollDv || activeIsland.atoll : activeIsland.atoll}
                    </span>
                  )}
                  {activeIsland.mmsArea?.current?.description && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr" className="font-sans">
                        {activeIsland.mmsArea.current.description}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="num">
                    {Math.abs(activeIsland.lat).toFixed(2)}°
                    {activeIsland.lat >= 0 ? 'N' : 'S'}, {activeIsland.lon.toFixed(2)}°E
                  </span>
                </div>
              </div>
              {activeIsland.mmsArea?.current?.time && (
                <span dir="ltr" className="num text-[11px] text-[#6e7681]">
                  MMS {formatMvtTime(activeIsland.mmsArea.current.time, { withDate: true })}
                </span>
              )}
            </div>

            {/* Key Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#242933] border border-[#242933] rounded-md overflow-hidden">
              {scopedKaani.point?.current && (
                <>
                  <div className="bg-[#0f1217] p-3">
                    <div className="flex items-baseline justify-between gap-1 text-[11px] text-[#7d8590]">
                      <span>{t(lang, 'windGusts')}</span>
                      {scopedKaani.isNearest && (
                        <span className="text-[10px] text-[#6e7681] font-sans truncate">
                          {scopedKaani.point.name}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {formatSpeed(scopedKaani.point.current.wind_speed_mph, speedUnit)}{' '}
                        <span className="text-xs font-normal text-[#7d8590]">
                          {speedUnitLabel(speedUnit)}
                        </span>
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-[#eb9559]">
                      <span>{t(lang, 'gust')}</span>
                      <span dir="ltr" className="inline-flex items-center gap-1 num">
                        {formatSpeed(scopedKaani.point.current.wind_gust_mph, speedUnit)}{' '}
                        {speedUnitLabel(speedUnit)} ·
                        <WindArrow
                          deg={scopedKaani.point.current.wind_direction_deg}
                          className="h-3 w-3 text-[#89b4d9]"
                        />
                        {degToCompass(scopedKaani.point.current.wind_direction_deg)}
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#0f1217] p-3">
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'pressure')}</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {formatNumber(scopedKaani.point.current.pressure_hpa, 1)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#7d8590] font-sans">hPa</div>
                  </div>
                </>
              )}

              {activeIsland.mmsArea?.current && (
                <>
                  <div className="bg-[#0f1217] p-3">
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'temperature')}</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.mmsArea.current.temperature, 0)}°C
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-[#7d8590]">
                      <span>{t(lang, 'feelsLike')}</span>
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.mmsArea.current.feels_like, 1)}°C
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#0f1217] p-3">
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'humidityRain')}</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.mmsArea.current.humidity, 0)}%
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-[#89b4d9]">
                      <span>{t(lang, 'rain1h')}</span>
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.mmsArea.current.rain_1h, 1)} mm
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* 5-Day Cyclone Peak Gusts & Rain */}
            {scopedKaani.point && scopedKaani.point.daily.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h3 className="font-semibold text-[#c9d1d9]">{t(lang, 'fiveDayOpenMeteo')}</h3>
                    {scopedKaani.isNearest && (
                      <span className="inline-flex items-baseline gap-1 text-[11px] text-[#7d8590]">
                        <span>{t(lang, 'nearestStation')}:</span>
                        <span className="font-sans">{scopedKaani.point.name}</span>
                      </span>
                    )}
                  </div>
                  <span className="inline-flex items-baseline gap-1.5 text-[11px] text-[#7d8590]">
                    <span>{t(lang, 'total')}</span>
                    <span dir="ltr" className="num">
                      {formatNumber(
                        scopedKaani.point.daily.reduce(
                          (s, d) => s + (d.precipitation_sum_mm ?? 0),
                          0,
                        ),
                        1,
                      )}{' '}
                      mm
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                  {scopedKaani.point.daily.map((d) => {
                    const g = d.wind_gust_max_mph ?? 0;
                    const r = d.precipitation_sum_mm ?? 0;
                    const hPct = Math.max(14, Math.min(100, (g / 65) * 100));
                    return (
                      <div
                        key={d.date}
                        className="rounded border border-[#20252f] bg-[#0f1217] p-2 flex flex-col items-center justify-end gap-1"
                      >
                        <div className="text-[11px] font-medium text-[#e6e9ee]">
                          <span dir="ltr" className="num">
                            {formatSpeed(g, speedUnit, 0)}
                            <span className="hidden sm:inline text-[10px] text-[#7d8590]">
                              {' '}
                              {speedUnitLabel(speedUnit)}
                            </span>
                          </span>
                        </div>
                        <div className="w-full h-12 flex items-end justify-center">
                          <div
                            className={`w-3.5 rounded-t-sm ${
                              g >= 45
                                ? 'bg-[#d94848]'
                                : g >= 30
                                  ? 'bg-[#d97736]'
                                  : 'bg-[#5c8fb8]'
                            }`}
                            style={{ height: `${hPct}%` }}
                          />
                        </div>
                        <div className="text-[10px] text-[#89b4d9]">
                          <span dir="ltr" className="num">
                            {formatNumber(r, 1)}mm
                          </span>
                        </div>
                        <div className="text-[10px] text-[#7d8590]">
                          <span dir="ltr" className="num">
                            Dec {d.date ? Number(d.date.slice(8)) : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3-Hourly MMS Forecast */}
            {activeIsland.mmsArea && activeIsland.mmsArea.hourly.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#c9d1d9]">{t(lang, 'hourlyMms')}</h3>
                <div className="flex overflow-x-auto divide-x divide-[#242933] rtl:divide-x-reverse border border-[#242933] rounded-md bg-[#0f1217]">
                  {activeIsland.mmsArea.hourly.slice(0, 12).map((h, idx) => (
                    <div
                      key={`${h.timestamp}-${idx}`}
                      className="min-w-[96px] p-2.5 space-y-1 shrink-0"
                    >
                      <div className="text-xs font-semibold text-[#e6e9ee]">
                        <span dir="ltr" className="num">
                          {h.time || formatMvtTime(h.timestamp)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#7d8590] truncate font-sans">
                        {h.description || '—'}
                      </div>
                      <div className="text-sm font-semibold text-white">
                        <span dir="ltr" className="num">
                          {formatNumber(h.temperature, 0)}°C
                        </span>
                      </div>
                      <div className="text-[11px] text-[#8b949e]">
                        <span dir="ltr" className="inline-flex items-center gap-1 num">
                          {formatSpeed(h.wind_speed, speedUnit, 1)}
                          <WindArrow
                            deg={h.wind_direction}
                            className="h-2.5 w-2.5 text-[#89b4d9]"
                          />
                          {degToCompass(h.wind_direction)}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#89b4d9]">
                        <span dir="ltr" className="num">
                          {h.rain_probability ?? 0}% · {formatNumber(h.rain, 1)}mm
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Multi-Day MMS Outlook */}
            {activeIsland.mmsArea && activeIsland.mmsArea.daily.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#c9d1d9]">{t(lang, 'multiDayMms')}</h3>
                <div className="divide-y divide-[#1f242e] border border-[#242933] rounded-md bg-[#0f1217]">
                  {activeIsland.mmsArea.daily.map((d, idx) => (
                    <div
                      key={d.date || idx}
                      className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-[110px]">
                        <div className="inline-flex items-baseline gap-2">
                          <span className="font-medium text-[#f1f3f5]">
                            {isDv && d.time_dv ? (
                              <span className="font-dv text-sm">{d.time_dv}</span>
                            ) : (
                              d.time || formatShortDate(d.date)
                            )}
                          </span>
                          {d.is_today && (
                            <span className="text-[11px] text-[#58a6ff]">{t(lang, 'today')}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#7d8590] font-sans">
                          {d.description || '—'}
                        </div>
                      </div>
                      <div dir="ltr" className="flex items-center gap-4 num">
                        <span className="text-[#e6e9ee]">
                          {formatNumber(d.temp_min, 0)}° / {formatNumber(d.temp_max, 0)}°
                        </span>
                        <span className="text-[#eb9559]">
                          {formatSpeed(d.wind_max, speedUnit, 1)}{' '}
                          <span className="text-[10px] text-[#7d8590]">
                            {speedUnitLabel(speedUnit)}
                          </span>
                        </span>
                        <span className="text-[#89b4d9] min-w-[54px] text-right">
                          {formatNumber(d.rain, 1)} mm
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* =========================================================
              2. LOCAL 24-HOUR RAINFALL
             ========================================================= */}
          {visibleRainfall.length > 0 && (
            <section className="surface rounded-lg p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#f1f3f5]">
                  {t(lang, 'localRainfall')}
                </h3>
                <p className={`text-[11px] text-[#7d8590] mt-0.5 ${isDv ? 'font-dv text-xs' : ''}`}>
                  {isDv
                    ? met?.rainfall?.period_dv || met?.rainfall?.period || ''
                    : met?.rainfall?.period || ''}
                </p>
              </div>

              <div className="divide-y divide-[#1f242e] border border-[#242933] rounded bg-[#0f1217] px-3">
                {visibleRainfall.map((st) => {
                  const pct = Math.min(100, (st.rainfall / 50) * 100);
                  return (
                    <div key={st.id} className="py-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span
                          className={
                            isDv && st.name_dv
                              ? 'font-dv text-[14px] text-[#d0d7de]'
                              : 'text-[#d0d7de] font-sans'
                          }
                        >
                          {isDv && st.name_dv ? st.name_dv : st.name}
                        </span>
                        <span
                          dir="ltr"
                          className={`num font-semibold shrink-0 ${
                            st.rainfall >= 25
                              ? 'text-[#f07171]'
                              : st.rainfall >= 5
                                ? 'text-[#89b4d9]'
                                : 'text-[#8b949e]'
                          }`}
                        >
                          {formatNumber(st.rainfall, 1)} mm
                        </span>
                      </div>
                      <div className="h-1 w-full bg-[#1f242e] overflow-hidden">
                        <div
                          className={`h-full ${
                            st.rainfall >= 25 ? 'bg-[#d94848]' : 'bg-[#5c8fb8]'
                          }`}
                          style={{ width: `${Math.max(6, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
