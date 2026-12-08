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

type TileStyle = 'dark' | 'satellite';

const MALE_LAT = 4.175;
const MALE_LON = 73.509;
const OPENFREEMAP_DARK_STYLE = 'https://tiles.openfreemap.org/styles/dark';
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
  },
  layers: [
    {
      id: 'esri-imagery',
      type: 'raster',
      source: 'esri',
      minzoom: 0,
      maxzoom: 14,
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

// Enhance contrast on OpenFreeMap dark style so land, Maldives islands,
// ocean, and labels are clearly legible against the dark UI.
function tuneOpenFreeMapDark(map: maplibregl.Map) {
  const setPaint = (
    layerId: string,
    prop: Parameters<maplibregl.Map['setPaintProperty']>[1],
    value: string,
  ) => {
    if (map.getLayer(layerId)) {
      try {
        map.setPaintProperty(layerId, prop, value);
      } catch {
        // ignore if style layer doesn't accept property
      }
    }
  };

  setPaint('background', 'background-color', '#1f2633');
  setPaint('water', 'fill-color', '#0a1019');
  setPaint('water', 'fill-outline-color', '#344154');
  setPaint('waterway', 'line-color', '#0a1019');
  setPaint('landuse_residential', 'fill-color', '#252e3d');
  setPaint('landuse_park', 'fill-color', '#212b38');
  setPaint('landcover_wood', 'fill-color', '#212b38');

  for (const id of ['boundary_country_z0-4', 'boundary_country_z5-', 'boundary_state']) {
    setPaint(id, 'line-color', '#3d4a5d');
  }

  setPaint('water_name', 'text-color', '#5c6f88');
  setPaint('water_name', 'text-halo-color', '#0a1019');

  for (const id of [
    'place_country_major',
    'place_country_minor',
    'place_country_other',
    'place_state',
    'place_city_large',
    'place_city',
    'place_town',
    'place_village',
    'place_suburb',
    'place_other',
  ]) {
    setPaint(id, 'text-color', '#b3bdc9');
    setPaint(id, 'text-halo-color', '#0a1019');
  }
}

export const CycloneTrackMap = memo(function CycloneTrackMap({
  kaani,
  lang,
  selectedDay,
  onSelectDay,
}: CycloneTrackMapProps) {
  const [selectedStation, setSelectedStation] = useState<string | null>(null);
  const [tileStyle, setTileStyle] = useState<TileStyle>('dark');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const hasFitBoundsRef = useRef(false);
  const styleLoadedRef = useRef(false);
  const lastTileStyleRef = useRef<TileStyle>('dark');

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

  // Sync GeoJSON vector overlays & HTML markers onto MapLibre
  const syncOverlays = useCallback(
    (map: maplibregl.Map) => {
      if (!styleLoadedRef.current) return;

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

      if (!map.getLayer('kaani-cone-fill')) {
        map.addLayer({
          id: 'kaani-cone-fill',
          type: 'fill',
          source: 'kaani-cone',
          paint: {
            'fill-color': '#d97736',
            'fill-opacity': 0.14,
          },
        });
      }

      if (!map.getLayer('kaani-cone-line')) {
        map.addLayer({
          id: 'kaani-cone-line',
          type: 'line',
          source: 'kaani-cone',
          paint: {
            'line-color': '#d97736',
            'line-width': 1,
            'line-opacity': 0.45,
            'line-dasharray': [4, 4],
          },
        });
      }

      if (!map.getLayer('kaani-circles-fill')) {
        map.addLayer({
          id: 'kaani-circles-fill',
          type: 'fill',
          source: 'kaani-circles',
          paint: {
            'fill-color': '#d97736',
            'fill-opacity': ['case', ['==', ['get', 'selected'], 1], 0.14, 0.03],
          },
        });
      }

      if (!map.getLayer('kaani-circles-line')) {
        map.addLayer({
          id: 'kaani-circles-line',
          type: 'line',
          source: 'kaani-circles',
          paint: {
            'line-color': ['case', ['==', ['get', 'selected'], 1], '#eb9559', '#8b949e'],
            'line-width': ['case', ['==', ['get', 'selected'], 1], 1.4, 0.8],
            'line-opacity': ['case', ['==', ['get', 'selected'], 1], 0.8, 0.25],
          },
        });
      }

      if (!map.getLayer('kaani-sightline-line')) {
        map.addLayer({
          id: 'kaani-sightline-line',
          type: 'line',
          source: 'kaani-sightline',
          paint: {
            'line-color': '#8b949e',
            'line-width': 1.2,
            'line-opacity': 0.45,
            'line-dasharray': [3, 4],
          },
        });
      }

      if (!map.getLayer('kaani-track-line')) {
        map.addLayer({
          id: 'kaani-track-line',
          type: 'line',
          source: 'kaani-track',
          layout: {
            'line-cap': 'round',
            'line-join': 'round',
          },
          paint: {
            'line-color': '#d97736',
            'line-width': 2.5,
            'line-opacity': 0.95,
          },
        });
      }

      // Clear and rebuild crisp HTML markers (track nodes + island pins)
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];

      const peakDays = new Set(storm?.peak ?? []);

      // Island station markers
      for (const st of kaani?.points ?? []) {
        if (st.latitude === null || st.longitude === null) continue;
        const isActive = activeStation?.name === st.name;
        const isMale = st.name.toLowerCase().includes('male');
        const wind = st.current?.wind_speed_mph;

        const el = document.createElement('button');
        el.type = 'button';
        el.style.cssText =
          'display:flex;align-items:center;gap:6px;background:none;border:none;padding:0;cursor:pointer;transform:translate(-50%,-50%);';

        const dot = document.createElement('span');
        dot.style.cssText = `width:${isActive ? 11 : isMale ? 10 : 8}px;height:${
          isActive ? 11 : isMale ? 10 : 8
        }px;border-radius:9999px;background:${
          isActive ? '#58a6ff' : '#d0d7de'
        };border:1.5px solid #0d0f12;flex-shrink:0;`;

        el.appendChild(dot);

        if (isMale || isActive) {
          const pill = document.createElement('span');
          pill.textContent =
            wind !== null && wind !== undefined
              ? `${st.name} · ${Math.round(wind)} mph`
              : st.name;
          pill.style.cssText =
            'position:absolute;right:14px;white-space:nowrap;background:rgba(13,15,18,0.9);border:1px solid #242933;color:#e6e9ee;font-family:IBM Plex Sans,sans-serif;font-variant-numeric:tabular-nums;font-size:11px;padding:2px 6px;border-radius:4px;pointer-events:none;';
          el.appendChild(pill);
        }

        el.title =
          wind !== null && wind !== undefined
            ? `${st.name} — ${Math.round(wind)} mph`
            : st.name;
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          setSelectedStation(st.name);
        });

        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([st.longitude, st.latitude])
          .addTo(map);
        markersRef.current.push(marker);
      }

      // Track day markers
      track.forEach((pt, idx) => {
        const isCurrent = storm?.current?.day === pt.day || idx === 0;
        const isPeak = peakDays.has(pt.day);
        const isSelected = pt.day === activeDay;
        const fill = isPeak ? '#d94848' : isCurrent ? '#f1f3f5' : '#d97736';

        const el = document.createElement('button');
        el.type = 'button';
        el.style.cssText =
          'position:relative;display:flex;align-items:center;justify-content:center;background:none;border:none;padding:0;cursor:pointer;';

        const label = document.createElement('span');
        label.textContent = `Dec ${pt.day}`;
        label.style.cssText = `position:absolute;bottom:16px;white-space:nowrap;background:${
          isSelected ? '#1f252f' : '#13161b'
        };border:1px solid ${
          isSelected ? '#8b949e' : '#2d3442'
        };color:${
          isSelected ? '#ffffff' : '#d0d7de'
        };font-family:IBM Plex Sans,sans-serif;font-variant-numeric:tabular-nums;font-size:11px;font-weight:${
          isSelected ? '600' : '500'
        };padding:2px 6px;border-radius:4px;pointer-events:none;`;

        const dot = document.createElement('span');
        dot.style.cssText = `width:${isCurrent ? 13 : 11}px;height:${
          isCurrent ? 13 : 11
        }px;border-radius:9999px;background:${fill};border:2px solid #0d0f12;${
          isSelected ? 'box-shadow:0 0 0 2px #f1f3f5;' : ''
        }`;

        el.appendChild(label);
        el.appendChild(dot);
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectDay(pt.day);
        });

        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([pt.lon, pt.lat])
          .addTo(map);
        markersRef.current.push(marker);
      });
    },
    [track, storm, kaani?.points, activeDay, activeTrackPoint, activeStation, onSelectDay],
  );

  // Keep latest syncOverlays accessible to style.load listener
  const syncOverlaysRef = useRef(syncOverlays);
  syncOverlaysRef.current = syncOverlays;

  // 1. Initialize MapLibre GL map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: OPENFREEMAP_DARK_STYLE,
      center: [77.2, 2.8],
      zoom: 4.6,
      minZoom: 3,
      maxZoom: 12,
      attributionControl: { compact: true },
    });

    map.scrollZoom.disable();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');

    map.on('style.load', () => {
      styleLoadedRef.current = true;
      if (lastTileStyleRef.current === 'dark') {
        tuneOpenFreeMapDark(map);
      }
      syncOverlaysRef.current(map);
    });

    mapRef.current = map;

    return () => {
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      styleLoadedRef.current = false;
      hasFitBoundsRef.current = false;
    };
  }, []);

  // 2. Switch Dark (OpenFreeMap) vs Satellite (Esri)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || lastTileStyleRef.current === tileStyle) return;
    lastTileStyleRef.current = tileStyle;
    styleLoadedRef.current = false;
    map.setStyle(tileStyle === 'satellite' ? SATELLITE_STYLE : OPENFREEMAP_DARK_STYLE);
  }, [tileStyle]);

  // 3. Re-sync overlays & initial fitBounds when data/selection updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (styleLoadedRef.current) {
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

        {/* Map style & actions */}
        <div className="flex items-center gap-1.5 text-xs">
          <div className="flex items-center rounded border border-[#242933] bg-[#0f1217] p-0.5">
            <button
              type="button"
              onClick={() => setTileStyle('dark')}
              className={`px-2 py-0.5 rounded-sm transition cursor-pointer ${
                tileStyle === 'dark' ? 'bg-[#222834] text-white font-medium' : 'text-[#8b949e]'
              }`}
            >
              {t(lang, 'mapDark')}
            </button>
            <button
              type="button"
              onClick={() => setTileStyle('satellite')}
              className={`px-2 py-0.5 rounded-sm transition cursor-pointer ${
                tileStyle === 'satellite'
                  ? 'bg-[#222834] text-white font-medium'
                  : 'text-[#8b949e]'
              }`}
            >
              {t(lang, 'mapSatellite')}
            </button>
          </div>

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

      {/* Map + Briefing Inspector */}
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
                <span className="h-2 w-2 rounded-full bg-[#f1f3f5]" />
                {t(lang, 'currentPosition')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#d97736]" />
                {t(lang, 'forecastTrack')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#d94848]" />
                {t(lang, 'peakImpact')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-3.5 border border-[#d97736]/60 bg-[#d97736]/15" />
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
