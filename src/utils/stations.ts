import type { KaaniPoint } from '../types/api';
import { nearestPlace, type UserLocation } from './location';

const MALE_LAT = 4.175;
const MALE_LON = 73.509;
// A reader further than this from every tracked city is likely outside the Maldives, so
// their nearest city means little and Malé stays the reference
const NEAREST_CITY_MAX_KM = 300;

function positionOf(p: KaaniPoint): { lat: number; lon: number } | null {
  return p.latitude !== null && p.longitude !== null ? { lat: p.latitude, lon: p.longitude } : null;
}

export function isMale(name: string): boolean {
  return name.toLowerCase().includes('male');
}

export function malePoint(points: KaaniPoint[]): KaaniPoint | null {
  return points.find((p) => isMale(p.name)) ?? null;
}

// Where the storm's distance (and the map's dashed line to it) is measured to: the selected
// city when it has a position, Malé otherwise
export function distanceTarget(
  points: KaaniPoint[],
  activeName: string | null,
): { lat: number; lon: number } {
  const active = points.find((p) => p.name === activeName);
  return (active && positionOf(active)) ?? { lat: MALE_LAT, lon: MALE_LON };
}

export function nearestCity(points: KaaniPoint[], from: UserLocation): KaaniPoint | null {
  return nearestPlace(points, positionOf, from, NEAREST_CITY_MAX_KM);
}
