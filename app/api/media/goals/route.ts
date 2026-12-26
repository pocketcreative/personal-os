import { NextRequest, NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';

// How many long videos and shorts Brendan wants out in a month. Kept in data_targets
// next to the other numbers he sets, one row each: "post:2027-01:lf", "post:2027-01:shorts".
export async function GET() {
  const { data, error } = await serviceClient().from('data_targets').select('key,value').eq('user_id', USER_ID).like('key', 'post:%');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(Object.fromEntries((data ?? []).map((r) => [r.key.slice(5), Number(r.value)])), { headers: { 'cache-control': 'no-store' } });
}

export async function PUT(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { month?: unknown; kind?: unknown; value?: unknown };
  const value = Number(b.value);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.month)) || !['lf', 'shorts'].includes(String(b.kind))) return NextResponse.json({ error: 'unknown goal' }, { status: 400 });
  if (b.value === null || !Number.isInteger(value) || value < 0 || value > 200) return NextResponse.json({ error: 'value must be a whole number' }, { status: 400 });
  const { error } = await serviceClient().from('data_targets')
    .upsert({ user_id: USER_ID, key: `post:${b.month}:${b.kind}`, value, updated_at: new Date().toISOString() }, { onConflict: 'user_id,key' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
