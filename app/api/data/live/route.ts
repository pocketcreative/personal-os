import { NextResponse } from 'next/server';
import { requireEnv } from '@/lib/auth';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { SALES_STAGES, type LeadRow, type LiveData, type PartnerRow, type SpendRow } from '@/lib/dataLive';

// Live numbers for /data (8 Dec 2026). GHL is the source of truth for leads,
// the sales funnel and partners. Spend comes from the "Meta Data" tab of the
// Sales sheet (checked against Meta 8 Dec: identical) until a Meta token is
// added. Cached 5 minutes so the page stays fast.

const GHL = 'https://services.leadconnectorhq.com';
const LOC = '3WWzf2uzvjP26GpU2roX';
const SALES_PIPELINE = 'OJ1o09NpyoN7qtacDC5H'; // Acquire Clients License
const OPS_PIPELINE = 'tTJDOzO4DAv5HY6NnYbI';
const ONE_TO_ONE_CAL = 'hPzPCIDtGl5R6cMhZjhB';
const PREP_FIELD = 'fQpf6N9dtBgEhoSgXXiB';
const SHEET_ID = '16MoRRWBuzn05lIqGHCCTBYYS85PgJPMFKW4N77JI-O8';
// Brendan's own test contacts never count.
const TEST_CONTACTS = new Set(['miyME5XYh6Ij7skqFKe5', 'G7VEP2yXn5gFrfthhO5S']);

type Json = Record<string, unknown>;

// The sheet keeps the campaign name from the day it was pulled. These are the
// Growth Roadmap campaign (Meta id 120247217647240743) under its older names;
// daily spend checked against Meta on 8 Dec (Jun S$273.51, Jul S$834.74).
const CAMPAIGN_ALIASES: Record<string, string> = {
  'Authority Agent | Leads | 24 June 2026': '240626 | Leads | Growth Roadmap',
  '280626_Leads_ AAprogram': '240626 | Leads | Growth Roadmap',
};
let cache: { at: number; data: Omit<LiveData, 'targets'> } | null = null;

async function ghl(path: string, version = '2021-07-28'): Promise<Json> {
  const res = await fetch(path.startsWith('http') ? path : GHL + path, {
    headers: { Authorization: `Bearer ${requireEnv('GHL_API_KEY')}`, Version: version, Accept: 'application/json' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`GHL ${path.split('?')[0]} ${res.status}`);
  return res.json();
}

async function opportunities(pipelineId: string): Promise<Json[]> {
  const out: Json[] = [];
  let url: string | null = `/opportunities/search?location_id=${LOC}&pipeline_id=${pipelineId}&limit=100`;
  for (let i = 0; url && i < 30; i++) {
    const d = await ghl(url);
    out.push(...((d.opportunities as Json[]) ?? []));
    url = ((d.meta as Json)?.nextPageUrl as string) || null;
  }
  return out.filter((o) => !TEST_CONTACTS.has(String(o.contactId)));
}

const sgDate = (isoTs: string) => new Date(new Date(isoTs).getTime() + 8 * 3600e3).toISOString().slice(0, 10);
const num = (s: unknown) => Number(String(s ?? '').replace(/[$,]/g, '')) || 0;

async function metaSpend(): Promise<SpendRow[]> {
  const key = process.env.SALES_SHEETS_API_KEY;
  if (!key) return [];
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent('Meta Data')}?key=${key}`, { cache: 'no-store' });
  if (!res.ok) return [];
  const rows = ((await res.json()) as { values?: string[][] }).values ?? [];
  const h = rows[0] ?? [];
  const col = (n: string) => h.indexOf(n);
  const seen = new Set<string>();
  return rows.slice(1).flatMap((r) => {
    const m = String(r[col('Date')] ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return [];
    const k = r.join('|');
    if (seen.has(k)) return []; // the tab has a few exact duplicate rows
    seen.add(k);
    return [{
      date: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`,
      campaign: CAMPAIGN_ALIASES[String(r[col('Campaign Name')] ?? '')] ?? String(r[col('Campaign Name')] ?? ''),
      spend: num(r[col('Spend')]), impressions: num(r[col('Impressions')]), clicks: num(r[col('Clicks')]),
    }];
  });
}

// Live spend straight from Meta when META_ACCESS_TOKEN is set (system-user
// token with ads_read, added 9 Dec 2026). Pocket Creative ad account.
const META_ACCOUNT = 'act_1167183333848657';
async function metaApiSpend(): Promise<SpendRow[] | null> {
  const token = process.env.META_ACCESS_TOKEN;
  if (!token) return null;
  const until = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    level: 'campaign', time_increment: '1', limit: '500',
    fields: 'campaign_name,spend,impressions,clicks',
    time_range: JSON.stringify({ since: '2025-01-01', until }),
    access_token: token,
  });
  let url: string | null = `https://graph.facebook.com/v27.0/${META_ACCOUNT}/insights?${params}`;
  const out: SpendRow[] = [];
  for (let i = 0; url && i < 40; i++) {
    const res: Response = await fetch(url, { cache: 'no-store' });
    if (!res.ok) { console.error('meta insights', res.status, (await res.text()).slice(0, 200)); return null; }
    const j = (await res.json()) as { data?: Json[]; paging?: { next?: string } };
    for (const r of j.data ?? []) {
      out.push({ date: String(r.date_start), campaign: CAMPAIGN_ALIASES[String(r.campaign_name)] ?? String(r.campaign_name),
        spend: num(r.spend), impressions: num(r.impressions), clicks: num(r.clicks) });
    }
    url = j.paging?.next ?? null;
  }
  return out;
}

async function build(): Promise<Omit<LiveData, 'targets'>> {
  const pipes = ((await ghl(`/opportunities/pipelines?locationId=${LOC}`)).pipelines as Json[]) ?? [];
  const stageName = new Map<string, string>();
  const opsStages: string[] = [];
  for (const p of pipes) for (const s of (p.stages as Json[]) ?? []) {
    stageName.set(String(s.id), String(s.name));
    if (p.id === OPS_PIPELINE) opsStages.push(String(s.name));
  }

  const [sales, ops, live] = await Promise.all([opportunities(SALES_PIPELINE), opportunities(OPS_PIPELINE), metaApiSpend()]);
  const spend = live ?? (await metaSpend());

  const leads: LeadRow[] = sales.map((o) => {
    const name = stageName.get(String(o.pipelineStageId)) ?? '';
    const idx = (SALES_STAGES as readonly string[]).indexOf(name);
    return { date: sgDate(String(o.createdAt)), offer: String(o.source || 'Unknown'), stage: idx < 0 ? (name === 'Unqualified' ? 0 : SALES_STAGES.length) : idx, unqualified: name === 'Unqualified' };
  });

  const partners: PartnerRow[] = await Promise.all(ops.map(async (o) => {
    const stage = stageName.get(String(o.pipelineStageId)) ?? '';
    let prep: number | null = null;
    try {
      const c = (await ghl(`/contacts/${o.contactId}`)).contact as Json;
      const f = ((c?.customFields as Json[]) ?? []).find((x) => x.id === PREP_FIELD);
      prep = f && f.value !== '' && f.value != null ? Number(f.value) : null;
    } catch { /* prep stays unknown */ }
    return { name: String(o.name), date: sgDate(String(o.createdAt)), stage, stageIdx: opsStages.indexOf(stage), prep };
  }));

  let continuing = 0;
  try {
    const s = await ghl(`/invoices/schedule?altId=${LOC}&altType=location&limit=100&offset=0&search=${encodeURIComponent('Advisory Continuation')}`);
    continuing = ((s.schedules as Json[]) ?? []).filter((x) => x.status === 'scheduled' && !TEST_CONTACTS.has(String((x.contactDetails as Json)?.id))).length;
  } catch { /* leave 0 */ }

  let oneToOneThisMonth = 0;
  try {
    const now = new Date(Date.now() + 8 * 3600e3);
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 8 * 3600e3;
    const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - 8 * 3600e3;
    const ev = await ghl(`/calendars/events?locationId=${LOC}&calendarId=${ONE_TO_ONE_CAL}&startTime=${start}&endTime=${end}`, '2021-04-15');
    oneToOneThisMonth = new Set(((ev.events as Json[]) ?? []).filter((e) => !TEST_CONTACTS.has(String(e.contactId)) && e.appointmentStatus !== 'cancelled').map((e) => e.contactId)).size;
  } catch { /* leave 0 */ }

  const last = (xs: string[]) => (xs.length ? xs.reduce((a, b) => (a > b ? a : b)) : null);
  return {
    leads, spend, partners, partnerStages: opsStages, continuing, oneToOneThisMonth,
    freshness: { leads: last(leads.map((l) => l.date)), spend: last(spend.filter((s) => s.spend > 0).map((s) => s.date)), spendSource: live ? 'meta' : 'sheet' },
  };
}

export async function GET(req: Request) {
  try {
    const fresh = new URL(req.url).searchParams.get('refresh') === '1';
    if (fresh || !cache || Date.now() - cache.at > 5 * 60e3) cache = { at: Date.now(), data: await build() };
    const { data: t } = await serviceClient().from('data_targets').select('key,value').eq('user_id', USER_ID);
    const targets = Object.fromEntries((t ?? []).map((r) => [r.key, Number(r.value)]));
    return NextResponse.json({ ...cache.data, targets }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
