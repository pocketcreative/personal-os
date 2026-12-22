import { NextRequest, NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase';
import { checkAnswer, parseCheck } from '@/lib/ai/checkAnswer';
import { checkShareRate, recordShareFailure, tooManyRequests } from '@/lib/shareRateLimit';
import { corsHeaders, isSheetToken } from '@/lib/positioning';

// PUBLIC (see middleware.ts): the quiz asks what detail one answer still lacks. Each check
// costs money, so it needs a real sheet and is capped per hour, per sheet and in
// total. Unlike the share limit, no counter means no check.
const PER_SHEET = 40;
const IN_TOTAL = 300;

type Ctx = { params: Promise<{ token: string }> };

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

async function underCap(key: string, max: number): Promise<boolean> {
  // Same counter as the share limit (migration 0030), with an hourly window.
  const hour = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000).toISOString();
  const { data, error } = await serviceClient().rpc('share_rate_view', { p_ip_hash: key, p_window_start: hour });
  const row = Array.isArray(data) ? data[0] : data;
  return !error && typeof row?.view_count === 'number' && row.view_count <= max;
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const headers = corsHeaders(req.headers.get('origin'));
  const gate = await checkShareRate(req.headers);
  if (!gate.allowed) {
    const res = tooManyRequests(gate.retryAfter);
    Object.entries(headers).forEach(([k, v]) => res.headers.set(k, v));
    return res;
  }
  const { data } = isSheetToken(token)
    ? await serviceClient().from('positioning_sheets').select('id').eq('token', token).is('archived_at', null).maybeSingle()
    : { data: null };
  if (!data) {
    await recordShareFailure(gate.ctx);
    return NextResponse.json({ error: 'not found' }, { status: 404, headers });
  }
  const input = parseCheck(await req.json().catch(() => null));
  if (!input) return NextResponse.json({ error: 'invalid' }, { status: 400, headers });
  if (!(await underCap(`quiz-check:${data.id}`, PER_SHEET)) || !(await underCap('quiz-check:all', IN_TOTAL))) {
    return NextResponse.json({ question: null }, { headers });
  }
  return NextResponse.json({ question: await checkAnswer(input.field, input.answer, input.asked) }, { headers });
}
