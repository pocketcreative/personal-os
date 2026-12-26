import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  approvePatch, movePatch, nextFreeDate, nextToReview, numberedName, monthCount, goalFor, placeOf, reviewQueue, shortsGroups, splitName,
} from '@/lib/director';
import { cancelZernioPosts, rescheduleZernioPosts } from '@/lib/zernio';
import type { ContentItem } from '@/lib/types';

const now = '2026-12-22T16:00';
const file = 'https://drive.google.com/file/d/abc/view';
const card = (p: Partial<ContentItem>): ContentItem => ({
  id: 'x', user_id: '', type: 'sf', name: 'SF 1 (A)', stage: 'Draft', status: 'In Progress', post_date: null, post_time: null,
  raw_footage: null, posted_footage: null, finished_video: null, agent_note: null, source_item_id: null, reference_video: null,
  asset_link: null, platforms: [], caption: null, zernio_post_ids: [], body_md: '', sort_order: null, created_at: '', updated_at: '',
  comment_count: 0, unresolved_comment_count: 0, ...p,
});
const col = (p: Partial<ContentItem>) => placeOf(card(p), now).col;
const ref = (status: 'scheduled' | 'failed') => ({ platform: 'Instagram', account_id: '', post_id: 'p', status, scheduled_for: null });

describe('which column a card is in', () => {
  it('follows stage and status', () => {
    expect(col({})).toBe('script');
    expect(col({ stage: 'Production' })).toBe('film');
    expect(col({ stage: 'Post Production', status: 'not started' })).toBe('ready');
    expect(col({ stage: 'Post Production' })).toBe('edit');
    expect(col({ stage: 'Post Production', status: 'To Review' })).toBe('review');
    expect(col({ stage: 'Post Production', status: 'Complete' })).toBe('cap');
    expect(col({ stage: 'Post Production', status: 'Complete', caption: 'hi', post_date: '2026-12-30' })).toBe('sched');
    expect(col({ status: 'Archive' })).toBe('arch');
  });
  it('booked, failed and past posts', () => {
    const base = { stage: 'Scheduled', status: 'Complete', zernio_post_ids: [ref('scheduled')] };
    expect(placeOf(card({ ...base, post_date: '2026-12-30' }), now)).toMatchObject({ col: 'sched', yours: false });
    expect(placeOf(card({ ...base, post_date: '2026-12-30', zernio_post_ids: [ref('failed')] }), now)).toMatchObject({ col: 'sched', yours: true, bad: true });
    expect(col({ ...base, post_date: '2026-12-22', post_time: '09:00:00' })).toBe('posted');
    expect(col({ ...base, post_date: '2026-12-22', post_time: '18:00:00' })).toBe('sched');
  });
  it('archives 7 days after posting', () => {
    const p = { posted_footage: 'https://x', stage: 'Scheduled' };
    expect(col({ ...p, post_date: '2026-12-15' })).toBe('posted');
    expect(col({ ...p, post_date: '2026-12-14' })).toBe('arch');
  });
  it('ads skip captions and the calendar', () => {
    const ad = card({ type: 'ad', stage: 'Post Production', status: 'To Review' });
    const after = { ...ad, ...approvePatch(ad, '2026-12-22') };
    expect(after.platforms).toEqual([]);
    expect(placeOf(after, now)).toMatchObject({ col: 'posted', line: 'Ready to use' });
  });
});

describe('moving cards', () => {
  it('never moves to Scheduled by hand, and needs the video first', () => {
    for (const to of ['sched', 'posted', 'review', 'edit', 'arch'] as const) expect(movePatch(card({}), to)).toHaveProperty('problem');
    expect(movePatch(card({}), 'ready')).toHaveProperty('problem');
    expect(movePatch(card({ raw_footage: file }), 'ready')).toMatchObject({ stage: 'Post Production', status: 'not started' });
    expect(movePatch(card({ raw_footage: file }), 'cap')).toHaveProperty('problem');
    expect(movePatch(card({ finished_video: file }), 'cap')).toMatchObject({ status: 'Complete' });
  });
});

describe('names and numbers', () => {
  it('reads the old ways of writing them', () => {
    expect(splitName({ type: 'ad', name: 'AD 1 (Lead Quality)' })).toEqual({ code: 'AD01', title: 'Lead Quality' });
    expect(splitName({ type: 'lf', name: 'LF21: How to' })).toEqual({ code: 'LF21', title: 'How to' });
    expect(splitName({ type: 'lts', name: 'LTS: Bio (Matt Lam)' })).toEqual({ code: '', title: 'Bio (Matt Lam)' });
    expect(splitName({ type: 'lts', name: 'LTS 100 X' }).code).toBe('LTS100');
  });
  it('gives the next free number and keeps one he typed', () => {
    expect(numberedName('sf', 'New one', ['SF 6 (A)', 'SF: B', 'SF39: C'])).toBe('SF40: New one');
    expect(numberedName('other', 'First', [])).toBe('OT01: First');
    expect(numberedName('sf', 'SF12: Mine', ['SF39: C'])).toBe('SF12: Mine');
  });
});

it('books shorts one a day', () => {
  const all = [card({ id: 'a', post_date: '2026-12-23' }), card({ id: 'b', type: 'lts', post_date: '2026-12-24' }), card({ id: 'c', type: 'lf', post_date: '2026-12-25' })];
  expect(nextFreeDate(all, '2026-12-22')).toBe('2026-12-25');
});

it('puts all shorts of a long video on one card', () => {
  const lf = card({ id: 'lf', type: 'lf', name: 'LF9: Sean' });
  const clips = [
    card({ id: '1', type: 'lts', source_item_id: 'lf', stage: 'Post Production', status: 'To Review' }),
    card({ id: '2', type: 'lts', source_item_id: 'lf', stage: 'Post Production' }),
  ];
  const [g] = shortsGroups([lf, ...clips], now);
  expect(g.place).toEqual({ col: 'review', line: '1 to review, 1 editing', yours: true });
});

describe('a booked post that cannot be changed', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const reply = (status: number) => { vi.stubEnv('ZERNIO_API_KEY', 'k'); vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"x"}', { status }))); };
  it('is reported, never hidden', async () => {
    reply(500);
    await expect(cancelZernioPosts([ref('scheduled')])).rejects.toThrow();
    await expect(rescheduleZernioPosts([ref('scheduled')], '2026-12-30T09:00:00')).rejects.toThrow();
  });
  it('already gone counts as cancelled', async () => { reply(404); await expect(cancelZernioPosts([ref('scheduled')])).resolves.toBeUndefined(); });
});

it('reviews quick ones first and always finds the next', () => {
  const r = (id: string, type: ContentItem['type'], name: string) => card({ id, type, name, stage: 'Post Production', status: 'To Review' });
  const q = reviewQueue([r('l', 'lf', 'LF12: A'), r('b', 'lts', 'LTS 10 B'), r('a', 'lts', 'LTS 2 A'), card({ id: 'no' })], now);
  expect(q.map((i) => i.id)).toEqual(['a', 'b', 'l']);
  expect(nextToReview(q, 'b')!.id).toBe('l');
  expect(nextToReview(q, 'l')!.id).toBe('a');
  expect(nextToReview([q[0]], 'a')).toBeNull();
});

describe('posting plan', () => {
  const booked = { stage: 'Scheduled', status: 'Complete', post_time: '20:00', zernio_post_ids: [ref('scheduled')] } as Partial<ContentItem>;
  it('counts what is posted or really scheduled in that month', () => {
    const all = [
      card({ ...booked, post_date: '2027-01-05' }), card({ ...booked, type: 'lts', post_date: '2027-01-02' }),
      card({ ...booked, type: 'lf', zernio_post_ids: [], post_date: '2027-01-06' }),
      card({ ...booked, zernio_post_ids: [ref('failed')], post_date: '2027-01-07' }),
      card({ stage: 'Post Production', status: 'Complete', caption: 'x', post_date: '2027-01-08' }),
      card({ ...booked, type: 'ad', post_date: '2027-01-09' }), card({ post_date: '2026-12-04', posted_footage: 'x' }),
    ];
    expect(monthCount(all, now, '2027-01')).toEqual({ lf: 1, shorts: 2 });
    expect(monthCount(all, now, '2026-12')).toEqual({ lf: 0, shorts: 1 });
  });
  it('keeps the last goal he set until he sets a new one', () => {
    const goals = { '2027-01:lf': 5, '2027-03:lf': 2, '2027-01:shorts': 0 };
    expect(goalFor(goals, '2026-12')).toEqual({ lf: 4, shorts: 30 });
    expect(goalFor(goals, '2027-02')).toEqual({ lf: 5, shorts: 0 });
    expect(goalFor(goals, '2027-04')).toEqual({ lf: 2, shorts: 0 });
  });
});
