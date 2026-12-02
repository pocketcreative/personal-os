import { NextRequest, NextResponse } from 'next/server';
import { serviceClient } from '@/lib/supabase';
import { requireEnv, verifySignedToken } from '@/lib/auth';
import { PUBLIC_HEADERS, checkBundlePassword, shareCookieName, shareGateName } from '@/lib/shares';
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
  // This month's password, either as ?key= (an agent's Claude downloading)
  // or the cookie set when someone typed it on the share page.
  const secret = requireEnv('AUTH_SECRET');
  const now = new Date();
  const key = req.nextUrl.searchParams.get('key');
  const authed = key !== null
    ? checkBundlePassword(key, token, secret, now)
    : await verifySignedToken(shareGateName(share, now), req.cookies.get(shareCookieName(token))?.value, secret);
  if (!authed) {
    await recordShareFailure(gate.ctx);
    return NextResponse.json({ error: 'wrong or old password' }, { status: 401, headers: PUBLIC_HEADERS });
  }
  const { data, error } = await serviceClient().storage.from(SKILL_FILES_BUCKET)
    .createSignedUrl(BUNDLE_ZIP_PATH, BUNDLE_LINK_SECONDS, { download: 'acquire-clients-skills.zip' });
  if (error || !data?.signedUrl) return notFound();
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: PUBLIC_HEADERS });
}
