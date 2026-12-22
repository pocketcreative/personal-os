import { NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';

// Login only. The list behind /positioning: progress per partner, no answers.
export async function GET() {
  const { data, error } = await serviceClient().from('positioning_sheets')
    .select('id,name,email,token,done,total,last_by,submitted_at,created_at,updated_at')
    .eq('user_id', USER_ID).is('archived_at', null).order('updated_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { headers: { 'cache-control': 'no-store' } });
}
