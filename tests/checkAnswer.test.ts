import { describe, expect, it } from 'vitest';
import { MAX_ANSWER, parseCheck, parseReply } from '@/lib/ai/checkAnswer';

const reply = (text: string, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'thinking' }, { type: 'text', text }] });

describe('parseCheck', () => {
  it('accepts only goals and pains, trimmed', () => {
    expect(parseCheck({ field: 's1_q1', answer: ' Pool ' })).toEqual({ field: 's1_q1', answer: 'Pool', asked: [] });
    expect(parseCheck({ field: 's1_q1', answer: 'Pool', asked: ['a', 5, 'b', 'c', 'd'] })?.asked).toEqual(['a', 'b', 'c']);
    for (const b of [null, {}, { field: 's1_who', answer: 'x' }, { field: 'toString', answer: 'x' }, { field: 's1_q1', answer: ' ' },
      { field: 's1_q1', answer: 5 }, { field: 's1_q1', answer: 'x'.repeat(MAX_ANSWER + 1) }]) expect(parseCheck(b)).toBeNull();
  });
});

describe('parseReply', () => {
  const all = { shallow_line: false, moment: true, number_or_time: true, why: true, question: ' Why? ' };
  const say = (o: object) => parseReply(reply(JSON.stringify({ ...all, ...o })));
  it('stops only when every piece is there and no line is shallow', () => {
    expect(say({})).toBe('');
    for (const o of [{ shallow_line: true }, { moment: false }, { number_or_time: false }, { why: false }]) expect(say(o)).toBe('Why?');
  });
  it('gives null when the reply is unusable', () => {
    for (const r of [null, {}, reply('not json'), reply('{"moment":true,"question":""}'), reply(JSON.stringify(all), 'refusal')]) expect(parseReply(r)).toBeNull();
  });
});
