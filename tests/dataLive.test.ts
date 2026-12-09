import { describe, expect, it } from 'vitest';
import { adCall, byAd, byMagnet, campaignMagnet, constraint, funnel, offerOf, onTarget, previousRange, stageFlags, UNKNOWN_AD, type LeadRow, type SpendRow } from '@/lib/dataLive';

const L = 'Acquire Clients License';
const lead = (date: string, reached: 0 | 1 | 2 | 3, magnet = 'Growth Roadmap', ad: string | null = 'Ad A', extra: Partial<LeadRow> = {}): LeadRow => ({
  date, offer: L, magnet, ad, booked: reached >= 1, showed: reached >= 2, closed: reached >= 3, unqualified: false, value: reached >= 3 ? 9800 : 0, ...extra,
});
const sp = (date: string, campaign: string, ad: string, spend: number, offer = L): SpendRow => ({ date, campaign, ad, offer, spend, impressions: spend * 50, clicks: spend });
const data = {
  leads: [
    lead('2026-12-02', 0), lead('2026-12-03', 1), lead('2026-12-04', 2), lead('2026-12-05', 3, 'AA playbook', 'Ad B'),
    lead('2026-12-06', 0, 'AA Playbook', null), lead('2026-11-10', 1),
    lead('2026-12-07', 0, 'Growth Roadmap', 'Ad A', { unqualified: true }),
    lead('2026-12-03', 1, 'DSP TV Funnel', 'Ad D', { offer: 'DSP' }),
  ],
  spend: [sp('2026-12-02', '240626 | Leads | Growth Roadmap', 'Ad A', 100), sp('2026-12-02', '120526 | Leads | AA Playbook', 'Ad B', 40), sp('2026-12-02', '210225 | Leads | DSP TV', 'Ad D', 50, 'DSP')],
};
const dec = { from: '2026-12-01', to: '2026-12-31' };

describe('offers and stages', () => {
  it('sorts campaigns and lead sources into offers', () => {
    expect(offerOf('240626 | Leads | Growth Roadmap')).toBe(L);
    expect(offerOf('AA playbook')).toBe(L);
    expect(offerOf('[1] Video Set Lead Generation Campaign - Nov 2024')).toBe('DSP');
    expect(offerOf('190826 | Leads | Scaling Podcast')).toBe('Podcast');
    expect(offerOf('VanTage Offer | Testing Campaign')).toBe('Other');
  });
  it('reads progress from stage names, and Not Closed is not closed', () => {
    expect(stageFlags('Not Closed', 'lost')).toEqual({ booked: true, showed: true, closed: false, unqualified: false });
    expect(stageFlags('No Show', 'open')).toEqual({ booked: true, showed: false, closed: false, unqualified: false });
    expect(stageFlags('Closed', 'open').closed).toBe(true);
    expect(stageFlags('New Lead', 'won').closed).toBe(true);
    expect(stageFlags('Unqualified', 'open').unqualified).toBe(true);
  });
  it('links a campaign to its lead magnet by name', () => {
    expect(campaignMagnet('240626 | Leads | Growth Roadmap (Retargeting)', ['Growth Roadmap'])).toBe('Growth Roadmap');
    expect(campaignMagnet('210225 | Leads | DSP TV', ['DSP TV Funnel'])).toBe('DSP TV Funnel');
    expect(campaignMagnet('Ai Agency offer', ['Growth Roadmap'])).toBeNull();
  });
});

describe('funnel', () => {
  it('counts one offer, ignoring unqualified', () => {
    const f = funnel(data, dec, L);
    expect([f.leads, f.booked, f.showed, f.closed]).toEqual([5, 3, 2, 1]);
    expect(f.spend).toBe(140);
    expect(f.cpl).toBe(28);
    expect(f.roas).toBe(70);
  });
  it('All includes every offer', () => {
    expect(funnel(data, dec, 'All').leads).toBe(6);
    expect(funnel(data, dec, 'All').spend).toBe(190);
  });
});

describe('breakdowns add up to the offer', () => {
  it('lead magnets merge spellings and carry their spend', () => {
    const rows = byMagnet(data, dec, L);
    expect(rows.map((r) => [r.name, r.leads, r.spend, r.closed])).toEqual([['Growth Roadmap', 3, 100, 0], ['AA playbook', 2, 40, 1]]);
  });
  it('ads, with leads that have no ad name in one row', () => {
    const rows = byAd(data, dec, L);
    expect(rows.map((r) => [r.name, r.leads, r.spend])).toEqual([['Ad A', 3, 100], ['Ad B', 1, 40], [UNKNOWN_AD, 1, 0]]);
    expect(rows.reduce((a, r) => a + r.leads, 0)).toBe(funnel(data, dec, L).leads);
  });
});

describe('previousRange', () => {
  it('whole month -> previous whole month', () => {
    expect(previousRange(dec)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(previousRange({ from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('any other range -> same length right before', () => {
    expect(previousRange({ from: '2026-12-02', to: '2026-12-08' })).toEqual({ from: '2026-11-25', to: '2026-12-01' });
  });
});

describe('targets', () => {
  it('respects which direction is better', () => {
    expect(onTarget(40, 'bookRate', { bookRate: 30 })).toBe(true);
    expect(onTarget(60, 'cpl', { cpl: 50 })).toBe(false);
    expect(onTarget(null, 'cpl', {})).toBeNull();
  });
  it('picks the biggest shortfall as the constraint', () => {
    expect(constraint([{ key: 'bookRate', value: 25 }, { key: 'showRate', value: 20 }, { key: 'closeRate', value: 50 }], { bookRate: 30, showRate: 70, closeRate: 30 })).toBe('showRate');
    expect(constraint([{ key: 'bookRate', value: 40 }], { bookRate: 30 })).toBeNull();
  });
});

describe('adCall', () => {
  const base = funnel({ leads: [], spend: [] }, dec, 'All');
  const t = { cpl: 50, cpa: 600, roas: 5, bookRate: 30 };
  it('scales an ad that brought clients cheaply, kills one with spend and no leads', () => {
    expect(adCall({ ...base, spend: 500, leads: 10, booked: 4, closed: 1, cpa: 500, roas: 19.6 }, t).call).toBe('Scale');
    expect(adCall({ ...base, spend: 150, leads: 0 }, t).call).toBe('Kill');
    expect(adCall({ ...base, spend: 20, leads: 1 }, t).call).toBe('Too early');
    expect(adCall({ ...base, spend: 600, leads: 6, cpl: 100, booked: 0 }, t).call).toBe('Kill');
  });
});
