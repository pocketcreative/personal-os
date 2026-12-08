import { NextRequest, NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { stagePatch } from '@/lib/systemsMap';

// New stage goes to the end.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const p = stagePatch(body);
  if (!p.name) return NextResponse.json({ error: 'name is required' }, { status: 400 });
  const db = serviceClient();
  const { data: last } = await db.from('system_stages').select('sort_order').eq('user_id', USER_ID)
    .order('sort_order', { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await db.from('system_stages')
    .insert({ user_id: USER_ID, ...p, sort_order: (last?.sort_order ?? -1) + 1 }).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ...data, items: [] }, { status: 201 });
}
