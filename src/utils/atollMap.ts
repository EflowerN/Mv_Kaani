import atollShapes from '../data/atolls.json';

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

function ringToPath(ring: Ring): string {
  let d = '';
  for (let i = 0; i < ring.length; i += 1) {
    const [lon, lat] = ring[i];
    const x = PADDING + (maxLat - lat) * scale;
    const y = PADDING + (lon - minLon) * scale;
    d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return `${d}Z`;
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
