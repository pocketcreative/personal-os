import { NextResponse } from 'next/server';
import { requireEnv } from '@/lib/auth';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { offerOf, stageFlags, type LeadRow, type LiveData, type PartnerRow, type SpendRow } from '@/lib/dataLive';

// Live numbers for /data (8 Dec 2026). GHL is the source of truth for leads,
// the sales funnel and partners; spend comes live from Meta per ad (the
// "Meta Data" sheet tab is only a fallback). Cached 5 minutes.

export const maxDuration = 60; // per-ad Meta reads since 2023 can take a while on a cold start

const GHL = 'https://services.leadconnectorhq.com';
const LOC = '3WWzf2uzvjP26GpU2roX';
const SALES_PIPELINE = 'OJ1o09NpyoN7qtacDC5H'; // Acquire Clients License
const OPS_PIPELINE = 'tTJDOzO4DAv5HY6NnYbI';
const DSP_PIPELINE = 'FZURH1Dxupn9oGQ1tBFx'; // Disruptive Social Program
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
      ad: null, offer: offerOf(String(r[col('Campaign Name')] ?? '')),
      spend: num(r[col('Spend')]), impressions: num(r[col('Impressions')]), clicks: num(r[col('Clicks')]),
    }];
  });
}

// Live spend straight from Meta when META_ACCESS_TOKEN is set (system-user
// token with ads_read, added 9 Dec 2026). Pocket Creative ad account, per ad
// per day for the last 37 months (Meta's limit; DSP's spend before that is not shown). Also returns
// ad id -> name, since some leads saved the ad id instead of its name.
const META_ACCOUNT = 'act_1167183333848657';
async function metaApiSpend(): Promise<{ rows: SpendRow[]; adNames: Map<string, string>; dupNames: string[] } | null> {
  const token = process.env.META_ACCESS_TOKEN;
  if (!token) return null;
  const until = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  // Meta only serves the last 37 months; start a few days inside that.
  const e = new Date(until + 'T00:00:00Z'); e.setUTCMonth(e.getUTCMonth() - 37); e.setUTCDate(e.getUTCDate() + 3);
  const earliest = e.toISOString().slice(0, 10);
  // One read per year, in parallel: per-ad daily rows are thousands.
  const first = Number(earliest.slice(0, 4));
  const years = Array.from({ length: Number(until.slice(0, 4)) - first + 1 }, (_, i) => first + i);
  const parts = await Promise.all(years.map(async (y) => {
    const params = new URLSearchParams({
      level: 'ad', time_increment: '1', limit: '500',
      fields: 'campaign_name,ad_id,ad_name,spend,impressions,clicks',
      time_range: JSON.stringify({ since: y === first ? earliest : `${y}-01-01`, until: y === years[years.length - 1] ? until : `${y}-12-31` }),
      access_token: token,
    });
    let url: string | null = `https://graph.facebook.com/v27.0/${META_ACCOUNT}/insights?${params}`;
    const out: Json[] = [];
    for (let i = 0; url && i < 100; i++) {
      const res: Response = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`meta insights ${res.status} ${(await res.text()).slice(0, 200)}`);
      const j = (await res.json()) as { data?: Json[]; paging?: { next?: string } };
      out.push(...(j.data ?? []));
      url = j.paging?.next ?? null;
    }
    return out;
  })).catch((e) => { console.error(e); return null; });
  if (!parts) return null;
  const adNames = new Map<string, string>();
  const idsByName = new Map<string, Set<string>>();
  const rows: SpendRow[] = parts.flat().map((r) => {
    const campaign = CAMPAIGN_ALIASES[String(r.campaign_name)] ?? String(r.campaign_name);
    const name = String(r.ad_name);
    adNames.set(String(r.ad_id), name);
    idsByName.set(name, (idsByName.get(name) ?? new Set()).add(String(r.ad_id)));
    return { date: String(r.date_start), campaign, ad: name, offer: offerOf(campaign), spend: num(r.spend), impressions: num(r.impressions), clicks: num(r.clicks) };
  });
  // Several ads sharing one name ("New Leads ad") can't be told apart.
  const dupNames = [...idsByName.entries()].filter(([, ids]) => ids.size > 1).map(([n]) => n);
  return { rows, adNames, dupNames };
}

// The ad a lead came from: GHL saves the ad name as utm_content (first touch
// that has one). Some old leads saved the Meta ad id instead.
// Fallback: quiz leads are created by a GHL workflow, so GHL's own attribution
// has no UTMs, but the workflow saves them in the contact fields utm_content / utm_campaign.
function adOf(o: Json, adNames: Map<string, string>, fallback?: { content: string; campaign: string }): { ad: string | null; campaign: string } {
  const a = ((o.attributions as Json[]) ?? []).find((x) => x.utmContent);
  const raw = a ? String(a.utmContent).trim() : (fallback?.content ?? '');
  const campaign = a ? String(a.utmCampaign ?? '') : (fallback?.campaign ?? '');
  return { ad: raw ? adNames.get(raw) ?? raw : null, campaign };
}

const UTM_CONTENT_FIELD = 'EFQPT8sFBGoC1FVyEUqH';
const UTM_CAMPAIGN_FIELD = 'EzQikFGRAXKkoPUeNCaA';

// Only leads from the last 180 days without an ad name, so a refresh stays a few dozen GHL calls.
async function utmFallbacks(opps: Json[]): Promise<Map<string, { content: string; campaign: string }>> {
  const since = Date.now() - 180 * 864e5;
  const ids = [...new Set(opps
    .filter((o) => Date.parse(String(o.createdAt)) >= since && !((o.attributions as Json[]) ?? []).some((x) => x.utmContent))
    .map((o) => String(o.contactId)).filter(Boolean))];
  const out = new Map<string, { content: string; campaign: string }>();
  await Promise.all(ids.map(async (id) => {
    try {
      const c = (await ghl(`/contacts/${id}`)).contact as Json;
      const f = (c?.customFields as Json[]) ?? [];
      const val = (fid: string) => String(f.find((x) => x.id === fid)?.value ?? '').trim();
      const content = val(UTM_CONTENT_FIELD);
      if (content) out.set(id, { content, campaign: val(UTM_CAMPAIGN_FIELD) });
    } catch { /* no fallback for this lead */ }
  }));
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

  const [sales, dsp, ops, live] = await Promise.all([opportunities(SALES_PIPELINE), opportunities(DSP_PIPELINE), opportunities(OPS_PIPELINE), metaApiSpend()]);
  const spend = live?.rows ?? (await metaSpend());
  const adNames = live?.adNames ?? new Map<string, string>();
  const fallbacks = await utmFallbacks([...sales, ...dsp]);

  const toLead = (o: Json, pipeline: string): LeadRow => {
    const { ad, campaign } = adOf(o, adNames, fallbacks.get(String(o.contactId)));
    const magnet = String(o.source || '').trim() || 'No lead magnet saved';
    const flags = stageFlags(stageName.get(String(o.pipelineStageId)) ?? '', String(o.status ?? ''));
    return {
      date: sgDate(String(o.createdAt)), magnet, ad,
      offer: pipeline === DSP_PIPELINE ? 'DSP' : offerOf(`${magnet} ${campaign}`),
      ...flags, value: num(o.monetaryValue),
    };
  };
  const leads: LeadRow[] = [...sales.map((o) => toLead(o, SALES_PIPELINE)), ...dsp.map((o) => toLead(o, DSP_PIPELINE))];

  const partners: PartnerRow[] = await Promise.all(ops.map(async (o) => {
    const stage = stageName.get(String(o.pipelineStageId)) ?? '';
    let prep: number | null = null;
    try {
      const c = (await ghl(`/contacts/${o.contactId}`)).contact as Json;
      const f = ((c?.customFields as Json[]) ?? []).find((x) => x.id === PREP_FIELD);
      prep = f && f.value !== '' && f.value != null ? Number(f.value) : null;
    } catch { /* prep stays unknown */ }
    const from = sales.find((x) => x.contactId === o.contactId && x.source);
    return { name: String(o.name), date: sgDate(String(o.createdAt)), stage, stageIdx: opsStages.indexOf(stage), prep, from: from ? String(from.source) : null };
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
    leads, spend, partners, partnerStages: opsStages, continuing, oneToOneThisMonth, dupNames: live?.dupNames ?? [],
    freshness: { leads: last(leads.map((l) => l.date)), spend: last(spend.filter((s) => s.spend > 0).map((s) => s.date)), spendSource: live ? 'meta' : 'sheet', at: new Date().toISOString() },
  };
}

export async function GET(req: Request) {
  try {
    const fresh = new URL(req.url).searchParams.get('refresh') === '1';
    // A Meta hiccup falls back to the sheet (no per-ad spend): keep that for 30s only, not 5 min.
    const ttl = cache?.data.freshness.spendSource === 'meta' ? 5 * 60e3 : 30e3;
    if (fresh || !cache || Date.now() - cache.at > ttl) cache = { at: Date.now(), data: await build() };
    const { data: t } = await serviceClient().from('data_targets').select('key,value').eq('user_id', USER_ID);
    const targets = Object.fromEntries((t ?? []).map((r) => [r.key, Number(r.value)]));
    return NextResponse.json({ ...cache.data, targets }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
