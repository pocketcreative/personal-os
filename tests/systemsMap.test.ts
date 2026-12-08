import { describe, expect, it } from 'vitest';
import { filterStages, itemPatch, stagePatch, type SystemStage } from '@/lib/systemsMap';

const item = (name: string, extra: Record<string, unknown> = {}) => ({
  id: name, stage_id: 's', name, kind: 'Auto', state: 'Active', url: null, url_label: null, note: null, issue: null,
  sort_order: 0, updated_at: '', ...extra,
});
const stages: SystemStage[] = [
  { id: 'a', name: 'Pre-Frame', dept: 'Sales', description: 'Warm them up', sort_order: 0, updated_at: '',
    items: [item('Reminder Sequence (Advisory Call)'), item('Value Sequence (Advisory Call)', { issue: 'Not reached by Licensing bookings' })] },
  { id: 'b', name: 'Onboarding', dept: 'Ops', description: null, sort_order: 1, updated_at: '',
    items: [item('Send Agreement', { note: 'Form submitted sends the agreement' })] },
];

describe('filterStages', () => {
  it('returns everything for an empty search', () => { expect(filterStages(stages, '  ')).toHaveLength(2); });
  it('keeps only matching items inside a stage', () => {
    const r = filterStages(stages, 'value');
    expect(r).toHaveLength(1);
    expect(r[0].items.map((i) => i.name)).toEqual(['Value Sequence (Advisory Call)']);
  });
  it('matches notes and issues, case-insensitive', () => {
    expect(filterStages(stages, 'AGREEMENT')[0].name).toBe('Onboarding');
    expect(filterStages(stages, 'licensing bookings')[0].items).toHaveLength(1);
  });
  it('a stage-name match shows the whole stage', () => {
    expect(filterStages(stages, 'pre-frame')[0].items).toHaveLength(2);
  });
});

describe('patches', () => {
  it('drops unknown keys and bad values', () => {
    expect(itemPatch({ name: ' X ', kind: 'Robot', state: 'Done', hack: 1, url: '' })).toEqual({ name: 'X', url: null });
    expect(stagePatch({ name: 'Lead', dept: 'Finance', user_id: 'other' })).toEqual({ name: 'Lead' });
  });
  it('keeps valid enums', () => {
    expect(itemPatch({ kind: 'Human', state: 'In progress' })).toEqual({ kind: 'Human', state: 'In progress' });
  });
});
