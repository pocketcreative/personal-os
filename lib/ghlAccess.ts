// SERVER ONLY. Asks GHL whether an email belongs to a contact with the
// 'skills access' tag (6 Dec 2026). Used by the client skills bundle share
// instead of a monthly password: the onboarding workflow adds the tag, and
// removing it in GHL cuts off the page and every future download.
import { requireEnv } from '@/lib/auth';

export const SKILLS_ACCESS_TAG = 'skills access';
const GHL_BASE = 'https://services.leadconnectorhq.com';
const DEFAULT_LOCATION_ID = '3WWzf2uzvjP26GpU2roX'; // Pocket Creative sub-account

export class GhlUnavailableError extends Error {}

export function hasTag(tags: unknown, tag = SKILLS_ACCESS_TAG): boolean {
  return Array.isArray(tags) && tags.some((t) => typeof t === 'string' && t.trim().toLowerCase() === tag);
}

// true / false for a clear answer; throws GhlUnavailableError when GHL can't
// be reached or refuses the key, so the caller can say "try again" rather
// than "no access".
export async function hasSkillsAccess(email: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const locationId = process.env.GHL_LOCATION_ID || DEFAULT_LOCATION_ID;
  const url = `${GHL_BASE}/contacts/search/duplicate?locationId=${encodeURIComponent(locationId)}&email=${encodeURIComponent(email)}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${requireEnv('GHL_API_KEY')}`, Version: '2021-07-28', Accept: 'application/json' },
      cache: 'no-store',
    });
  } catch {
    throw new GhlUnavailableError('ghl unreachable');
  }
  if (res.status === 404) return false;
  if (!res.ok) throw new GhlUnavailableError(`ghl ${res.status}`);
  const body = await res.json().catch(() => null) as { contact?: { tags?: unknown } | null } | null;
  return hasTag(body?.contact?.tags);
}
