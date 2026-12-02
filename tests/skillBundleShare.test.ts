import { describe, expect, it } from 'vitest';
import { isShareResource, isWholeShare, toSharedSkillBundle } from '@/lib/shares';

describe('skill_bundle share type', () => {
  it('is a valid share resource and a whole-set share like cms', () => {
    expect(isShareResource('skill_bundle')).toBe(true);
    expect(isWholeShare('skill_bundle')).toBe(true);
    expect(isWholeShare('cms')).toBe(true);
    expect(isWholeShare('skill')).toBe(false);
    expect(isWholeShare('sop')).toBe(false);
  });
});

describe('toSharedSkillBundle', () => {
  const skill = (slug: string, version_date: string, description: string) => ({
    slug, version: '1.0', version_date,
    content: `---\nname: ${slug}\ndescription: "${description}"\n---\n\n# Body`,
  });

  it('lists skills by name with a one-sentence description and no content', () => {
    const out = toSharedSkillBundle([
      skill('zeta', '2026-12-01', 'Writes zeta. Use when asked.'),
      skill('alpha', '2026-11-02', 'Finds alpha topics'),
    ]);
    expect(out.type).toBe('skill_bundle');
    expect(out.skills.map((s) => s.slug)).toEqual(['alpha', 'zeta']);
    expect(out.skills[1].description).toBe('Writes zeta.');
    expect(out.skills[0].description).toBe('Finds alpha topics');
    expect(JSON.stringify(out)).not.toContain('# Body');
  });

  it('dates the bundle by the latest version_date, not updated_at', () => {
    expect(toSharedSkillBundle([skill('a', '2026-11-02', 'x'), skill('b', '2026-12-01', 'y')]).updated).toBe('2026-12-01');
  });

  it('copes with a skill that has no frontmatter', () => {
    const out = toSharedSkillBundle([{ slug: 'plain', version: '1.0', version_date: '2026-12-02', content: '# No frontmatter' }]);
    expect(out.skills[0].description).toBe('');
  });
});

import { checkBundlePassword, monthlyBundlePassword, needsPassword, shareGateName } from '@/lib/shares';

describe('monthly bundle password', () => {
  const token = 'a'.repeat(43);
  const secret = 'test-secret';
  const dec = new Date('2026-12-15T04:00:00Z');

  it('looks like DEC26-XXXX and is the same all month', () => {
    const pw = monthlyBundlePassword(token, secret, dec);
    expect(pw).toMatch(/^DEC26-[A-HJ-NP-Z2-9]{4}$/);
    expect(monthlyBundlePassword(token, secret, new Date('2026-12-31T15:59:00Z'))).toBe(pw);
  });

  it('changes on the 1st, Singapore time', () => {
    const dec = monthlyBundlePassword(token, secret, new Date('2026-12-31T15:59:00Z')); // 31 Dec 23:59 SGT
    const jan = monthlyBundlePassword(token, secret, new Date('2026-12-31T16:00:00Z')); // 1 Jan 00:00 SGT
    expect(jan.startsWith('JAN27-')).toBe(true);
    expect(jan).not.toBe(dec);
  });

  it('differs per link and per secret', () => {
    expect(monthlyBundlePassword('b'.repeat(43), secret, dec)).not.toBe(monthlyBundlePassword(token, secret, dec));
    expect(monthlyBundlePassword(token, 'other', dec)).not.toBe(monthlyBundlePassword(token, secret, dec));
  });

  it('accepts this month in any case and refuses last month or junk', () => {
    const pw = monthlyBundlePassword(token, secret, dec);
    expect(checkBundlePassword(pw.toLowerCase(), token, secret, dec)).toBe(true);
    expect(checkBundlePassword(` ${pw} `, token, secret, dec)).toBe(true);
    expect(checkBundlePassword(monthlyBundlePassword(token, secret, new Date('2026-11-15T04:00:00Z')), token, secret, dec)).toBe(false);
    expect(checkBundlePassword('', token, secret, dec)).toBe(false);
    expect(checkBundlePassword(undefined, token, secret, dec)).toBe(false);
  });

  it('always needs a password for a bundle, and binds the unlock cookie to the month', () => {
    expect(needsPassword({ password_hash: null, resource_type: 'skill_bundle' })).toBe(true);
    expect(needsPassword({ password_hash: null, resource_type: 'skill' })).toBe(false);
    const share = { token, resource_type: 'skill_bundle' as const };
    expect(shareGateName(share, dec)).not.toBe(shareGateName(share, new Date('2027-01-10T04:00:00Z')));
    expect(shareGateName({ token, resource_type: 'sop' }, dec)).toBe(`share:${token}`);
  });
});
