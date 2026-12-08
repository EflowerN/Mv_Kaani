import { memo, useMemo, useState } from 'react';
import type { KaaniPoint, KaaniResponse, KaaniTrackPoint, LangMode } from '../types/api';
import {
  degToCompass,
  formatMvtTime,
  formatNumber,
  formatShortDate,
  haversineKm,
  severityColor,
} from '../utils/format';
import { t } from '../utils/i18n';

interface CycloneTrackMapProps {
  kaani: KaaniResponse | null;
  lang: LangMode;
  selectedDay: number | null;
  onSelectDay: (day: number) => void;
}

const SVG_W = 860;
const SVG_H = 510;
const MIN_LON = 70.6;
const MAX_LON = 84.4;
const MIN_LAT = -2.2;
const MAX_LAT = 8.4;

function project(lat: number, lon: number): [number, number] {
  const x = ((lon - MIN_LON) / (MAX_LON - MIN_LON)) * SVG_W;
  const y = ((MAX_LAT - lat) / (MAX_LAT - MIN_LAT)) * SVG_H;
  return [x, y];
}

function degRadiusPx(deg: number): number {
  const pxPerLon = SVG_W / (MAX_LON - MIN_LON);
  return deg * pxPerLon;
}

const SRI_LANKA_COORDS: [number, number][] = [
  [9.8, 80.2],
  [9.2, 80.8],
  [8.6, 81.25],
  [7.7, 81.75],
  [6.8, 81.85],
  [6.0, 80.85],
  [5.95, 80.2],
  [6.9, 79.85],
  [7.9, 79.75],
  [8.9, 79.9],
  [9.6, 79.95],
];

const SOUTH_INDIA_COORDS: [number, number][] = [
  [8.6, 76.6],
  [8.08, 77.55],
  [8.5, 78.15],
  [9.2, 79.05],
  [9.4, 78.6],
  [9.8, 76.2],
];

const MALDIVES_ATOLLS: { lat: number; lon: number; rx: number; ry: number }[] = [
  { lat: 6.95, lon: 73.0, rx: 4, ry: 8 },
  { lat: 6.62, lon: 73.07, rx: 4, ry: 9 },
  { lat: 6.2, lon: 73.15, rx: 4, ry: 8 },
  { lat: 5.8, lon: 73.28, rx: 5, ry: 7 },
  { lat: 5.6, lon: 72.95, rx: 5, ry: 10 },
  { lat: 5.15, lon: 72.98, rx: 6, ry: 7 },
  { lat: 5.4, lon: 73.45, rx: 5, ry: 6 },
  { lat: 4.45, lon: 73.5, rx: 6, ry: 13 },
  { lat: 3.95, lon: 73.42, rx: 4, ry: 6 },
  { lat: 3.85, lon: 72.85, rx: 6, ry: 14 },
  { lat: 3.45, lon: 73.48, rx: 5, ry: 6 },
  { lat: 3.2, lon: 72.95, rx: 4, ry: 6 },
  { lat: 2.85, lon: 72.95, rx: 4, ry: 6 },
  { lat: 2.95, lon: 73.52, rx: 5, ry: 7 },
  { lat: 2.35, lon: 73.12, rx: 6, ry: 7 },
  { lat: 1.92, lon: 73.42, rx: 6, ry: 8 },
  { lat: 0.55, lon: 73.22, rx: 9, ry: 13 },
  { lat: -0.3, lon: 73.42, rx: 2.5, ry: 2.5 },
  { lat: -0.63, lon: 73.16, rx: 4.5, ry: 4 },
];

const MALE_LAT = 4.175;
const MALE_LON = 73.509;

function coordsToPath(coords: [number, number][]): string {
  return (
    coords
      .map(([lat, lon], idx) => {
        const [x, y] = project(lat, lon);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

export const CycloneTrackMap = memo(function CycloneTrackMap({
  kaani,
  lang,
  selectedDay,
  onSelectDay,
}: CycloneTrackMapProps) {
  const [selectedStation, setSelectedStation] = useState<string | null>(null);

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

  const conePolygon = useMemo(() => {
    if (track.length < 2) return '';
    const upper: string[] = [];
    const lower: string[] = [];
    for (let i = 0; i < track.length; i++) {
      const cur = track[i];
      const prev = track[Math.max(0, i - 1)];
      const next = track[Math.min(track.length - 1, i + 1)];
      const [cx, cy] = project(cur.lat, cur.lon);
      const [px, py] = project(prev.lat, prev.lon);
      const [nx, ny] = project(next.lat, next.lon);
      const dx = nx - px;
      const dy = ny - py;
      const len = Math.hypot(dx, dy) || 1;
      const ux = -dy / len;
      const uy = dx / len;
      const r = degRadiusPx(cur.uncertainty_deg ?? 0.25);
      upper.push(`${(cx + ux * r).toFixed(1)},${(cy + uy * r).toFixed(1)}`);
      lower.unshift(`${(cx - ux * r).toFixed(1)},${(cy - uy * r).toFixed(1)}`);
    }
    return [...upper, ...lower].join(' ');
  }, [track]);

  const trackLinePoints = useMemo(
    () =>
      track
        .map((pt) => {
          const [x, y] = project(pt.lat, pt.lon);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' '),
    [track],
  );

  const distKm = activeTrackPoint
    ? haversineKm(activeTrackPoint.lat, activeTrackPoint.lon, MALE_LAT, MALE_LON)
    : null;
  const distMiles = distKm !== null ? distKm * 0.621371 : null;

  const latLines = [8, 6, 4, 2, 0, -2];
  const lonLines = [72, 74, 76, 78, 80, 82, 84];
  const peakDays = new Set(storm?.peak ?? []);

  return (
    <section className="surface rounded-lg overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-[#242933] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="text-sm font-semibold text-[#f1f3f5]">{t(lang, 'trackTitle')}</h2>
          {storm?.updated && (
            <span className="text-xs text-[#7d8590]">
              {t(lang, 'updated')}{' '}
              <span dir="ltr" className="num">
                {formatMvtTime(storm.updated, { withDate: true })} MVT
              </span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[#8b949e]">
          {storm?.crossing_opens && storm?.crossing_closes && (
            <span>
              {t(lang, 'crossingWindow')}:{' '}
              <strong dir="ltr" className="font-semibold text-[#e6e9ee] num">
                Dec {new Date(storm.crossing_opens).getDate()}–
                {new Date(storm.crossing_closes).getDate()}
              </strong>
            </span>
          )}
          {kaani?.stale && <span className="text-[#e0b853]">{t(lang, 'staleSnapshot')}</span>}
        </div>
      </div>

      {/* Main grid: Map + Side Inspector (flips columns automatically in RTL!) */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Map (always LTR internally so East/West geography never mirrors) */}
        <div
          dir="ltr"
          className="relative lg:col-span-8 bg-[#0c1016] border-b lg:border-b-0 lg:border-e border-[#242933]"
        >
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Cyclone Kaani projected track toward the Maldives"
          >
            <rect x="0" y="0" width={SVG_W} height={SVG_H} fill="#0c1016" />

            {latLines.map((lat) => {
              const [, y] = project(lat, MIN_LON);
              const isEq = lat === 0;
              return (
                <g key={`lat-${lat}`}>
                  <line
                    x1={0}
                    y1={y}
                    x2={SVG_W}
                    y2={y}
                    stroke={isEq ? '#2d3748' : '#191e27'}
                    strokeDasharray={isEq ? '5 4' : undefined}
                    strokeWidth={1}
                  />
                  <text
                    x={10}
                    y={y - 5}
                    fill={isEq ? '#7d8590' : '#4d5562'}
                    fontSize="10"
                    fontFamily="IBM Plex Sans, sans-serif"
                  >
                    {lat === 0 ? '0° Equator' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`}
                  </text>
                </g>
              );
            })}

            {lonLines.map((lon) => {
              const [x] = project(MAX_LAT, lon);
              return (
                <g key={`lon-${lon}`}>
                  <line x1={x} y1={0} x2={x} y2={SVG_H} stroke="#191e27" strokeWidth={1} />
                  <text
                    x={x + 4}
                    y={SVG_H - 8}
                    fill="#4d5562"
                    fontSize="10"
                    fontFamily="IBM Plex Sans, sans-serif"
                  >
                    {lon}°E
                  </text>
                </g>
              );
            })}

            <path
              d={coordsToPath(SOUTH_INDIA_COORDS)}
              fill="#171c24"
              stroke="#2a313e"
              strokeWidth={1}
            />
            <path
              d={coordsToPath(SRI_LANKA_COORDS)}
              fill="#171c24"
              stroke="#2a313e"
              strokeWidth={1}
            />
            <text
              x={project(7.4, 80.7)[0]}
              y={project(7.4, 80.7)[1]}
              fill="#6e7681"
              fontSize="10"
              fontWeight="600"
              letterSpacing="1.4"
              textAnchor="middle"
              fontFamily="IBM Plex Sans, sans-serif"
            >
              SRI LANKA
            </text>

            <g>
              {MALDIVES_ATOLLS.map((a, idx) => {
                const [x, y] = project(a.lat, a.lon);
                return (
                  <ellipse
                    key={idx}
                    cx={x}
                    cy={y}
                    rx={a.rx}
                    ry={a.ry}
                    fill="#1a2432"
                    stroke="#3b4d63"
                    strokeWidth={1}
                  />
                );
              })}
              <text
                x={project(5.1, 71.75)[0]}
                y={project(5.1, 71.75)[1]}
                fill="#6e7681"
                fontSize="10"
                fontWeight="600"
                letterSpacing="1.8"
                textAnchor="middle"
                fontFamily="IBM Plex Sans, sans-serif"
              >
                MALDIVES
              </text>
            </g>

            {conePolygon && (
              <polygon
                points={conePolygon}
                fill="rgba(217, 119, 54, 0.10)"
                stroke="rgba(217, 119, 54, 0.35)"
                strokeWidth={1}
                strokeDasharray="4 4"
              />
            )}
            {track.map((pt) => {
              const [cx, cy] = project(pt.lat, pt.lon);
              const r = degRadiusPx(pt.uncertainty_deg ?? 0.25);
              const isSelected = pt.day === activeDay;
              return (
                <circle
                  key={`cone-${pt.day}`}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill={isSelected ? 'rgba(217, 119, 54, 0.11)' : 'none'}
                  stroke={isSelected ? 'rgba(235, 149, 89, 0.65)' : 'rgba(139, 148, 158, 0.16)'}
                  strokeWidth={isSelected ? 1.2 : 0.8}
                  strokeDasharray={isSelected ? undefined : '2 3'}
                />
              );
            })}

            {activeTrackPoint && (
              <line
                x1={project(activeTrackPoint.lat, activeTrackPoint.lon)[0]}
                y1={project(activeTrackPoint.lat, activeTrackPoint.lon)[1]}
                x2={project(MALE_LAT, MALE_LON)[0]}
                y2={project(MALE_LAT, MALE_LON)[1]}
                stroke="rgba(139, 148, 158, 0.35)"
                strokeWidth={1}
                strokeDasharray="3 4"
              />
            )}

            {trackLinePoints && (
              <polyline
                points={trackLinePoints}
                fill="none"
                stroke="#d97736"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {(kaani?.points ?? []).map((pt) => {
              if (pt.latitude === null || pt.longitude === null) return null;
              const [x, y] = project(pt.latitude, pt.longitude);
              const isActive = activeStation?.name === pt.name;
              const wind = pt.current?.wind_speed_mph;
              const isMale = pt.name.toLowerCase().includes('male');
              return (
                <g
                  key={pt.name}
                  className="cursor-pointer"
                  onClick={() => setSelectedStation(pt.name)}
                >
                  {isActive && (
                    <circle cx={x} cy={y} r={8} fill="none" stroke="#58a6ff" strokeWidth={1.2} />
                  )}
                  <circle
                    cx={x}
                    cy={y}
                    r={isMale ? 4 : 3}
                    fill={isActive ? '#58a6ff' : '#d0d7de'}
                    stroke="#0c1016"
                    strokeWidth={1.2}
                  />
                  <text
                    x={x - 10}
                    y={y + 3.5}
                    textAnchor="end"
                    fill={isActive ? '#f1f3f5' : '#9aa4b2'}
                    fontSize={isMale ? '11' : '10'}
                    fontWeight={isMale || isActive ? '600' : '400'}
                    fontFamily="IBM Plex Sans, sans-serif"
                  >
                    {pt.name}
                    {wind !== null && wind !== undefined ? ` (${Math.round(wind)} mph)` : ''}
                  </text>
                </g>
              );
            })}

            {track.map((pt, idx) => {
              const [cx, cy] = project(pt.lat, pt.lon);
              const isCurrent = storm?.current?.day === pt.day || idx === 0;
              const isPeak = peakDays.has(pt.day);
              const isSelected = pt.day === activeDay;
              const nodeColor = isPeak ? '#d94848' : isCurrent ? '#e6e9ee' : '#d97736';

              return (
                <g
                  key={`node-${pt.day}`}
                  className="cursor-pointer"
                  onClick={() => onSelectDay(pt.day)}
                >
                  {isSelected && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={10.5}
                      fill="none"
                      stroke="#f1f3f5"
                      strokeWidth={1.3}
                    />
                  )}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isCurrent ? 5.5 : 5}
                    fill={nodeColor}
                    stroke="#0c1016"
                    strokeWidth={1.8}
                  />
                  <g transform={`translate(${cx}, ${cy - 16})`}>
                    <rect
                      x={-23}
                      y={-11}
                      width={46}
                      height={16}
                      rx={3}
                      fill={isSelected ? '#1f252f' : '#13161b'}
                      stroke={isSelected ? '#8b949e' : '#2a303c'}
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={0.5}
                      textAnchor="middle"
                      fill={isSelected ? '#ffffff' : '#c9d1d9'}
                      fontSize="10"
                      fontWeight="500"
                      fontFamily="IBM Plex Sans, sans-serif"
                    >
                      Dec {pt.day}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>

          {/* Map Legend */}
          <div
            dir={lang === 'dv' ? 'rtl' : 'ltr'}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-[#242933] bg-[#0f1217] px-4 py-2 text-[11px] text-[#8b949e]"
          >
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#e6e9ee]" />
                {t(lang, 'currentPosition')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#d97736]" />
                {t(lang, 'forecastTrack')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#d94848]" />
                {t(lang, 'peakImpact')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-3.5 border border-[#d97736]/60 bg-[#d97736]/15" />
                {t(lang, 'uncertaintyCone')}
              </span>
            </div>
            <span dir="ltr" className="text-[#6e7681] font-sans">
              {kaani?.attribution || 'VOICE × Dhuvas · Open-Meteo'}
            </span>
          </div>
        </div>

        {/* Side Inspector */}
        <div className="lg:col-span-4 flex flex-col divide-y divide-[#242933] bg-[#13161b]">
          {/* Selected Track Day */}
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
                  <div dir="ltr" className="mt-0.5 text-lg font-semibold text-[#f1f3f5] num text-start">
                    {distMiles !== null ? `${Math.round(distMiles)} mi` : '—'}
                  </div>
                  <div dir="ltr" className="text-[11px] text-[#6e7681] num text-start">
                    {distKm !== null ? `${Math.round(distKm)} km` : ''}
                  </div>
                </div>
                <div className="bg-[#0f1217] p-3">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'coneRadius')}</div>
                  <div dir="ltr" className="mt-0.5 text-lg font-semibold text-[#f1f3f5] num text-start">
                    ±{formatNumber(activeTrackPoint.uncertainty_deg, 2)}°
                  </div>
                  <div dir="ltr" className="text-[11px] text-[#6e7681] num text-start">
                    ~±{Math.round((activeTrackPoint.uncertainty_deg ?? 0) * 111)} km
                  </div>
                </div>
              </div>
            )}

            {activeNote && (
              <div className="space-y-1.5 pt-0.5">
                {activeWeekDay && (
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className={lang === 'dv' ? 'font-dv text-[#9aa4b2]' : 'text-[#8b949e]'}>
                      {lang === 'dv' ? activeWeekDay.weekday_dv : activeWeekDay.weekday_en} ·{' '}
                      <span dir="ltr" className="num">
                        Dec {activeWeekDay.day}
                      </span>
                    </span>
                    <span
                      className={`font-semibold ${severityColor(activeWeekDay.severity).text}`}
                    >
                      {t(lang, 'severity')}{' '}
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
                  {lang === 'dv' ? activeNote.dv || activeNote.en : activeNote.en || activeNote.dv}
                </p>
              </div>
            )}
          </div>

          {/* Selected Island Telemetry */}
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
                  <div dir="ltr" className="mt-0.5 text-sm font-semibold text-[#f1f3f5] num text-start">
                    {formatNumber(activeStation.current?.wind_speed_mph)} mph
                  </div>
                  <div className="text-[11px] text-[#8b949e]">
                    {t(lang, 'gust')}{' '}
                    <span className="num">{formatNumber(activeStation.current?.wind_gust_mph)}</span>
                  </div>
                </div>
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'bearing')}</div>
                  <div dir="ltr" className="mt-0.5 text-sm font-semibold text-[#f1f3f5] num text-start">
                    {degToCompass(activeStation.current?.wind_direction_deg)}
                  </div>
                  <div dir="ltr" className="text-[11px] text-[#8b949e] num text-start">
                    {activeStation.current?.wind_direction_deg ?? '—'}°
                  </div>
                </div>
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'pressure')}</div>
                  <div dir="ltr" className="mt-0.5 text-sm font-semibold text-[#f1f3f5] num text-start">
                    {formatNumber(activeStation.current?.pressure_hpa, 1)}
                  </div>
                  <div className="text-[11px] text-[#8b949e] font-sans">hPa</div>
                </div>
              </div>

              {activeStation.daily.length > 0 && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between text-[11px] text-[#7d8590]">
                    <span>{t(lang, 'fiveDayGustRain')}</span>
                    <span dir="ltr" className="font-sans">mph · mm</span>
                  </div>
                  <div className="divide-y divide-[#1e232c]">
                    {activeStation.daily.map((d) => {
                      const gust = d.wind_gust_max_mph ?? 0;
                      const rain = d.precipitation_sum_mm ?? 0;
                      const gustPct = Math.min(100, (gust / 65) * 100);
                      return (
                        <div
                          key={d.date}
                          className="grid grid-cols-12 items-center gap-2 py-1.5 text-xs"
                        >
                          <span dir="ltr" className="col-span-4 truncate text-[#8b949e] num text-start">
                            {formatShortDate(d.date)}
                          </span>
                          <div className="col-span-4 h-1.5 rounded-sm bg-[#1f242e] overflow-hidden">
                            <div
                              className={`h-full ${
                                gust >= 45
                                  ? 'bg-[#d94848]'
                                  : gust >= 30
                                    ? 'bg-[#d97736]'
                                    : 'bg-[#5c8fb8]'
                              }`}
                              style={{ width: `${Math.max(8, gustPct)}%` }}
                            />
                          </div>
                          <span dir="ltr" className="col-span-4 text-end num text-[11px] text-[#d0d7de]">
                            {Math.round(gust)} ·{' '}
                            <span className="text-[#89b4d9]">{formatNumber(rain, 1)}</span>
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
