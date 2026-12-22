import { describe, expect, it } from 'vitest';
import { corsHeaders, helperLink, isSheetToken, parsePatch, parsePerson, sheetStatus } from '@/lib/positioning';

const ok = { patch: { s1_who: 'Directors' }, done: 1, total: 84 };

describe('corsHeaders', () => {
  it('allows only the quiz domain in production', () => {
    expect(corsHeaders('https://tools.acquireclients.ai', false)['access-control-allow-origin']).toBe('https://tools.acquireclients.ai');
    for (const o of ['https://evil.example', 'http://localhost:3000', 'https://tools.acquireclients.ai.evil.example', null]) {
      expect(corsHeaders(o, false)['access-control-allow-origin']).toBeUndefined();
    }
  });
  it('allows localhost while developing', () => {
    expect(corsHeaders('http://localhost:4000', true)['access-control-allow-origin']).toBe('http://localhost:4000');
  });
});

describe('parsePerson', () => {
  it('trims and lowercases', () => {
    expect(parsePerson({ name: ' Test ', email: ' A@B.co ' })).toEqual({ name: 'Test', email: 'a@b.co' });
  });
  it('rejects missing names and bad emails', () => {
    for (const b of [null, {}, { name: 'A' }, { name: '', email: 'a@b.co' }, { name: 'A', email: 'nope' }, { name: 'x'.repeat(121), email: 'a@b.co' }]) {
      expect(parsePerson(b)).toBeNull();
    }
  });
});

describe('parsePatch', () => {
  it('accepts a normal save and defaults to the partner', () => {
    expect(parsePatch(ok)).toEqual({ ...ok, by: 'partner', submittedAt: null, reset: false });
    expect(parsePatch({ ...ok, by: 'brendan' })?.by).toBe('brendan');
  });
  it('rejects bad keys, bad values and bad counts', () => {
    for (const b of [null, {}, { ...ok, patch: [] }, { ...ok, patch: { 'a-b': 'x' } }, { ...ok, patch: { a: {} } },
      { ...ok, patch: { a: 'x'.repeat(20_001) } }, { ...ok, done: -1 }, { ...ok, total: 1.5 }, { ...ok, submittedAt: 'soon' }]) {
      expect(parsePatch(b)).toBeNull();
    }
  });
  it('allows null to clear an answer', () => {
    expect(parsePatch({ ...ok, patch: { a: null } })?.patch).toEqual({ a: null });
  });
});

describe('links and status', () => {
  it('keeps the token after the # so it never reaches a server log', () => {
    const t = 'a'.repeat(43);
    expect(isSheetToken(t)).toBe(true);
    expect(isSheetToken('short')).toBe(false);
    expect(new URL(helperLink(t)).search).toBe('');
    expect(helperLink(t)).toContain(`#s=${t}&by=brendan`);
  });
  it('names the status', () => {
    expect(sheetStatus({ done: 0, submitted_at: null })).toBe('Not started');
    expect(sheetStatus({ done: 3, submitted_at: null })).toBe('In progress');
    expect(sheetStatus({ done: 3, submitted_at: '2026-12-22T00:00:00Z' })).toBe('Submitted');
  });
});
