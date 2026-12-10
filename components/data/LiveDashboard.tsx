'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  adCall, byAd, byMagnet, constraint, funnel, OFFERS, onTarget, OTHER_OFFER, previousRange, targetOf, TARGET_KEYS, UNKNOWN_AD,
  type BreakdownRow, type Funnel, type LiveData, type Range,
} from '@/lib/dataLive';

// /data (8 Dec 2026, offer view 9 Dec): ad performance per offer, then by lead
// magnet and by ad creative, down to the sale; Ops for the License offer.
// Sales numbers from GHL, spend from Meta, targets edited right here.

type Period = '7d' | 'month' | '90d' | 'all';
const PERIODS: { id: Period; label: string }[] = [
  { id: '7d', label: '7d' }, { id: 'month', label: 'This month' }, { id: '90d', label: '90d' }, { id: 'all', label: 'All' },
];
const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5).toISOString().slice(0, 10);
function rangeFor(p: Period): Range {
  const t = today();
  if (p === '7d') return { from: addDays(t, -6), to: t };
  if (p === '90d') return { from: addDays(t, -89), to: t };
  if (p === 'all') return { from: '2000-01-01', to: t };
  const end = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7), 0)).toISOString().slice(0, 10);
  return { from: t.slice(0, 8) + '01', to: end };
}
const monthName = (d: string) => new Date(d + 'T00:00:00Z').toLocaleString('en-SG', { month: 'short', timeZone: 'UTC' });
const fmtDate = (d: string | null) => (d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-SG', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'never');
const money = (v: number | null) => (v == null ? '—' : v >= 1000 ? `S$${Math.round(v).toLocaleString()}` : `S$${v.toFixed(v < 10 ? 2 : 0)}`);
const per = (v: number | null) => (v == null ? '—' : `${v.toFixed(v < 10 && v % 1 ? 1 : 0)}%`);
const times = (v: number | null) => (v == null ? '—' : `${v.toFixed(v < 10 ? 1 : 0)}x`);
const fmt = (key: string, v: number | null) => {
  const u = TARGET_KEYS.find((k) => k.key === key)?.unit;
  return u === 'S$' ? money(v) : u === 'x' ? times(v) : per(v);
};

const LICENSE = OFFERS[0].name;
const CACHE_KEY = 'pos-data-live-v1';

// One table row per lead magnet or ad, same columns as the funnel.
function Breakdown({ rows, first, targets, limit, calls }: { rows: BreakdownRow[]; first: string; targets: Record<string, number>; limit?: number; calls?: boolean }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <div className="dl-empty">Nothing in this period.</div>;
  const shown = limit && !all ? rows.slice(0, limit) : rows;
  const bad = (k: string, v: number | null) => (onTarget(v, k, targets) === false ? 'bad' : onTarget(v, k, targets) ? 'ok' : '');
  return (
    <div className="dl-scroll">
      <table className="dl-table dl-break"><thead><tr>
        <th>{first}</th><th className="r">Spend</th><th className="r">Leads</th><th className="r">Cost / lead</th><th className="r">Booked</th>
        <th className="r">Showed</th><th className="r">Closed</th><th className="r">Cost / client</th><th className="r">Cash back</th>{calls && <th>Call</th>}
      </tr></thead><tbody>
        {shown.map((r) => {
          const dim = r.name === UNKNOWN_AD || r.name.startsWith('Ads not linked');
          return (
            <tr key={r.name} className={dim ? 'dim' : ''}>
              <td className="b name">{r.name}</td>
              <td className="r">{r.spend ? money(r.spend) : '—'}</td>
              <td className="r">{r.leads}</td>
              <td className={`r ${bad('cpl', r.cpl)}`}>{money(r.cpl)}</td>
              <td className="r">{r.booked}<span className="dl-muted"> {r.leads ? per(r.bookRate) : ''}</span></td>
              <td className="r">{r.showed}<span className="dl-muted"> {r.booked ? per(r.showRate) : ''}</span></td>
              <td className={`r b ${r.closed ? 'ok' : ''}`}>{r.closed}</td>
              <td className={`r ${bad('cpa', r.cpa)}`}>{money(r.cpa)}</td>
              <td className={`r ${bad('roas', r.roas)}`}>{times(r.roas)}</td>
              {calls && <td>{!dim && (() => { const c = adCall(r, targets); return <span className={`dl-call ${c.call.replace(' ', '').toLowerCase()}`} title={c.why}>{c.call}</span>; })()}</td>}
            </tr>
          );
        })}
      </tbody></table>
      {limit && rows.length > limit && <button className="dl-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </div>
  );
}

function Delta({ now, prev, k, label }: { now: number | null; prev: number | null; k: string; label: string }) {
  if (now == null || prev == null) return null;
  const unit = TARGET_KEYS.find((x) => x.key === k)?.unit ?? '%';
  const better = TARGET_KEYS.find((x) => x.key === k)?.better ?? 'high';
  const diff = now - prev;
  if (Math.abs(diff) < 0.05) return <span className="dl-delta">same as {label}</span>;
  const good = better === 'high' ? diff > 0 : diff < 0;
  const txt = unit === '%' ? `${Math.abs(diff).toFixed(1)} pts` : prev ? `${Math.round(Math.abs(diff / prev) * 100)}%` : money(Math.abs(diff));
  return <span className={`dl-delta ${good ? 'up' : 'dn'}`}>{diff > 0 ? '▲' : '▼'} {txt} vs {label}</span>;
}

function TargetEdit({ k, targets, onSaved }: { k: string; targets: Record<string, number>; onSaved: (k: string, v: number) => void }) {
  const [edit, setEdit] = useState(false);
  const [val, setVal] = useState(String(targetOf(targets, k)));
  const unit = TARGET_KEYS.find((x) => x.key === k)?.unit;
  const save = async () => {
    const v = Number(val);
    if (!Number.isFinite(v)) return;
    const r = await fetch('/api/data/targets', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: k, value: v }) });
    if (r.ok) { onSaved(k, v); setEdit(false); } else alert('Could not save target');
  };
  if (edit) return (
    <span className="dl-tedit">Target {unit === 'S$' && 'S$'}<input autoFocus value={val} onChange={(e) => setVal(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEdit(false); }} onBlur={save} />{unit === '%' && '%'}</span>
  );
  return <button className="dl-target" title="Edit target" onClick={() => { setVal(String(targetOf(targets, k))); setEdit(true); }}>Target {fmt(k, targetOf(targets, k))} ✎</button>;
}

function Kpi({ label, k, value, prev, prevLabel, targets, onSaved, sub }: {
  label: string; k: string; value: number | null; prev: number | null; prevLabel: string;
  targets: Record<string, number>; onSaved: (k: string, v: number) => void; sub?: string;
}) {
  const ok = onTarget(value, k, targets);
  const goal = targetOf(targets, k);
  const better = TARGET_KEYS.find((x) => x.key === k)?.better;
  const fill = value == null ? 0 : better === 'low' ? Math.min(100, (goal / Math.max(value, 0.01)) * 100) : Math.min(100, (value / goal) * 100);
  return (
    <div className="dl-kpi">
      <div className="dl-kpi-lbl">{label}</div>
      <div className="dl-kpi-v">{fmt(k, value)}</div>
      <div className="dl-kpi-d"><Delta now={value} prev={prev} k={k} label={prevLabel} />{sub && <span className="dl-sub">{sub}</span>}</div>
      <div className="dl-kpi-t"><TargetEdit k={k} targets={targets} onSaved={onSaved} />
        {ok != null && <span className={`dl-pill ${ok ? 'ok' : 'bad'}`}>{ok ? 'On track' : 'Below'}</span>}</div>
      <div className="dl-bar"><i style={{ width: `${fill}%`, background: ok == null ? 'transparent' : ok ? 'var(--dl-ok)' : 'var(--dl-bad)' }} /></div>
    </div>
  );
}

function Step({ lbl, n, rate, prev, ok, isConstraint }: { lbl: string; n: number | string; rate?: string; prev?: string; ok: boolean | null; isConstraint: boolean }) {
  return (
    <div className={`dl-step ${isConstraint ? 'constraint' : ''}`}>
      <div className="dl-step-l">{lbl}</div>
      <div className="dl-step-n">{n}</div>
      {rate && <div className={`dl-step-r ${ok == null ? '' : ok ? 'ok' : 'bad'}`}>{rate}</div>}
      {prev && <div className="dl-step-p">{prev}</div>}
    </div>
  );
}

export default function LiveDashboard() {
  const [data, setData] = useState<LiveData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [period, setPeriod] = useState<Period>('month');
  const [compare, setCompare] = useState(true);
  const [offer, setOffer] = useState(LICENSE);

  // Show the last numbers this browser loaded straight away, then refresh in
  // the background (10 Dec, Brendan: no blank screen, no reload from scratch).
  const [updating, setUpdating] = useState(true);
  useEffect(() => {
    let live = true;
    try {
      const saved = localStorage.getItem(CACHE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved) setData(JSON.parse(saved) as LiveData);
    } catch { /* no saved copy, show the loading layout */ }
    fetch('/api/data/live', { cache: 'no-store' })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j as LiveData; })
      .then((d) => {
        if (!live) return;
        setData(d); setError(null);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch { /* storage full or blocked */ }
      })
      .catch((e) => { if (live) setError((e as Error).message); })
      .finally(() => { if (live) setUpdating(false); });
    return () => { live = false; };
  }, []);

  const saveTarget = (k: string, v: number) => setData((d) => (d ? { ...d, targets: { ...d.targets, [k]: v } } : d));

  const offers = useMemo(() => {
    const has = new Set([...(data?.leads ?? []).map((l) => l.offer), ...(data?.spend ?? []).map((x) => x.offer)]);
    return [...OFFERS.map((o) => o.name), OTHER_OFFER].filter((o) => o === LICENSE || has.has(o));
  }, [data]);
  const isLicense = offer === LICENSE;

  const range = useMemo(() => rangeFor(period), [period]);
  const rangeTo = range.to;
  const prevRange = previousRange(range);
  const prevLabel = period === 'month' ? monthName(prevRange.from) : period === 'all' ? '' : 'prev. period';
  const showPrev = compare && period !== 'all';
  const f: Funnel | null = data ? funnel(data, range, offer) : null;
  const p: Funnel | null = data && showPrev ? funnel(data, prevRange, offer) : null;
  const magnets = useMemo(() => (data ? byMagnet(data, range, offer) : []), [data, range, offer]);
  const ads = useMemo(() => (data ? byAd(data, range, offer) : []), [data, range, offer]);
  const dupAds = useMemo(() => ads.filter((a) => data?.dupNames?.includes(a.name)).map((a) => a.name), [ads, data]);
  const unknownShare = f && f.leads ? Math.round(((ads.find((a) => a.name === UNKNOWN_AD)?.leads ?? 0) / f.leads) * 100) : 0;

  // Ops snapshot (not date-filtered: partners are few and long-running).
  const ops = useMemo(() => {
    if (!data) return null;
    const ps = data.partners;
    const idx = (n: string) => data.partnerStages.indexOf(n);
    // Gone = refunded or churned, matched by name so stage order can change.
    const gone = (x: { stage: string }) => /refunded|churned|no continuation/i.test(x.stage);
    const out = ps.filter(gone).length;
    const active = ps.filter((x) => !gone(x));
    const signed = ps.filter((x) => x.stageIdx >= idx('Agreement completed')).length;
    const inPrep = ps.filter((x) => x.stageIdx === idx('Gameplan Call') || x.stageIdx === idx('Boardroom'));
    const prepDone = inPrep.filter((x) => (x.prep ?? 0) >= 100).length;
    const boardroomDone = ps.filter((x) => x.stageIdx >= idx('Boardroom completed') && !/refunded/i.test(x.stage)).length;
    const advisory = ps.filter((x) => x.stageIdx === idx('Advisory')).length;
    const advisoryReached = ps.filter((x) => x.stageIdx >= idx('Advisory') && !/refunded/i.test(x.stage)).length;
    const stopped = ps.filter((x) => /churned|no continuation/i.test(x.stage)).length;
    return {
      total: ps.length, active, out, signed, inPrep: inPrep.length, prepDone, boardroomDone, advisory, advisoryReached, stopped,
      signedRate: ps.length ? (signed / ps.length) * 100 : null,
      prepRate: inPrep.length ? (prepDone / inPrep.length) * 100 : null,
      oneToOneRate: advisory ? (Math.min(data.oneToOneThisMonth, advisory) / advisory) * 100 : null,
    };
  }, [data]);

  const worst = f && ops && data ? constraint([
    { key: 'bookRate', value: f.bookRate }, { key: 'showRate', value: f.showRate }, { key: 'closeRate', value: f.closeRate },
    ...(isLicense ? [{ key: 'signedRate', value: ops.signedRate }, { key: 'prepRate', value: ops.prepRate }, { key: 'oneToOneRate', value: ops.oneToOneRate }] : []),
  ], data.targets) : null;

  const weeks = useMemo(() => {
    if (!data) return [];
    const end = rangeTo > today() ? today() : rangeTo;
    const n = 12, out: { label: string; count: number }[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const to = addDays(end, -7 * i), from = addDays(to, -6);
      out.push({ label: fmtDate(from), count: data.leads.filter((l) => l.date >= from && l.date <= to && l.offer === offer && !l.unqualified).length });
    }
    return out;
  }, [data, rangeTo, offer]);
  const maxWeek = Math.max(1, ...weeks.map((w) => w.count));

  const staleSpend = data?.freshness.spend && data.freshness.spend < addDays(today(), -14);
  const tips: Record<string, string> = {
    bookRate: 'Leads aren’t booking. Check the roadmap texts, Nurture Sequence and AI Setter in Systems › Lead.',
    showRate: 'Booked calls aren’t showing. Check New Booking (Advisory Call) and Value Sequence in Systems › Pre-Frame.',
    closeRate: 'Calls aren’t closing. Review the sales script in Systems › Advisory Call.',
    signedRate: 'Partners haven’t signed. Check Send Agreement in Systems › Onboarding.',
    prepRate: 'Partners are behind on prep. Check Prep Nudges in Systems › Boardroom Prep, and call them.',
    oneToOneRate: 'Partners haven’t booked their 1:1. Nudge them to the 1:1 booking page.',
  };

  const stepOk = (k: string): boolean | null => {
    if (!data || !f || !ops) return null;
    const v = (f as unknown as Record<string, number | null>)[k] ?? (ops as unknown as Record<string, number | null>)[k] ?? null;
    return onTarget(v, k, data.targets);
  };
  const st = (k?: string) => ({ ok: k ? stepOk(k) : null, isConstraint: !!k && k === worst });

  return (
    <div className="dl-page">
      <div className="dl-head">
        <div><div className="dl-eyebrow">Ad performance · {offer}</div><h1>Data</h1>
          {data && updating && <div className="dl-health"><i className="spin" />Showing your last numbers · loading the latest…</div>}
          {data && !updating && (data.freshness.spendSource === 'meta'
            ? <div className="dl-health ok"><i />Live from Meta and GHL · updated {data.freshness.at ? new Date(data.freshness.at).toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' }) : 'now'}</div>
            : <div className="dl-health warn"><i />Meta isn’t loading, ad spend is from the backup sheet · refresh in a minute</div>)}
        </div>
        <div className="dl-controls">
          <div className="dl-seg">{PERIODS.map((x) => <button key={x.id} className={period === x.id ? 'on' : ''} onClick={() => setPeriod(x.id)}>{x.label}</button>)}</div>
          {period !== 'all' && <label className="dl-select"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> vs {period === 'month' ? 'last month' : 'previous'}</label>}
          <select className="dl-select" aria-label="Offer" value={offer} onChange={(e) => setOffer(e.target.value)}>{offers.map((o) => <option key={o} value={o}>{o}</option>)}</select>
        </div>
      </div>

      {error && <div className="dl-banner bad">Couldn’t load the latest numbers ({error}).{data ? ' Showing the last ones loaded.' : ''}</div>}
      {!data && !error && (
        <div className="dl-skel" aria-busy="true" aria-label="Loading live numbers">
          <div className="dl-health"><i />Loading live numbers from Meta and GHL…</div>
          <div className="dl-skel-chain">{Array.from({ length: 10 }, (_, i) => <span key={i} />)}</div>
          <div className="dl-skel-grid">{Array.from({ length: 4 }, (_, i) => <span key={i} />)}</div>
          <div className="dl-skel-table" />
        </div>
      )}
      {data && staleSpend && <div className="dl-banner">No ad spend since <b>{fmtDate(data.freshness.spend)}</b>, so cost numbers stop there. Last lead: {fmtDate(data.freshness.leads)}.</div>}

      {data && f && ops && (<>
        <section className="dl-chain">
          <div className="dl-chain-h"><h2>Where clients get stuck</h2><span>{range.from === '2000-01-01' ? 'All time' : `${fmtDate(range.from)} – ${fmtDate(range.to > today() ? today() : range.to)}`} · worst step vs target is your constraint</span></div>
          <div className="dl-steps" style={{ gridTemplateColumns: `repeat(${isLicense ? 10 : 5}, minmax(0, 1fr))` }}>
            <Step {...st()} lbl="Clicks" n={f.clicks.toLocaleString()} rate={f.ctr == null ? undefined : `CTR ${per(f.ctr)}`} />
            <Step {...st()} lbl="Leads" n={f.leads} rate={f.cpl == null ? undefined : `${money(f.cpl)} each`} prev={p ? `${prevLabel} ${p.leads}` : undefined} />
            <Step {...st('bookRate')} lbl="Booked" n={f.booked} rate={`${per(f.bookRate)} · target ${per(targetOf(data.targets, 'bookRate'))}`} prev={p ? `${prevLabel} ${per(p.bookRate)}` : undefined} />
            <Step {...st('showRate')} lbl="Showed" n={f.showed} rate={`${per(f.showRate)} · target ${per(targetOf(data.targets, 'showRate'))}`} prev={p ? `${prevLabel} ${per(p.showRate)}` : undefined} />
            <Step {...st('closeRate')} lbl="Closed" n={f.closed} rate={`${per(f.closeRate)} · target ${per(targetOf(data.targets, 'closeRate'))}`} prev={p ? `${prevLabel} ${per(p.closeRate)}` : undefined} />
            {isLicense && (<>
            <Step {...st('signedRate')} lbl="Signed" n={ops.signed} rate={ops.total ? `${per(ops.signedRate)} of ${ops.total}` : 'no partners yet'} />
            <Step {...st('prepRate')} lbl="Prep done" n={ops.prepDone} rate={ops.inPrep ? `${per(ops.prepRate)} of ${ops.inPrep}` : 'none in prep'} />
            <Step {...st()} lbl="Boardroom" n={ops.boardroomDone} rate="held" />
            <Step {...st()} lbl="Advisory" n={ops.advisoryReached} rate={`${ops.advisory} in it now`} />
            <Step {...st()} lbl="Continuing" n={data.continuing} rate={ops.stopped ? `${ops.stopped} churned` : 'on S$895'} />
            </>)}
          </div>
          <div className="dl-dept"><div className="m">Marketing</div><div className="s">Sales</div>{isLicense && <div className="o">Ops · all partners</div>}</div>
          {worst && <div className="dl-callout">→ <span><b>Fix this first.</b> {tips[worst]} <Link href="/systems">Open Systems ›</Link></span></div>}
        </section>

        <section className="dl-sec">
          <div className="dl-sec-h"><h2>Marketing &amp; Sales</h2><Link href="/data/sheet">Old sheet view ›</Link></div>
          <div className="dl-grid">
            <div className="dl-kpi">
              <div className="dl-kpi-lbl">Ad spend</div>
              <div className="dl-kpi-v">{money(f.spend)}</div>
              <div className="dl-kpi-d">{p && p.spend > 0 && <span className="dl-delta">{f.spend >= p.spend ? '▲' : '▼'} {Math.round(Math.abs((f.spend - p.spend) / p.spend) * 100)}% vs {prevLabel}</span>}</div>
              <div className="dl-kpi-t"><span className="dl-muted">{f.impressions.toLocaleString()} views · {f.clicks.toLocaleString()} clicks</span></div>
            </div>
            <Kpi label="Booking rate" k="bookRate" value={f.bookRate} prev={p?.bookRate ?? null} prevLabel={prevLabel} targets={data.targets} onSaved={saveTarget} sub={`${f.booked} of ${f.leads}`} />
            <Kpi label="Show-up rate" k="showRate" value={f.showRate} prev={p?.showRate ?? null} prevLabel={prevLabel} targets={data.targets} onSaved={saveTarget} sub={`${f.showed} of ${f.booked}`} />
            <Kpi label="Close rate" k="closeRate" value={f.closeRate} prev={p?.closeRate ?? null} prevLabel={prevLabel} targets={data.targets} onSaved={saveTarget} sub={`${f.closed} of ${f.showed}`} />
          </div>
          <div className="dl-two">
            <div className="dl-panel"><h3>Leads per week</h3>
              <div className="dl-spark">{weeks.map((w) => <div key={w.label} title={`${w.label}: ${w.count}`}><span>{w.count || ''}</span><i style={{ height: `${(w.count / maxWeek) * 100}%` }} /></div>)}</div>
              <div className="dl-spark-x"><span>{weeks[0]?.label}</span><span>{weeks[weeks.length - 1]?.label}</span></div>
            </div>
            <div className="dl-panel"><h3>Cost per step</h3>
              <table className="dl-table"><thead><tr><th>Step</th><th className="r">Cost</th><th className="r">Target</th></tr></thead><tbody>
                {(['cpl', 'costBooked', 'cpa', 'roas'] as const).map((k) => {
                  const v = f[k]; const ok = onTarget(v, k, data.targets);
                  return <tr key={k}><td>{TARGET_KEYS.find((x) => x.key === k)?.label}</td><td className={`r b ${ok === false ? 'bad' : ''}`}>{fmt(k, v)}</td><td className="r"><TargetEdit k={k} targets={data.targets} onSaved={saveTarget} /></td></tr>;
                })}
              </tbody></table>
            </div>
          </div>
        </section>

        <section className="dl-sec">
          <div className="dl-sec-h"><h2>By lead magnet</h2></div>
          <div className="dl-panel">
            <p className="dl-note">Which entry point brings buyers, not just leads. Spend is linked by campaign name (the last part after “|”).</p>
            <Breakdown rows={magnets} first="Lead magnet" targets={data.targets} />
          </div>
        </section>

        <section className="dl-sec">
          <div className="dl-sec-h"><h2>By ad creative</h2></div>
          <div className="dl-panel">
            <p className="dl-note">Which ad to scale or kill. Spend from Meta, leads matched by the ad name GHL saves on each lead. Hover a call to see why.{unknownShare > 0 && <> <b>{unknownShare}% of leads have no ad name saved</b>, so they sit in the last row.</>}{dupAds.length > 0 && <> <b>Several ads share the name “{dupAds.join('”, “')}”</b>, so they show as one row. Give each ad its own name to judge them one by one.</>}</p>
            <Breakdown rows={ads} first="Ad" targets={data.targets} limit={12} calls />
          </div>
        </section>

        {isLicense && <section className="dl-sec">
          <div className="dl-sec-h"><h2>Ops</h2><Link href="/systems">Systems ›</Link></div>
          <div className="dl-grid">
            <Kpi label="Agreement signed" k="signedRate" value={ops.signedRate} prev={null} prevLabel="" targets={data.targets} onSaved={saveTarget} sub={`${ops.signed} of ${ops.total}`} />
            <Kpi label="Prep 100% (in prep now)" k="prepRate" value={ops.prepRate} prev={null} prevLabel="" targets={data.targets} onSaved={saveTarget} sub={`${ops.prepDone} of ${ops.inPrep}`} />
            <Kpi label="1:1 booked this month" k="oneToOneRate" value={ops.oneToOneRate} prev={null} prevLabel="" targets={data.targets} onSaved={saveTarget} sub={`${Math.min(data.oneToOneThisMonth, ops.advisory)} of ${ops.advisory} in advisory`} />
            <div className="dl-kpi"><div className="dl-kpi-lbl">Paying S$895</div><div className="dl-kpi-v">{data.continuing}</div><div className="dl-kpi-t"><span className="dl-muted">{ops.stopped} churned · {ops.out - ops.stopped} refunded</span></div></div>
          </div>
          <div className="dl-panel" style={{ marginTop: 10 }}><h3>Partners</h3>
            {data.partners.length === 0 ? <div className="dl-empty">No partners yet. They appear here automatically when a Licensing payment creates their Ops card.</div> : (
              <table className="dl-table"><thead><tr><th>Partner</th><th>Came from</th><th>Stage</th><th>Since</th><th className="r">Prep</th></tr></thead><tbody>
                {[...data.partners].sort((a, b) => a.stageIdx - b.stageIdx).map((x) => (
                  <tr key={x.name + x.date}><td className="b">{x.name}</td><td className="dl-muted">{x.from ?? '—'}</td><td className="dl-muted">{x.stage}</td><td className="dl-muted">{fmtDate(x.date)}</td>
                    <td className={`r b ${x.prep != null && x.prep < 100 ? 'bad' : ''}`}>{x.prep == null ? '—' : `${x.prep}%`}</td></tr>
                ))}
              </tbody></table>
            )}
          </div>
        </section>}
        <div className="dl-foot">Live from GHL (leads, stages, partners) · spend {data.freshness.spendSource === 'meta' ? 'live from Meta' : 'from the Meta Data tab (Meta not connected)'} · cohort view: leads counted by the day they came in, stages as they are now.</div>
      </>)}
    </div>
  );
}
