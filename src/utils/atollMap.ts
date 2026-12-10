import atollShapes from '../data/atolls.json';
import { haversineKm } from './format';
import type { UserLocation } from './location';

type Ring = [number, number][];
type PolygonRings = Ring[];

interface AtollFeature {
  properties: { code: string; name: string };
  geometry: { type: string; coordinates: unknown };
}

export interface AtollMapPath {
  code: string;
  name: string;
  d: string;
}

// A wide, north-left strip: the atoll chain runs horizontally (north → south),
// which fits the alert banner better than the usual tall north-up map.
const WIDTH = 1000;
const PADDING = 14;

const features = atollShapes.features as unknown as AtollFeature[];

function polygonsOf(geometry: AtollFeature['geometry']): PolygonRings[] {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates as PolygonRings];
  }
  return geometry.coordinates as PolygonRings[];
}

let minLon = Infinity;
let maxLon = -Infinity;
let minLat = Infinity;
let maxLat = -Infinity;

for (const feature of features) {
  for (const polygon of polygonsOf(feature.geometry)) {
    for (const [lon, lat] of polygon[0]) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
}

const scale = (WIDTH - PADDING * 2) / (maxLat - minLat);
const height = Math.round((maxLon - minLon) * scale + PADDING * 2);

/** Position on the atoll map's SVG for a latitude / longitude */
export function projectToAtollMap(lat: number, lon: number): [number, number] {
  return [PADDING + (maxLat - lat) * scale, PADDING + (lon - minLon) * scale];
}

function ringToPath(ring: Ring): string {
  let d = '';
  for (let i = 0; i < ring.length; i += 1) {
    const [lon, lat] = ring[i];
    const [x, y] = projectToAtollMap(lat, lon);
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return `${d}Z`;
}

function insideRing(lat: number, lon: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Outlines hug the reefs, so a resort or a boat just outside one still belongs to it
const NEAR_ATOLL_KM = 40;

/** The atoll a position is in (or right beside), or null outside the Maldives */
export function atollAt(at: UserLocation): { code: string; name: string } | null {
  let best: AtollFeature['properties'] | null = null;
  let bestKm = NEAR_ATOLL_KM;
  for (const feature of features) {
    for (const polygon of polygonsOf(feature.geometry)) {
      if (insideRing(at.lat, at.lon, polygon[0])) return feature.properties;
      for (const [lon, lat] of polygon[0]) {
        const km = haversineKm(at.lat, at.lon, lat, lon);
        if (km < bestKm) {
          best = feature.properties;
          bestKm = km;
        }
      }
    }
  }
  return best;
}

export const ATOLL_MAP_VIEWBOX = `0 0 ${WIDTH} ${height}`;
export const ATOLL_MAP_ATTRIBUTION = atollShapes.attribution;

export const ATOLL_MAP_PATHS: AtollMapPath[] = features.map((feature) => ({
  code: feature.properties.code,
  name: feature.properties.name,
  d: polygonsOf(feature.geometry)
    .map((polygon) => ringToPath(polygon[0]))
    .join(''),
}));
