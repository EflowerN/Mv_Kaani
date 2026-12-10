import { Suspense, lazy, memo, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Loader2, LocateFixed, MapPin, Navigation, Wind } from 'lucide-react';
import type {
  KaaniPoint,
  KaaniResponse,
  KaaniTrackPoint,
  LangMode,
  SpeedUnit,
} from '../types/api';
import {
  convertTextUnits,
  degToCompass,
  formatMvtTime,
  formatNumber,
  formatShortDate,
  formatSpeed,
  haversineKm,
  speedUnitLabel,
} from '../utils/format';
import { t } from '../utils/i18n';
import type { LocationStatus, UserLocation } from '../utils/location';
import { distanceTarget, isMale, malePoint, nearestCity } from '../utils/stations';
import {
  WIND_COLOR_STOPS,
  WIND_SCALE_MAX_KMH,
  frameKeyFor,
  loadWindFrame,
  loadWindIndex,
  type WindGrid,
  type WindIndex,
} from '../utils/windField';
import { ATOLL_WIND_BANDS, atollMaxWinds } from '../utils/atollSeverity';
import { ErrorBoundary } from './ErrorBoundary';
import { FallbackTrackSvg } from './FallbackTrackSvg';
import type { MapLibreCanvasHandle } from './MapLibreMapCanvas';
import { stationWinds } from '../utils/stationWind';
import { WindArrow } from './WindArrow';

// Lazy-load MapLibre GL JS only when WebGL2 is actually available.
// On iOS Lockdown Mode (where WebGL2 & JIT are disabled), MapLibre is never downloaded or parsed.
const LazyMapLibreCanvas = lazy(() => import('./MapLibreMapCanvas'));

interface CycloneTrackMapProps {
  kaani: KaaniResponse | null;
  lang: LangMode;
  speedUnit: SpeedUnit;
  now: number;
  selectedDay: number | null;
  /** Moment picked on the track line (or a selected day's fix); null means now */
  selectedTime: number | null;
  onSelectDay: (day: number) => void;
  onSelectTime: (time: number) => void;
  /** The reader's position, once they've shared it: their nearest city becomes the station */
  userLocation: UserLocation | null;
  locationStatus: LocationStatus;
  /** Ask for the reader's position (the browser prompts the first time) */
  onLocate: () => void;
}

const ZOOM_EARTH_URL =
  'https://zoom.earth/places/maldives/male/#overlays=labels:off,lines:off';

// Wind heatmap + particles are switched off for now: the GFS winds don't match our own
// forecast. The hourly data still loads because the atoll colours use it.
const WIND_LAYER_ENABLED = false;
const WIND_KEY = 'mv-kaani-wind';
// Re-check for a newer hourly build of the wind data
const WIND_INDEX_REFRESH_MS = 30 * 60 * 1000;
const KMH_PER_MPH = 1.609344;

const WIND_GRADIENT = `linear-gradient(to right, ${WIND_COLOR_STOPS.map(
  ([kmh, [r, g, b]]) => `rgb(${r},${g},${b}) ${(kmh / WIND_SCALE_MAX_KMH) * 100}%`,
).join(', ')})`;

function readWindPref(): boolean {
  try {
    return localStorage.getItem(WIND_KEY) !== '0';
  } catch {
    return true;
  }
}

function WindLegend({
  grid,
  model,
  missing,
  speedUnit,
  lang,
}: {
  grid: WindGrid | null;
  model: string | undefined;
  missing: boolean;
  speedUnit: SpeedUnit;
  lang: LangMode;
}) {
  const ticks = speedUnit === 'kmph' ? [0, 40, 80, 120, 160] : [0, 25, 50, 75, 100];
  const toKmh = (n: number) => (speedUnit === 'kmph' ? n : n * KMH_PER_MPH);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[#242933] bg-[#0f1217] px-4 py-2 text-[11px] text-[#8b949e]">
      <div dir="ltr" className="w-44 shrink-0">
        <div className="h-1.5 rounded-full" style={{ background: WIND_GRADIENT }} />
        <div className="relative mt-0.5 h-3.5 num text-[10px] text-[#7d8590]">
          {ticks.map((n) => (
            <span
              key={n}
              className="absolute -translate-x-1/2"
              style={{ left: `${Math.min(100, (toKmh(n) / WIND_SCALE_MAX_KMH) * 100)}%` }}
            >
              {n}
            </span>
          ))}
        </div>
      </div>
      <span dir="ltr" className="-ms-1 text-[10px] text-[#7d8590]">
        {speedUnitLabel(speedUnit)}
      </span>
      <span>
        {missing ? (
          t(lang, 'windNoData')
        ) : (
          <>
            {t(lang, 'windModel')}
            {grid && (
              <>
                {' · '}
                <span dir="ltr" className="num text-[#c9d1d9]">
                  {formatMvtTime(grid.time, { withDate: true })}
                </span>
              </>
            )}
            {` · ${model ? `${model} via ` : ''}Open-Meteo`}
          </>
        )}
      </span>
    </div>
  );
}

function supportsWebGL2(): boolean {
  try {
    if (typeof window === 'undefined' || !('WebGL2RenderingContext' in window)) {
      return false;
    }
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

// Uses the reader's position for the station and the distance; Malé until it's pressed
function LocateButton({
  lang,
  status,
  onLocate,
}: {
  lang: LangMode;
  status: LocationStatus;
  onLocate: () => void;
}) {
  const failed = status === 'denied' || status === 'unavailable';
  const label = t(
    lang,
    status === 'denied' ? 'locationBlocked' : status === 'unavailable' ? 'locationUnavailable' : 'myLocation',
  );
  return (
    <button
      type="button"
      onClick={onLocate}
      disabled={status === 'locating'}
      aria-pressed={status === 'located'}
      title={status === 'denied' ? t(lang, 'locationBlockedHint') : label}
      aria-label={label}
      className={`inline-flex items-center gap-1 rounded border px-2 py-1 transition cursor-pointer disabled:cursor-wait ${
        status === 'located'
          ? 'border-[#38bdf8]/60 bg-[#38bdf8]/10 text-white'
          : failed
            ? 'border-[#d9a336]/50 bg-[#1b1810] text-[#f0d28a]'
            : 'border-[#242933] bg-[#0f1217] text-[#9aa4b2] hover:text-white'
      }`}
    >
      {status === 'locating' ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Navigation className="h-3.5 w-3.5" />
      )}
      {/* A failure stays readable on phones too, since the title tooltip never shows there */}
      <span className={`${failed ? '' : 'hidden sm:inline'} ${lang === 'dv' ? 'font-dv' : ''}`}>
        {label}
      </span>
    </button>
  );
}

export const CycloneTrackMap = memo(function CycloneTrackMap({
  kaani,
  lang,
  speedUnit,
  now,
  selectedDay,
  selectedTime,
  onSelectDay,
  onSelectTime,
  userLocation,
  locationStatus,
  onLocate,
}: CycloneTrackMapProps) {
  const [selectedStation, setSelectedStation] = useState<string | null>(null);
  const [useFallbackMap, setUseFallbackMap] = useState<boolean>(() => !supportsWebGL2());
  const mapHandleRef = useRef<MapLibreCanvasHandle | null>(null);

  // Model winds for the selected moment (or now), from the hourly files built at deploy time
  const [windEnabled, setWindEnabled] = useState(readWindPref);
  const winds = useMemo(
    () => windEnabled && selectedTime === null && kaani && !kaani.stale
      ? stationWinds(kaani.points)
      : [],
    [kaani, selectedTime, windEnabled],
  );
  const [windIndex, setWindIndex] = useState<WindIndex | null>(null);
  const [windGrid, setWindGrid] = useState<WindGrid | null>(null);
  const windKey = windIndex ? frameKeyFor(windIndex, selectedTime ?? now) : null;
  // Atoll colours come from the same hourly wind frame, so they follow the selected moment
  const atollWinds = useMemo(() => (windKey && windGrid ? atollMaxWinds(windGrid) : {}), [windKey, windGrid]);
  const hasAtollWinds = Object.keys(atollWinds).length > 0;

  useEffect(() => {
    if (useFallbackMap) return;
    const controller = new AbortController();
    const load = () => loadWindIndex(controller.signal).then((idx) => idx && setWindIndex(idx));
    load();
    const timer = setInterval(load, WIND_INDEX_REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [useFallbackMap]);

  useEffect(() => {
    // Loaded even with the wind layer off: the atoll colours need it (~12 KB per hour)
    if (!windIndex || !windKey) {
      setWindGrid(null);
      return;
    }
    let cancelled = false;
    // Keep showing the previous hour until the new one arrives
    loadWindFrame(windIndex, windKey).then((grid) => {
      if (!cancelled && grid) setWindGrid(grid);
    });
    return () => {
      cancelled = true;
    };
  }, [windIndex, windKey]);

  const toggleWind = () => {
    setWindEnabled((prev) => {
      try {
        localStorage.setItem(WIND_KEY, prev ? '0' : '1');
      } catch {
        // not persisted; still applies for this visit
      }
      return !prev;
    });
  };

  const storm = kaani?.storm ?? null;
  const track = useMemo(
    () =>
      (storm?.track ?? []).filter(
        (pt): pt is KaaniTrackPoint & { lat: number; lon: number; day: number } =>
          pt.lat !== null && pt.lon !== null && pt.day !== null,
      ),
    [storm],
  );

  const activeDay = selectedDay ?? storm?.current?.day ?? track[0]?.day ?? null;
  const activeTrackPoint = track.find((pt) => pt.day === activeDay) ?? track[0] ?? null;
  const activeNote = activeDay !== null ? storm?.day_notes?.[String(activeDay)] : undefined;

  const nearestStation = useMemo(
    () => (userLocation && kaani?.points ? nearestCity(kaani.points, userLocation) : null),
    [userLocation, kaani],
  );

  // A fresh "my location" replaces whatever city was picked by hand
  useEffect(() => {
    if (userLocation) setSelectedStation(null);
  }, [userLocation]);

  // A city picked on the map or in the list wins; otherwise the reader's nearest, then Malé
  const activeStation: KaaniPoint | null = useMemo(() => {
    const points = kaani?.points ?? [];
    if (!points.length) return null;
    const fallback = nearestStation ?? malePoint(points) ?? points[0];
    if (!selectedStation) return fallback;
    return points.find((p) => p.name === selectedStation) ?? fallback;
  }, [kaani, selectedStation, nearestStation]);

  const distanceTo = distanceTarget(kaani?.points ?? [], activeStation?.name ?? null);
  const distanceCity = activeStation && !isMale(activeStation.name) ? activeStation.name : null;
  const distKm = activeTrackPoint
    ? haversineKm(activeTrackPoint.lat, activeTrackPoint.lon, distanceTo.lat, distanceTo.lon)
    : null;
  const distMiles = distKm !== null ? distKm * 0.621371 : null;
  const peakDays = new Set(storm?.peak ?? []);

  const fallbackSvg = (
    <FallbackTrackSvg
      storm={storm}
      stationWinds={winds}
      points={kaani?.points ?? []}
      speedUnit={speedUnit}
      now={now}
      activeDay={activeDay}
      activeStationName={activeStation?.name ?? null}
      onSelectDay={onSelectDay}
      onSelectStation={setSelectedStation}
    />
  );

  return (
    <section className="surface rounded-lg overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5 border-b border-[#242933] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2 className="text-xs font-semibold leading-tight text-[#f1f3f5] sm:text-sm">
            {t(lang, 'trackTitle')}
          </h2>
          {storm?.updated && (
            <span className="inline-flex items-baseline gap-1.5 text-[11px] text-[#7d8590] sm:text-xs">
              <span>{t(lang, 'updated')}</span>
              <span dir="ltr" className="num">
                {formatMvtTime(storm.updated, { withDate: true })}
              </span>
            </span>
          )}
        </div>

        {/* Map actions */}
        <div className="flex shrink-0 items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={toggleWind}
            aria-pressed={windEnabled}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 transition cursor-pointer ${
              windEnabled
                ? 'border-[#3b82f6]/60 bg-[#3b82f6]/15 text-white'
                : 'border-[#242933] bg-[#0f1217] text-[#9aa4b2] hover:text-white'
            }`}
            title={t(lang, 'stationWind')}
            aria-label={t(lang, 'stationWind')}
          >
            <Wind className="h-3.5 w-3.5" />
            <span className={`hidden sm:inline ${lang === 'dv' ? 'font-dv' : ''}`}>{t(lang, 'stationWind')}</span>
          </button>
          <LocateButton lang={lang} status={locationStatus} onLocate={onLocate} />
          {!useFallbackMap && (
            <button
              type="button"
              onClick={() => mapHandleRef.current?.resetView()}
              className="inline-flex items-center gap-1 rounded border border-[#242933] bg-[#0f1217] px-2 py-1 text-[#9aa4b2] hover:text-white transition cursor-pointer"
              title={t(lang, 'resetView')}
            >
              <LocateFixed className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t(lang, 'resetView')}</span>
            </button>
          )}

          <a
            href={ZOOM_EARTH_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border border-[#242933] bg-[#0f1217] px-2 py-1 text-[#9aa4b2] hover:text-white transition font-sans"
            title="Open satellite view"
          >
            <span className="hidden sm:inline">Satellite view</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Satellite Map (or zero-WebGL SVG Fallback) + Briefing Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="relative lg:col-span-8 bg-[#0c1016] border-b lg:border-b-0 lg:border-e border-[#242933] flex flex-col">
          {useFallbackMap ? (
            fallbackSvg
          ) : (
            <ErrorBoundary fallback={fallbackSvg}>
              <Suspense fallback={fallbackSvg}>
                <LazyMapLibreCanvas
                  ref={mapHandleRef}
                  storm={storm}
                  points={kaani?.points ?? []}
                  speedUnit={speedUnit}
                  now={now}
                  activeDay={activeDay}
                  activeStationName={activeStation?.name ?? null}
                  selectedTime={selectedTime}
                  stationWinds={winds}
                  wind={WIND_LAYER_ENABLED && windKey ? windGrid : null}
                  windEnabled={WIND_LAYER_ENABLED && windEnabled}
                  atollWinds={atollWinds}
                  onSelectDay={onSelectDay}
                  onSelectTime={onSelectTime}
                  onSelectStation={setSelectedStation}
                  onFallback={() => setUseFallbackMap(true)}
                />
              </Suspense>
            </ErrorBoundary>
          )}

          {WIND_LAYER_ENABLED && !useFallbackMap && windIndex && windEnabled && (
            <WindLegend
              grid={windGrid}
              model={windIndex.model}
              missing={!windKey}
              speedUnit={speedUnit}
              lang={lang}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#242933] bg-[#0f1217] px-4 py-2 text-[11px] text-[#8b949e]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-white" />
                {t(lang, 'currentPosition')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#f97316]" />
                {t(lang, 'forecastTrack')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#ef4444]" />
                {t(lang, 'peakImpact')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-3.5 border border-[#fdba74]/80 bg-[#f97316]/30" />
                {t(lang, 'uncertaintyCone')}
              </span>
              {windEnabled && (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <Wind aria-hidden="true" className="h-3.5 w-3.5 text-cyan-200" />
                  {selectedTime !== null ? t(lang, 'windCurrentOnly')
                    : kaani?.stale ? `${t(lang, 'stationWind')} · ${t(lang, 'staleSnapshot')}`
                    : !winds.length ? t(lang, 'windNoData') : t(lang, 'windFlowLegend')}
                  {winds.length > 0 && kaani?.captured_at && (
                    <span dir="ltr" className="num">· {formatMvtTime(kaani.captured_at, { withDate: true })} MVT</span>
                  )}
                </span>
              )}
              {!useFallbackMap && hasAtollWinds && (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{t(lang, 'atollWind')}:</span>
                  {ATOLL_WIND_BANDS.map((band, i) => {
                    const next = ATOLL_WIND_BANDS[i + 1];
                    const fmt = (kmh: number) => formatSpeed(kmh / 1.609344, speedUnit, 0);
                    return (
                      <span key={band.minKmh} className="inline-flex items-center gap-1">
                        <span
                          className="h-2 w-3 rounded-sm border"
                          style={{ borderColor: band.color, background: `${band.color}55` }}
                        />
                        <span dir="ltr" className="num">
                          {next ? `${fmt(band.minKmh)}–${fmt(next.minKmh - 1)}` : `${fmt(band.minKmh)}+`}
                        </span>
                      </span>
                    );
                  })}
                  <span className="text-[#6e7681]">
                    {speedUnitLabel(speedUnit)} · {windIndex?.model ?? 'model'}
                  </span>
                </span>
              )}
            </div>
            {storm?.crossing_opens && storm?.crossing_closes && (
              <span className="inline-flex items-baseline gap-1.5">
                <span>{t(lang, 'crossingWindow')}:</span>
                <strong dir="ltr" className="font-semibold text-[#e6e9ee] num">
                  Dec {new Date(storm.crossing_opens).getDate()}–
                  {new Date(storm.crossing_closes).getDate()}
                </strong>
              </span>
            )}
          </div>
        </div>

        {/* Side Inspector */}
        <div className="lg:col-span-4 flex flex-col divide-y divide-[#242933] bg-[#13161b]">
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[#d0d7de]">
                {t(lang, 'trackBriefing')}
              </span>
              {activeTrackPoint && (
                <span dir="ltr" className="text-xs text-[#7d8590] num">
                  {activeTrackPoint.lat.toFixed(1)}°N, {activeTrackPoint.lon.toFixed(1)}°E
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1">
              {track.map((pt) => {
                const isSelected = pt.day === activeDay;
                const isPeak = peakDays.has(pt.day);
                return (
                  <button
                    key={pt.day}
                    type="button"
                    dir="ltr"
                    onClick={() => onSelectDay(pt.day)}
                    className={`rounded px-2.5 py-1 text-xs font-medium num transition cursor-pointer border ${
                      isSelected
                        ? isPeak
                          ? 'bg-[#d94848]/15 border-[#d94848]/60 text-white'
                          : 'bg-[#222834] border-[#586375] text-white'
                        : 'bg-[#0f1217] border-[#242933] text-[#8b949e] hover:text-[#e6e9ee] hover:border-[#363e4d]'
                    }`}
                  >
                    Dec {pt.day}
                  </button>
                );
              })}
            </div>

            {activeTrackPoint && (
              <div className="grid grid-cols-2 gap-px bg-[#242933] border border-[#242933] rounded-md overflow-hidden">
                <div className="bg-[#0f1217] p-3">
                  <div className="text-[11px] text-[#7d8590]">
                    {distanceCity ? (
                      <>
                        {t(lang, 'distanceTo')}{' '}
                        <span dir="ltr" className="font-sans">
                          {distanceCity}
                        </span>
                      </>
                    ) : (
                      t(lang, 'distanceToMale')
                    )}
                  </div>
                  <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {speedUnit === 'kmph'
                        ? distKm !== null
                          ? `${Math.round(distKm)} km`
                          : '—'
                        : distMiles !== null
                          ? `${Math.round(distMiles)} mi`
                          : '—'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6e7681]">
                    <span dir="ltr" className="num">
                      {speedUnit === 'kmph'
                        ? distMiles !== null
                          ? `${Math.round(distMiles)} mi`
                          : ''
                        : distKm !== null
                          ? `${Math.round(distKm)} km`
                          : ''}
                    </span>
                  </div>
                </div>
                <div className="bg-[#0f1217] p-3">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'coneRadius')}</div>
                  <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      ±{formatNumber(activeTrackPoint.uncertainty_deg, 2)}°
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6e7681]">
                    <span dir="ltr" className="num">
                      ~±{Math.round((activeTrackPoint.uncertainty_deg ?? 0) * 111)} km
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeNote && (
              <div className="space-y-1.5 pt-0.5">
                <p
                  className={
                    lang === 'dv' && activeNote.dv
                      ? 'font-dv text-[15px] text-[#e6e9ee]'
                      : 'text-[13px] leading-relaxed text-[#d0d7de]'
                  }
                >
                  {convertTextUnits(
                    lang === 'dv' ? activeNote.dv || activeNote.en : activeNote.en || activeNote.dv,
                    speedUnit,
                  )}
                </p>
              </div>
            )}
          </div>

          {activeStation && (
            <div className="p-4 sm:p-5 space-y-3.5 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'islandConditions')}</div>
                  <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-[#f1f3f5] font-sans">
                    {activeStation.name}
                    {activeStation === nearestStation && (
                      <span className="inline-flex items-center gap-1 rounded bg-[#38bdf8]/10 px-1.5 py-0.5 text-[10px] font-medium text-[#7dd3fc]">
                        <MapPin className="h-3 w-3" />
                        <span className={lang === 'dv' ? 'font-dv' : ''}>{t(lang, 'nearYou')}</span>
                      </span>
                    )}
                  </h3>
                </div>
                <select
                  aria-label="Select tracked island"
                  value={activeStation.name}
                  onChange={(e) => setSelectedStation(e.target.value)}
                  className="rounded border border-[#2a303c] bg-[#0f1217] px-2.5 py-1 text-xs font-sans text-[#d0d7de] focus:border-[#58a6ff] focus:outline-none"
                >
                  {(kaani?.points ?? []).map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-px bg-[#242933] border border-[#242933] rounded-md overflow-hidden">
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'wind')}</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {formatSpeed(activeStation.current?.wind_speed_mph, speedUnit)}{' '}
                      {speedUnitLabel(speedUnit)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-1 text-[11px] text-[#8b949e]">
                    <span>{t(lang, 'gust')}</span>
                    <span dir="ltr" className="num">
                      {formatSpeed(activeStation.current?.wind_gust_mph, speedUnit)}
                    </span>
                  </div>
                </div>
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'bearing')}</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="inline-flex items-center gap-1.5 num">
                      <WindArrow
                        deg={activeStation.current?.wind_direction_deg}
                        className="h-3.5 w-3.5 text-[#89b4d9]"
                      />
                      {degToCompass(activeStation.current?.wind_direction_deg)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8b949e]">
                    <span dir="ltr" className="num">
                      {activeStation.current?.wind_direction_deg ?? '—'}°
                    </span>
                  </div>
                </div>
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'pressure')}</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {formatNumber(activeStation.current?.pressure_hpa, 1)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8b949e] font-sans">hPa</div>
                </div>
              </div>

              {activeStation.daily.length > 0 && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between text-[11px] text-[#7d8590]">
                    <span>{t(lang, 'fiveDayGustRain')}</span>
                    <span dir="ltr" className="font-sans">
                      {speedUnitLabel(speedUnit)} · mm
                    </span>
                  </div>
                  <div className="divide-y divide-[#1e232c]">
                    {activeStation.daily.map((d) => {
                      const gustMph = d.wind_gust_max_mph ?? 0;
                      const rain = d.precipitation_sum_mm ?? 0;
                      const gustPct = Math.min(100, (gustMph / 65) * 100);
                      return (
                        <div
                          key={d.date}
                          className="grid grid-cols-12 items-center gap-2 py-1.5 text-xs"
                        >
                          <span className="col-span-4 truncate text-[#8b949e]">
                            <span dir="ltr" className="num">
                              {formatShortDate(d.date)}
                            </span>
                          </span>
                          <div className="col-span-4 h-1.5 rounded-sm bg-[#1f242e] overflow-hidden">
                            <div
                              className={`h-full ${
                                gustMph >= 45
                                  ? 'bg-[#d94848]'
                                  : gustMph >= 30
                                    ? 'bg-[#d97736]'
                                    : 'bg-[#5c8fb8]'
                              }`}
                              style={{ width: `${Math.max(8, gustPct)}%` }}
                            />
                          </div>
                          <span className="col-span-4 text-end text-[11px] text-[#d0d7de]">
                            <span dir="ltr" className="num">
                              {formatSpeed(gustMph, speedUnit, 0)} ·{' '}
                              <span className="text-[#89b4d9]">{formatNumber(rain, 1)}</span>
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
});
