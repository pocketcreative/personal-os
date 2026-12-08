import { NextRequest, NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { itemPatch } from '@/lib/systemsMap';

// New item goes to the end of its stage.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const p = itemPatch(body);
  if (!p.name || !p.stage_id) return NextResponse.json({ error: 'name and stage are required' }, { status: 400 });
  const db = serviceClient();
  const { data: stage } = await db.from('system_stages').select('id').eq('user_id', USER_ID).eq('id', p.stage_id).maybeSingle();
  if (!stage) return NextResponse.json({ error: 'stage not found' }, { status: 404 });
  const { data: last } = await db.from('system_items').select('sort_order').eq('stage_id', p.stage_id)
    .order('sort_order', { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await db.from('system_items')
    .insert({ user_id: USER_ID, ...p, sort_order: (last?.sort_order ?? -1) + 1 }).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}
