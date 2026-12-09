// Fetches hourly model winds around the Maldives from Open-Meteo and writes them to public/wind/
// for the map's wind layer. Runs before every build (see "prebuild" in package.json), and the
// deploy workflow rebuilds every 6 hours, as each new GFS run lands on Open-Meteo. That's
// ~4,500 calls a day, inside Open-Meteo's 10,000/day free tier (hourly would be ~27,000).
//
// Open-Meteo bills one API call per grid point and allows 600 per minute per IP, so the
// browser can't fetch this itself (mobile carriers put many users behind one IP). Instead
// every visitor loads these static files.
//
// Output:
//   public/wind/index.json        grid geometry + list of available hours
//   public/wind/<YYYYMMDDTHH>.json  u/v components for one hour (~11 KB), loaded on demand
//
// Usage: node scripts/fetch-wind.mjs [--force]

import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'wind');
const INDEX = join(OUT_DIR, 'index.json');

// 1° grid covering the Maldives, the storm track and its surroundings
const LAT0 = -15;
const LAT1 = 15;
const LON0 = 60;
const LON1 = 95;
const STEP = 1;

// NOAA GFS: of the models on Open-Meteo it tracks Kaani closest to the official IMD/Met Office
// track (centre within ~25-50 km of the daily fixes) and comes nearest the stated intensities;
// "best_match" (mostly ECMWF here) ran a day late and far too weak
const MODEL = 'gfs_seamless';
const MODEL_LABEL = 'GFS';

// Hours covered: from two days back (so past track days have winds) to a week ahead
const PAST_DAYS = 2;
const FORECAST_DAYS = 7;

// Stays under the 600-calls-per-minute limit; batches are spaced a minute apart
const BATCH = 560;
const RATE_WINDOW_MS = 61_000;
// A local rebuild reuses recent data instead of spending the rate limit again
const FRESH_MS = 30 * 60 * 1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function isFresh() {
  try {
    return Date.now() - (await stat(INDEX)).mtimeMs < FRESH_MS;
  } catch {
    return false;
  }
}

async function fetchBatch(points) {
  const params = new URLSearchParams({
    latitude: points.map((p) => p.lat).join(','),
    longitude: points.map((p) => p.lon).join(','),
    hourly: 'wind_speed_10m,wind_direction_10m',
    wind_speed_unit: 'kmh',
    timezone: 'GMT',
    past_days: String(PAST_DAYS),
    forecast_days: String(FORECAST_DAYS),
    models: MODEL,
  });
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (res.ok) {
      const body = await res.json();
      return Array.isArray(body) ? body : [body];
    }
    const text = await res.text();
    // Only the per-minute limit clears by waiting; hourly/daily limits won't within this build
    if (res.status !== 429 || attempt === 3 || /hourly|daily/i.test(text)) {
      throw new Error(`Open-Meteo ${res.status}: ${text.slice(0, 200)}`);
    }
    console.warn(`wind: rate limited, retrying in ${RATE_WINDOW_MS / 1000}s`);
    await sleep(RATE_WINDOW_MS);
  }
  throw new Error('unreachable');
}

// "2026-12-09T06:00" (GMT) -> "20261209T06"
const frameKey = (time) => time.slice(0, 13).replace(/-/g, '');

async function main() {
  if (!process.argv.includes('--force') && (await isFresh())) {
    console.log('wind: public/wind is recent, skipping (use --force to refetch)');
    return;
  }

  const nx = Math.round((LON1 - LON0) / STEP) + 1;
  const ny = Math.round((LAT1 - LAT0) / STEP) + 1;
  // Row-major from the south-west corner: index = j * nx + i
  const points = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) points.push({ lat: LAT0 + j * STEP, lon: LON0 + i * STEP });
  }

  const results = [];
  for (let start = 0; start < points.length; start += BATCH) {
    if (start > 0) await sleep(RATE_WINDOW_MS);
    results.push(...(await fetchBatch(points.slice(start, start + BATCH))));
    console.log(`wind: fetched ${results.length}/${points.length} points`);
  }

  const times = results[0]?.hourly?.time ?? [];
  if (!times.length || results.length !== points.length) throw new Error('incomplete response');

  // Replace the whole directory so hours that fell out of the window disappear
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  const frames = [];
  for (let h = 0; h < times.length; h++) {
    // Store u/v (km/h, eastward/northward) so the client can interpolate directly.
    // Meteorological direction is where the wind blows FROM.
    const u = [];
    const v = [];
    let valid = 0;
    for (const r of results) {
      const speed = r.hourly?.wind_speed_10m?.[h];
      const dir = r.hourly?.wind_direction_10m?.[h];
      if (typeof speed !== 'number' || typeof dir !== 'number') {
        u.push(null);
        v.push(null);
        continue;
      }
      const rad = (dir * Math.PI) / 180;
      u.push(Math.round(-speed * Math.sin(rad) * 10) / 10);
      v.push(Math.round(-speed * Math.cos(rad) * 10) / 10);
      valid++;
    }
    // Hours past the model's horizon come back empty; leave them out
    if (valid < points.length / 2) continue;
    const key = frameKey(times[h]);
    await writeFile(join(OUT_DIR, `${key}.json`), JSON.stringify({ time: `${times[h]}:00Z`, u, v }));
    frames.push(key);
  }

  await writeFile(
    INDEX,
    JSON.stringify({
      source: 'Open-Meteo',
      model: MODEL_LABEL,
      generated_at: new Date().toISOString(),
      lat0: LAT0,
      lon0: LON0,
      step: STEP,
      nx,
      ny,
      frames,
    }),
  );
  console.log(`wind: wrote ${frames.length} hourly frames (${frames[0]} to ${frames.at(-1)})`);
}

main().catch((err) => {
  // Never fail the build over wind data; the map just hides the wind layer without it
  console.warn(`wind: skipped, ${err.message}`);
});
