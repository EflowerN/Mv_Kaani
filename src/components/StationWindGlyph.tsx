import type { StationWind } from '../utils/stationWind';

/** Centred on the station dot. The arrowhead remains visible when motion is reduced. */
export function StationWindGlyph({ wind }: { wind: StationWind }) {
  const duration = Math.max(0.35, 2 / (1 + wind.speedMph / 12));
  return (
    <svg width="52" height="52" viewBox="-26 -26 52 52" fill="none"
      aria-hidden="true" focusable="false" className="station-wind-glyph">
      <g transform={`rotate(${wind.flowDegrees})`} stroke="#a5f3fc"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {wind.speedMph === 0 ? (
          <circle r="8" />
        ) : (
          <>
            <path d="M0 -8 V-22 M-3.5 -18.5 L0 -22 L3.5 -18.5" />
            <path className="station-wind-trails" style={{ animationDuration: `${duration}s` }}
              d="M-4 21 V7 M0 24 V9 M4 17 V7" strokeDasharray="4 5" />
          </>
        )}
      </g>
    </svg>
  );
}
