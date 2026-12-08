import type { KaaniResponse, KaaniTrackPoint } from '../types/api';

const MVT_OFFSET_MS = 5 * 60 * 60 * 1000;

type PlottedTrackPoint = KaaniTrackPoint & { lat: number; lon: number; day: number };

// Day-of-month and fraction of that day elapsed, in Maldives time (UTC+5)
export function mvtDayProgress(now: number): { day: number; fraction: number } {
  const d = new Date(now + MVT_OFFSET_MS);
  const secs = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
  return { day: d.getUTCDate(), fraction: secs / 86400 };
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

// Estimated position right now: each track point is treated as the 00:00 MVT fix for its day,
// and the storm is assumed to move linearly towards the next day's point.
export function estimateNowPosition(
  track: PlottedTrackPoint[],
  now: number,
): { lat: number; lon: number } | null {
  if (track.length === 0) return null;
  const { day, fraction } = mvtDayProgress(now);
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
