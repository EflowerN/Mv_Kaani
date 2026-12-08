export type LangMode = 'en' | 'dv';
export type SpeedUnit = 'kmph' | 'mph';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  poller_running: boolean;
  news_count: number;
  tweet_count: number;
  last_successful_poll_at: string | null;
  default_since: string;
}

export interface NewsItem {
  id: string;
  type: 'news';
  source: string;
  source_name: string;
  title: string;
  url: string;
  image_url: string | null;
  published_at: string;
  language: string | null;
  date_estimated: boolean;
  collected_at: string;
}

export interface NewsResponse {
  items: NewsItem[];
  count: number;
  next_cursor: string | null;
}

export interface TweetMedia {
  type: string | null;
  url: string | null;
  thumbnail_url: string | null;
  alt_text: string | null;
}

export interface TweetItem {
  id: string;
  type: 'tweet';
  source: 'x.com';
  source_name: string;
  username: string;
  display_name: string | null;
  text: string;
  url: string;
  image_url: string | null;
  published_at: string;
  language: string | null;
  media: TweetMedia[];
  metrics: {
    likes?: number;
    retweets?: number;
    quotes?: number;
    replies?: number;
    bookmarks?: number;
    views?: number;
    [key: string]: number | undefined;
  };
}

export interface TweetResponse {
  items: TweetItem[];
  count: number;
  next_cursor: string | null;
}

export interface Hotline {
  name: string;
  number: string;
}

export interface HotlinesResponse {
  hotlines: Hotline[];
  count: number;
}

export interface Sim {
  id: string;
  name: string;
  url: string;
  description: string | null;
  category: string | null;
}

export interface SimsResponse {
  sims: Sim[];
  count: number;
}

export interface VolunteerItem {
  id: string;
  name: string;
  url: string;
  description: string | null;
  category: string | null;
}

export interface VolunteersResponse {
  volunteers: VolunteerItem[];
  count: number;
}

export interface SourceStatus {
  source: string;
  source_name: string;
  last_poll_at: string | null;
  last_ok_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  last_discovered: number;
  last_new_items: number;
  items: number;
}

export interface SourcesResponse {
  sources: SourceStatus[];
}

export interface KaaniTrackPoint {
  day: number | null;
  lon: number | null;
  lat: number | null;
  uncertainty_deg: number | null;
}

export interface KaaniDayNote {
  en: string | null;
  dv: string | null;
}

export interface KaaniDay {
  day: number | null;
  weekday_en: string | null;
  weekday_dv: string | null;
  severity: number | null;
  label_en: string | null;
  label_dv: string | null;
}

export interface KaaniStorm {
  updated: string | null;
  crossing_opens: string | null;
  crossing_closes: string | null;
  peak: number[];
  current: KaaniTrackPoint | null;
  track: KaaniTrackPoint[];
  day_notes: Record<string, KaaniDayNote>;
  week: KaaniDay[];
}

export interface KaaniPointCurrent {
  time: string | null;
  wind_speed_mph: number | null;
  wind_gust_mph: number | null;
  wind_direction_deg: number | null;
  pressure_hpa: number | null;
  wave_height_m: number | null;
}

export interface KaaniDailyPoint {
  date: string | null;
  wind_gust_max_mph: number | null;
  precipitation_sum_mm: number | null;
}

export interface KaaniPoint {
  name: string;
  latitude: number | null;
  longitude: number | null;
  current: KaaniPointCurrent | null;
  daily: KaaniDailyPoint[];
}

export interface KaaniResponse {
  captured_at: string | null;
  stale: boolean;
  attribution: string;
  storm: KaaniStorm | null;
  points: KaaniPoint[];
}

export type AlertLevel = 'green' | 'white' | 'yellow' | 'orange' | 'red';

export interface MetAlert {
  alert_key: string;
  level: AlertLevel;
  type: string | null;
  title: string | null;
  title_dv: string | null;
  description: string | null;
  description_dv: string | null;
  area: string | null;
  area_dv: string | null;
  atolls: string[];
  onset_at: string | null;
  expires_at: string | null;
  issued_at: string | null;
  updated_at: string | null;
  active: boolean;
  first_seen_at: string | null;
  last_seen_at: string | null;
}

export interface MetAlertsResponse {
  items: MetAlert[];
  count: number;
}

export interface MetCurrentWeather {
  source?: string;
  time?: string;
  location?: {
    id?: string;
    name?: string;
    name_dv?: string;
    atoll?: string;
    atoll_dv?: string;
    atoll_name?: string;
    atoll_name_dv?: string;
    label?: string;
    label_dv?: string;
    latitude?: number;
    longitude?: number;
  };
  temperature?: number;
  humidity?: number;
  wind_speed?: number;
  wind_direction?: number;
  rain_1h?: number;
  feels_like?: number;
  icon?: string;
  description?: string;
  description_dv?: string;
  satellite?: {
    time?: string;
    cloud?: number;
    deep_convection?: number;
  };
  attribution?: string;
  attribution_dv?: string;
  [key: string]: unknown;
}

export interface MetHourlyItem {
  timestamp?: string;
  time?: string;
  description?: string;
  icon?: string;
  temperature?: number;
  feels_like?: number;
  humidity?: number;
  rain?: number;
  rain_probability?: number;
  wind_speed?: number;
  wind_direction?: number;
}

export interface MetDailyItem {
  date?: string;
  is_today?: boolean;
  time?: string;
  time_dv?: string;
  description?: string;
  icon?: string;
  temperature?: number;
  temp_min?: number;
  temp_max?: number;
  wind_speed?: number;
  wind_direction?: number;
  wind_max?: number;
  humidity?: number;
  rain?: number;
  rainy_hours?: number;
  rain_probability?: number;
}

export interface MetArea {
  island: string;
  label: string | null;
  current: MetCurrentWeather | null;
  station: Record<string, unknown> | null;
  hourly: MetHourlyItem[];
  daily: MetDailyItem[];
  captured_at: string | null;
}

export interface MetForecastResponse extends MetArea {
  stale: boolean;
  forecast_source: Record<string, unknown> | null;
  tides: TideStation[];
  rainfall: RainfallSnapshot | null;
}

export interface MetForecastListResponse {
  items: MetForecastResponse[];
  count: number;
}

export interface MetMarine {
  region: string;
  latitude: number | null;
  longitude: number | null;
  valid_from: string | null;
  valid_to: string | null;
  weather_en: string | null;
  wind_en: string | null;
  sea_en: string | null;
  wave_height_en: string | null;
  advisory_en: string | null;
  weather_dv: string | null;
  wind_dv: string | null;
  sea_dv: string | null;
  wave_height_dv: string | null;
  advisory_dv: string | null;
  captured_at: string | null;
}

export interface MetAviationEntry {
  station: string | null;
  text: string;
  issued_at: string | null;
}

export interface MetAviation {
  metar: MetAviationEntry[];
  taf: MetAviationEntry[];
  synop: MetAviationEntry[];
  sigmet: MetAviationEntry[];
}

export interface TideExtreme {
  type: 'high' | 'low';
  time: string;
  level: number;
}

export interface TideStation {
  id: string;
  name: string;
  datum?: string;
  latest?: {
    time: string;
    level: number;
    predicted?: number;
    residual?: number;
    stale?: boolean;
  };
  next_high?: TideExtreme;
  next_low?: TideExtreme;
  extremes?: TideExtreme[];
}

export interface RainfallStation {
  id: string;
  name: string;
  name_dv?: string;
  rainfall: number;
}

export interface RainfallSnapshot {
  from?: string;
  to?: string;
  period?: string;
  period_dv?: string;
  stations?: RainfallStation[];
}

export interface MetResponse {
  captured_at: string | null;
  stale: boolean;
  forecast_source: {
    source?: string;
    label?: string;
    run?: string;
    fallback?: boolean;
    [key: string]: unknown;
  } | null;
  primary: MetArea | null;
  areas: MetArea[];
  alerts: MetAlert[];
  marine: MetMarine[];
  aviation: MetAviation | null;
  tides: TideStation[];
  rainfall: RainfallSnapshot | null;
}
