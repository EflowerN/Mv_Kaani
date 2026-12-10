import { useMemo } from 'react';
import { StationWindGlyph } from './StationWindGlyph';
import type { StationWind } from '../utils/stationWind';
import type { KaaniPoint, KaaniStorm, KaaniTrackPoint, SpeedUnit } from '../types/api';
import { formatSpeed, speedUnitLabel } from '../utils/format';
import { distanceTarget } from '../utils/stations';
import { estimateNowPosition, mvtDayProgress } from '../utils/stormClock';

interface FallbackTrackSvgProps {
  storm: KaaniStorm | null;
  points: KaaniPoint[];
  stationWinds: StationWind[];
  speedUnit: SpeedUnit;
  now: number;
  activeDay: number | null;
  activeStationName: string | null;
  onSelectDay: (day: number) => void;
  onSelectStation: (name: string) => void;
}

const SVG_W = 860;
const SVG_H = 480;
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
  return deg * (SVG_W / (MAX_LON - MIN_LON));
}

const SRI_LANKA_COORDS: [number, number][] = [
  [9.8, 80.2], [9.2, 80.8], [8.6, 81.25], [7.7, 81.75], [6.8, 81.85],
  [6.0, 80.85], [5.95, 80.2], [6.9, 79.85], [7.9, 79.75], [8.9, 79.9], [9.6, 79.95],
];

const SOUTH_INDIA_COORDS: [number, number][] = [
  [8.6, 76.6], [8.08, 77.55], [8.5, 78.15], [9.2, 79.05], [9.4, 78.6], [9.8, 76.2],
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

/**
 * Zero-WebGL / Zero-Worker SVG fallback map used automatically when WebGL2 is
 * disabled (such as iOS Lockdown Mode) or if a browser resets the GPU context.
 */
export function FallbackTrackSvg({
  storm,
  points,
  stationWinds,
  speedUnit,
  now,
  activeDay,
  activeStationName,
  onSelectDay,
  onSelectStation,
}: FallbackTrackSvgProps) {
  const track = useMemo(
    () =>
      (storm?.track ?? []).filter(
        (pt): pt is KaaniTrackPoint & { lat: number; lon: number; day: number } =>
          pt.lat !== null && pt.lon !== null && pt.day !== null,
      ),
    [storm],
  );

  const activeTrackPoint = track.find((pt) => pt.day === activeDay) ?? track[0] ?? null;
  const sightlineTo = distanceTarget(points, activeStationName);
  const peakDays = new Set(storm?.peak ?? []);
  const todayDay = mvtDayProgress(now).day;
  const nowPos = estimateNowPosition(track, now);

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

  const trackLine = useMemo(
    () =>
      track
        .map((pt) => {
          const [x, y] = project(pt.lat, pt.lon);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' '),
    [track],
  );

  const unitLbl = speedUnitLabel(speedUnit);

  return (
    <div dir="ltr" className="w-full bg-[#0a1019] flex items-center justify-center lg:flex-1">
      <svg
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        className="w-full h-auto block select-none"
        role="img"
        aria-label="Cyclone Kaani track map"
      >
        <rect x="0" y="0" width={SVG_W} height={SVG_H} fill="#0a1019" />

        {[8, 6, 4, 2, 0, -2].map((lat) => {
          const [, y] = project(lat, MIN_LON);
          return (
            <g key={`lat-${lat}`}>
              <line
                x1={0}
                y1={y}
                x2={SVG_W}
                y2={y}
                stroke={lat === 0 ? '#8696ab' : '#171f2b'}
                strokeOpacity={lat === 0 ? 0.7 : 1}
                strokeDasharray={lat === 0 ? '6 4' : undefined}
                strokeWidth={lat === 0 ? 1.2 : 1}
              />
              <text
                x={8}
                y={y - 4}
                fill={lat === 0 ? '#aab6c5' : '#526072'}
                fontSize="10"
                fontFamily="sans-serif"
                letterSpacing={lat === 0 ? '0.04em' : undefined}
              >
                {lat === 0 ? 'EQUATOR 0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`}
              </text>
            </g>
          );
        })}

        {[72, 74, 76, 78, 80, 82, 84].map((lon) => {
          const [x] = project(MAX_LAT, lon);
          return (
            <g key={`lon-${lon}`}>
              <line x1={x} y1={0} x2={x} y2={SVG_H} stroke="#171f2b" strokeWidth={1} />
              <text x={x + 4} y={SVG_H - 6} fill="#526072" fontSize="10" fontFamily="sans-serif">
                {lon}°E
              </text>
            </g>
          );
        })}

        <path d={coordsToPath(SOUTH_INDIA_COORDS)} fill="#1d2635" stroke="#334155" strokeWidth={1} />
        <path d={coordsToPath(SRI_LANKA_COORDS)} fill="#1d2635" stroke="#334155" strokeWidth={1} />

        {MALDIVES_ATOLLS.map((a, idx) => {
          const [x, y] = project(a.lat, a.lon);
          return (
            <ellipse
              key={idx}
              cx={x}
              cy={y}
              rx={a.rx}
              ry={a.ry}
              fill="#1d2838"
              stroke="#3b4d63"
              strokeWidth={1}
            />
          );
        })}

        {conePolygon && (
          <polygon
            points={conePolygon}
            fill="rgba(249, 115, 22, 0.2)"
            stroke="rgba(253, 186, 116, 0.75)"
            strokeWidth={1.4}
            strokeDasharray="4 3"
          />
        )}

        {track.map((pt) => {
          const [cx, cy] = project(pt.lat, pt.lon);
          const r = degRadiusPx(pt.uncertainty_deg ?? 0.25);
          const isSelected = pt.day === activeDay;
          return (
            <circle
              key={`c-${pt.day}`}
              cx={cx}
              cy={cy}
              r={r}
              fill={isSelected ? 'rgba(251, 146, 60, 0.18)' : 'rgba(251, 146, 60, 0.04)'}
              stroke={isSelected ? '#ffffff' : 'rgba(254, 215, 170, 0.5)'}
              strokeWidth={isSelected ? 1.6 : 1}
              strokeDasharray="2 3"
            />
          );
        })}

        {activeTrackPoint && (
          <line
            x1={project(activeTrackPoint.lat, activeTrackPoint.lon)[0]}
            y1={project(activeTrackPoint.lat, activeTrackPoint.lon)[1]}
            x2={project(sightlineTo.lat, sightlineTo.lon)[0]}
            y2={project(sightlineTo.lat, sightlineTo.lon)[1]}
            stroke="rgba(226, 232, 240, 0.65)"
            strokeWidth={1.3}
            strokeDasharray="3 4"
          />
        )}

        {trackLine && (
          <polyline
            points={trackLine}
            fill="none"
            stroke="#fb923c"
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {stationWinds.map((wind) => {
          const [x, y] = project(wind.latitude, wind.longitude);
          return (
            <g key={wind.name} transform={`translate(${x - 26} ${y - 26})`} pointerEvents="none">
              <StationWindGlyph wind={wind} />
            </g>
          );
        })}

        {points.map((pt) => {
          if (pt.latitude === null || pt.longitude === null) return null;
          const [x, y] = project(pt.latitude, pt.longitude);
          const isActive = activeStationName === pt.name;
          const isMale = pt.name.toLowerCase().includes('male');
          const wind = pt.current?.wind_speed_mph;
          return (
            <g
              key={pt.name}
              className="cursor-pointer"
              onClick={() => onSelectStation(pt.name)}
            >
              <circle
                cx={x}
                cy={y}
                r={isActive ? 6 : isMale ? 5 : 4}
                fill={isActive ? '#38bdf8' : '#f1f5f9'}
                stroke="#0a1019"
                strokeWidth={1.6}
              />
              {(isMale || isActive) && (
                <text
                  x={x - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#f1f5f9"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="sans-serif"
                >
                  {pt.name}
                  {wind !== null && wind !== undefined
                    ? ` · ${formatSpeed(wind, speedUnit, 0)} ${unitLbl}`
                    : ''}
                </text>
              )}
            </g>
          );
        })}

        {track.map((pt) => {
          const [cx, cy] = project(pt.lat, pt.lon);
          const isPeak = peakDays.has(pt.day);
          const isSelected = pt.day === activeDay;
          const isPast = pt.day < todayDay;
          const fill = isPeak ? '#ef4444' : '#f97316';
          return (
            <g
              key={`n-${pt.day}`}
              className="cursor-pointer"
              onClick={() => onSelectDay(pt.day)}
            >
              {isSelected && (
                <circle cx={cx} cy={cy} r={11.5} fill="none" stroke="#ffffff" strokeWidth={1.8} />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={5.5}
                fill={fill}
                fillOpacity={isPast ? 0.5 : 1}
                stroke="#0a1019"
                strokeWidth={2}
              />
              <g transform={`translate(${cx}, ${cy - 17})`}>
                <rect
                  x={-23}
                  y={-11}
                  width={46}
                  height={16}
                  rx={3}
                  fill={isSelected ? '#1f252f' : '#13161b'}
                  stroke={isSelected ? '#ffffff' : '#3a4352'}
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={0.5}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="10"
                  fontWeight={isSelected ? '600' : '500'}
                  fontFamily="sans-serif"
                >
                  Dec {pt.day}
                </text>
              </g>
            </g>
          );
        })}

        {nowPos &&
          (() => {
            const [cx, cy] = project(nowPos.lat, nowPos.lon);
            return (
              <g pointerEvents="none">
                <circle cx={cx} cy={cy} r={13} fill="#ffffff" fillOpacity={0.16} />
                <circle cx={cx} cy={cy} r={6.5} fill="#ffffff" stroke="#0a1019" strokeWidth={2.2} />
                <text
                  x={cx}
                  y={cy + 24}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="10"
                  fontWeight="600"
                  fontFamily="sans-serif"
                  stroke="#0a1019"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  Now
                </text>
              </g>
            );
          })()}
      </svg>
    </div>
  );
}
