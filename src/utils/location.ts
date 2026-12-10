import { useCallback, useEffect, useRef, useState } from 'react';
import { haversineKm } from './format';

export interface UserLocation {
  lat: number;
  lon: number;
}

export type LocationStatus = 'idle' | 'locating' | 'located' | 'denied' | 'unavailable';

/**
 * The reader's position. Nothing is asked on load: `locate()` (the map's location button) is
 * what brings up the browser's prompt. A reader who already granted it on an earlier visit has
 * their position read straight away, since that asks them nothing. Each fix is a new object,
 * so screens can tell a fresh "use my location" apart from the one they already had.
 */
export function useUserLocation() {
  const [location, setLocation] = useState<UserLocation | null>(null);
  const [status, setStatus] = useState<LocationStatus>('idle');
  const mountedRef = useRef(true);

  const read = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setStatus('unavailable');
      return;
    }
    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!mountedRef.current) return;
        setLocation({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setStatus('located');
      },
      (err) => {
        if (!mountedRef.current) return;
        setStatus(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable');
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 30 * 60 * 1000 },
    );
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if ('geolocation' in navigator) {
      navigator.permissions
        ?.query({ name: 'geolocation' })
        .then((perm) => {
          if (mountedRef.current && perm.state === 'granted') read();
        })
        .catch(() => {});
    }
    return () => {
      mountedRef.current = false;
    };
  }, [read]);

  return { location, status, locate: read };
}

/** Closest item to `from` within `maxKm`, or null when nothing is that close */
export function nearestPlace<T>(
  items: T[],
  position: (item: T) => { lat: number; lon: number } | null,
  from: UserLocation,
  maxKm: number,
): T | null {
  let best: T | null = null;
  let bestKm = maxKm;
  for (const item of items) {
    const at = position(item);
    if (!at) continue;
    const km = haversineKm(from.lat, from.lon, at.lat, at.lon);
    if (km <= bestKm) {
      best = item;
      bestKm = km;
    }
  }
  return best;
}
