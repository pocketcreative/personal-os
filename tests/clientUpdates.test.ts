import { describe, expect, it } from 'vitest';
import { buildClientUpdates, newestNote } from '@/lib/clientUpdates';
import { toSharedSkillBundle } from '@/lib/shares';

const skill = "---\nname: x\n---\n\n## What's new\n\n- **25 Dec 2026:** Newest line.\n- **2 Dec 2026:** Older line.\n\n# Body\n\n- **1 Jan 2030:** not a note";

describe('newestNote', () => {
  it('reads the first dated line under What\'s new', () => {
    expect(newestNote(skill)).toEqual({ date: '2026-12-25', text: 'Newest line.' });
  });
  it('returns null with no What\'s new section or no dated line', () => {
    expect(newestNote('# Body\n- **1 Jan 2030:** x')).toBeNull();
    expect(newestNote("## What's new\n\nnothing yet\n\n# Body\n- **1 Jan 2030:** x")).toBeNull();
  });
});

describe('buildClientUpdates', () => {
  const out = buildClientUpdates([{ slug: 'appointment-setter-agent', content: skill }, { slug: 'humanizer', content: '# none' }]);
  it('mixes skills, GHL and SOPs, newest first, with unique ids', () => {
    expect(new Set(out.map((u) => u.kind))).toEqual(new Set(['skills', 'ghl', 'sop']));
    expect(out.map((u) => u.date)).toEqual(out.map((u) => u.date).sort().reverse());
    expect(new Set(out.map((u) => u.id)).size).toBe(out.length);
  });
  it('names the skill plainly, and adds the GHL step for the AI setter', () => {
    const setter = out.find((u) => u.kind === 'skills')!;
    expect(setter.title).toBe('AI setter');
    expect(setter.steps.at(-1)).toContain('GHL');
  });
  it('gives every SOP update a link, and no GHL update a template link', () => {
    expect(out.filter((u) => u.kind === 'ghl').some((u) => u.link)).toBe(false);
    expect(out.filter((u) => u.kind === 'sop').every((u) => u.link?.url.startsWith('https://'))).toBe(true);
  });
  it('gives GHL updates a prompt that protects the client\'s messages', () => {
    const ghl = out.filter((u) => u.kind === 'ghl');
    expect(ghl.every((u) => u.prompt?.includes('wait for my yes') && /Don't change my (other )?messages/.test(u.prompt))).toBe(true);
  });
  it('never shows an internal note to clients', () => {
    const content = "## What's new\n\n- [Internal] **26 Dec 2026:** Secret.\n- **25 Dec 2026:** Public.\n";
    const b = toSharedSkillBundle([{ slug: 'humanizer', version: '1.0', version_date: '2026-12-26', content }]);
    expect(JSON.stringify(b)).not.toContain('Secret');
    expect(JSON.stringify(b)).toContain('Public.');
  });
  it('is part of the bundle response', () => {
    const b = toSharedSkillBundle([{ slug: 'humanizer', version: '1.0', version_date: '2026-12-25', content: skill }]);
    expect(b.updates.some((u) => u.title === 'Humanizer')).toBe(true);
    expect(JSON.stringify(b)).not.toContain('# Body');
  });
});
