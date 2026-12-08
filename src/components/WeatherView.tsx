import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import { api } from '../api/client';
import type {
  KaaniPoint,
  KaaniResponse,
  LangMode,
  MetAlert,
  MetArea,
  MetAviation,
  MetForecastResponse,
  MetResponse,
  TideStation,
} from '../types/api';
import {
  ICAO_NAMES,
  degToCompass,
  formatMvtTime,
  formatNumber,
  formatShortDate,
} from '../utils/format';
import { t } from '../utils/i18n';
import { AlertsBanner } from './AlertsBanner';

interface WeatherViewProps {
  kaani: KaaniResponse | null;
  met: MetResponse | null;
  lang: LangMode;
}

interface UnifiedIsland {
  id: string;
  label: string;
  labelDv?: string;
  atoll?: string;
  atollDv?: string;
  kaaniPoint?: KaaniPoint;
  mmsArea?: MetArea;
}

const KAANI_TO_MMS: Record<string, string> = {
  male: 'K.Male',
  kulhudhuffushi: 'HDH.Kulhudhuffushi',
  thinadhoo: 'GDH.Thinadhoo',
  'addu city': 'S.Hithadhoo',
};

function TideCurveCard({ tide, lang }: { tide: TideStation; lang: LangMode }) {
  const extremes = tide.extremes ?? [];
  const W = 340;
  const H = 104;
  const PAD_X = 14;
  const PAD_Y = 18;

  const { pathD, points, zeroY } = useMemo(() => {
    if (extremes.length < 2) return { pathD: '', points: [], zeroY: H / 2 };
    const times = extremes.map((e) => new Date(e.time).getTime());
    const minT = Math.min(...times);
    const maxT = Math.max(...times) || minT + 1;
    const levels = extremes.map((e) => e.level);
    const minL = Math.min(...levels, -0.6);
    const maxL = Math.max(...levels, 0.6);
    const spanL = maxL - minL || 1;

    const pts = extremes.map((e, i) => {
      const x = PAD_X + ((times[i] - minT) / (maxT - minT)) * (W - PAD_X * 2);
      const y = PAD_Y + ((maxL - e.level) / spanL) * (H - PAD_Y * 2);
      return { x, y, extreme: e };
    });

    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const midX = (p0.x + p1.x) / 2;
      d += ` C ${midX.toFixed(1)} ${p0.y.toFixed(1)}, ${midX.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    const zY = PAD_Y + ((maxL - 0) / spanL) * (H - PAD_Y * 2);
    return { pathD: d, points: pts, zeroY: zY };
  }, [extremes]);

  const residual = tide.latest?.residual;
  const residualAlert = residual !== undefined && Math.abs(residual) >= 0.15;

  return (
    <div className="surface rounded-lg p-3.5 sm:p-4 flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-[#f1f3f5] font-sans">{tide.name}</h4>
          <p className="text-[11px] text-[#7d8590]">
            <span dir="ltr" className="num">
              {tide.datum || 'MSL'} ·{' '}
              {tide.latest?.time ? `${formatMvtTime(tide.latest.time)} MVT` : 'Live gauge'}
            </span>
          </p>
        </div>
        {tide.latest && (
          <div className="text-end">
            <div className="text-base font-semibold text-[#f1f3f5]">
              <span dir="ltr" className="num">
                {tide.latest.level >= 0 ? '+' : ''}
                {tide.latest.level.toFixed(2)} m
              </span>
            </div>
            {residual !== undefined && (
              <div
                className={`inline-flex items-baseline gap-1.5 text-[11px] ${
                  residualAlert ? 'text-[#eb9559] font-medium' : 'text-[#7d8590]'
                }`}
              >
                <span>{t(lang, 'surge')}</span>
                <span dir="ltr" className="num">
                  {residual >= 0 ? '+' : ''}
                  {residual.toFixed(3)} m
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {pathD && (
        <div dir="ltr" className="rounded bg-[#0c1016] border border-[#20252f] p-2">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block">
            <line
              x1={0}
              y1={zeroY}
              x2={W}
              y2={zeroY}
              stroke="#2a313e"
              strokeDasharray="4 3"
              strokeWidth={1}
            />
            <text
              x={6}
              y={zeroY - 4}
              fill="#6e7681"
              fontSize="9"
              fontFamily="IBM Plex Sans, sans-serif"
            >
              0m MSL
            </text>
            <path d={pathD} fill="none" stroke="#5c8fb8" strokeWidth={1.8} strokeLinecap="round" />
            {points.map((pt, idx) => (
              <g key={idx}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={2.8}
                  fill={pt.extreme.type === 'high' ? '#89b4d9' : '#6e7681'}
                />
                {idx % 2 === 1 && (
                  <text
                    x={pt.x}
                    y={pt.extreme.type === 'high' ? pt.y - 7 : pt.y + 12}
                    textAnchor="middle"
                    fill="#8b949e"
                    fontSize="9"
                    fontFamily="IBM Plex Sans, sans-serif"
                  >
                    {pt.extreme.level.toFixed(2)}m
                  </text>
                )}
              </g>
            ))}
          </svg>
        </div>
      )}

      <div className="grid grid-cols-2 gap-px bg-[#242933] border border-[#242933] rounded overflow-hidden text-xs">
        <div className="bg-[#0f1217] p-2.5">
          <div className="text-[11px] text-[#7d8590]">{t(lang, 'nextHigh')}</div>
          <div className="text-sm font-semibold text-[#f1f3f5] mt-0.5">
            <span dir="ltr" className="num">
              {tide.next_high
                ? `${tide.next_high.level >= 0 ? '+' : ''}${tide.next_high.level.toFixed(2)} m`
                : '—'}
            </span>
          </div>
          <div className="text-[11px] text-[#7d8590]">
            <span dir="ltr" className="num">
              {tide.next_high ? formatMvtTime(tide.next_high.time, { withDate: true }) : '—'}
            </span>
          </div>
        </div>
        <div className="bg-[#0f1217] p-2.5">
          <div className="text-[11px] text-[#7d8590]">{t(lang, 'nextLow')}</div>
          <div className="text-sm font-semibold text-[#f1f3f5] mt-0.5">
            <span dir="ltr" className="num">
              {tide.next_low
                ? `${tide.next_low.level >= 0 ? '+' : ''}${tide.next_low.level.toFixed(2)} m`
                : '—'}
            </span>
          </div>
          <div className="text-[11px] text-[#7d8590]">
            <span dir="ltr" className="num">
              {tide.next_low ? formatMvtTime(tide.next_low.time, { withDate: true }) : '—'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function WeatherView({ kaani, met, lang }: WeatherViewProps) {
  const [forecastList, setForecastList] = useState<MetForecastResponse[]>([]);
  const [selectedIslandId, setSelectedIslandId] = useState<string>('K.Male');

  const [mmsSection, setMmsSection] = useState<
    'marine' | 'tides' | 'rainfall' | 'alerts' | 'aviation'
  >('marine');

  const [alertFilterLevel, setAlertFilterLevel] = useState<string>('all');
  const [alertActiveOnly, setAlertActiveOnly] = useState<boolean>(false);
  const [fetchedAlerts, setFetchedAlerts] = useState<MetAlert[] | null>(null);
  const [aviationData, setAviationData] = useState<MetAviation | null>(met?.aviation ?? null);
  const [aviationTab, setAviationTab] = useState<'metar' | 'taf' | 'synop' | 'sigmet'>('metar');
  const [rainSearch, setRainSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  useEffect(() => {
    const controller = new AbortController();
    api
      .getMetAlerts(
        {
          level: alertFilterLevel === 'all' ? null : alertFilterLevel,
          active: alertActiveOnly ? true : null,
          limit: 50,
        },
        controller.signal,
      )
      .then((res) => setFetchedAlerts(res.items))
      .catch(() => setFetchedAlerts(met?.alerts ?? []));
    return () => controller.abort();
  }, [alertFilterLevel, alertActiveOnly, met?.alerts]);

  useEffect(() => {
    if (met?.aviation) {
      setAviationData(met.aviation);
      return;
    }
    const controller = new AbortController();
    api
      .getMetAviation(controller.signal)
      .then(setAviationData)
      .catch(() => {});
    return () => controller.abort();
  }, [met?.aviation]);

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

      list.push({
        id: mms ? mms.island : `kaani:${pt.name}`,
        label: mms?.label || pt.name,
        labelDv: mms?.current?.location?.label_dv,
        atoll: mms?.current?.location?.atoll_name,
        atollDv: mms?.current?.location?.atoll_name_dv,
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
        atoll: a.current?.location?.atoll_name,
        atollDv: a.current?.location?.atoll_name_dv,
        mmsArea: a,
      });
    }

    return list;
  }, [kaani?.points, forecastList, met?.primary, met?.areas]);

  const activeIsland =
    unifiedIslands.find((i) => i.id === selectedIslandId) ?? unifiedIslands[0] ?? null;

  const displayedAlerts = fetchedAlerts ?? met?.alerts ?? [];

  const rainfallStations = useMemo(() => {
    const list = [...(met?.rainfall?.stations ?? [])];
    list.sort((a, b) => b.rainfall - a.rainfall);
    if (!rainSearch.trim()) return list;
    const q = rainSearch.trim().toLowerCase();
    return list.filter(
      (s) => s.name.toLowerCase().includes(q) || (s.name_dv && s.name_dv.includes(q)),
    );
  }, [met?.rainfall?.stations, rainSearch]);

  const maxRain = Math.max(...rainfallStations.map((s) => s.rainfall), 1);
  const aviationEntries = aviationData?.[aviationTab] ?? [];

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-6">
      {/* SECTION 1: UNIFIED ISLANDS WITH SCROLLABLE TABS */}
      <section className="surface rounded-lg overflow-hidden">
        <div className="flex items-baseline justify-between gap-3 px-4 pt-3.5 pb-2 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-[#f1f3f5]">{t(lang, 'islandsTitle')}</h2>
            <p className="text-xs text-[#7d8590]">{t(lang, 'islandsSubtitle')}</p>
          </div>
          <span className="inline-flex items-baseline gap-1.5 text-xs text-[#7d8590] shrink-0">
            <span dir="ltr" className="num">
              {unifiedIslands.length}
            </span>
            <span>{t(lang, 'locations')}</span>
          </span>
        </div>

        {/* Horizontal scrollable underlined island tabs */}
        <div
          role="tablist"
          aria-label="Select island"
          className="flex items-center gap-1 overflow-x-auto border-b border-[#242933] px-3 sm:px-4 no-scrollbar"
        >
          {unifiedIslands.map((isl) => {
            const isActive = isl.id === activeIsland?.id;
            const wind = isl.kaaniPoint?.current?.wind_speed_mph;
            const temp = isl.mmsArea?.current?.temperature;
            const displayLabel = lang === 'dv' && isl.labelDv ? isl.labelDv : isl.label;
            return (
              <button
                key={isl.id}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => setSelectedIslandId(isl.id)}
                className={`relative inline-flex items-baseline gap-2 px-3 py-2.5 text-xs whitespace-nowrap transition cursor-pointer border-b-2 -mb-px ${
                  isActive
                    ? 'border-[#f1f3f5] text-white font-semibold'
                    : 'border-transparent text-[#8b949e] hover:text-[#d0d7de]'
                }`}
              >
                <span className={lang === 'dv' && isl.labelDv ? 'font-dv text-[13px]' : 'font-sans'}>
                  {displayLabel}
                </span>
                {wind !== undefined && wind !== null ? (
                  <span dir="ltr" className="num text-[11px] text-[#7d8590]">
                    {Math.round(wind)} mph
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

        {activeIsland && (
          <div className="p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="space-y-1">
                <h3
                  className={
                    lang === 'dv' && activeIsland.labelDv
                      ? 'font-dv text-2xl text-[#f1f3f5]'
                      : 'text-lg font-semibold text-[#f1f3f5] font-sans'
                  }
                >
                  {lang === 'dv' && activeIsland.labelDv ? activeIsland.labelDv : activeIsland.label}
                </h3>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-[#7d8590]">
                  {(lang === 'dv' ? activeIsland.atollDv || activeIsland.atoll : activeIsland.atoll) && (
                    <span>
                      {lang === 'dv'
                        ? activeIsland.atollDv || activeIsland.atoll
                        : activeIsland.atoll}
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
                  {activeIsland.kaaniPoint?.latitude !== null &&
                    activeIsland.kaaniPoint?.latitude !== undefined &&
                    activeIsland.kaaniPoint?.longitude !== null &&
                    activeIsland.kaaniPoint?.longitude !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span dir="ltr" className="num">
                          {Math.abs(activeIsland.kaaniPoint.latitude).toFixed(2)}°
                          {activeIsland.kaaniPoint.latitude >= 0 ? 'N' : 'S'},{' '}
                          {activeIsland.kaaniPoint.longitude.toFixed(2)}°E
                        </span>
                      </>
                    )}
                </div>
              </div>
              {activeIsland.mmsArea?.current?.time && (
                <span dir="ltr" className="num text-[11px] text-[#6e7681]">
                  MMS {formatMvtTime(activeIsland.mmsArea.current.time, { withDate: true })} MVT
                </span>
              )}
            </div>

            {/* Key Metrics Grid — outer divs inherit RTL alignment, inner spans isolate LTR numerals */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#242933] border border-[#242933] rounded-md overflow-hidden">
              {activeIsland.kaaniPoint?.current && (
                <>
                  <div className="bg-[#0f1217] p-3">
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'windGusts')}</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.kaaniPoint.current.wind_speed_mph)}{' '}
                        <span className="text-xs font-normal text-[#7d8590]">mph</span>
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-[#eb9559]">
                      <span>{t(lang, 'gust')}</span>
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.kaaniPoint.current.wind_gust_mph)} mph ·{' '}
                        {degToCompass(activeIsland.kaaniPoint.current.wind_direction_deg)}
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#0f1217] p-3">
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'pressure')}</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.kaaniPoint.current.pressure_hpa, 1)}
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

              {!activeIsland.kaaniPoint?.current && activeIsland.mmsArea?.current && (
                <>
                  <div className="bg-[#0f1217] p-3">
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'wind')}</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {formatNumber(activeIsland.mmsArea.current.wind_speed, 1)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#7d8590]">
                      <span dir="ltr" className="num">
                        {degToCompass(activeIsland.mmsArea.current.wind_direction)} ·{' '}
                        {activeIsland.mmsArea.current.wind_direction ?? '—'}°
                      </span>
                    </div>
                  </div>
                  <div className="bg-[#0f1217] p-3">
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'cloudCover')}</div>
                    <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                      <span dir="ltr" className="num">
                        {activeIsland.mmsArea.current.satellite?.cloud !== undefined
                          ? `${Math.round(activeIsland.mmsArea.current.satellite.cloud * 100)}%`
                          : '—'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-[11px] text-[#7d8590]">
                      <span>{t(lang, 'convection')}</span>
                      <span dir="ltr" className="num">
                        {activeIsland.mmsArea.current.satellite?.deep_convection !== undefined
                          ? `${Math.round(activeIsland.mmsArea.current.satellite.deep_convection * 100)}%`
                          : '—'}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* 5-Day Cyclone Peak Gusts & Rain */}
            {activeIsland.kaaniPoint && activeIsland.kaaniPoint.daily.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <h4 className="font-semibold text-[#c9d1d9]">{t(lang, 'fiveDayOpenMeteo')}</h4>
                  <span className="inline-flex items-baseline gap-1.5 text-[11px] text-[#7d8590]">
                    <span>{t(lang, 'total')}</span>
                    <span dir="ltr" className="num">
                      {formatNumber(
                        activeIsland.kaaniPoint.daily.reduce(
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
                  {activeIsland.kaaniPoint.daily.map((d) => {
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
                            {Math.round(g)}
                            <span className="hidden sm:inline text-[10px] text-[#7d8590]"> mph</span>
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

            {/* 3-Hourly MMS Strip */}
            {activeIsland.mmsArea && activeIsland.mmsArea.hourly.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#c9d1d9]">{t(lang, 'hourlyMms')}</h4>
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
                        <span dir="ltr" className="num">
                          {formatNumber(h.wind_speed, 1)} {degToCompass(h.wind_direction)}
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
                <h4 className="text-xs font-semibold text-[#c9d1d9]">{t(lang, 'multiDayMms')}</h4>
                <div className="divide-y divide-[#1f242e] border border-[#242933] rounded-md bg-[#0f1217]">
                  {activeIsland.mmsArea.daily.map((d, idx) => (
                    <div
                      key={d.date || idx}
                      className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-[110px]">
                        <div className="inline-flex items-baseline gap-2">
                          <span className="font-medium text-[#f1f3f5]">
                            {lang === 'dv' && d.time_dv ? (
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
                        <span className="text-[#eb9559]">{formatNumber(d.wind_max, 1)}</span>
                        <span className="text-[#89b4d9] min-w-[54px] text-right">
                          {formatNumber(d.rain, 1)} mm
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 2: MMS MARINE, TIDES, RAINFALL, ALERTS & AVIATION */}
      <section className="surface rounded-lg overflow-hidden">
        <div className="px-4 pt-3.5 pb-2 sm:px-5">
          <h2 className="text-sm font-semibold text-[#f1f3f5]">{t(lang, 'mmsTitle')}</h2>
          <p className="text-xs text-[#7d8590]">{t(lang, 'mmsSubtitle')}</p>
        </div>

        <div
          role="tablist"
          aria-label="MMS weather sections"
          className="flex items-center gap-1 overflow-x-auto border-b border-[#242933] px-3 sm:px-4 no-scrollbar"
        >
          {(
            [
              { id: 'marine', label: t(lang, 'tabMarine'), count: met?.marine?.length },
              { id: 'tides', label: t(lang, 'tabTides'), count: met?.tides?.length },
              { id: 'rainfall', label: t(lang, 'tabRainfall'), count: met?.rainfall?.stations?.length },
              {
                id: 'alerts',
                label: t(lang, 'tabAlerts'),
                count: (met?.alerts ?? []).filter((a) => a.active).length,
              },
              { id: 'aviation', label: t(lang, 'tabAviation'), count: aviationData?.metar?.length },
            ] as const
          ).map((item) => {
            const active = mmsSection === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setMmsSection(item.id)}
                className={`inline-flex items-baseline gap-1.5 px-3 py-2.5 text-xs whitespace-nowrap transition cursor-pointer border-b-2 -mb-px ${
                  active
                    ? 'border-[#f1f3f5] text-white font-semibold'
                    : 'border-transparent text-[#8b949e] hover:text-[#d0d7de]'
                }`}
              >
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span dir="ltr" className="num text-[11px] text-[#7d8590]">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-5">
          {/* MARINE */}
          {mmsSection === 'marine' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {(met?.marine ?? []).map((m) => {
                const isDv = lang === 'dv';
                const weather = isDv ? m.weather_dv || m.weather_en : m.weather_en || m.weather_dv;
                const wind = isDv ? m.wind_dv || m.wind_en : m.wind_en || m.wind_dv;
                const sea = isDv ? m.sea_dv || m.sea_en : m.sea_en || m.sea_dv;
                const wave = isDv
                  ? m.wave_height_dv || m.wave_height_en
                  : m.wave_height_en || m.wave_height_dv;
                const advisory = isDv
                  ? m.advisory_dv || m.advisory_en
                  : m.advisory_en || m.advisory_dv;
                const hasAdvisory =
                  advisory &&
                  !['nil', 'nil.', 'none', 'ނެތް', 'ނެތް.'].includes(advisory.trim().toLowerCase());

                return (
                  <div
                    key={m.region}
                    className="rounded-md border border-[#242933] bg-[#0f1217] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-baseline justify-between gap-3 border-b border-[#20252f] pb-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#f1f3f5] font-sans">
                          {m.region}
                        </h3>
                        <p className="text-[11px] text-[#7d8590]">
                          <span dir="ltr" className="num">
                            {m.valid_from ? formatMvtTime(m.valid_from, { withDate: true }) : ''}
                            {m.valid_to ? ` – ${formatMvtTime(m.valid_to, { withDate: true })}` : ''}
                          </span>
                        </p>
                      </div>
                      <span
                        className={`text-xs font-medium text-[#c9d1d9] shrink-0 ${
                          isDv ? 'font-dv' : 'num'
                        }`}
                      >
                        {wave || '—'}
                      </span>
                    </div>

                    <dl className={`space-y-2 text-xs ${isDv ? 'font-dv text-[14px]' : ''}`}>
                      <div>
                        <dt className="text-[11px] text-[#7d8590]">{t(lang, 'weather')}</dt>
                        <dd className="text-[#d0d7de] mt-0.5">{weather || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[#7d8590]">{t(lang, 'wind')}</dt>
                        <dd className="text-[#d0d7de] mt-0.5">{wind || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[#7d8590]">{t(lang, 'seaState')}</dt>
                        <dd className="text-[#d0d7de] mt-0.5">{sea || '—'}</dd>
                      </div>
                      {hasAdvisory && (
                        <div className="rounded border border-[#c99b32]/40 bg-[#1a1811] p-2.5 text-[#e6c265]">
                          <dt className="text-[10px] font-semibold uppercase tracking-wider">
                            {t(lang, 'advisory')}
                          </dt>
                          <dd className="mt-0.5">{advisory}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                );
              })}
            </div>
          )}

          {/* TIDES */}
          {mmsSection === 'tides' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
              {(met?.tides ?? []).map((tide) => (
                <TideCurveCard key={tide.id} tide={tide} lang={lang} />
              ))}
            </div>
          )}

          {/* RAINFALL */}
          {mmsSection === 'rainfall' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className={`text-xs text-[#8b949e] ${lang === 'dv' ? 'font-dv text-sm' : ''}`}>
                  {lang === 'dv'
                    ? met?.rainfall?.period_dv || met?.rainfall?.period || ''
                    : met?.rainfall?.period || ''}
                </p>
                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 text-[#6e7681] absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={rainSearch}
                    onChange={(e) => setRainSearch(e.target.value)}
                    placeholder={t(lang, 'filterStation')}
                    className="w-full rounded border border-[#242933] bg-[#0f1217] ps-8 pe-3 py-1.5 text-xs text-[#e6e9ee] placeholder:text-[#6e7681] focus:border-[#58a6ff] focus:outline-none"
                  />
                </div>
              </div>

              <div className="divide-y divide-[#1f242e] max-h-[420px] overflow-y-auto pe-1">
                {rainfallStations.map((st) => {
                  const pct = Math.min(100, (st.rainfall / maxRain) * 100);
                  return (
                    <div key={st.id} className="py-2 space-y-1">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span
                          className={
                            lang === 'dv' && st.name_dv
                              ? 'font-dv text-[14px] text-[#d0d7de]'
                              : 'text-[#d0d7de] truncate font-sans'
                          }
                        >
                          {lang === 'dv' && st.name_dv ? st.name_dv : st.name}
                        </span>
                        <span
                          dir="ltr"
                          className={`num font-medium shrink-0 ${
                            st.rainfall >= 25
                              ? 'text-[#f07171]'
                              : st.rainfall >= 5
                                ? 'text-[#89b4d9]'
                                : 'text-[#7d8590]'
                          }`}
                        >
                          {formatNumber(st.rainfall, 1)} mm
                        </span>
                      </div>
                      <div className="h-1 w-full bg-[#1f242e] overflow-hidden">
                        <div
                          className={`h-full ${
                            st.rainfall >= 25
                              ? 'bg-[#d94848]'
                              : st.rainfall > 0
                                ? 'bg-[#5c8fb8]'
                                : 'bg-transparent'
                          }`}
                          style={{ width: `${st.rainfall > 0 ? Math.max(5, pct) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ALERTS */}
          {mmsSection === 'alerts' && (
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center rounded border border-[#242933] bg-[#0f1217] p-0.5 overflow-x-auto">
                  {(['all', 'white', 'yellow', 'orange', 'red'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setAlertFilterLevel(lvl)}
                      className={`rounded-sm px-2.5 py-1 capitalize transition cursor-pointer ${
                        alertFilterLevel === lvl
                          ? 'bg-[#222834] text-white font-medium'
                          : 'text-[#8b949e] hover:text-[#e6e9ee]'
                      }`}
                    >
                      {lvl === 'all' ? t(lang, 'all') : lvl}
                    </button>
                  ))}
                </div>
                <label className="inline-flex items-center gap-2 text-[#9aa4b2] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alertActiveOnly}
                    onChange={(e) => setAlertActiveOnly(e.target.checked)}
                    className="accent-[#58a6ff]"
                  />
                  {t(lang, 'activeOnly')}
                </label>
              </div>

              {displayedAlerts.length > 0 ? (
                <AlertsBanner
                  alerts={displayedAlerts}
                  lang={lang}
                  capturedAt={met?.captured_at}
                />
              ) : (
                <div className="rounded border border-[#20252f] bg-[#0f1217] p-4 text-xs text-[#8b949e]">
                  {t(lang, 'noAlertsRecorded')}
                </div>
              )}
            </div>
          )}

          {/* AVIATION */}
          {mmsSection === 'aviation' && (
            <div className="space-y-3">
              <div
                dir="ltr"
                className="flex items-center rounded border border-[#242933] bg-[#0f1217] p-0.5 w-fit text-xs"
              >
                {(['metar', 'taf', 'synop', 'sigmet'] as const).map((tabKey) => {
                  const count = aviationData?.[tabKey]?.length ?? 0;
                  return (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setAviationTab(tabKey)}
                      className={`rounded-sm px-2.5 py-1 uppercase num text-[11px] transition cursor-pointer ${
                        aviationTab === tabKey
                          ? 'bg-[#222834] text-white font-semibold'
                          : 'text-[#8b949e] hover:text-[#e6e9ee]'
                      }`}
                    >
                      {tabKey} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                {aviationEntries.length === 0 ? (
                  <div className="rounded border border-[#20252f] bg-[#0f1217] p-6 text-center text-xs text-[#7d8590]">
                    {t(lang, 'noBulletins')}
                  </div>
                ) : (
                  aviationEntries.map((entry, idx) => {
                    const key = `${aviationTab}-${entry.station}-${idx}`;
                    const stationLabel = entry.station ? ICAO_NAMES[entry.station] : null;
                    return (
                      <div
                        key={key}
                        dir="ltr"
                        className="rounded border border-[#20252f] bg-[#0c1016] p-3 space-y-1.5 text-left"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-baseline gap-2">
                            <span className="font-semibold text-[#f1f3f5] num">
                              {entry.station || 'N/A'}
                            </span>
                            {stationLabel && (
                              <span className="text-[#8b949e] font-sans">{stationLabel}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            {entry.issued_at && (
                              <span className="num text-[11px] text-[#6e7681]">
                                {formatMvtTime(entry.issued_at)} MVT
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopy(key, entry.text)}
                              className="rounded p-1 text-[#7d8590] hover:bg-[#1f242e] hover:text-white transition cursor-pointer"
                              title="Copy bulletin"
                            >
                              {copiedId === key ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                        <pre className="font-code text-[12px] leading-relaxed text-[#c9d1d9] whitespace-pre-wrap break-words">
                          {entry.text}
                        </pre>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
