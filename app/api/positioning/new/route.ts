import { NextRequest, NextResponse } from 'next/server';
import { serviceClient, USER_ID } from '@/lib/supabase';
import { generateToken } from '@/lib/shares';
import { checkShareRate, recordShareFailure, tooManyRequests } from '@/lib/shareRateLimit';
import { corsHeaders, parsePerson } from '@/lib/positioning';

// PUBLIC (see middleware.ts): a partner starts the quiz with a name and email
// and gets the private code their answers save under.
export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

export async function POST(req: NextRequest) {
  const headers = corsHeaders(req.headers.get('origin'));
  const gate = await checkShareRate(req.headers);
  if (!gate.allowed) {
    const res = tooManyRequests(gate.retryAfter);
    Object.entries(headers).forEach(([k, v]) => res.headers.set(k, v));
    return res;
  }
  // Every create counts toward the small "fails" limit, so one caller cannot
  // fill the table or test a list of emails.
  await recordShareFailure(gate.ctx);
  const person = parsePerson(await req.json().catch(() => null));
  if (!person) return NextResponse.json({ error: 'Enter your name and a valid email.' }, { status: 400, headers });

  const token = generateToken();
  const { error } = await serviceClient().from('positioning_sheets').insert({ user_id: USER_ID, token, ...person });
  if (error?.code === '23505') return NextResponse.json({ error: 'exists' }, { status: 409, headers });
  if (error) {
    console.error('positioning create failed', error.code);
    return NextResponse.json({ error: 'Could not save online.' }, { status: 500, headers });
  }
  return NextResponse.json({ token, name: person.name, rev: 0 }, { status: 201, headers });
}
