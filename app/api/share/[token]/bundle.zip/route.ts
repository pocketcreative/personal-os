import { NextRequest, NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase';
import { requireEnv } from '@/lib/auth';
import { PUBLIC_HEADERS, readBundleKey } from '@/lib/shares';
import { hasSkillsAccess } from '@/lib/ghlAccess';
import { findActiveShare } from '@/lib/shareLookup';
import { checkShareRate, recordShareFailure, tooManyRequests } from '@/lib/shareRateLimit';
import { BUNDLE_LINK_SECONDS, BUNDLE_ZIP_PATH, SKILL_FILES_BUCKET } from '@/lib/skillBundle';

// PUBLIC route (no login, see middleware.ts). Downloads the client skills
// bundle for an active 'skill_bundle' share: checks the share, then redirects
// to a 10-minute signed storage link for the prebuilt zip.
function notFound() {
  return NextResponse.json({ error: 'not found' }, { status: 404, headers: PUBLIC_HEADERS });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const gate = await checkShareRate(req.headers);
  if (!gate.allowed) return tooManyRequests(gate.retryAfter);
  const share = await findActiveShare(token);
  if (!share) {
    await recordShareFailure(gate.ctx);
    return notFound();
  }
  if (share.resource_type !== 'skill_bundle') return notFound();
  // The partner's personal key (?key=, from the share page's prompts and
  // download button). Every download re-checks the 'skills access' tag in GHL,
  // so a partner whose tag was removed gets no more updates.
  const email = readBundleKey(req.nextUrl.searchParams.get('key'), token, requireEnv('AUTH_SECRET'));
  let allowed = false;
  if (email) {
    try {
      allowed = await hasSkillsAccess(email);
    } catch {
      return NextResponse.json({ error: 'check failed, try again' }, { status: 503, headers: PUBLIC_HEADERS });
    }
  }
  if (!allowed) {
    await recordShareFailure(gate.ctx);
    return NextResponse.json({ error: 'no access' }, { status: 401, headers: PUBLIC_HEADERS });
  }
  const { data, error } = await serviceClient().storage.from(SKILL_FILES_BUCKET)
    .createSignedUrl(BUNDLE_ZIP_PATH, BUNDLE_LINK_SECONDS, { download: 'acquire-clients-skills.zip' });
  if (error || !data?.signedUrl) return notFound();
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: PUBLIC_HEADERS });
}
