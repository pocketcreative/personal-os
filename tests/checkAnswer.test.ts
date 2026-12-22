import { describe, expect, it } from 'vitest';
import { MAX_ANSWER, parseCheck, parseReply } from '@/lib/ai/checkAnswer';

const reply = (text: string, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'thinking' }, { type: 'text', text }] });

describe('parseCheck', () => {
  it('accepts only goals and pains, trimmed', () => {
    expect(parseCheck({ field: 's1_q1', answer: ' Pool ' })).toEqual({ field: 's1_q1', answer: 'Pool' });
    for (const b of [null, {}, { field: 's1_who', answer: 'x' }, { field: 'toString', answer: 'x' }, { field: 's1_q1', answer: ' ' },
      { field: 's1_q1', answer: 5 }, { field: 's1_q1', answer: 'x'.repeat(MAX_ANSWER + 1) }]) expect(parseCheck(b)).toBeNull();
  });
});

describe('parseReply', () => {
  it('gives the question for a weak answer and nothing for a good one', () => {
    expect(parseReply(reply('{"weak":true,"question":" Why? "}'))).toBe('Why?');
    expect(parseReply(reply('{"weak":false,"question":"ignored"}'))).toBe('');
  });
  it('gives null when the reply is unusable', () => {
    for (const r of [null, {}, reply('not json'), reply('{"weak":"yes","question":""}'), reply('{"weak":true,"question":"Why?"}', 'refusal')]) expect(parseReply(r)).toBeNull();
  });
});
