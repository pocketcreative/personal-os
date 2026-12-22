import { NextRequest, NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase';
import { checkShareRate, recordShareFailure, tooManyRequests, type RateContext } from '@/lib/shareRateLimit';
import { MAX_BODY, corsHeaders, isSheetToken, parsePatch } from '@/lib/positioning';

// PUBLIC (see middleware.ts): reads and saves one partner's quiz answers. The
// long random token in the link is the only key. Unknown, malformed and
// archived tokens all get the same 404.
type Ctx = { params: Promise<{ token: string }> };

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

function limited(retryAfter: number, headers: Record<string, string>) {
  const res = tooManyRequests(retryAfter);
  Object.entries(headers).forEach(([k, v]) => res.headers.set(k, v));
  return res;
}

async function notFound(ctx: RateContext | null, headers: Record<string, string>) {
  await recordShareFailure(ctx);
  return NextResponse.json({ error: 'not found' }, { status: 404, headers });
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const headers = corsHeaders(req.headers.get('origin'));
  const gate = await checkShareRate(req.headers);
  if (!gate.allowed) return limited(gate.retryAfter, headers);
  if (!isSheetToken(token)) return notFound(gate.ctx, headers);
  const { data, error } = await serviceClient().from('positioning_sheets')
    .select('name,fields,rev,last_by').eq('token', token).is('archived_at', null).maybeSingle();
  if (error) return NextResponse.json({ error: 'unavailable' }, { status: 503, headers });
  if (!data) return notFound(gate.ctx, headers);
  // The page asks every few seconds with the version it has: no change, no payload.
  if (req.nextUrl.searchParams.get('rev') === String(data.rev)) return NextResponse.json({ same: true, rev: data.rev }, { headers });
  return NextResponse.json(data, { headers });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { token } = await params;
  const headers = corsHeaders(req.headers.get('origin'));
  const gate = await checkShareRate(req.headers);
  if (!gate.allowed) return limited(gate.retryAfter, headers);
  if (!isSheetToken(token)) return notFound(gate.ctx, headers);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ error: 'too large' }, { status: 413, headers });
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { /* handled below */ }
  const p = parsePatch(body);
  if (!p) return NextResponse.json({ error: 'invalid' }, { status: 400, headers });
  const { data, error } = await serviceClient().rpc('positioning_merge', {
    p_token: token, p_patch: p.patch, p_done: p.done, p_total: p.total, p_by: p.by, p_submitted_at: p.submittedAt, p_reset: p.reset,
  });
  if (error) {
    console.error('positioning save failed', error.code);
    return NextResponse.json({ error: 'unavailable' }, { status: 503, headers });
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return notFound(gate.ctx, headers);
  return NextResponse.json({ rev: row.rev }, { headers });
}
