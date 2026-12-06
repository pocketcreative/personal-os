import { describe, expect, it, vi } from 'vitest';
import { bundleKey, needsPassword, normaliseEmail, readBundleKey, shareGateName } from '@/lib/shares';
import { GhlUnavailableError, hasSkillsAccess, hasTag } from '@/lib/ghlAccess';

const token = 'a'.repeat(43);
const secret = 'test-secret';

describe('bundle email key', () => {
  it('normalises emails and rejects junk', () => {
    expect(normaliseEmail('  Jane@Example.COM ')).toBe('jane@example.com');
    expect(normaliseEmail('not-an-email')).toBeNull();
    expect(normaliseEmail(undefined)).toBeNull();
  });

  it('round-trips the email for the same link and secret only', () => {
    const key = bundleKey('jane@example.com', token, secret);
    expect(readBundleKey(key, token, secret)).toBe('jane@example.com');
    expect(readBundleKey(key, 'b'.repeat(43), secret)).toBeNull();
    expect(readBundleKey(key, token, 'other')).toBeNull();
  });

  it('refuses a key with a swapped email or a broken mac', () => {
    const key = bundleKey('jane@example.com', token, secret);
    const mac = key.split('.')[1];
    const forged = `${Buffer.from('bob@example.com').toString('base64url')}.${mac}`;
    expect(readBundleKey(forged, token, secret)).toBeNull();
    expect(readBundleKey(`${key}x`, token, secret)).toBeNull();
    expect(readBundleKey('', token, secret)).toBeNull();
    expect(readBundleKey(null, token, secret)).toBeNull();
  });

  it('still gates a bundle, with its own cookie name', () => {
    expect(needsPassword({ password_hash: null, resource_type: 'skill_bundle' })).toBe(true);
    expect(shareGateName({ token, resource_type: 'skill_bundle' })).toBe(`share:${token}:email`);
    expect(shareGateName({ token, resource_type: 'sop' })).toBe(`share:${token}`);
  });
});

describe('GHL skills access check', () => {
  it('matches the tag in any case', () => {
    expect(hasTag(['Skills Access'])).toBe(true);
    expect(hasTag(['pc leads: new lead'])).toBe(false);
    expect(hasTag(undefined)).toBe(false);
  });

  const reply = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it('allows a tagged contact and refuses an untagged or unknown one', async () => {
    process.env.GHL_API_KEY = 'k';
    expect(await hasSkillsAccess('a@b.co', reply(200, { contact: { tags: ['skills access'] } }))).toBe(true);
    expect(await hasSkillsAccess('a@b.co', reply(200, { contact: { tags: [] } }))).toBe(false);
    expect(await hasSkillsAccess('a@b.co', reply(200, { contact: null }))).toBe(false);
    expect(await hasSkillsAccess('a@b.co', reply(404, {}))).toBe(false);
  });

  it('says unavailable, not "no access", when GHL fails', async () => {
    process.env.GHL_API_KEY = 'k';
    await expect(hasSkillsAccess('a@b.co', reply(401, {}))).rejects.toBeInstanceOf(GhlUnavailableError);
    const boom = vi.fn(async () => { throw new Error('net'); }) as unknown as typeof fetch;
    await expect(hasSkillsAccess('a@b.co', boom)).rejects.toBeInstanceOf(GhlUnavailableError);
  });
});
