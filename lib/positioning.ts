// Shared rules for the positioning quiz API. The quiz page lives on another
// domain (GHL), so its routes under /api/positioning/ are public and answer
// CORS only for that domain. See migration 0046.

// Same as PUBLIC_HEADERS in lib/shares.ts, which cannot be imported here: the
// /positioning page uses this file in the browser and shares.ts needs node:crypto.
const NO_STORE = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };

export const QUIZ_URL = 'https://tools.acquireclients.ai/differentiation-system';
const QUIZ_ORIGIN = 'https://tools.acquireclients.ai';

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const KEY_RE = /^[A-Za-z0-9_]{1,64}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_KEYS = 1600; // 200 case studies x 7 questions, plus the rest
const MAX_VALUE = 20_000;
export const MAX_BODY = 600_000;

export type FieldValue = string | number | boolean | null;
export type Fields = Record<string, FieldValue>;
export interface SheetPatch {
  patch: Fields; done: number; total: number; by: 'partner' | 'brendan'; submittedAt: string | null; reset: boolean;
}
export interface SheetRow {
  id: string; name: string; email: string; token: string; done: number; total: number;
  last_by: 'partner' | 'brendan'; submitted_at: string | null; created_at: string; updated_at: string;
}

export function isSheetToken(t: string): boolean {
  return TOKEN_RE.test(t);
}

export function corsHeaders(origin: string | null, isDev = process.env.NODE_ENV !== 'production'): Record<string, string> {
  const ok = origin === QUIZ_ORIGIN || (isDev && !!origin && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin));
  return {
    ...NO_STORE,
    vary: 'Origin',
    ...(ok ? {
      'access-control-allow-origin': origin as string,
      'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
      'access-control-allow-headers': 'content-type',
      'access-control-max-age': '600',
    } : {}),
  };
}

export function parsePerson(body: unknown): { name: string; email: string } | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!name || name.length > 120 || email.length > 200 || !EMAIL_RE.test(email)) return null;
  return { name, email };
}

const count = (n: unknown) => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 5000 ? n : null);

export function parsePatch(body: unknown): SheetPatch | null {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!b.patch || typeof b.patch !== 'object' || Array.isArray(b.patch)) return null;
  const entries = Object.entries(b.patch as Record<string, unknown>);
  if (entries.length > MAX_KEYS) return null;
  for (const [k, v] of entries) {
    if (!KEY_RE.test(k)) return null;
    if (typeof v === 'string' ? v.length > MAX_VALUE : !(v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)))) return null;
  }
  const done = count(b.done), total = count(b.total);
  if (done === null || total === null) return null;
  const at = b.submittedAt;
  if (at != null && (typeof at !== 'string' || Number.isNaN(Date.parse(at)))) return null;
  return {
    patch: Object.fromEntries(entries) as Fields, done, total,
    by: b.by === 'brendan' ? 'brendan' : 'partner',
    submittedAt: at ? new Date(at as string).toISOString() : null,
    reset: b.reset === true,
  };
}

export function sheetStatus(s: Pick<SheetRow, 'done' | 'submitted_at'>): 'Submitted' | 'In progress' | 'Not started' {
  if (s.submitted_at) return 'Submitted';
  return s.done > 0 ? 'In progress' : 'Not started';
}

export const partnerLink = (token: string) => `${QUIZ_URL}#s=${token}`;
export const helperLink = (token: string) => `${QUIZ_URL}#s=${token}&by=brendan`;
