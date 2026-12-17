// SERVER ONLY. Licensing advisory continuation (7 Dec 2026).
// When a partner's boardroom is booked, GHL calls /api/ghl/licensing-continuation.
// This sets up S$895 a month on the card they already paid with, starting
// 4 months after boardroom day 1. GHL's API has no "create subscription", so it
// uses a recurring invoice schedule with auto-payment on the saved card
// (tested by hand on Brendan's contact 7 Dec: create, move date, cancel).
// A moved boardroom moves the start date; "cancel" stops it.
import { requireEnv } from '@/lib/auth';

const GHL_BASE = 'https://services.leadconnectorhq.com';
const DEFAULT_LOCATION_ID = '3WWzf2uzvjP26GpU2roX';
export const SCHEDULE_NAME = 'Advisory Continuation (S$895/mo)';
export const ADVISORY_MONTHS = 4;
export const NO_CARD_TAG = 's895: no card';
const PRODUCT_ID = '6addcaed2ce86999861ff55b';
const PRICE_ID = '6b16155cbef5a99437b60293';
const AMOUNT = 895;

type Fetch = typeof fetch;
type Json = Record<string, unknown>;

export class ContinuationError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

function locationId() { return process.env.GHL_LOCATION_ID || DEFAULT_LOCATION_ID; }

async function ghl(fetchImpl: Fetch, path: string, init: { method?: string; body?: unknown } = {}): Promise<Json> {
  const res = await fetchImpl(`${GHL_BASE}${path}`, {
    method: init.method || 'GET',
    headers: {
      Authorization: `Bearer ${requireEnv('GHL_API_KEY')}`,
      Version: '2021-07-28',
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new ContinuationError(`GHL ${init.method || 'GET'} ${path.split('?')[0]} failed (${res.status})`, 502);
  return (Array.isArray(data) ? (data[0] ?? {}) : (data ?? {})) as Json;
}

// Boardroom day 1 as sent by GHL. Accepts YYYY-MM-DD, ISO date-times and the
// usual written forms ("Dec 14, 2026", "Monday, December 14, 2026").
export function parseDay(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const s = raw.trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const t = Date.parse(s.replace(/^[A-Za-z]+,\s*(?=[A-Za-z])/, ''));
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  // Written dates parse at local midnight; read the parts back the same way.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Day 1 + N calendar months; a day past the end of the month lands on its last day.
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const total = (y * 12 + (m - 1)) + months;
  const ny = Math.floor(total / 12), nm = total % 12;
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export interface SavedCard { paymentMethodId: string; customerId: string; brand: string; last4: string }

// The card the partner paid with: newest successful payment that carries a
// Stripe payment method. Paid payments come first; S$0 ones only as a fallback.
export async function findSavedCard(contactId: string, fetchImpl: Fetch = fetch): Promise<SavedCard> {
  const loc = encodeURIComponent(locationId());
  const list = await ghl(fetchImpl, `/payments/transactions?altId=${loc}&altType=location&contactId=${encodeURIComponent(contactId)}&limit=20&offset=0`);
  const txns = (Array.isArray(list.data) ? list.data : []) as Json[];
  const ok = txns.filter((t) => t.status === 'succeeded' && t.contactId === contactId);
  const ordered = [...ok.filter((t) => Number(t.amount) > 0), ...ok.filter((t) => !(Number(t.amount) > 0))];
  for (const t of ordered) {
    const detail = await ghl(fetchImpl, `/payments/transactions/${encodeURIComponent(String(t._id))}?altId=${loc}&altType=location`);
    const raw = JSON.stringify(detail);
    const pm = raw.match(/pm_[A-Za-z0-9]+/)?.[0];
    const cus = raw.match(/cus_[A-Za-z0-9]+/)?.[0];
    if (!pm || !cus) continue;
    const card = ((t.paymentMethod as Json | undefined)?.card ?? {}) as Json;
    return { paymentMethodId: pm, customerId: cus, brand: String(card.brand || 'card'), last4: String(card.last4 || '') };
  }
  throw new ContinuationError('No saved card found for this contact (no paid transaction with a card).', 422);
}

async function findActiveSchedule(contactId: string, fetchImpl: Fetch): Promise<Json | null> {
  const loc = encodeURIComponent(locationId());
  const res = await ghl(fetchImpl, `/invoices/schedule?altId=${loc}&altType=location&limit=50&offset=0&search=${encodeURIComponent('Advisory Continuation')}`);
  const all = (Array.isArray(res.schedules) ? res.schedules : []) as Json[];
  return all.find((s) =>
    s.status === 'scheduled' &&
    String(s.name || '').startsWith(SCHEDULE_NAME) &&
    ((s.contactDetails as Json | undefined)?.id === contactId)) ?? null;
}

function scheduleBody(contact: { id: string; name: string; email: string }, startDate: string) {
  const day = Number(startDate.slice(8, 10));
  return {
    altId: locationId(), altType: 'location', name: SCHEDULE_NAME, title: 'Advisory Continuation',
    liveMode: true, currency: 'SGD',
    contactDetails: contact,
    businessDetails: { name: 'Pocket Creative' },
    schedule: { rrule: { intervalType: 'monthly', interval: 1, startDate, startTime: '10:00:00', dayOfMonth: day <= 28 ? day : -1, endType: 'never' } },
    items: [{ name: SCHEDULE_NAME, currency: 'SGD', amount: AMOUNT, qty: 1, productId: PRODUCT_ID, priceId: PRICE_ID, type: 'recurring' }],
    discount: { value: 0, type: 'percentage' },
  };
}

function autoPayment(card: SavedCard) {
  return { enable: true, type: 'saved_card', paymentMethodId: card.paymentMethodId, customerId: card.customerId, card: { brand: card.brand, last4: card.last4 } };
}

export interface ScheduleResult { action: 'created' | 'moved' | 'unchanged'; scheduleId: string; startDate: string; card: string }

export async function scheduleContinuation(
  input: { contactId: string; name: string; email: string; boardroomDay: string },
  fetchImpl: Fetch = fetch,
): Promise<ScheduleResult> {
  const startDate = addMonths(input.boardroomDay, ADVISORY_MONTHS);
  const contact = { id: input.contactId, name: input.name || 'Partner', email: input.email };
  let card: SavedCard;
  try {
    card = await findSavedCard(input.contactId, fetchImpl);
  } catch (err) {
    // No card: tag the contact so the GHL "S$895 no card alert" workflow emails Brendan.
    if (err instanceof ContinuationError && err.status === 422) {
      await ghl(fetchImpl, `/contacts/${encodeURIComponent(input.contactId)}/tags`, { method: 'POST', body: { tags: [NO_CARD_TAG] } }).catch(() => {});
    }
    throw err;
  }
  const cardLabel = `${card.brand} ${card.last4}`.trim();
  const existing = await findActiveSchedule(input.contactId, fetchImpl);
  if (existing) {
    const id = String(existing._id);
    const current = String(((existing.schedule as Json | undefined)?.rrule as Json | undefined)?.startDate || '');
    if (current === startDate) return { action: 'unchanged', scheduleId: id, startDate, card: cardLabel };
    await ghl(fetchImpl, `/invoices/schedule/${encodeURIComponent(id)}/updateAndSchedule`, {
      method: 'POST', body: { ...scheduleBody(contact, startDate), autoPayment: autoPayment(card) },
    });
    return { action: 'moved', scheduleId: id, startDate, card: cardLabel };
  }
  const created = await ghl(fetchImpl, '/invoices/schedule', { method: 'POST', body: scheduleBody(contact, startDate) });
  const id = String(created._id || '');
  if (!id) throw new ContinuationError('GHL did not return a schedule id.', 502);
  await ghl(fetchImpl, `/invoices/schedule/${encodeURIComponent(id)}/schedule`, {
    method: 'POST', body: { altId: locationId(), altType: 'location', liveMode: true, autoPayment: autoPayment(card) },
  });
  return { action: 'created', scheduleId: id, startDate, card: cardLabel };
}

export async function cancelContinuation(contactId: string, fetchImpl: Fetch = fetch): Promise<{ action: 'cancelled' | 'none'; scheduleId?: string }> {
  const existing = await findActiveSchedule(contactId, fetchImpl);
  if (!existing) return { action: 'none' };
  const id = String(existing._id);
  await ghl(fetchImpl, `/invoices/schedule/${encodeURIComponent(id)}/cancel`, {
    method: 'POST', body: { altId: locationId(), altType: 'location' },
  });
  return { action: 'cancelled', scheduleId: id };
}
