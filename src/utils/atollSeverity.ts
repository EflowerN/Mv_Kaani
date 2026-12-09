import atollShapes from '../data/atolls.json';
import { sampleWind, type WindGrid } from './windField';

// Wind severity bands for atoll geofences (km/h, sustained), split where IMD's cyclone
// categories change, plus a strong-breeze band below them so atolls near the storm don't read
// as untouched. Below the first band an atoll is drawn as a plain outline.
export const ATOLL_WIND_BANDS: { minKmh: number; color: string }[] = [
  { minKmh: 20, color: '#a3e635' },
  { minKmh: 31, color: '#facc15' },
  { minKmh: 50, color: '#fb923c' },
  { minKmh: 62, color: '#ef4444' },
  { minKmh: 89, color: '#d946ef' },
  { minKmh: 118, color: '#8b5cf6' },
];
export const ATOLL_CALM_COLOR = '#cbd5e1';

type Ring = number[][];

function inRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Sample points covering each atoll (its outline plus a ~5 km grid inside), computed once
const SAMPLE_STEP_DEG = 0.05;
const ATOLL_SAMPLES: Record<string, [number, number][]> = {};
for (const f of atollShapes.features) {
  const g = f.geometry as { type: string; coordinates: unknown };
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as Ring[][];
  const pts: [number, number][] = [];
  for (const poly of polys) {
    const ring = poly[0];
    for (const [lon, lat] of ring) pts.push([lon, lat]);
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    for (let lat = Math.min(...lats); lat <= Math.max(...lats); lat += SAMPLE_STEP_DEG) {
      for (let lon = Math.min(...lons); lon <= Math.max(...lons); lon += SAMPLE_STEP_DEG) {
        if (inRing(lon, lat, ring)) pts.push([lon, lat]);
      }
    }
  }
  ATOLL_SAMPLES[f.properties.code] = pts;
}

/** Strongest model wind (km/h) anywhere over each atoll in this frame */
export function atollMaxWinds(grid: WindGrid): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [code, pts] of Object.entries(ATOLL_SAMPLES)) {
    let max = -1;
    for (const [lon, lat] of pts) {
      const w = sampleWind(grid, lon, lat);
      if (w) max = Math.max(max, Math.hypot(w[0], w[1]));
    }
    if (max >= 0) out[code] = Math.round(max);
  }
  return out;
}
