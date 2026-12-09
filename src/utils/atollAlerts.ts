import type { AlertLevel, MetAlert } from '../types/api';
import { ATOLL_MAP_PATHS } from './atollMap';

const LEVEL_RANK: Record<AlertLevel, number> = {
  green: 0,
  white: 1,
  yellow: 2,
  orange: 3,
  red: 4,
};

export interface AtollAlertGroup {
  code: string;
  name: string;
  /** Projected SVG path for the atoll outline */
  d: string;
  /** Highest alert level affecting this atoll, or null when it is unaffected */
  level: AlertLevel | null;
  alerts: MetAlert[];
}

function normalizeAtoll(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function alertAppliesToAtoll(alert: MetAlert, code: string, name: string): boolean {
  // An empty atoll list means the alert covers the whole country.
  if (alert.atolls.length === 0) return true;

  const codeKey = normalizeAtoll(code);
  const nameKey = normalizeAtoll(name);
  return alert.atolls.some((value) => {
    const key = normalizeAtoll(value);
    return key === codeKey || key === nameKey;
  });
}

/** Strongest active alert level across a set of alerts. */
export function highestAlertLevel(alerts: MetAlert[]): AlertLevel | null {
  return alerts.reduce<AlertLevel | null>((highest, alert) => {
    if (!alert.active) return highest;
    return highest === null || LEVEL_RANK[alert.level] > LEVEL_RANK[highest]
      ? alert.level
      : highest;
  }, null);
}

/** One group per atoll, with every active alert that covers it (strongest first). */
export function buildAtollAlertGroups(alerts: MetAlert[]): AtollAlertGroup[] {
  const activeAlerts = alerts.filter((alert) => alert.active);

  return ATOLL_MAP_PATHS.map((atoll) => {
    const matched = activeAlerts
      .filter((alert) => alertAppliesToAtoll(alert, atoll.code, atoll.name))
      .sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);

    const level = matched.reduce<AlertLevel | null>(
      (highest, alert) =>
        highest === null || LEVEL_RANK[alert.level] > LEVEL_RANK[highest]
          ? alert.level
          : highest,
      null,
    );

    return { code: atoll.code, name: atoll.name, d: atoll.d, level, alerts: matched };
  });
}
