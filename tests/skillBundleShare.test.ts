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
