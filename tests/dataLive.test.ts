import { describe, expect, it } from 'vitest';
import { constraint, funnel, onTarget, previousRange } from '@/lib/dataLive';

const lead = (date: string, stage: number, offer = 'Growth Roadmap', unqualified = false) => ({ date, stage, offer, unqualified });
const data = {
  leads: [lead('2026-12-02', 0), lead('2026-12-03', 2), lead('2026-12-04', 3), lead('2026-12-05', 4), lead('2026-12-06', 0, 'AA playbook'), lead('2026-11-10', 2), lead('2026-12-07', 0, 'Growth Roadmap', true)],
  spend: [{ date: '2026-12-02', campaign: '240626 | Leads | Growth Roadmap', spend: 100, impressions: 5000, clicks: 100 }, { date: '2026-12-02', campaign: 'Podcast', spend: 50, impressions: 1, clicks: 1 }],
};
const dec = { from: '2026-12-01', to: '2026-12-31' };

describe('funnel', () => {
  it('counts the cohort by stage reached, for one offer, ignoring unqualified', () => {
    const f = funnel(data, dec, 'Growth Roadmap');
    expect([f.leads, f.booked, f.showed, f.closed]).toEqual([4, 3, 2, 1]);
    expect(f.spend).toBe(100);
    expect(f.bookRate).toBe(75);
    expect(f.cpl).toBe(25);
    expect(f.ctr).toBe(2);
  });
  it('All includes every offer and all spend', () => {
    const f = funnel(data, dec, 'All');
    expect(f.leads).toBe(5);
    expect(f.spend).toBe(150);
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
