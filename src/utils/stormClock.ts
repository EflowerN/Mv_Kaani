import type { KaaniResponse, KaaniTrackPoint } from '../types/api';

const MVT_OFFSET_MS = 5 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
// Each daily track point is the storm's position around midday MVT: the Dec 9 note puts it
// "about 600 km southeast of Malé at 12:30" (the point is 571 km out), and the GFS and Met
// Office model centres pass the points between 07:00 and 19:00 MVT on their day.
const TRACK_FIX_OFFSET_MS = 12 * HOUR_MS;

type PlottedTrackPoint = KaaniTrackPoint & { lat: number; lon: number; day: number };

// Day-of-month and fraction of that day elapsed, in Maldives time (UTC+5)
export function mvtDayProgress(now: number): { day: number; fraction: number } {
  const d = new Date(now + MVT_OFFSET_MS);
  const secs = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
  return { day: d.getUTCDate(), fraction: secs / 86400 };
}

// When the storm is at a track day's point (midday MVT that day), as epoch ms. Track days carry
// no month, so take the month around `ref` (a day far behind/ahead of today is next/previous month).
export function trackFixTimeMs(day: number, ref: number): number {
  const d = new Date(ref + MVT_OFFSET_MS);
  let month = d.getUTCMonth();
  if (day - d.getUTCDate() > 15) month -= 1;
  else if (d.getUTCDate() - day > 15) month += 1;
  return Date.UTC(d.getUTCFullYear(), month, day) - MVT_OFFSET_MS + TRACK_FIX_OFFSET_MS;
}

// Time at which the storm passes the point on the track nearest to lon/lat, using the same
// "daily fix at midday MVT, linear in between" model as estimateNowPosition
export function trackTimeAt(
  track: PlottedTrackPoint[],
  lon: number,
  lat: number,
  ref: number,
): number | null {
  if (track.length < 2) return null;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  let best = { dist: Infinity, idx: 0, t: 0 };
  for (let i = 0; i + 1 < track.length; i++) {
    const a = track[i];
    const b = track[i + 1];
    // Project onto the segment in a locally flat frame (longitude scaled by cos(lat))
    const ax = a.lon * cosLat;
    const bx = b.lon * cosLat;
    const px = lon * cosLat;
    const dx = bx - ax;
    const dy = b.lat - a.lat;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (lat - a.lat) * dy) / len2));
    const dist = Math.hypot(ax + dx * t - px, a.lat + dy * t - lat);
    if (dist < best.dist) best = { dist, idx: i, t };
  }
  const start = trackFixTimeMs(track[best.idx].day, ref);
  const end = trackFixTimeMs(track[best.idx + 1].day, ref);
  // Whole hours, matching the hourly wind data
  return Math.round((start + (end - start) * best.t) / HOUR_MS) * HOUR_MS;
}

// Day the track/timeline should open on: today if the forecast covers it, else the API's current day
export function defaultStormDay(kaani: KaaniResponse | null, now: number): number | null {
  const storm = kaani?.storm;
  if (!storm) return null;
  const { day } = mvtDayProgress(now);
  const covered =
    storm.track?.some((pt) => pt.day === day) || storm.week?.some((w) => w.day === day);
  return covered ? day : (storm.current?.day ?? storm.track?.[0]?.day ?? null);
}

// Estimated position at a moment: each track point is treated as the midday MVT fix for its
// day, and the storm is assumed to move linearly towards the next day's point.
export function estimateNowPosition(
  track: PlottedTrackPoint[],
  now: number,
): { lat: number; lon: number } | null {
  if (track.length === 0) return null;
  // Counting days from midday makes `day`/`fraction` relative to the fixes
  const { day, fraction } = mvtDayProgress(now - TRACK_FIX_OFFSET_MS);
  const first = track[0];
  const last = track[track.length - 1];
  if (day < first.day) return { lat: first.lat, lon: first.lon };
  if (day >= last.day) return { lat: last.lat, lon: last.lon };

  let idx = 0;
  while (idx + 1 < track.length && track[idx + 1].day <= day) idx++;
  const cur = track[idx];
  const next = track[idx + 1];
  if (!next) return { lat: cur.lat, lon: cur.lon };
  // Spread the move evenly if the next fix is more than one day away
  const t = Math.min(1, (day - cur.day + fraction) / Math.max(1, next.day - cur.day));
  return {
    lat: cur.lat + (next.lat - cur.lat) * t,
    lon: cur.lon + (next.lon - cur.lon) * t,
  };
}
