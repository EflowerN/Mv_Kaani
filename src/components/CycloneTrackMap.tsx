import { Suspense, lazy, memo, useMemo, useRef, useState } from 'react';
import { ExternalLink, LocateFixed } from 'lucide-react';
import type { KaaniPoint, KaaniResponse, KaaniTrackPoint, LangMode, SpeedUnit } from '../types/api';
import {
  convertTextUnits,
  degToCompass,
  formatMvtTime,
  formatNumber,
  formatShortDate,
  formatSpeed,
  haversineKm,
  severityColor,
  speedUnitLabel,
} from '../utils/format';
import { t } from '../utils/i18n';
import { ErrorBoundary } from './ErrorBoundary';
import { FallbackTrackSvg } from './FallbackTrackSvg';
import type { MapLibreCanvasHandle } from './MapLibreMapCanvas';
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
  onSelectDay: (day: number) => void;
}

const MALE_LAT = 4.175;
const MALE_LON = 73.509;
const ZOOM_EARTH_URL =
  'https://zoom.earth/places/maldives/male/#overlays=labels:off,lines:off';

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

export const CycloneTrackMap = memo(function CycloneTrackMap({
  kaani,
  lang,
  speedUnit,
  now,
  selectedDay,
  onSelectDay,
}: CycloneTrackMapProps) {
  const [selectedStation, setSelectedStation] = useState<string | null>(null);
  const [useFallbackMap, setUseFallbackMap] = useState<boolean>(() => !supportsWebGL2());
  const mapHandleRef = useRef<MapLibreCanvasHandle | null>(null);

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
  const activeWeekDay =
    activeDay !== null ? storm?.week?.find((w) => w.day === activeDay) : undefined;

  const activeStation: KaaniPoint | null = useMemo(() => {
    if (!kaani?.points?.length) return null;
    if (!selectedStation) return kaani.points[0] ?? null;
    return kaani.points.find((p) => p.name === selectedStation) ?? kaani.points[0] ?? null;
  }, [kaani, selectedStation]);

  const distKm = activeTrackPoint
    ? haversineKm(activeTrackPoint.lat, activeTrackPoint.lon, MALE_LAT, MALE_LON)
    : null;
  const distMiles = distKm !== null ? distKm * 0.621371 : null;
  const peakDays = new Set(storm?.peak ?? []);

  const fallbackSvg = (
    <FallbackTrackSvg
      storm={storm}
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
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#242933] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="text-sm font-semibold text-[#f1f3f5]">{t(lang, 'trackTitle')}</h2>
          {storm?.updated && (
            <span className="inline-flex items-baseline gap-1.5 text-xs text-[#7d8590]">
              <span>{t(lang, 'updated')}</span>
              <span dir="ltr" className="num">
                {formatMvtTime(storm.updated, { withDate: true })} MVT
              </span>
            </span>
          )}
        </div>

        {/* Map actions */}
        <div className="flex items-center gap-1.5 text-xs">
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
            title="Open live satellite on Zoom Earth"
          >
            <span className="hidden sm:inline">Zoom Earth</span>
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
                  onSelectDay={onSelectDay}
                  onSelectStation={setSelectedStation}
                  onFallback={() => setUseFallbackMap(true)}
                />
              </Suspense>
            </ErrorBoundary>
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
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'distanceToMale')}</div>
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
                {activeWeekDay && (
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="inline-flex items-baseline gap-1.5 text-[#8b949e]">
                      <span className={lang === 'dv' ? 'font-dv text-[#9aa4b2]' : ''}>
                        {lang === 'dv' ? activeWeekDay.weekday_dv : activeWeekDay.weekday_en}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr" className="num">
                        Dec {activeWeekDay.day}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-baseline gap-1.5 font-semibold ${severityColor(activeWeekDay.severity).text}`}
                    >
                      <span>{t(lang, 'severity')}</span>
                      <span dir="ltr" className="num">
                        {activeWeekDay.severity}/100
                      </span>
                    </span>
                  </div>
                )}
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
                  <h3 className="text-sm font-semibold text-[#f1f3f5] font-sans">
                    {activeStation.name}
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
