import type { Sim } from '../types/api';

// public/situationrooms.json is hand-curated (JSONC: it has a // header). It is
// fetched at runtime so the directory can be updated without a code change.
const SITUATION_ROOMS_URL = `${import.meta.env.BASE_URL}situationrooms.json`;

// Strip // comments that sit outside strings, so URLs like https:// survive.
function stripJsonc(text: string): string {
  return text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*/g, (_, str: string | undefined) => str ?? '');
}

function urlKey(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

function toSim(entry: unknown): Sim | null {
  if (!entry || typeof entry !== 'object') return null;
  const r = entry as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id.trim()) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  if (typeof r.url !== 'string' || !/^https?:\/\//i.test(r.url)) return null;
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    description: typeof r.description === 'string' ? r.description : null,
    category: typeof r.category === 'string' ? r.category : null,
  };
}

/** Load the situation-room directory; throws if the file can't be read or parsed. */
export async function fetchSituationRooms(signal?: AbortSignal): Promise<Sim[]> {
  const res = await fetch(SITUATION_ROOMS_URL, { signal, cache: 'no-cache' });
  if (!res.ok) throw new Error(`situationrooms.json: ${res.status}`);
  const raw: unknown = JSON.parse(stripJsonc(await res.text()));
  if (!Array.isArray(raw)) return [];

  // A malformed entry is skipped rather than breaking the services tab.
  const byUrl = new Map<string, Sim>();
  for (const entry of raw) {
    const room = toSim(entry);
    if (!room) {
      if (import.meta.env.DEV) console.warn('situationrooms.json: skipping invalid entry', entry);
      continue;
    }
    byUrl.set(urlKey(room.url), room); // last entry wins if a URL repeats
  }
  return [...byUrl.values()];
}

/**
 * Merge the curated directory into the API sims. A situation-room entry for the
 * same URL replaces the API entry's fields, keeping the API list's order; rooms
 * the API doesn't know about are appended in file order.
 */
export function mergeTrackers(apiSims: Sim[], rooms: Sim[]): Sim[] {
  const byUrl = new Map(apiSims.map((s) => [urlKey(s.url), s]));
  for (const room of rooms) byUrl.set(urlKey(room.url), room);

  const seen = new Set<string>();
  const merged: Sim[] = [];
  for (const sim of apiSims) {
    const key = urlKey(sim.url);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(byUrl.get(key)!);
  }
  for (const room of rooms) {
    const key = urlKey(room.url);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(room);
  }
  return merged;
}
