import type {
  HealthResponse,
  HotlinesResponse,
  KaaniResponse,
  MetAlertsResponse,
  MetAviation,
  MetForecastListResponse,
  MetForecastResponse,
  MetResponse,
  NewsItem,
  NewsResponse,
  SimsResponse,
  SourcesResponse,
  TweetResponse,
  VolunteersResponse,
} from '../types/api';

const DEFAULT_PROD_API = 'https://toxiq.xyz/app/holhi-roalhi/api';

const isLocalhost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

// Uses Vite dev/preview proxy '/api' on localhost; on static hosts like GitHub Pages,
// uses VITE_API_BASE_URL if set or falls back to the direct upstream API URL.
export const API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  (import.meta.env.DEV || isLocalhost ? '/api' : DEFAULT_PROD_API);

export const UPSTREAM_DOCS_URL = 'https://toxiq.xyz/app/holhi-roalhi/api/docs';

async function getJson<T>(
  path: string,
  params?: Record<string, string | number | boolean | null | undefined>,
  signal?: AbortSignal,
): Promise<T> {
  const qs = new URLSearchParams();
  if (params) {
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null && val !== '') {
        qs.set(key, String(val));
      }
    }
  }
  const queryStr = qs.toString();
  const url = `${API_BASE}${path}${queryStr ? `?${queryStr}` : ''}`;

  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) {
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(`API error (${path}): ${detail}`);
  }

  return res.json() as Promise<T>;
}

export interface FeedQuery {
  limit?: number;
  cursor?: string | null;
  since?: string | null;
  until?: string | null;
  source?: string | null;
  lang?: string | null;
  q?: string | null;
  all?: boolean;
}

export interface AlertsQuery {
  level?: string | null;
  active?: boolean | null;
  since?: string | null;
  until?: string | null;
  limit?: number;
}

export const api = {
  getHealth: (signal?: AbortSignal) => getJson<HealthResponse>('/health', undefined, signal),
  getKaani: (signal?: AbortSignal) => getJson<KaaniResponse>('/v1/kaani', undefined, signal),
  getMet: (signal?: AbortSignal) => getJson<MetResponse>('/v1/met', undefined, signal),
  getMetAlerts: (query?: AlertsQuery, signal?: AbortSignal) =>
    getJson<MetAlertsResponse>('/v1/met/alerts', query as Record<string, string | number | boolean | null | undefined>, signal),
  getMetAviation: (signal?: AbortSignal) =>
    getJson<MetAviation>('/v1/met/aviation', undefined, signal),
  getMetForecastAll: (signal?: AbortSignal) =>
    getJson<MetForecastListResponse>('/v1/met/forecast', undefined, signal),
  getMetForecastIsland: (island: string, signal?: AbortSignal) =>
    getJson<MetForecastResponse>('/v1/met/forecast', { island }, signal),
  getNews: (query?: FeedQuery, signal?: AbortSignal) =>
    getJson<NewsResponse>('/v1/news', query as Record<string, string | number | boolean | null | undefined>, signal),
  getNewsItem: (newsId: string, signal?: AbortSignal) =>
    getJson<NewsItem>(`/v1/news/${encodeURIComponent(newsId)}`, undefined, signal),
  getTweets: (query?: Omit<FeedQuery, 'source'>, signal?: AbortSignal) =>
    getJson<TweetResponse>('/v1/tweets', query as Record<string, string | number | boolean | null | undefined>, signal),
  getHotlines: (signal?: AbortSignal) =>
    getJson<HotlinesResponse>('/v1/hotlines', undefined, signal),
  getSims: (signal?: AbortSignal) => getJson<SimsResponse>('/v1/sims', undefined, signal),
  getVolunteers: (signal?: AbortSignal) =>
    getJson<VolunteersResponse>('/v1/volunteer', undefined, signal),
  getSources: (signal?: AbortSignal) =>
    getJson<SourcesResponse>('/v1/sources', undefined, signal),
};
