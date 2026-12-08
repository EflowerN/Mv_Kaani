import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSourceSpecification, StyleSpecification } from 'maplibre-gl';
import { ExternalLink, LocateFixed } from 'lucide-react';
import type { KaaniPoint, KaaniResponse, KaaniTrackPoint, LangMode } from '../types/api';
import {
  degToCompass,
  formatMvtTime,
  formatNumber,
  formatShortDate,
  haversineKm,
  severityColor,
} from '../utils/format';
import { t } from '../utils/i18n';

interface CycloneTrackMapProps {
  kaani: KaaniResponse | null;
  lang: LangMode;
  selectedDay: number | null;
  onSelectDay: (day: number) => void;
}

const MALE_LAT = 4.175;
const MALE_LON = 73.509;
const ZOOM_EARTH_URL =
  'https://zoom.earth/places/maldives/male/#overlays=labels:off,lines:off';

const SATELLITE_STYLE: StyleSpecification = {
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
  },
  layers: [
    {
      id: 'esri-imagery',
      type: 'raster',
      source: 'esri',
      minzoom: 0,
      maxzoom: 14,
      paint: {
        'raster-brightness-max': 0.88,
        'raster-contrast': 0.08,
      },
    },
    {
      id: 'esri-labels',
      type: 'raster',
      source: 'esri-labels',
      minzoom: 0,
      maxzoom: 14,
      paint: {
        'raster-opacity': 0.72,
      },
    },
  ],
};

// Build a 64-vertex GeoJSON circle ring [lon, lat] around a center in degrees
function buildCircleRing(lon: number, lat: number, radiusDeg: number, steps = 64): [number, number][] {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([lon + (Math.cos(theta) * radiusDeg) / cosLat, lat + Math.sin(theta) * radiusDeg]);
  }
  return ring;
}

// Build smooth GeoJSON uncertainty cone polygon [lon, lat]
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

export const CycloneTrackMap = memo(function CycloneTrackMap({
  kaani,
  lang,
  selectedDay,
  onSelectDay,
}: CycloneTrackMapProps) {
  const [selectedStation, setSelectedStation] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const hasFitBoundsRef = useRef(false);
  const readyRef = useRef(false);

  const storm = kaani?.storm ?? null;
  const track = useMemo(
    () =>
      (storm?.track ?? []).filter(
        (pt): pt is KaaniTrackPoint & { lat: number; lon: number; day: number } =>
          pt.lat !== null && pt.lon !== null && pt.day !== null,
      ),
    [storm],
  );

  const activeDay = selectedDay ?? storm?.current?.day ?? track[0]?.day ?? null;
  const activeTrackPoint = track.find((pt) => pt.day === activeDay) ?? track[0] ?? null;
  const activeNote = activeDay !== null ? storm?.day_notes?.[String(activeDay)] : undefined;
  const activeWeekDay =
    activeDay !== null ? storm?.week?.find((w) => w.day === activeDay) : undefined;

  const activeStation: KaaniPoint | null = useMemo(() => {
    if (!kaani?.points?.length) return null;
    if (!selectedStation) return kaani.points[0] ?? null;
    return kaani.points.find((p) => p.name === selectedStation) ?? kaani.points[0] ?? null;
  }, [kaani, selectedStation]);

  const bounds = useMemo(() => {
    const b = new maplibregl.LngLatBounds();
    let count = 0;
    for (const pt of track) {
      b.extend([pt.lon, pt.lat]);
      count++;
    }
    for (const st of kaani?.points ?? []) {
      if (st.latitude !== null && st.longitude !== null) {
        b.extend([st.longitude, st.latitude]);
        count++;
      }
    }
    return count > 0 ? b : null;
  }, [track, kaani?.points]);

  // Sync high-contrast WebGL storm cone, circles, track line, sightline, nodes, and HTML labels
  const syncOverlays = useCallback(
    (map: maplibregl.Map) => {
      if (!readyRef.current && !map.isStyleLoaded()) return;

      const peakDays = new Set(storm?.peak ?? []);
      const coneRing = buildConeRing(track);

      const coneGeoJson: GeoJSONSourceSpecification['data'] = {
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
      };

      const circlesGeoJson: GeoJSONSourceSpecification['data'] = {
        type: 'FeatureCollection',
        features: track.map((pt) => ({
          type: 'Feature',
          properties: { selected: pt.day === activeDay ? 1 : 0 },
          geometry: {
            type: 'Polygon',
            coordinates: [buildCircleRing(pt.lon, pt.lat, pt.uncertainty_deg ?? 0.25)],
          },
        })),
      };

      const trackGeoJson: GeoJSONSourceSpecification['data'] = {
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
      };

      const sightlineGeoJson: GeoJSONSourceSpecification['data'] = {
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
      };

      const nodesGeoJson: GeoJSONSourceSpecification['data'] = {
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
              radius: isCurrent ? 7.5 : 6.5,
            },
            geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
          };
        }),
      };

      const stationsGeoJson: GeoJSONSourceSpecification['data'] = {
        type: 'FeatureCollection',
        features: (kaani?.points ?? [])
          .filter((st) => st.latitude !== null && st.longitude !== null)
          .map((st) => {
            const isActive = activeStation?.name === st.name;
            const isMale = st.name.toLowerCase().includes('male');
            return {
              type: 'Feature',
              properties: {
                name: st.name,
                active: isActive ? 1 : 0,
                color: isActive ? '#38bdf8' : '#f1f5f9',
                radius: isActive ? 6.5 : isMale ? 5.5 : 4.5,
              },
              geometry: { type: 'Point', coordinates: [st.longitude!, st.latitude!] },
            };
          }),
      };

      const upsertSource = (id: string, data: GeoJSONSourceSpecification['data']) => {
        const existing = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
        if (existing) {
          existing.setData(data as Parameters<maplibregl.GeoJSONSource['setData']>[0]);
        } else {
          map.addSource(id, { type: 'geojson', data });
        }
      };

      upsertSource('kaani-cone', coneGeoJson);
      upsertSource('kaani-circles', circlesGeoJson);
      upsertSource('kaani-sightline', sightlineGeoJson);
      upsertSource('kaani-track', trackGeoJson);
      upsertSource('kaani-stations', stationsGeoJson);
      upsertSource('kaani-nodes', nodesGeoJson);

      if (!map.getLayer('kaani-cone-fill')) {
        map.addLayer({
          id: 'kaani-cone-fill',
          type: 'fill',
          source: 'kaani-cone',
          paint: {
            'fill-color': '#f97316',
            'fill-opacity': 0.24,
          },
        });
      }

      if (!map.getLayer('kaani-cone-line')) {
        map.addLayer({
          id: 'kaani-cone-line',
          type: 'line',
          source: 'kaani-cone',
          paint: {
            'line-color': '#fdba74',
            'line-width': 1.6,
            'line-opacity': 0.8,
            'line-dasharray': [4, 3],
          },
        });
      }

      if (!map.getLayer('kaani-circles-fill')) {
        map.addLayer({
          id: 'kaani-circles-fill',
          type: 'fill',
          source: 'kaani-circles',
          paint: {
            'fill-color': '#fb923c',
            'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.22, 0.05],
          },
        });
      }

      if (!map.getLayer('kaani-circles-line')) {
        map.addLayer({
          id: 'kaani-circles-line',
          type: 'line',
          source: 'kaani-circles',
          paint: {
            'line-color': ['case', ['==', ['get', 'selected'], 1], '#ffffff', '#fed7aa'],
            'line-width': ['case', ['==', ['get', 'selected'], 1], 1.8, 1],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.9, 0.48],
            'line-dasharray': [2, 3],
          },
        });
      }

      if (!map.getLayer('kaani-sightline-line')) {
        map.addLayer({
          id: 'kaani-sightline-line',
          type: 'line',
          source: 'kaani-sightline',
          paint: {
            'line-color': '#e2e8f0',
            'line-width': 1.5,
            'line-opacity': 0.72,
            'line-dasharray': [3, 4],
          },
        });
      }

      if (!map.getLayer('kaani-track-casing')) {
        map.addLayer({
          id: 'kaani-track-casing',
          type: 'line',
          source: 'kaani-track',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#090d14',
            'line-width': 5.5,
            'line-opacity': 0.85,
          },
        });
      }

      if (!map.getLayer('kaani-track-line')) {
        map.addLayer({
          id: 'kaani-track-line',
          type: 'line',
          source: 'kaani-track',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#fb923c',
            'line-width': 3,
            'line-opacity': 1,
          },
        });
      }

      if (!map.getLayer('kaani-stations-circle')) {
        map.addLayer({
          id: 'kaani-stations-circle',
          type: 'circle',
          source: 'kaani-stations',
          paint: {
            'circle-radius': ['get', 'radius'],
            'circle-color': ['get', 'color'],
            'circle-stroke-color': '#090d14',
            'circle-stroke-width': 2,
          },
        });
      }

      if (!map.getLayer('kaani-nodes-ring')) {
        map.addLayer({
          id: 'kaani-nodes-ring',
          type: 'circle',
          source: 'kaani-nodes',
          filter: ['==', ['get', 'selected'], 1],
          paint: {
            'circle-radius': 12.5,
            'circle-color': 'rgba(0,0,0,0)',
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
          },
        });
      }

      if (!map.getLayer('kaani-nodes-circle')) {
        map.addLayer({
          id: 'kaani-nodes-circle',
          type: 'circle',
          source: 'kaani-nodes',
          paint: {
            'circle-radius': ['get', 'radius'],
            'circle-color': ['get', 'color'],
            'circle-stroke-color': '#090d14',
            'circle-stroke-width': 2.2,
          },
        });
      }

      // Clean HTML pill labels (never set transform on the Marker root element!)
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];

      // Station wind callout pill for Malé and currently selected station
      for (const st of kaani?.points ?? []) {
        if (st.latitude === null || st.longitude === null) continue;
        const isActive = activeStation?.name === st.name;
        const isMale = st.name.toLowerCase().includes('male');
        if (!isMale && !isActive) continue;

        const wind = st.current?.wind_speed_mph;
        const root = document.createElement('div');
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.textContent =
          wind !== null && wind !== undefined
            ? `${st.name} · ${Math.round(wind)} mph`
            : st.name;
        pill.style.cssText =
          'display:block;white-space:nowrap;background:rgba(13,15,18,0.9);border:1px solid rgba(255,255,255,0.22);color:#f1f5f9;font-family:IBM Plex Sans,sans-serif;font-variant-numeric:tabular-nums;font-size:11px;font-weight:500;padding:2px 7px;border-radius:4px;cursor:pointer;margin-right:12px;';
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          setSelectedStation(st.name);
        });
        root.appendChild(pill);

        const marker = new maplibregl.Marker({ element: root, anchor: 'right' })
          .setLngLat([st.longitude, st.latitude])
          .addTo(map);
        markersRef.current.push(marker);
      }

      // Day label pills above track nodes
      for (const pt of track) {
        const isSelected = pt.day === activeDay;
        const root = document.createElement('div');
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.textContent = `Dec ${pt.day}`;
        pill.style.cssText = `display:block;white-space:nowrap;background:${
          isSelected ? '#1f252f' : 'rgba(13,15,18,0.9)'
        };border:1px solid ${
          isSelected ? '#ffffff' : 'rgba(255,255,255,0.25)'
        };color:${
          isSelected ? '#ffffff' : '#e2e8f0'
        };font-family:IBM Plex Sans,sans-serif;font-variant-numeric:tabular-nums;font-size:11px;font-weight:${
          isSelected ? '600' : '500'
        };padding:2px 7px;border-radius:4px;cursor:pointer;margin-bottom:13px;`;
        pill.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectDay(pt.day);
        });
        root.appendChild(pill);

        const marker = new maplibregl.Marker({ element: root, anchor: 'bottom' })
          .setLngLat([pt.lon, pt.lat])
          .addTo(map);
        markersRef.current.push(marker);
      }
    },
    [track, storm, kaani?.points, activeDay, activeTrackPoint, activeStation, onSelectDay],
  );

  const syncOverlaysRef = useRef(syncOverlays);
  syncOverlaysRef.current = syncOverlays;
  const onSelectDayRef = useRef(onSelectDay);
  onSelectDayRef.current = onSelectDay;

  // 1. Initialize MapLibre GL satellite map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: SATELLITE_STYLE,
      center: [77.2, 2.8],
      zoom: 4.6,
      minZoom: 3,
      maxZoom: 12,
      attributionControl: { compact: true },
    });

    map.scrollZoom.disable();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');

    const handleReady = () => {
      readyRef.current = true;
      syncOverlaysRef.current(map);
    };

    map.on('load', handleReady);
    map.on('style.load', handleReady);

    // Interactive click & hover cursor on WebGL circle layers
    map.on('click', 'kaani-nodes-circle', (e) => {
      const day = e.features?.[0]?.properties?.day;
      if (typeof day === 'number') onSelectDayRef.current(day);
    });
    map.on('click', 'kaani-stations-circle', (e) => {
      const name = e.features?.[0]?.properties?.name;
      if (typeof name === 'string') setSelectedStation(name);
    });
    for (const layerId of ['kaani-nodes-circle', 'kaani-stations-circle']) {
      map.on('mouseenter', layerId, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
      });
    }

    mapRef.current = map;

    return () => {
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
      hasFitBoundsRef.current = false;
    };
  }, []);

  // 2. Re-sync overlays & fitBounds when data or selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (readyRef.current || map.isStyleLoaded()) {
      readyRef.current = true;
      syncOverlays(map);
    }
    if (!hasFitBoundsRef.current && bounds) {
      map.fitBounds(bounds, { padding: 54, maxZoom: 6, duration: 0 });
      hasFitBoundsRef.current = true;
    }
  }, [syncOverlays, bounds]);

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map) return;
    if (bounds) {
      map.fitBounds(bounds, { padding: 54, maxZoom: 6, duration: 400 });
    } else {
      map.flyTo({ center: [77.2, 2.8], zoom: 4.6 });
    }
  };

  const distKm = activeTrackPoint
    ? haversineKm(activeTrackPoint.lat, activeTrackPoint.lon, MALE_LAT, MALE_LON)
    : null;
  const distMiles = distKm !== null ? distKm * 0.621371 : null;
  const peakDays = new Set(storm?.peak ?? []);

  return (
    <section className="surface rounded-lg overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#242933] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="text-sm font-semibold text-[#f1f3f5]">{t(lang, 'trackTitle')}</h2>
          {storm?.updated && (
            <span className="inline-flex items-baseline gap-1.5 text-xs text-[#7d8590]">
              <span>{t(lang, 'updated')}</span>
              <span dir="ltr" className="num">
                {formatMvtTime(storm.updated, { withDate: true })} MVT
              </span>
            </span>
          )}
        </div>

        {/* Map actions */}
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex items-center gap-1 rounded border border-[#242933] bg-[#0f1217] px-2 py-1 text-[#9aa4b2] hover:text-white transition cursor-pointer"
            title={t(lang, 'resetView')}
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t(lang, 'resetView')}</span>
          </button>

          <a
            href={ZOOM_EARTH_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border border-[#242933] bg-[#0f1217] px-2 py-1 text-[#9aa4b2] hover:text-white transition font-sans"
            title="Open live satellite on Zoom Earth"
          >
            <span className="hidden sm:inline">Zoom Earth</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Satellite Map + Briefing Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="relative lg:col-span-8 bg-[#0c1016] border-b lg:border-b-0 lg:border-e border-[#242933] flex flex-col">
          <div
            dir="ltr"
            ref={mapContainerRef}
            className="w-full h-[340px] sm:h-[420px] lg:h-full lg:min-h-[460px]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#242933] bg-[#0f1217] px-4 py-2 text-[11px] text-[#8b949e]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-white" />
                {t(lang, 'currentPosition')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#f97316]" />
                {t(lang, 'forecastTrack')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#ef4444]" />
                {t(lang, 'peakImpact')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-3.5 border border-[#fdba74]/80 bg-[#f97316]/30" />
                {t(lang, 'uncertaintyCone')}
              </span>
            </div>
            {storm?.crossing_opens && storm?.crossing_closes && (
              <span className="inline-flex items-baseline gap-1.5">
                <span>{t(lang, 'crossingWindow')}:</span>
                <strong dir="ltr" className="font-semibold text-[#e6e9ee] num">
                  Dec {new Date(storm.crossing_opens).getDate()}–
                  {new Date(storm.crossing_closes).getDate()}
                </strong>
              </span>
            )}
          </div>
        </div>

        {/* Side Inspector */}
        <div className="lg:col-span-4 flex flex-col divide-y divide-[#242933] bg-[#13161b]">
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-[#d0d7de]">
                {t(lang, 'trackBriefing')}
              </span>
              {activeTrackPoint && (
                <span dir="ltr" className="text-xs text-[#7d8590] num">
                  {activeTrackPoint.lat.toFixed(1)}°N, {activeTrackPoint.lon.toFixed(1)}°E
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1">
              {track.map((pt) => {
                const isSelected = pt.day === activeDay;
                const isPeak = peakDays.has(pt.day);
                return (
                  <button
                    key={pt.day}
                    type="button"
                    dir="ltr"
                    onClick={() => onSelectDay(pt.day)}
                    className={`rounded px-2.5 py-1 text-xs font-medium num transition cursor-pointer border ${
                      isSelected
                        ? isPeak
                          ? 'bg-[#d94848]/15 border-[#d94848]/60 text-white'
                          : 'bg-[#222834] border-[#586375] text-white'
                        : 'bg-[#0f1217] border-[#242933] text-[#8b949e] hover:text-[#e6e9ee] hover:border-[#363e4d]'
                    }`}
                  >
                    Dec {pt.day}
                  </button>
                );
              })}
            </div>

            {activeTrackPoint && (
              <div className="grid grid-cols-2 gap-px bg-[#242933] border border-[#242933] rounded-md overflow-hidden">
                <div className="bg-[#0f1217] p-3">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'distanceToMale')}</div>
                  <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {distMiles !== null ? `${Math.round(distMiles)} mi` : '—'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6e7681]">
                    <span dir="ltr" className="num">
                      {distKm !== null ? `${Math.round(distKm)} km` : ''}
                    </span>
                  </div>
                </div>
                <div className="bg-[#0f1217] p-3">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'coneRadius')}</div>
                  <div className="mt-0.5 text-lg font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      ±{formatNumber(activeTrackPoint.uncertainty_deg, 2)}°
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6e7681]">
                    <span dir="ltr" className="num">
                      ~±{Math.round((activeTrackPoint.uncertainty_deg ?? 0) * 111)} km
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeNote && (
              <div className="space-y-1.5 pt-0.5">
                {activeWeekDay && (
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="inline-flex items-baseline gap-1.5 text-[#8b949e]">
                      <span className={lang === 'dv' ? 'font-dv text-[#9aa4b2]' : ''}>
                        {lang === 'dv' ? activeWeekDay.weekday_dv : activeWeekDay.weekday_en}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr" className="num">
                        Dec {activeWeekDay.day}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-baseline gap-1.5 font-semibold ${severityColor(activeWeekDay.severity).text}`}
                    >
                      <span>{t(lang, 'severity')}</span>
                      <span dir="ltr" className="num">
                        {activeWeekDay.severity}/100
                      </span>
                    </span>
                  </div>
                )}
                <p
                  className={
                    lang === 'dv' && activeNote.dv
                      ? 'font-dv text-[15px] text-[#e6e9ee]'
                      : 'text-[13px] leading-relaxed text-[#d0d7de]'
                  }
                >
                  {lang === 'dv' ? activeNote.dv || activeNote.en : activeNote.en || activeNote.dv}
                </p>
              </div>
            )}
          </div>

          {activeStation && (
            <div className="p-4 sm:p-5 space-y-3.5 flex-1">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'islandConditions')}</div>
                  <h3 className="text-sm font-semibold text-[#f1f3f5] font-sans">
                    {activeStation.name}
                  </h3>
                </div>
                <select
                  aria-label="Select tracked island"
                  value={activeStation.name}
                  onChange={(e) => setSelectedStation(e.target.value)}
                  className="rounded border border-[#2a303c] bg-[#0f1217] px-2.5 py-1 text-xs font-sans text-[#d0d7de] focus:border-[#58a6ff] focus:outline-none"
                >
                  {(kaani?.points ?? []).map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-px bg-[#242933] border border-[#242933] rounded-md overflow-hidden">
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'wind')}</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {formatNumber(activeStation.current?.wind_speed_mph)} mph
                    </span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-x-1 text-[11px] text-[#8b949e]">
                    <span>{t(lang, 'gust')}</span>
                    <span dir="ltr" className="num">
                      {formatNumber(activeStation.current?.wind_gust_mph)}
                    </span>
                  </div>
                </div>
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'bearing')}</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {degToCompass(activeStation.current?.wind_direction_deg)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8b949e]">
                    <span dir="ltr" className="num">
                      {activeStation.current?.wind_direction_deg ?? '—'}°
                    </span>
                  </div>
                </div>
                <div className="bg-[#0f1217] p-2.5">
                  <div className="text-[11px] text-[#7d8590]">{t(lang, 'pressure')}</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#f1f3f5]">
                    <span dir="ltr" className="num">
                      {formatNumber(activeStation.current?.pressure_hpa, 1)}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#8b949e] font-sans">hPa</div>
                </div>
              </div>

              {activeStation.daily.length > 0 && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-center justify-between text-[11px] text-[#7d8590]">
                    <span>{t(lang, 'fiveDayGustRain')}</span>
                    <span dir="ltr" className="font-sans">
                      mph · mm
                    </span>
                  </div>
                  <div className="divide-y divide-[#1e232c]">
                    {activeStation.daily.map((d) => {
                      const gust = d.wind_gust_max_mph ?? 0;
                      const rain = d.precipitation_sum_mm ?? 0;
                      const gustPct = Math.min(100, (gust / 65) * 100);
                      return (
                        <div
                          key={d.date}
                          className="grid grid-cols-12 items-center gap-2 py-1.5 text-xs"
                        >
                          <span className="col-span-4 truncate text-[#8b949e]">
                            <span dir="ltr" className="num">
                              {formatShortDate(d.date)}
                            </span>
                          </span>
                          <div className="col-span-4 h-1.5 rounded-sm bg-[#1f242e] overflow-hidden">
                            <div
                              className={`h-full ${
                                gust >= 45
                                  ? 'bg-[#d94848]'
                                  : gust >= 30
                                    ? 'bg-[#d97736]'
                                    : 'bg-[#5c8fb8]'
                              }`}
                              style={{ width: `${Math.max(8, gustPct)}%` }}
                            />
                          </div>
                          <span className="col-span-4 text-end text-[11px] text-[#d0d7de]">
                            <span dir="ltr" className="num">
                              {Math.round(gust)} ·{' '}
                              <span className="text-[#89b4d9]">{formatNumber(rain, 1)}</span>
                            </span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
});
