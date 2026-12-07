import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { cancelContinuation, ContinuationError, parseDay, scheduleContinuation } from '@/lib/licensingContinuation';

// Called by GHL workflows (public route in middleware.ts; the shared secret
// header below is the only gate). Body: { action: "schedule" | "cancel",
// contactId, name, email, boardroomDay }.
function secretOk(given: string | null): boolean {
  const expected = process.env.LICENSING_WEBHOOK_SECRET;
  if (!expected || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  if (!secretOk(req.headers.get('x-webhook-secret'))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // GHL's Webhook action puts our fields under customData next to its own
  // standard contact data (contact_id, full_name, email); accept both layouts.
  const custom = (raw?.customData && typeof raw.customData === 'object' ? raw.customData : {}) as Record<string, unknown>;
  const body: Record<string, unknown> = {
    ...custom,
    ...Object.fromEntries(Object.entries(raw ?? {}).filter(([, v]) => v !== undefined && v !== '')),
  };
  body.contactId ??= raw?.contact_id ?? custom.contactId;
  body.name ??= raw?.full_name;
  body.action ??= custom.action;
  body.boardroomDay ??= custom.boardroomDay;
  const action = body.action;
  const contactId = typeof body?.contactId === 'string' ? body.contactId.trim() : '';
  if (!contactId) return NextResponse.json({ error: 'contactId required' }, { status: 400 });

  try {
    if (action === 'cancel') {
      return NextResponse.json({ ok: true, ...(await cancelContinuation(contactId)) });
    }
    if (action === 'schedule') {
      const boardroomDay = parseDay(body?.boardroomDay);
      if (!boardroomDay) {
        return NextResponse.json({ error: 'boardroomDay not understood', received: body?.boardroomDay ?? null }, { status: 400 });
      }
      const result = await scheduleContinuation({
        contactId,
        name: typeof body?.name === 'string' ? body.name : '',
        email: typeof body?.email === 'string' ? body.email : '',
        boardroomDay,
      });
      return NextResponse.json({ ok: true, boardroomDay, ...result });
    }
    return NextResponse.json({ error: 'action must be schedule or cancel' }, { status: 400 });
  } catch (err) {
    const status = err instanceof ContinuationError ? err.status : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : 'failed' }, { status });
  }
}
