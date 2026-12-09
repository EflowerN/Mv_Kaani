// Hourly model wind grids written at build time by scripts/fetch-wind.mjs (public/wind/)

export interface WindIndex {
  source: string;
  /** Forecast model behind the data, e.g. "GFS" */
  model?: string;
  generated_at: string;
  lat0: number;
  lon0: number;
  step: number;
  nx: number;
  ny: number;
  /** Available hours as "YYYYMMDDTHH" (UTC) */
  frames: string[];
}

export interface WindGrid {
  lat0: number;
  lon0: number;
  step: number;
  nx: number;
  ny: number;
  /** Valid time, ISO UTC */
  time: string;
  /** Eastward / northward components in km/h, row-major from the south-west corner */
  u: (number | null)[];
  v: (number | null)[];
}

const WIND_BASE = `${import.meta.env.BASE_URL}wind/`;
const HOUR_MS = 60 * 60 * 1000;

export async function loadWindIndex(signal?: AbortSignal): Promise<WindIndex | null> {
  try {
    const res = await fetch(`${WIND_BASE}index.json`, { signal, cache: 'no-cache' });
    if (!res.ok) return null;
    const index = (await res.json()) as WindIndex;
    return Array.isArray(index.frames) && index.frames.length ? index : null;
  } catch {
    return null;
  }
}

function keyFromMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 13).replace(/-/g, '');
}

/** The hourly frame closest to `time`, or null when the data doesn't cover it */
export function frameKeyFor(index: WindIndex, time: number): string | null {
  const key = keyFromMs(Math.round(time / HOUR_MS) * HOUR_MS);
  return index.frames.includes(key) ? key : null;
}

const frameCache = new Map<string, Promise<WindGrid | null>>();

export function loadWindFrame(index: WindIndex, key: string): Promise<WindGrid | null> {
  const cacheKey = `${index.generated_at}/${key}`;
  let pending = frameCache.get(cacheKey);
  if (!pending) {
    pending = fetch(`${WIND_BASE}${key}.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((frame: { time: string; u: WindGrid['u']; v: WindGrid['v'] } | null) =>
        frame
          ? {
              lat0: index.lat0,
              lon0: index.lon0,
              step: index.step,
              nx: index.nx,
              ny: index.ny,
              time: frame.time,
              u: frame.u,
              v: frame.v,
            }
          : null,
      )
      .catch(() => {
        frameCache.delete(cacheKey);
        return null;
      });
    frameCache.set(cacheKey, pending);
  }
  return pending;
}

export function windBounds(grid: WindGrid) {
  return {
    west: grid.lon0,
    east: grid.lon0 + (grid.nx - 1) * grid.step,
    south: grid.lat0,
    north: grid.lat0 + (grid.ny - 1) * grid.step,
  };
}

/** Bilinear [u, v] in km/h at a point, or null outside the grid / over missing data */
export function sampleWind(grid: WindGrid, lon: number, lat: number): [number, number] | null {
  const fx = (lon - grid.lon0) / grid.step;
  const fy = (lat - grid.lat0) / grid.step;
  if (fx < 0 || fy < 0 || fx > grid.nx - 1 || fy > grid.ny - 1) return null;
  const i = Math.min(Math.floor(fx), grid.nx - 2);
  const j = Math.min(Math.floor(fy), grid.ny - 2);
  const tx = fx - i;
  const ty = fy - j;
  const a = j * grid.nx + i;
  const b = a + 1;
  const c = a + grid.nx;
  const d = c + 1;
  const { u, v } = grid;
  const ua = u[a], ub = u[b], uc = u[c], ud = u[d];
  const va = v[a], vb = v[b], vc = v[c], vd = v[d];
  if (ua == null || ub == null || uc == null || ud == null) return null;
  if (va == null || vb == null || vc == null || vd == null) return null;
  const lerp2 = (p: number, q: number, r: number, s: number) =>
    (p * (1 - tx) + q * tx) * (1 - ty) + (r * (1 - tx) + s * tx) * ty;
  return [lerp2(ua, ub, uc, ud), lerp2(va, vb, vc, vd)];
}

// Speed colour scale in km/h, roughly following Windy / Zoom Earth: calm blues, through greens
// and yellows, to reds and purples for cyclone-force winds
export const WIND_COLOR_STOPS: [number, [number, number, number]][] = [
  [0, [40, 86, 160]],
  [10, [50, 136, 189]],
  [20, [58, 176, 170]],
  [30, [90, 190, 100]],
  [45, [216, 208, 72]],
  [60, [236, 150, 56]],
  [80, [218, 72, 58]],
  [100, [186, 44, 116]],
  [130, [136, 58, 186]],
  [160, [226, 214, 240]],
];
export const WIND_SCALE_MAX_KMH = 160;

export function windColor(kmh: number): [number, number, number] {
  const stops = WIND_COLOR_STOPS;
  if (kmh <= stops[0][0]) return stops[0][1];
  for (let k = 1; k < stops.length; k++) {
    const [s1, c1] = stops[k];
    if (kmh <= s1) {
      const [s0, c0] = stops[k - 1];
      const t = (kmh - s0) / (s1 - s0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * t),
        Math.round(c0[1] + (c1[1] - c0[1]) * t),
        Math.round(c0[2] + (c1[2] - c0[2]) * t),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

const mercY = (latDeg: number) => Math.log(Math.tan(Math.PI / 4 + (latDeg * Math.PI) / 360));
const invMercY = (y: number) => (Math.atan(Math.sinh(y)) * 180) / Math.PI;

// Pixels per grid degree in the heatmap image; MapLibre smooths it further when drawing
const HEATMAP_PX_PER_DEG = 6;
// Fade the image out over this many degrees at the grid edge, so there's no hard rectangle
const EDGE_FADE_DEG = 2.5;

/**
 * Wind speed heatmap as a PNG data URL plus the corner coordinates MapLibre's image source
 * wants. Rows are spaced in Web Mercator so the image lines up with the map.
 */
export function renderWindHeatmap(grid: WindGrid): {
  url: string;
  coordinates: [[number, number], [number, number], [number, number], [number, number]];
} | null {
  const { west, east, south, north } = windBounds(grid);
  const width = Math.round((east - west) * HEATMAP_PX_PER_DEG);
  const spanRad = ((east - west) * Math.PI) / 180;
  const height = Math.round((width * (mercY(north) - mercY(south))) / spanRad);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(width, height);
  const top = mercY(north);
  const bottom = mercY(south);

  for (let y = 0; y < height; y++) {
    const lat = invMercY(top + ((bottom - top) * (y + 0.5)) / height);
    for (let x = 0; x < width; x++) {
      const lon = west + ((east - west) * (x + 0.5)) / width;
      const w = sampleWind(grid, lon, lat);
      const o = (y * width + x) * 4;
      if (!w) continue;
      const [r, g, b] = windColor(Math.hypot(w[0], w[1]));
      const edge = Math.min(lon - west, east - lon, lat - south, north - lat) / EDGE_FADE_DEG;
      img.data[o] = r;
      img.data[o + 1] = g;
      img.data[o + 2] = b;
      img.data[o + 3] = Math.round(255 * Math.max(0, Math.min(1, edge)));
    }
  }
  ctx.putImageData(img, 0, 0);
  return {
    url: canvas.toDataURL('image/png'),
    coordinates: [
      [west, north],
      [east, north],
      [east, south],
      [west, south],
    ],
  };
}
