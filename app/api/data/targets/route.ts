import { NextRequest, NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { TARGET_KEYS } from '@/lib/dataLive';

// Edit one KPI target from /data. Body: { key, value }.
export async function PUT(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { key?: unknown; value?: unknown };
  const key = String(b.key ?? '');
  const value = Number(b.value);
  if (!TARGET_KEYS.some((k) => k.key === key)) return NextResponse.json({ error: 'unknown target' }, { status: 400 });
  if (!Number.isFinite(value) || value < 0) return NextResponse.json({ error: 'value must be a number' }, { status: 400 });
  const { error } = await serviceClient().from('data_targets')
    .upsert({ user_id: USER_ID, key, value, updated_at: new Date().toISOString() }, { onConflict: 'user_id,key' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, key, value });
}
