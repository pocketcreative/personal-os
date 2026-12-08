import { NextRequest, NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { stagePatch } from '@/lib/systemsMap';

// Edit, with the same changed-elsewhere guard as links (0032).
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const db = serviceClient();
  const { data: cur, error: e1 } = await db.from('system_stages').select('id, updated_at').eq('user_id', USER_ID).eq('id', id).single();
  if (e1) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (typeof body.updated_at === 'string' && body.updated_at !== cur.updated_at) {
    return NextResponse.json({ error: 'Changed elsewhere, reload first.' }, { status: 409 });
  }
  const p = stagePatch(body);
  if (Object.keys(p).length === 0) return NextResponse.json({ error: 'nothing to update' }, { status: 400 });
  const { data, error } = await db.from('system_stages').update({ ...p, updated_at: new Date().toISOString() }).eq('id', id).select('*').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data);
}

// Soft delete (status archived), never a hard delete.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = serviceClient();
  const { data, error } = await db.from('system_stages').update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('user_id', USER_ID).eq('id', id).select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
