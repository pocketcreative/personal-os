// Live /data dashboard (8 Dec 2026, offer/lead magnet/ad view 9 Dec 2026).
// Leads, funnel and partners come straight from GHL; ad spend from Meta at ad
// level. Pure helpers here so they can be tested; fetching lives in
// app/api/data/live/route.ts.

export interface LeadRow {
  date: string; offer: string; magnet: string; ad: string | null;
  booked: boolean; showed: boolean; closed: boolean; unqualified: boolean; value: number;
}
export interface SpendRow { date: string; campaign: string; ad: string | null; offer: string; spend: number; impressions: number; clicks: number }
export interface PartnerRow { name: string; date: string; stage: string; stageIdx: number; prep: number | null; from: string | null }
export interface LiveData {
  leads: LeadRow[];
  spend: SpendRow[];
  partners: PartnerRow[];
  partnerStages: string[];
  continuing: number;
  oneToOneThisMonth: number;
  dupNames?: string[]; // ad names used by more than one ad
  freshness: { leads: string | null; spend: string | null; spendSource?: 'meta' | 'sheet'; at?: string };
  targets: Record<string, number>;
}

// Offers, matched on campaign names and lead sources. A new campaign sorts
// itself as long as its name says the offer or lead magnet. First match wins.
export const OFFERS: { name: string; match: RegExp }[] = [
  { name: 'Acquire Clients License', match: /growth roadmap|aa ?playbook|authority agent|aa ?program|advisory call|licen[cs]e/i },
  { name: 'DSP', match: /\bdsp\b|disruptive social|video set/i }, // "[1] Video Set…" is DSP (Brendan, 9 Dec)
  { name: 'Podcast', match: /podcast/i },
];
export const OTHER_OFFER = 'Other';
export const offerOf = (text: string) => OFFERS.find((o) => o.match.test(text))?.name ?? OTHER_OFFER;

// Where a deal sits, read from its stage NAME so renamed or added stages keep
// working. "No Show" counts as booked, "Not Closed" as showed; closed = won.
export function stageFlags(stage: string, status: string) {
  const s = stage.toLowerCase();
  const unqualified = /unqualified|not interested/.test(s);
  const closed = status === 'won' || /^(sale )?closed$|^won$/.test(s);
  const showed = closed || /conducted|not closed|no close/.test(s);
  const booked = showed || /book|no show|appointment|scheduled/.test(s);
  return { booked, showed, closed, unqualified };
}

export const TARGET_KEYS: { key: string; label: string; unit: '%' | 'S$' | 'x'; better: 'high' | 'low'; fallback: number }[] = [
  { key: 'ctr', label: 'Click-through rate', unit: '%', better: 'high', fallback: 1.1 },
  { key: 'cpl', label: 'Cost per lead', unit: 'S$', better: 'low', fallback: 50 },
  { key: 'bookRate', label: 'Booking rate', unit: '%', better: 'high', fallback: 30 },
  { key: 'showRate', label: 'Show-up rate', unit: '%', better: 'high', fallback: 70 },
  { key: 'closeRate', label: 'Close rate', unit: '%', better: 'high', fallback: 30 },
  { key: 'costBooked', label: 'Cost per booked call', unit: 'S$', better: 'low', fallback: 150 },
  { key: 'cpa', label: 'Cost per client', unit: 'S$', better: 'low', fallback: 600 },
  { key: 'roas', label: 'Cash back per S$1 of ads', unit: 'x', better: 'high', fallback: 5 },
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

// Lead magnet names differ only in capitals or a stray character in GHL
// ("AA Playbook" / "AA playbook"): compare on letters and digits only.
export const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9]/g, '');

// A campaign belongs to a lead magnet when its last "|" part names it
// ("240626 | Leads | Growth Roadmap" -> Growth Roadmap).
export function campaignMagnet(campaign: string, magnets: string[]): string | null {
  const tail = norm(campaign.split('|').pop() ?? '');
  if (!tail) return null;
  return magnets.find((m) => { const n = norm(m); return n && (n.includes(tail) || tail.includes(n)); }) ?? null;
}

export interface Funnel {
  spend: number; impressions: number; clicks: number; leads: number; booked: number; showed: number; closed: number; cash: number;
  ctr: number | null; cpl: number | null; bookRate: number | null; showRate: number | null; closeRate: number | null;
  costBooked: number | null; cpa: number | null; roas: number | null;
}

export function funnelOf(leads: LeadRow[], spend: SpendRow[]): Funnel {
  const s = spend.reduce((a, x) => a + x.spend, 0), impressions = spend.reduce((a, x) => a + x.impressions, 0), clicks = spend.reduce((a, x) => a + x.clicks, 0);
  const q = leads.filter((l) => !l.unqualified);
  const booked = q.filter((l) => l.booked).length, showed = q.filter((l) => l.showed).length, closed = q.filter((l) => l.closed).length;
  const cash = q.reduce((a, l) => a + (l.closed ? l.value : 0), 0);
  return {
    spend: s, impressions, clicks, leads: q.length, booked, showed, closed, cash,
    ctr: pct(clicks, impressions), cpl: q.length && s ? s / q.length : null,
    bookRate: pct(booked, q.length), showRate: pct(showed, booked), closeRate: pct(closed, showed),
    costBooked: booked && s ? s / booked : null, cpa: closed && s ? s / closed : null, roas: s && cash ? cash / s : null,
  };
}

// The funnel for one offer over a date range.
export function funnel(data: Pick<LiveData, 'leads' | 'spend'>, r: Range, offer: string): Funnel {
  return funnelOf(
    data.leads.filter((l) => inRange(l.date, r) && (offer === 'All' || l.offer === offer)),
    data.spend.filter((s) => inRange(s.date, r) && (offer === 'All' || s.offer === offer)),
  );
}

export interface BreakdownRow extends Funnel { name: string }

// One row per lead magnet inside an offer, plus a row for spend no lead
// magnet claims, so the rows always add up to the offer's total.
export function byMagnet(data: Pick<LiveData, 'leads' | 'spend'>, r: Range, offer: string): BreakdownRow[] {
  const leads = data.leads.filter((l) => inRange(l.date, r) && l.offer === offer);
  const spend = data.spend.filter((s) => inRange(s.date, r) && s.offer === offer);
  const names = new Map<string, string>();
  for (const l of leads) if (!names.has(norm(l.magnet))) names.set(norm(l.magnet), l.magnet);
  const magnets = [...names.values()];
  const spendOf = new Map<string, SpendRow[]>();
  for (const s of spend) {
    const m = campaignMagnet(s.campaign, magnets) ?? '';
    spendOf.set(m, [...(spendOf.get(m) ?? []), s]);
  }
  const rows: BreakdownRow[] = magnets.map((m) => ({ name: m, ...funnelOf(leads.filter((l) => norm(l.magnet) === norm(m)), spendOf.get(m) ?? []) }));
  const loose = spendOf.get('');
  if (loose?.length) rows.push({ name: 'Ads not linked to a lead magnet', ...funnelOf([], loose) });
  return rows.sort((a, b) => b.leads - a.leads || b.spend - a.spend);
}

export const UNKNOWN_AD = 'Unknown ad (no ad name saved)';

// One row per ad creative inside an offer. Leads without an ad name land in
// one "unknown" row so the rows still add up.
export function byAd(data: Pick<LiveData, 'leads' | 'spend'>, r: Range, offer: string): BreakdownRow[] {
  const leads = data.leads.filter((l) => inRange(l.date, r) && l.offer === offer);
  const spend = data.spend.filter((s) => inRange(s.date, r) && s.offer === offer);
  const key = (a: string | null) => (a ? norm(a) : '');
  const names = new Map<string, string>();
  for (const s of spend) if (s.ad && !names.has(key(s.ad))) names.set(key(s.ad), s.ad);
  for (const l of leads) if (l.ad && !names.has(key(l.ad))) names.set(key(l.ad), l.ad);
  const rows: BreakdownRow[] = [...names.entries()].map(([k, name]) => ({
    name, ...funnelOf(leads.filter((l) => key(l.ad) === k), spend.filter((s) => key(s.ad) === k)),
  })).filter((x) => x.spend > 0 || x.leads > 0);
  const unknown = leads.filter((l) => !l.ad);
  rows.sort((a, b) => b.spend - a.spend || b.leads - a.leads);
  if (unknown.length) rows.push({ name: UNKNOWN_AD, ...funnelOf(unknown, spend.filter((s) => !s.ad)) });
  return rows;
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

// Kill / Scale call per ad, a simple first pass of the Kill & Scale flow:
// judge only once an ad has spent enough, and judge it on what happened
// after the lead (booked, closed), not just cost per lead.
export type AdCall = { call: 'Scale' | 'Kill' | 'Watch' | 'Too early'; why: string };
export function adCall(r: Funnel, t: Record<string, number>): AdCall {
  const cpl = targetOf(t, 'cpl');
  if (r.closed > 0 && ((r.cpa ?? Infinity) <= targetOf(t, 'cpa') || (r.roas ?? 0) >= targetOf(t, 'roas'))) return { call: 'Scale', why: 'Brought clients at or under target cost' };
  if (r.leads === 0 && r.spend >= 2 * cpl) return { call: 'Kill', why: `Spent ${Math.round(r.spend)} with no leads` };
  if (r.spend < cpl && r.leads < 3) return { call: 'Too early', why: 'Not enough spend to judge' };
  if (r.leads >= 3 && (r.cpl ?? 0) > 2 * cpl) return { call: 'Kill', why: 'Leads cost more than twice the target' };
  if (r.leads >= 5 && r.booked === 0) return { call: 'Kill', why: '5+ leads and nobody booked' };
  if (r.leads >= 3 && (r.cpl ?? Infinity) <= cpl && (r.bookRate ?? 0) >= targetOf(t, 'bookRate')) return { call: 'Scale', why: 'Cheap leads that book' };
  return { call: 'Watch', why: 'Mixed results so far' };
}

