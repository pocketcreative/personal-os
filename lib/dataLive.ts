// Live /data dashboard (8 Dec 2026). Leads, funnel and partners come straight
// from GHL; ad spend from the Meta Data tab (matches Meta to the cent, checked
// 8 Dec). Pure helpers here so they can be tested; fetching lives in
// app/api/data/live/route.ts.

export interface LeadRow { date: string; offer: string; stage: number; unqualified: boolean }
export interface SpendRow { date: string; campaign: string; spend: number; impressions: number; clicks: number }
export interface PartnerRow { name: string; date: string; stage: string; stageIdx: number; prep: number | null }
export interface LiveData {
  leads: LeadRow[];
  spend: SpendRow[];
  partners: PartnerRow[];
  partnerStages: string[];
  continuing: number;
  oneToOneThisMonth: number;
  freshness: { leads: string | null; spend: string | null; spendSource?: 'meta' | 'sheet' };
  targets: Record<string, number>;
}

// Sales pipeline order (Acquire Clients License). Anything at or past a step
// counts as having reached it.
export const SALES_STAGES = ['New Lead', 'Contacing', 'Booked', 'Conducted', 'Closed'] as const;
export const BOOKED = 2, SHOWED = 3, CLOSED = 4;

export const TARGET_KEYS: { key: string; label: string; unit: '%' | 'S$'; better: 'high' | 'low'; fallback: number }[] = [
  { key: 'ctr', label: 'Click-through rate', unit: '%', better: 'high', fallback: 1.1 },
  { key: 'cpl', label: 'Cost per lead', unit: 'S$', better: 'low', fallback: 50 },
  { key: 'bookRate', label: 'Booking rate', unit: '%', better: 'high', fallback: 30 },
  { key: 'showRate', label: 'Show-up rate', unit: '%', better: 'high', fallback: 70 },
  { key: 'closeRate', label: 'Close rate', unit: '%', better: 'high', fallback: 30 },
  { key: 'costBooked', label: 'Cost per booked call', unit: 'S$', better: 'low', fallback: 150 },
  { key: 'cpa', label: 'Cost per client', unit: 'S$', better: 'low', fallback: 600 },
  { key: 'signedRate', label: 'Agreement signed', unit: '%', better: 'high', fallback: 100 },
  { key: 'prepRate', label: 'Prep 100% done', unit: '%', better: 'high', fallback: 100 },
  { key: 'oneToOneRate', label: '1:1 booked this month', unit: '%', better: 'high', fallback: 100 },
];
export const targetOf = (t: Record<string, number>, key: string) =>
  t[key] ?? TARGET_KEYS.find((k) => k.key === key)?.fallback ?? 0;

export interface Range { from: string; to: string } // inclusive YYYY-MM-DD

export const inRange = (d: string, r: Range) => d >= r.from && d <= r.to;
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

// The same-length window right before `r` ("vs last month" for a month range).
export function previousRange(r: Range): Range {
  const from = new Date(r.from + 'T00:00:00Z'), to = new Date(r.to + 'T00:00:00Z');
  const isWholeMonth = from.getUTCDate() === 1 && new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate() === to.getUTCDate()
    && from.getUTCMonth() === to.getUTCMonth();
  if (isWholeMonth) {
    const pf = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - 1, 1));
    const pt = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 0));
    return { from: iso(pf), to: iso(pt) };
  }
  const days = Math.round((to.getTime() - from.getTime()) / 864e5) + 1;
  const pt = new Date(from.getTime() - 864e5), pf = new Date(pt.getTime() - (days - 1) * 864e5);
  return { from: iso(pf), to: iso(pt) };
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

// Spend belongs to an offer when the campaign name mentions it.
export const campaignMatches = (campaign: string, offer: string) =>
  offer === 'All' || campaign.toLowerCase().includes(offer.toLowerCase());

export interface Funnel {
  spend: number; impressions: number; clicks: number; leads: number; booked: number; showed: number; closed: number;
  ctr: number | null; cpl: number | null; bookRate: number | null; showRate: number | null; closeRate: number | null;
  costBooked: number | null; cpa: number | null;
}

export function funnel(data: Pick<LiveData, 'leads' | 'spend'>, r: Range, offer: string): Funnel {
  const leads = data.leads.filter((l) => inRange(l.date, r) && (offer === 'All' || l.offer === offer) && !l.unqualified);
  const sp = data.spend.filter((s) => inRange(s.date, r) && campaignMatches(s.campaign, offer));
  const spend = sp.reduce((a, s) => a + s.spend, 0), impressions = sp.reduce((a, s) => a + s.impressions, 0), clicks = sp.reduce((a, s) => a + s.clicks, 0);
  const booked = leads.filter((l) => l.stage >= BOOKED).length, showed = leads.filter((l) => l.stage >= SHOWED).length;
  const clients = leads.filter((l) => l.stage >= CLOSED).length;
  return {
    spend, impressions, clicks, leads: leads.length, booked, showed, closed: clients,
    ctr: pct(clicks, impressions), cpl: leads.length ? spend / leads.length : null,
    bookRate: pct(booked, leads.length), showRate: pct(showed, booked), closeRate: pct(clients, showed),
    costBooked: booked ? spend / booked : null, cpa: clients ? spend / clients : null,
  };
}

// True when a value meets its target (respecting which direction is better).
export function onTarget(value: number | null, key: string, t: Record<string, number>): boolean | null {
  if (value == null) return null;
  const k = TARGET_KEYS.find((x) => x.key === key);
  const goal = targetOf(t, key);
  return k?.better === 'low' ? value <= goal : value >= goal;
}

// Worst step = biggest shortfall against target, as a share of the target.
export function constraint(steps: { key: string; value: number | null }[], t: Record<string, number>): string | null {
  let worst: string | null = null, gap = 0;
  for (const s of steps) {
    if (s.value == null) continue;
    const goal = targetOf(t, s.key);
    const k = TARGET_KEYS.find((x) => x.key === s.key);
    const g = k?.better === 'low' ? (s.value - goal) / goal : (goal - s.value) / goal;
    if (g > gap) { gap = g; worst = s.key; }
  }
  return worst;
}
