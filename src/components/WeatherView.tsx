import { useEffect, useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { api } from '../api/client';
import type {
  KaaniPoint,
  KaaniResponse,
  LangMode,
  MetAlert,
  MetArea,
  MetAviation,
  MetForecastResponse,
  MetMarine,
  MetResponse,
  RainfallStation,
  SpeedUnit,
  TideStation,
} from '../types/api';
import {
  ICAO_NAMES,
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
import { AlertsBanner } from './AlertsBanner';
import { LiveStreamsSection } from './LiveStreamsSection';
import { WindArrow } from './WindArrow';

interface WeatherViewProps {
  kaani: KaaniResponse | null;
  met: MetResponse | null;
  lang: LangMode;
  speedUnit: SpeedUnit;
}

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

const AIRPORT_COORDS: { icao: string; wmo?: string; lat: number; lon: number }[] = [
  { icao: 'VRMH', wmo: '43533', lat: 6.744, lon: 73.17 },
  { icao: 'VRMM', wmo: '43555', lat: 4.192, lon: 73.529 },
  { icao: 'VRDA', lat: 2.668, lon: 72.892 },
  { icao: 'VRMK', wmo: '43577', lat: 1.859, lon: 73.522 },
  { icao: 'VRMT', wmo: '43588', lat: 0.488, lon: 72.996 },
  { icao: 'VRMG', wmo: '43599', lat: -0.693, lon: 73.156 },
];

const TIDE_COORDS: Record<string, { lat: number; lon: number }> = {
  hanimaadhoo: { lat: 6.744, lon: 73.17 },
  hulhule: { lat: 4.192, lon: 73.529 },
  gan: { lat: -0.693, lon: 73.156 },
};

function TideCurveCard({ tide, lang }: { tide: TideStation; lang: LangMode }) {
  const extremes = tide.extremes ?? [];
  const W = 420;
  const H = 108;
  const PAD_X = 16;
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
    <div className="surface rounded-lg p-4 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] text-[#7d8590]">{t(lang, 'tideSection')}</div>
          <h3 className="text-sm font-semibold text-[#f1f3f5] font-sans mt-0.5">{tide.name}</h3>
          <p className="text-[11px] text-[#7d8590]">
            <span dir="ltr" className="num">
              {tide.datum || 'MSL'} ·{' '}
              {tide.latest?.time ? `${formatMvtTime(tide.latest.time)} MVT` : 'Live gauge'}
            </span>
          </p>
        </div>
        {tide.latest && (
          <div className="text-end">
            <div className="text-lg font-semibold text-[#f1f3f5]">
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

export function WeatherView({ kaani, met, lang, speedUnit }: WeatherViewProps) {
  const [forecastList, setForecastList] = useState<MetForecastResponse[]>([]);
  const [selectedIslandId, setSelectedIslandId] = useState<string>('K.Male');
  const [aviationData, setAviationData] = useState<MetAviation | null>(met?.aviation ?? null);
  const [aviationTab, setAviationTab] = useState<'metar' | 'taf' | 'synop'>('metar');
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

  const activeIsland =
    unifiedIslands.find((i) => i.id === selectedIslandId) ?? unifiedIslands[0] ?? null;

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

  // Resolve island-scoped alerts (matching atoll or nationwide)
  const scopedAlerts = useMemo<MetAlert[]>(() => {
    const all = met?.alerts ?? [];
    if (!activeIsland?.atollCode) return all;
    const code = activeIsland.atollCode.toLowerCase();
    return all.filter(
      (a) =>
        a.atolls.length === 0 ||
        a.atolls.some((at) => at.toLowerCase() === code),
    );
  }, [met?.alerts, activeIsland?.atollCode]);

  // Resolve nearest regional marine bulletin
  const scopedMarine = useMemo<MetMarine | null>(() => {
    const list = met?.marine ?? [];
    if (!activeIsland || !list.length) return null;
    let best = list[0];
    let bestDist = Infinity;
    for (const m of list) {
      if (m.latitude === null || m.longitude === null) continue;
      const d = haversineKm(activeIsland.lat, activeIsland.lon, m.latitude, m.longitude);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }, [met?.marine, activeIsland]);

  // Resolve nearest tide gauge
  const scopedTide = useMemo<TideStation | null>(() => {
    const list = met?.tides ?? [];
    if (!activeIsland || !list.length) return null;
    let best = list[0];
    let bestDist = Infinity;
    for (const td of list) {
      const c = TIDE_COORDS[td.id];
      if (!c) continue;
      const d = haversineKm(activeIsland.lat, activeIsland.lon, c.lat, c.lon);
      if (d < bestDist) {
        bestDist = d;
        best = td;
      }
    }
    return best;
  }, [met?.tides, activeIsland]);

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

  // Resolve nearest airport aviation entry
  const scopedAirport = useMemo(() => {
    if (!activeIsland) return AIRPORT_COORDS[1];
    let best = AIRPORT_COORDS[0];
    let bestDist = Infinity;
    for (const ap of AIRPORT_COORDS) {
      const d = haversineKm(activeIsland.lat, activeIsland.lon, ap.lat, ap.lon);
      if (d < bestDist) {
        bestDist = d;
        best = ap;
      }
    }
    return best;
  }, [activeIsland]);

  const scopedAviationEntry = useMemo(() => {
    if (!aviationData || !scopedAirport) return null;
    if (aviationTab === 'synop') {
      const wmo = scopedAirport.wmo;
      if (wmo) {
        const hit = aviationData.synop.find((e) => e.station === wmo);
        if (hit) return hit;
      }
      return aviationData.synop[0] ?? null;
    }
    const entries = aviationData[aviationTab];
    return entries.find((e) => e.station === scopedAirport.icao) ?? entries[0] ?? null;
  }, [aviationData, scopedAirport, aviationTab]);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const isDv = lang === 'dv';

  return (
    <div className="space-y-5">
      {/* =========================================================
          TOP STICKY SCROLLING ISLAND NAVBAR (scopes entire page!)
         ========================================================= */}
      <div className="sticky top-13 z-20 -mt-4 sm:-mt-6 -mx-4 sm:-mx-6 bg-[#0d0f12]/95 backdrop-blur-sm border-b border-[#242933]">
        <div
          role="tablist"
          aria-label="Select island"
          className="mx-auto max-w-6xl flex items-center gap-1.5 overflow-x-auto px-4 sm:px-6 py-2.5 no-scrollbar"
        >
          {unifiedIslands.map((isl) => {
            const isActive = isl.id === activeIsland?.id;
            const wind = isl.kaaniPoint?.current?.wind_speed_mph;
            const temp = isl.mmsArea?.current?.temperature;
            const displayLabel = isDv && isl.labelDv ? isl.labelDv : isl.label;

            return (
              <button
                key={isl.id}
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
      </div>

      {/* Island-Scoped Alerts Banner */}
      <AlertsBanner alerts={scopedAlerts} lang={lang} capturedAt={met?.captured_at} />

      {/* Live cameras (src/data/streams.json), this island's first */}
      <LiveStreamsSection
        lang={lang}
        islandName={activeIsland?.label}
        atollCode={activeIsland?.atollCode}
      />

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
                  MMS {formatMvtTime(activeIsland.mmsArea.current.time, { withDate: true })} MVT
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
              2. ISLAND-SCOPED MARINE + NEAREST TIDE GAUGE
             ========================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Nearest Regional Marine Bulletin */}
            {scopedMarine && (
              <section className="surface rounded-lg p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-3 border-b border-[#20252f] pb-2.5">
                  <div>
                    <div className="text-[11px] text-[#7d8590]">{t(lang, 'marineRegion')}</div>
                    <h3 className="text-sm font-semibold text-[#f1f3f5] font-sans mt-0.5">
                      {scopedMarine.region}
                    </h3>
                    <p className="text-[11px] text-[#7d8590]">
                      <span dir="ltr" className="num">
                        {scopedMarine.valid_from
                          ? formatMvtTime(scopedMarine.valid_from, { withDate: true })
                          : ''}
                        {scopedMarine.valid_to
                          ? ` – ${formatMvtTime(scopedMarine.valid_to, { withDate: true })}`
                          : ''}
                      </span>
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium text-[#c9d1d9] shrink-0 ${
                      isDv ? 'font-dv' : 'num'
                    }`}
                  >
                    {(isDv
                      ? scopedMarine.wave_height_dv || scopedMarine.wave_height_en
                      : scopedMarine.wave_height_en || scopedMarine.wave_height_dv) || '—'}
                  </span>
                </div>

                {(() => {
                  const weather = isDv
                    ? scopedMarine.weather_dv || scopedMarine.weather_en
                    : scopedMarine.weather_en || scopedMarine.weather_dv;
                  const wind = isDv
                    ? scopedMarine.wind_dv || scopedMarine.wind_en
                    : scopedMarine.wind_en || scopedMarine.wind_dv;
                  const sea = isDv
                    ? scopedMarine.sea_dv || scopedMarine.sea_en
                    : scopedMarine.sea_en || scopedMarine.sea_dv;
                  const advisory = isDv
                    ? scopedMarine.advisory_dv || scopedMarine.advisory_en
                    : scopedMarine.advisory_en || scopedMarine.advisory_dv;
                  const hasAdvisory =
                    advisory &&
                    !['nil', 'nil.', 'none', 'ނެތް', 'ނެތް.'].includes(
                      advisory.trim().toLowerCase(),
                    );

                  return (
                    <dl className={`space-y-2.5 text-xs ${isDv ? 'font-dv text-[14px]' : ''}`}>
                      <div>
                        <dt className="text-[11px] text-[#7d8590]">{t(lang, 'weather')}</dt>
                        <dd className="text-[#d0d7de] mt-0.5">{weather || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[#7d8590]">{t(lang, 'wind')}</dt>
                        <dd className="text-[#d0d7de] mt-0.5">
                          {wind ? convertTextUnits(wind, speedUnit) : '—'}
                        </dd>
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
                  );
                })()}
              </section>
            )}

            {/* Nearest Live Tide Gauge */}
            {scopedTide && <TideCurveCard tide={scopedTide} lang={lang} />}
          </div>

          {/* =========================================================
              3. LOCAL 24-HOUR RAINFALL + NEAREST AIRPORT AVIATION
             ========================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Local 24h Rainfall */}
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

              {scopedRainfall.length === 0 ? (
                <p className="text-xs text-[#7d8590]">{t(lang, 'noLocalRainfall')}</p>
              ) : (
                <div className="divide-y divide-[#1f242e] border border-[#242933] rounded bg-[#0f1217] px-3">
                  {scopedRainfall.map((st) => {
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
                              st.rainfall >= 25
                                ? 'bg-[#d94848]'
                                : st.rainfall > 0
                                  ? 'bg-[#5c8fb8]'
                                  : 'bg-transparent'
                            }`}
                            style={{ width: `${st.rainfall > 0 ? Math.max(6, pct) : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Nearest Airport Aviation */}
            <section className="surface rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'nearestAirport')}</div>
                  <h3 className="text-sm font-semibold text-[#f1f3f5] font-sans mt-0.5">
                    {ICAO_NAMES[scopedAirport.icao] || scopedAirport.icao}
                  </h3>
                </div>

                <div
                  dir="ltr"
                  className="flex items-center rounded border border-[#242933] bg-[#0f1217] p-0.5 text-xs"
                >
                  {(['metar', 'taf', 'synop'] as const).map((tabKey) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setAviationTab(tabKey)}
                      className={`rounded-sm px-2 py-1 uppercase num text-[11px] transition cursor-pointer ${
                        aviationTab === tabKey
                          ? 'bg-[#222834] text-white font-semibold'
                          : 'text-[#8b949e] hover:text-[#e6e9ee]'
                      }`}
                    >
                      {tabKey}
                    </button>
                  ))}
                </div>
              </div>

              {scopedAviationEntry ? (
                <div
                  dir="ltr"
                  className="rounded border border-[#20252f] bg-[#0c1016] p-3 space-y-1.5 text-left"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#f1f3f5] num">
                      {scopedAviationEntry.station || scopedAirport.icao}
                    </span>
                    <div className="flex items-center gap-2">
                      {scopedAviationEntry.issued_at && (
                        <span className="num text-[11px] text-[#6e7681]">
                          {formatMvtTime(scopedAviationEntry.issued_at)} MVT
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            `${aviationTab}-${scopedAviationEntry.station}`,
                            scopedAviationEntry.text,
                          )
                        }
                        className="rounded p-1 text-[#7d8590] hover:bg-[#1f242e] hover:text-white transition cursor-pointer"
                        title="Copy bulletin"
                      >
                        {copiedId === `${aviationTab}-${scopedAviationEntry.station}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <pre className="font-code text-[12px] leading-relaxed text-[#c9d1d9] whitespace-pre-wrap break-words">
                    {scopedAviationEntry.text}
                  </pre>
                </div>
              ) : (
                <div className="rounded border border-[#20252f] bg-[#0f1217] p-4 text-xs text-[#7d8590]">
                  {t(lang, 'noBulletins')}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
