import { NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';

// Whole map in one call: active stages in order, each with its active items.
export async function GET() {
  const db = serviceClient();
  const [st, it] = await Promise.all([
    db.from('system_stages').select('*').eq('user_id', USER_ID).eq('status', 'active').order('sort_order'),
    db.from('system_items').select('*').eq('user_id', USER_ID).eq('status', 'active').order('sort_order'),
  ]);
  if (st.error || it.error) return NextResponse.json({ error: (st.error || it.error)!.message }, { status: 500 });
  const stages = (st.data ?? []).map((s) => ({ ...s, items: (it.data ?? []).filter((i) => i.stage_id === s.id) }));
  return NextResponse.json(stages, { headers: { 'cache-control': 'no-store' } });
}
