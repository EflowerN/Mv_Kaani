import { memo, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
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
const METERS_PER_DEG = 111_320;
const ZOOM_EARTH_URL =
  'https://zoom.earth/places/maldives/male/#overlays=labels:off,lines:off';

// Build a smooth geographic uncertainty cone polygon around the track points
function buildConeLatLngs(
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
    // Perpendicular unit vector in degree space
    const ux = -dLat / len;
    const uy = dLon / len;
    const r = cur.uncertainty_deg ?? 0.25;
    upper.push([cur.lat + uy * r, cur.lon + ux * r]);
    lower.unshift([cur.lat - uy * r, cur.lon - ux * r]);
  }
  return [...upper, ...lower];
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
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const overlayLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const hasFitBoundsRef = useRef(false);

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

  const computeBounds = useMemo(() => {
    const coords: [number, number][] = [];
    for (const pt of track) coords.push([pt.lat, pt.lon]);
    for (const st of kaani?.points ?? []) {
      if (st.latitude !== null && st.longitude !== null) {
        coords.push([st.latitude, st.longitude]);
      }
    }
    return coords.length > 0 ? L.latLngBounds(coords) : null;
  }, [track, kaani?.points]);

  // 1. Initialize Leaflet map instance once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [2.8, 77.2],
      zoom: 5,
      minZoom: 4,
      maxZoom: 12,
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
    });

    tileLayerGroupRef.current = L.layerGroup().addTo(map);
    overlayLayerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerGroupRef.current = null;
      overlayLayerGroupRef.current = null;
      hasFitBoundsRef.current = false;
    };
  }, []);

  // 2. Swap basemap tiles cleanly when Dark / Satellite changes
  useEffect(() => {
    const group = tileLayerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    if (tileStyle === 'satellite') {
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          attribution: 'Tiles © Esri',
          maxZoom: 12,
        },
      ).addTo(group);
      L.tileLayer(
        'https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png',
        {
          subdomains: 'abcd',
          maxZoom: 12,
          opacity: 0.85,
        },
      ).addTo(group);
    } else {
      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '© OpenStreetMap · © CARTO',
        subdomains: 'abcd',
        maxZoom: 12,
      }).addTo(group);
    }
  }, [tileStyle]);

  // 3. Draw/update Kaani track, uncertainty cone, and Maldives stations
  useEffect(() => {
    const map = mapRef.current;
    const group = overlayLayerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const peakDays = new Set(storm?.peak ?? []);

    // Uncertainty cone envelope
    const coneCoords = buildConeLatLngs(track);
    if (coneCoords.length >= 3) {
      L.polygon(coneCoords, {
        color: '#d97736',
        weight: 1,
        opacity: 0.4,
        dashArray: '4 4',
        fillColor: '#d97736',
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(group);
    }

    // Individual day uncertainty circles (real geodesic meters)
    for (const pt of track) {
      const isSelected = pt.day === activeDay;
      L.circle([pt.lat, pt.lon], {
        radius: (pt.uncertainty_deg ?? 0.25) * METERS_PER_DEG,
        color: isSelected ? '#eb9559' : '#8b949e',
        weight: isSelected ? 1.4 : 0.8,
        opacity: isSelected ? 0.75 : 0.22,
        dashArray: isSelected ? undefined : '2 4',
        fillColor: '#d97736',
        fillOpacity: isSelected ? 0.14 : 0.03,
        interactive: false,
      }).addTo(group);
    }

    // Distance sightline from active track point to Malé
    if (activeTrackPoint) {
      L.polyline(
        [
          [activeTrackPoint.lat, activeTrackPoint.lon],
          [MALE_LAT, MALE_LON],
        ],
        {
          color: '#8b949e',
          weight: 1.2,
          opacity: 0.45,
          dashArray: '3 5',
          interactive: false,
        },
      ).addTo(group);
    }

    // Main IMD track polyline
    if (track.length >= 2) {
      L.polyline(
        track.map((pt) => [pt.lat, pt.lon] as [number, number]),
        {
          color: '#d97736',
          weight: 2.5,
          opacity: 0.95,
          interactive: false,
        },
      ).addTo(group);
    }

    // Tracked Maldives island stations
    for (const st of kaani?.points ?? []) {
      if (st.latitude === null || st.longitude === null) continue;
      const isActive = activeStation?.name === st.name;
      const isMale = st.name.toLowerCase().includes('male');
      const wind = st.current?.wind_speed_mph;
      const label =
        wind !== null && wind !== undefined
          ? `${st.name} · ${Math.round(wind)} mph`
          : st.name;

      const marker = L.circleMarker([st.latitude, st.longitude], {
        radius: isActive ? 6.5 : isMale ? 5.5 : 4.5,
        color: '#0d0f12',
        weight: 1.5,
        fillColor: isActive ? '#58a6ff' : '#d0d7de',
        fillOpacity: 1,
      });

      marker.bindTooltip(label, {
        direction: 'left',
        offset: [-8, 0],
        permanent: isMale || isActive,
        className: 'kaani-station-tooltip',
      });

      marker.on('click', () => setSelectedStation(st.name));
      marker.addTo(group);
    }

    // Track day nodes (clickable)
    track.forEach((pt, idx) => {
      const isCurrent = storm?.current?.day === pt.day || idx === 0;
      const isPeak = peakDays.has(pt.day);
      const isSelected = pt.day === activeDay;
      const fill = isPeak ? '#d94848' : isCurrent ? '#f1f3f5' : '#d97736';

      if (isSelected) {
        L.circleMarker([pt.lat, pt.lon], {
          radius: 11,
          color: '#f1f3f5',
          weight: 1.4,
          fillOpacity: 0,
          interactive: false,
        }).addTo(group);
      }

      const node = L.circleMarker([pt.lat, pt.lon], {
        radius: isCurrent ? 6.5 : 5.5,
        color: '#0d0f12',
        weight: 2,
        fillColor: fill,
        fillOpacity: 1,
      });

      node.bindTooltip(`Dec ${pt.day}`, {
        direction: 'top',
        offset: [0, -9],
        permanent: true,
        className: isSelected
          ? 'kaani-day-tooltip kaani-day-tooltip-active'
          : 'kaani-day-tooltip',
      });

      node.on('click', () => onSelectDay(pt.day));
      node.addTo(group);
    });

    // Fit map once when initial bounds arrive
    if (!hasFitBoundsRef.current && computeBounds) {
      map.fitBounds(computeBounds, { padding: [42, 42], maxZoom: 6 });
      hasFitBoundsRef.current = true;
    }
  }, [
    track,
    storm,
    kaani?.points,
    activeDay,
    activeTrackPoint,
    activeStation,
    onSelectDay,
    computeBounds,
  ]);

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map) return;
    if (computeBounds) {
      map.fitBounds(computeBounds, { padding: [42, 42], maxZoom: 6 });
    } else {
      map.setView([2.8, 77.2], 5);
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

        {/* Map layer & Zoom Earth controls */}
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

      {/* Main grid: Interactive Leaflet Map + Side Briefing Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="relative lg:col-span-8 bg-[#0c1016] border-b lg:border-b-0 lg:border-e border-[#242933] flex flex-col">
          {/* Interactive Leaflet Canvas (always LTR internally) */}
          <div
            dir="ltr"
            ref={mapContainerRef}
            className="w-full h-[340px] sm:h-[420px] lg:h-full lg:min-h-[460px]"
          />

          {/* Map Legend */}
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
          {/* Selected Track Day */}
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

          {/* Selected Island Telemetry */}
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
