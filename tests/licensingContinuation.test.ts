import { beforeEach, describe, expect, it } from 'vitest';
import { addMonths, cancelContinuation, parseDay, scheduleContinuation, SCHEDULE_NAME } from '@/lib/licensingContinuation';

beforeEach(() => { process.env.GHL_API_KEY = 'test-key'; });

type Call = { url: string; method: string; body: any };

function fakeGhl(opts: { schedules?: any[]; txns?: any[]; detail?: Record<string, string> }) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: any = {}) => {
    const method = init.method || 'GET';
    calls.push({ url, method, body: init.body ? JSON.parse(init.body) : null });
    const u = new URL(url);
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
    if (u.pathname === '/payments/transactions') return json({ data: opts.txns ?? [] });
    if (u.pathname.startsWith('/payments/transactions/')) {
      const id = u.pathname.split('/').pop()!;
      return json([{ _id: id, chargeSnapshot: { raw: opts.detail?.[id] ?? '' } }]);
    }
    if (u.pathname === '/invoices/schedule' && method === 'GET') return json({ schedules: opts.schedules ?? [] });
    if (u.pathname === '/invoices/schedule' && method === 'POST') return json({ _id: 'sched_new', status: 'draft' });
    return json({ status: 'scheduled' });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const paid = { _id: 't1', contactId: 'c1', status: 'succeeded', amount: 9800, paymentMethod: { card: { brand: 'visa', last4: '4242' } } };
const zero = { _id: 't0', contactId: 'c1', status: 'succeeded', amount: 0, paymentMethod: { card: { brand: 'visa', last4: '0000' } } };

describe('dates', () => {
  it('adds 4 months to boardroom day 1', () => {
    expect(addMonths('2027-01-20', 4)).toBe('2027-05-20');
    expect(addMonths('2026-10-31', 4)).toBe('2027-02-28');
    expect(addMonths('2026-12-14', 4)).toBe('2027-04-14');
  });
  it('reads the date formats GHL may send', () => {
    expect(parseDay('2026-12-14')).toBe('2026-12-14');
    expect(parseDay('2026-12-14T02:00:00+08:00')).toBe('2026-12-14');
    expect(parseDay('Dec 14, 2026')).toBe('2026-12-14');
    expect(parseDay('Monday, December 14, 2026')).toBe('2026-12-14');
    expect(parseDay('')).toBeNull();
    expect(parseDay('not a date')).toBeNull();
  });
});

describe('scheduleContinuation', () => {
  it('creates a schedule on the paid card, 4 months after day 1, then turns on auto-pay', async () => {
    const { impl, calls } = fakeGhl({ txns: [zero, paid], detail: { t1: 'pm_PAID cus_PAID', t0: 'pm_ZERO cus_ZERO' } });
    const r = await scheduleContinuation({ contactId: 'c1', name: 'Pat', email: 'p@x.com', boardroomDay: '2026-12-14' }, impl);
    expect(r).toMatchObject({ action: 'created', scheduleId: 'sched_new', startDate: '2027-04-14', card: 'visa 4242' });
    const create = calls.find((c) => c.method === 'POST' && c.url.endsWith('/invoices/schedule'))!;
    expect(create.body.schedule.rrule).toMatchObject({ intervalType: 'monthly', startDate: '2027-04-14', dayOfMonth: 14 });
    expect(create.body.items[0]).toMatchObject({ amount: 895, priceId: '6b16155cbef5a99437b60293' });
    expect(create.body.name).toBe(SCHEDULE_NAME);
    const sched = calls.find((c) => c.url.endsWith('/sched_new/schedule'))!;
    expect(sched.body.autoPayment).toMatchObject({ enable: true, type: 'saved_card', paymentMethodId: 'pm_PAID', customerId: 'cus_PAID' });
  });

  it('moves an existing schedule when the boardroom date changes', async () => {
    const existing = { _id: 's9', name: SCHEDULE_NAME, status: 'scheduled', contactDetails: { id: 'c1' }, schedule: { rrule: { startDate: '2027-04-14' } } };
    const { impl, calls } = fakeGhl({ txns: [paid], detail: { t1: 'pm_PAID cus_PAID' }, schedules: [existing] });
    const r = await scheduleContinuation({ contactId: 'c1', name: 'Pat', email: 'p@x.com', boardroomDay: '2027-01-05' }, impl);
    expect(r).toMatchObject({ action: 'moved', scheduleId: 's9', startDate: '2027-05-05' });
    const upd = calls.find((c) => c.url.endsWith('/s9/updateAndSchedule'))!;
    expect(upd.body.schedule.rrule.startDate).toBe('2027-05-05');
    expect(upd.body.autoPayment.paymentMethodId).toBe('pm_PAID');
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/invoices/schedule'))).toBe(false);
  });

  it('does nothing when the date is already right', async () => {
    const existing = { _id: 's9', name: SCHEDULE_NAME, status: 'scheduled', contactDetails: { id: 'c1' }, schedule: { rrule: { startDate: '2027-04-14' } } };
    const { impl, calls } = fakeGhl({ txns: [paid], detail: { t1: 'pm_PAID cus_PAID' }, schedules: [existing] });
    const r = await scheduleContinuation({ contactId: 'c1', name: 'Pat', email: 'p@x.com', boardroomDay: '2026-12-14' }, impl);
    expect(r.action).toBe('unchanged');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('ignores other contacts and cancelled schedules', async () => {
    const others = [
      { _id: 'sx', name: SCHEDULE_NAME, status: 'scheduled', contactDetails: { id: 'someone-else' } },
      { _id: 'sy', name: SCHEDULE_NAME, status: 'cancelled', contactDetails: { id: 'c1' } },
    ];
    const { impl } = fakeGhl({ txns: [paid], detail: { t1: 'pm_PAID cus_PAID' }, schedules: others });
    const r = await scheduleContinuation({ contactId: 'c1', name: 'Pat', email: 'p@x.com', boardroomDay: '2026-12-14' }, impl);
    expect(r.action).toBe('created');
  });

  it('refuses when the contact has no saved card', async () => {
    const { impl, calls } = fakeGhl({ txns: [paid], detail: { t1: 'no card ids here' } });
    await expect(scheduleContinuation({ contactId: 'c1', name: 'Pat', email: 'p@x.com', boardroomDay: '2026-12-14' }, impl))
      .rejects.toThrow(/No saved card/);
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toContain('/contacts/c1/tags');
    expect(posts[0].body).toEqual({ tags: ['s895: no card'] });
  });
});

describe('cancelContinuation', () => {
  it('cancels the active schedule', async () => {
    const existing = { _id: 's9', name: SCHEDULE_NAME, status: 'scheduled', contactDetails: { id: 'c1' } };
    const { impl, calls } = fakeGhl({ schedules: [existing] });
    expect(await cancelContinuation('c1', impl)).toEqual({ action: 'cancelled', scheduleId: 's9' });
    expect(calls.some((c) => c.url.endsWith('/s9/cancel'))).toBe(true);
  });
  it('is a no-op when there is nothing to cancel', async () => {
    const { impl, calls } = fakeGhl({ schedules: [] });
    expect(await cancelContinuation('c1', impl)).toEqual({ action: 'none' });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});
