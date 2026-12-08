import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, forwardRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { GeoJSONSourceSpecification, StyleSpecification } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { KaaniPoint, KaaniStorm, KaaniTrackPoint, SpeedUnit } from '../types/api';
import { formatSpeed, speedUnitLabel } from '../utils/format';

// Vite pre-bundles maplibre-gl, which breaks its default import.meta.url-relative
// worker lookup; without a worker, GeoJSON sources never load and no overlays draw.
// Keep workerCount at 1 (MapLibre defaults to up to 3 on Safari, which can hit
// iOS WebKit's memory watchdog alongside WebGL2 + satellite tiles).
maplibregl.setWorkerUrl(maplibreWorkerUrl);
maplibregl.setWorkerCount(1);

const MALE_LAT = 4.175;
const MALE_LON = 73.509;

type GeoJsonData = GeoJSONSourceSpecification['data'];

interface OverlayGeoJson {
  cone: GeoJsonData;
  circles: GeoJsonData;
  sightline: GeoJsonData;
  track: GeoJsonData;
  stations: GeoJsonData;
  nodes: GeoJsonData;
}

export interface MapLibreCanvasHandle {
  resetView: () => void;
}

interface MapLibreMapCanvasProps {
  storm: KaaniStorm | null;
  points: KaaniPoint[];
  speedUnit: SpeedUnit;
  activeDay: number | null;
  activeStationName: string | null;
  onSelectDay: (day: number) => void;
  onSelectStation: (name: string) => void;
  onFallback: () => void;
}

function buildCircleRing(
  lon: number,
  lat: number,
  radiusDeg: number,
  steps = 64,
): [number, number][] {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([lon + (Math.cos(theta) * radiusDeg) / cosLat, lat + Math.sin(theta) * radiusDeg]);
  }
  return ring;
}

function buildConeRing(
  track: (KaaniTrackPoint & { lat: number; lon: number; day: number })[],
): [number, number][] {
  if (track.length < 2) return [];
  const upper: [number, number][] = [];
  const lower: [number, number][] = [];

  for (let i = 0; i < track.length; i++) {
    const cur = track[i];
    const prev = track[Math.max(0, i - 1)];
    const next = track[Math.min(track.length - 1, i + 1)];
    const dLon = next.lon - prev.lon;
    const dLat = next.lat - prev.lat;
    const len = Math.hypot(dLon, dLat) || 1;
    const ux = -dLat / len;
    const uy = dLon / len;
    const r = cur.uncertainty_deg ?? 0.25;
    upper.push([cur.lon + ux * r, cur.lat + uy * r]);
    lower.unshift([cur.lon - ux * r, cur.lat - uy * r]);
  }
  const ring = [...upper, ...lower];
  if (ring.length > 0) ring.push(ring[0]);
  return ring;
}

function buildSatelliteStyle(initial: OverlayGeoJson): StyleSpecification {
  return {
    version: 8,
    sources: {
      esri: {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        attribution: 'Imagery © Esri',
      },
      'esri-labels': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
      },
      'kaani-cone': { type: 'geojson', data: initial.cone },
      'kaani-circles': { type: 'geojson', data: initial.circles },
      'kaani-sightline': { type: 'geojson', data: initial.sightline },
      'kaani-track': { type: 'geojson', data: initial.track },
      'kaani-stations': { type: 'geojson', data: initial.stations },
      'kaani-nodes': { type: 'geojson', data: initial.nodes },
    },
    layers: [
      {
        id: 'esri-imagery',
        type: 'raster',
        source: 'esri',
        minzoom: 0,
        maxzoom: 14,
        paint: { 'raster-brightness-max': 0.86, 'raster-contrast': 0.08 },
      },
      {
        id: 'esri-labels',
        type: 'raster',
        source: 'esri-labels',
        minzoom: 0,
        maxzoom: 14,
        paint: { 'raster-opacity': 0.72 },
      },
      {
        id: 'kaani-cone-fill',
        type: 'fill',
        source: 'kaani-cone',
        paint: { 'fill-color': '#f97316', 'fill-opacity': 0.24 },
      },
      {
        id: 'kaani-cone-line',
        type: 'line',
        source: 'kaani-cone',
        paint: {
          'line-color': '#fdba74',
          'line-width': 1.8,
          'line-opacity': 0.85,
          'line-dasharray': [4, 3],
        },
      },
      {
        id: 'kaani-circles-fill',
        type: 'fill',
        source: 'kaani-circles',
        paint: {
          'fill-color': '#fb923c',
          'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.22, 0.07],
        },
      },
      {
        id: 'kaani-circles-line',
        type: 'line',
        source: 'kaani-circles',
        paint: {
          'line-color': ['case', ['==', ['get', 'selected'], 1], '#ffffff', '#fed7aa'],
          'line-width': ['case', ['==', ['get', 'selected'], 1], 2, 1.2],
          'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.95, 0.6],
          'line-dasharray': [2, 3],
        },
      },
      {
        id: 'kaani-sightline-line',
        type: 'line',
        source: 'kaani-sightline',
        paint: {
          'line-color': '#e2e8f0',
          'line-width': 1.6,
          'line-opacity': 0.75,
          'line-dasharray': [3, 4],
        },
      },
      {
        id: 'kaani-track-casing',
        type: 'line',
        source: 'kaani-track',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#090d14', 'line-width': 6, 'line-opacity': 0.88 },
      },
      {
        id: 'kaani-track-line',
        type: 'line',
        source: 'kaani-track',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#fb923c', 'line-width': 3.2, 'line-opacity': 1 },
      },
      {
        id: 'kaani-stations-circle',
        type: 'circle',
        source: 'kaani-stations',
        paint: {
          'circle-radius': ['get', 'radius'],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#090d14',
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'kaani-nodes-ring',
        type: 'circle',
        source: 'kaani-nodes',
        filter: ['==', ['get', 'selected'], 1],
        paint: {
          'circle-radius': 13,
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2.2,
        },
      },
      {
        id: 'kaani-nodes-circle',
        type: 'circle',
        source: 'kaani-nodes',
        paint: {
          'circle-radius': ['get', 'radius'],
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#090d14',
          'circle-stroke-width': 2.2,
        },
      },
    ],
  };
}

export const MapLibreMapCanvas = forwardRef<MapLibreCanvasHandle, MapLibreMapCanvasProps>(
  function MapLibreMapCanvas(
    {
      storm,
      points,
      speedUnit,
      activeDay,
      activeStationName,
      onSelectDay,
      onSelectStation,
      onFallback,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<maplibregl.Map | null>(null);
    const markersRef = useRef<maplibregl.Marker[]>([]);
    const hasFitBoundsRef = useRef(false);

    const track = useMemo(
      () =>
        (storm?.track ?? []).filter(
          (pt): pt is KaaniTrackPoint & { lat: number; lon: number; day: number } =>
            pt.lat !== null && pt.lon !== null && pt.day !== null,
        ),
      [storm],
    );

    const activeTrackPoint = track.find((pt) => pt.day === activeDay) ?? track[0] ?? null;

    const bounds = useMemo(() => {
      const b = new maplibregl.LngLatBounds();
      let count = 0;
      for (const pt of track) {
        b.extend([pt.lon, pt.lat]);
        count++;
      }
      for (const st of points) {
        if (st.latitude !== null && st.longitude !== null) {
          b.extend([st.longitude, st.latitude]);
          count++;
        }
      }
      return count > 0 ? b : null;
    }, [track, points]);

    const overlays = useMemo<OverlayGeoJson>(() => {
      const peakDays = new Set(storm?.peak ?? []);
      const coneRing = buildConeRing(track);

      return {
        cone: {
          type: 'FeatureCollection',
          features:
            coneRing.length >= 4
              ? [
                  {
                    type: 'Feature',
                    properties: {},
                    geometry: { type: 'Polygon', coordinates: [coneRing] },
                  },
                ]
              : [],
        },
        circles: {
          type: 'FeatureCollection',
          features: track.map((pt) => ({
            type: 'Feature',
            properties: { selected: pt.day === activeDay ? 1 : 0 },
            geometry: {
              type: 'Polygon',
              coordinates: [buildCircleRing(pt.lon, pt.lat, pt.uncertainty_deg ?? 0.25)],
            },
          })),
        },
        track: {
          type: 'FeatureCollection',
          features:
            track.length >= 2
              ? [
                  {
                    type: 'Feature',
                    properties: {},
                    geometry: {
                      type: 'LineString',
                      coordinates: track.map((pt) => [pt.lon, pt.lat]),
                    },
                  },
                ]
              : [],
        },
        sightline: {
          type: 'FeatureCollection',
          features: activeTrackPoint
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: {
                    type: 'LineString',
                    coordinates: [
                      [activeTrackPoint.lon, activeTrackPoint.lat],
                      [MALE_LON, MALE_LAT],
                    ],
                  },
                },
              ]
            : [],
        },
        nodes: {
          type: 'FeatureCollection',
          features: track.map((pt, idx) => {
            const isCurrent = storm?.current?.day === pt.day || idx === 0;
            const isPeak = peakDays.has(pt.day);
            return {
              type: 'Feature',
              properties: {
                day: pt.day,
                selected: pt.day === activeDay ? 1 : 0,
                color: isPeak ? '#ef4444' : isCurrent ? '#ffffff' : '#f97316',
                radius: isCurrent ? 8 : 6.5,
              },
              geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
            };
          }),
        },
        stations: {
          type: 'FeatureCollection',
          features: points
            .filter((st) => st.latitude !== null && st.longitude !== null)
            .map((st) => {
              const isActive = activeStationName === st.name;
              const isMale = st.name.toLowerCase().includes('male');
              return {
                type: 'Feature',
                properties: {
                  name: st.name,
                  active: isActive ? 1 : 0,
                  color: isActive ? '#38bdf8' : '#f1f5f9',
                  radius: isActive ? 7 : isMale ? 5.5 : 4.5,
                },
                geometry: { type: 'Point', coordinates: [st.longitude!, st.latitude!] },
              };
            }),
        },
      };
    }, [track, storm, points, activeDay, activeTrackPoint, activeStationName]);

    const overlaysRef = useRef(overlays);
    overlaysRef.current = overlays;
    const onSelectDayRef = useRef(onSelectDay);
    onSelectDayRef.current = onSelectDay;
    const onSelectStationRef = useRef(onSelectStation);
    onSelectStationRef.current = onSelectStation;
    const onFallbackRef = useRef(onFallback);
    onFallbackRef.current = onFallback;

    const pushGeoJson = useCallback((map: maplibregl.Map, data: OverlayGeoJson) => {
      const entries: [string, GeoJsonData][] = [
        ['kaani-cone', data.cone],
        ['kaani-circles', data.circles],
        ['kaani-sightline', data.sightline],
        ['kaani-track', data.track],
        ['kaani-stations', data.stations],
        ['kaani-nodes', data.nodes],
      ];
      for (const [id, geo] of entries) {
        try {
          const src = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
          if (src) {
            src.setData(geo as Parameters<maplibregl.GeoJSONSource['setData']>[0]);
          }
        } catch {
          // ignore transient source state errors
        }
      }
    }, []);

    const syncMarkers = useCallback(
      (map: maplibregl.Map) => {
        for (const m of markersRef.current) m.remove();
        markersRef.current = [];

        const unitLbl = speedUnitLabel(speedUnit);

        for (const st of points) {
          if (st.latitude === null || st.longitude === null) continue;
          const isActive = activeStationName === st.name;
          const isMale = st.name.toLowerCase().includes('male');
          if (!isMale && !isActive) continue;

          const wind = st.current?.wind_speed_mph;
          const root = document.createElement('div');
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.textContent =
            wind !== null && wind !== undefined
              ? `${st.name} · ${formatSpeed(wind, speedUnit, 0)} ${unitLbl}`
              : st.name;
          pill.style.cssText =
            'display:block;white-space:nowrap;background:rgba(13,15,18,0.92);border:1px solid rgba(255,255,255,0.28);color:#f1f5f9;font-family:IBM Plex Sans,sans-serif;font-variant-numeric:tabular-nums;font-size:11px;font-weight:500;padding:2px 7px;border-radius:4px;cursor:pointer;margin-right:12px;';
          pill.addEventListener('click', (e) => {
            e.stopPropagation();
            onSelectStationRef.current(st.name);
          });
          root.appendChild(pill);

          const marker = new maplibregl.Marker({ element: root, anchor: 'right' })
            .setLngLat([st.longitude, st.latitude])
            .addTo(map);
          markersRef.current.push(marker);
        }

        for (const pt of track) {
          const isSelected = pt.day === activeDay;
          const root = document.createElement('div');
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.textContent = `Dec ${pt.day}`;
          pill.style.cssText = `display:block;white-space:nowrap;background:${
            isSelected ? '#1f252f' : 'rgba(13,15,18,0.92)'
          };border:1px solid ${
            isSelected ? '#ffffff' : 'rgba(255,255,255,0.28)'
          };color:${
            isSelected ? '#ffffff' : '#e2e8f0'
          };font-family:IBM Plex Sans,sans-serif;font-variant-numeric:tabular-nums;font-size:11px;font-weight:${
            isSelected ? '600' : '500'
          };padding:2px 7px;border-radius:4px;cursor:pointer;margin-bottom:14px;`;
          pill.addEventListener('click', (e) => {
            e.stopPropagation();
            onSelectDayRef.current(pt.day);
          });
          root.appendChild(pill);

          const marker = new maplibregl.Marker({ element: root, anchor: 'bottom' })
            .setLngLat([pt.lon, pt.lat])
            .addTo(map);
          markersRef.current.push(marker);
        }
      },
      [points, track, activeDay, activeStationName, speedUnit],
    );

    const syncMarkersRef = useRef(syncMarkers);
    syncMarkersRef.current = syncMarkers;

    useImperativeHandle(
      ref,
      () => ({
        resetView: () => {
          const map = mapRef.current;
          if (!map) return;
          try {
            if (bounds) {
              map.fitBounds(bounds, { padding: 48, maxZoom: 6, duration: 400 });
            } else {
              map.flyTo({ center: [77.2, 2.8], zoom: 4.6 });
            }
          } catch {
            // ignore fitBounds error on narrow/collapsed viewport
          }
        },
      }),
      [bounds],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container || mapRef.current) return;

      let map: maplibregl.Map;
      try {
        map = new maplibregl.Map({
          container,
          style: buildSatelliteStyle(overlaysRef.current),
          center: [77.2, 2.8],
          zoom: 4.6,
          minZoom: 3,
          maxZoom: 14,
          pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          maxTileCacheSize: 20,
          interactive: true,
          scrollZoom: true,
          dragPan: true,
          touchZoomRotate: true,
          doubleClickZoom: true,
          attributionControl: { compact: true },
        });
      } catch {
        onFallbackRef.current();
        return;
      }

      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-left');

      map.once('load', () => {
        pushGeoJson(map, overlaysRef.current);
        syncMarkersRef.current(map);
      });

      const canvas = map.getCanvas();
      const onContextLost = (e: Event) => {
        e.preventDefault();
        onFallbackRef.current();
      };
      canvas.addEventListener('webglcontextlost', onContextLost);

      map.on('click', 'kaani-nodes-circle', (e) => {
        const day = e.features?.[0]?.properties?.day;
        if (typeof day === 'number') onSelectDayRef.current(day);
      });
      map.on('click', 'kaani-stations-circle', (e) => {
        const name = e.features?.[0]?.properties?.name;
        if (typeof name === 'string') onSelectStationRef.current(name);
      });
      for (const layerId of ['kaani-nodes-circle', 'kaani-stations-circle']) {
        map.on('mouseenter', layerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
        });
      }

      let lastW = container.clientWidth;
      let lastH = container.clientHeight;
      let resizeRaf: number | null = null;
      const ro = new ResizeObserver(() => {
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0 || (w === lastW && h === lastH)) return;
        lastW = w;
        lastH = h;
        if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = null;
          map.resize();
        });
      });
      ro.observe(container);

      mapRef.current = map;

      return () => {
        if (resizeRaf !== null) cancelAnimationFrame(resizeRaf);
        ro.disconnect();
        canvas.removeEventListener('webglcontextlost', onContextLost);
        for (const m of markersRef.current) m.remove();
        markersRef.current = [];
        map.remove();
        mapRef.current = null;
        hasFitBoundsRef.current = false;
      };
    }, [pushGeoJson]);

    useEffect(() => {
      const map = mapRef.current;
      if (!map) return;

      pushGeoJson(map, overlays);
      syncMarkers(map);

      if (!hasFitBoundsRef.current && bounds) {
        try {
          map.fitBounds(bounds, { padding: 48, maxZoom: 6, duration: 0 });
          hasFitBoundsRef.current = true;
        } catch {
          // ignore if container hasn't laid out yet
        }
      }
    }, [overlays, pushGeoJson, syncMarkers, bounds]);

    return (
      <div
        dir="ltr"
        ref={containerRef}
        className="w-full h-[360px] sm:h-[430px] lg:flex-1 lg:min-h-[480px] touch-none"
      />
    );
  },
);

export default MapLibreMapCanvas;
