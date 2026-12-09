import type { AlertLevel, SpeedUnit } from '../types/api';

const MVT_TIMEZONE = 'Indian/Maldives';
const MPH_TO_KMPH = 1.609344;

export function convertSpeed(mph: number | null | undefined, unit: SpeedUnit): number | null {
  if (mph === null || mph === undefined || Number.isNaN(mph)) return null;
  return unit === 'kmph' ? mph * MPH_TO_KMPH : mph;
}

export function formatSpeed(
  mph: number | null | undefined,
  unit: SpeedUnit,
  decimals = 1,
): string {
  const val = convertSpeed(mph, unit);
  if (val === null) return '—';
  return decimals === 0 ? String(Math.round(val)) : formatNumber(val, decimals);
}

export function speedUnitLabel(unit: SpeedUnit): string {
  return unit === 'kmph' ? 'km/h' : 'mph';
}

/**
 * Converts inline mph / miles mentions in API prose (e.g. "31–37 mph", "5 – 15 miles per hour",
 * "603 miles") into km/h or km when kmph mode is selected.
 */
export function convertTextUnits(
  text: string | null | undefined,
  unit: SpeedUnit,
): string {
  if (!text) return '';
  if (unit === 'mph') return text;

  const toKmh = (v: string) => String(Math.round(parseFloat(v) * MPH_TO_KMPH));

  return text
    .replace(
      /(\d+(?:\.\d+)?)\s*([–-])\s*(\d+(?:\.\d+)?)\s*(?:mph|miles per hour)\b/gi,
      (_, a: string, dash: string, b: string) => `${toKmh(a)}${dash}${toKmh(b)} km/h`,
    )
    .replace(
      /(\d+(?:\.\d+)?)\s*(?:mph|miles per hour)\b/gi,
      (_, a: string) => `${toKmh(a)} km/h`,
    )
    .replace(
      /(\bgusting\s+)(\d+(?:\.\d+)?)\b(?!\s*(?:mph|km\/h|kmph|knots|kt))/gi,
      (_, prefix: string, a: string) => `${prefix}${toKmh(a)}`,
    )
    .replace(
      /(ވިލާގަނޑުގައި\s+)(\d+(?:\.\d+)?)\b/g,
      (_, prefix: string, a: string) => `${prefix}${toKmh(a)}`,
    )
    .replace(/(\d+(?:\.\d+)?)\s*miles\b/gi, (_, a: string) => `${toKmh(a)} km`)
    .replace(/(\d+(?:\.\d+)?)\s*މޭލު/g, (_, a: string) => `${toKmh(a)} ކމ`);
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.round((Date.now() - date.getTime()) / 1000);
  const abs = Math.abs(diffSec);
  const future = diffSec < 0;

  if (abs < 45) return future ? 'in seconds' : 'just now';
  const mins = Math.round(abs / 60);
  if (mins < 60) return future ? `in ${mins}m` : `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 36) return future ? `in ${hrs}h` : `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return future ? `in ${days}d` : `${days}d ago`;
}

export function formatMvtTime(
  iso: string | null | undefined,
  opts: { withDate?: boolean; withSeconds?: boolean } = {},
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: MVT_TIMEZONE,
      ...(opts.withDate ? { day: 'numeric', month: 'short' } : {}),
      hour: '2-digit',
      minute: '2-digit',
      ...(opts.withSeconds ? { second: '2-digit' } : {}),
      hour12: false,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00+05:00` : dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: MVT_TIMEZONE,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(d);
  } catch {
    return d.toDateString();
  }
}

export function formatNumber(n: number | null | undefined, decimals = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(decimals);
}

export function formatCompactNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function degToCompass(deg: number | null | undefined): string {
  if (deg === null || deg === undefined || Number.isNaN(deg)) return '—';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return dirs[idx];
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isThaanaText(text: string | null | undefined, _lang?: string | null): boolean {
  if (!text) return false;
  return /[\u0780-\u07BF]/.test(text);
}

export function severityColor(severity: number | null | undefined): {
  bar: string;
  text: string;
  dot: string;
  hex: string;
} {
  const s = severity ?? 0;
  if (s >= 90) {
    return {
      bar: 'bg-[#d94848]',
      text: 'text-[#f07171]',
      dot: 'bg-[#d94848]',
      hex: '#d94848',
    };
  }
  if (s >= 70) {
    return {
      bar: 'bg-[#d97736]',
      text: 'text-[#eb9559]',
      dot: 'bg-[#d97736]',
      hex: '#d97736',
    };
  }
  if (s >= 50) {
    return {
      bar: 'bg-[#c99b32]',
      text: 'text-[#e0b853]',
      dot: 'bg-[#c99b32]',
      hex: '#c99b32',
    };
  }
  if (s >= 35) {
    return {
      bar: 'bg-[#5c8fb8]',
      text: 'text-[#89b4d9]',
      dot: 'bg-[#5c8fb8]',
      hex: '#5c8fb8',
    };
  }
  return {
    bar: 'bg-[#5f6b7a]',
    text: 'text-[#9aa4b2]',
    dot: 'bg-[#6b7685]',
    hex: '#6b7685',
  };
}

export function alertLevelStyle(level: AlertLevel): {
  label: string;
  badge: string;
  border: string;
  bg: string;
  dot: string;
  hex: string;
} {
  switch (level) {
    case 'red':
      return {
        label: 'Red Alert',
        badge: 'bg-[#d94848]/15 text-[#f28b8b] border-[#d94848]/40',
        border: 'border-[#d94848]/45',
        bg: 'bg-[#1c1315]',
        dot: 'bg-[#d94848]',
        hex: '#d94848',
      };
    case 'orange':
      return {
        label: 'Orange Alert',
        badge: 'bg-[#d97736]/15 text-[#f0a56e] border-[#d97736]/40',
        border: 'border-[#d97736]/45',
        bg: 'bg-[#1c1612]',
        dot: 'bg-[#d97736]',
        hex: '#d97736',
      };
    case 'yellow':
      return {
        label: 'Yellow Alert',
        badge: 'bg-[#c99b32]/15 text-[#e6c265] border-[#c99b32]/40',
        border: 'border-[#c99b32]/45',
        bg: 'bg-[#1a1811]',
        dot: 'bg-[#c99b32]',
        hex: '#c99b32',
      };
    case 'white':
      return {
        label: 'White Alert',
        badge: 'bg-zinc-200/10 text-zinc-200 border-zinc-400/35',
        border: 'border-zinc-500/40',
        bg: 'bg-[#17191e]',
        dot: 'bg-zinc-200',
        hex: '#e4e4e7',
      };
    default:
      return {
        label: 'All Clear',
        badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
        border: 'border-[#242933]',
        bg: 'bg-[#13161b]',
        dot: 'bg-emerald-500',
        hex: '#10b981',
      };
  }
}

export const ICAO_NAMES: Record<string, string> = {
  VRMM: "Velana Int'l (Malé)",
  VRMG: "Gan Int'l (Addu)",
  VRMH: "Hanimaadhoo Int'l",
  VRMK: 'Kadhdhoo (Laamu)',
  VRMT: 'Kaadehdhoo (GDh)',
  VRDA: 'Dhaalu (Kudahuvadhoo)',
  '43533': 'Hanimaadhoo (WMO)',
  '43555': 'Malé / Hulhulé (WMO)',
  '43577': 'Kadhdhoo (WMO)',
  '43588': 'Kaadehdhoo (WMO)',
  '43599': 'Gan / Addu (WMO)',
};
