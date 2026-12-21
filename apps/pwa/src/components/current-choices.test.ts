import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { currentChoices } from './current-choices.ts';

// ADR 0063 § 3: only a turn's latest `choices` is current, and it goes when the operator answers
// or the next turn starts; nobody else's message, nor a subagent's row, is an answer.

let seq = 0;
const row = (type: string, payload: unknown): FluxEvent => {
  seq += 1;
  return { seq, ts: '2026-01-01T00:00:00Z', session: 'd', type, payload };
};
const started = () => row('turn.started', { provenance: ['operator'] });
const choices = (...options: string[]) => row('choices', { options });
const reply = row('msg.assistant', { text: 'Which one?' });

test('a later choices call in the same turn replaces the first', () => {
  expect(currentChoices([started(), choices('A', 'B'), reply, choices('C')])).toEqual(['C']);
  expect(currentChoices([started(), choices('A', 'B'), reply])).toEqual(['A', 'B']);
});

test('the operator answering, the next turn starting or a clear ends them', () => {
  const answered = row('msg.user', { text: 'A' });
  expect(currentChoices([started(), choices('A'), answered])).toBeNull();
  expect(currentChoices([started(), choices('A'), reply, started()])).toBeNull();
  expect(currentChoices([started(), choices('A'), reply, row('session.cleared', {})])).toBeNull();
  // An empty offer, which the box refuses today, is none.
  expect(currentChoices([started(), row('choices', { options: [] })])).toBeNull();
});

test('none offered, or only an unknown row after them, reads as before', () => {
  expect(currentChoices([])).toBeNull();
  expect(currentChoices([started(), reply])).toBeNull();
  expect(currentChoices([started(), choices('A'), row('later.kind', {})])).toEqual(['A']);
});

test("a manager's or the box's message, or a subagent's prompt, does not end them", () => {
  const offered = choices('A');
  const others = [
    row('msg.user', { text: 'go on', from: 'manager:m1' }),
    row('msg.user', { text: 'Flux: compact', from: 'self' }),
    { ...row('msg.user', { text: 'sub prompt' }), parent: 'tu1' },
    { ...row('choices', { options: ['sub'] }), parent: 'tu1' },
  ];
  expect(currentChoices([started(), offered, ...others])).toEqual(['A']);
  const legacy = row('msg.user', { text: 'A' });
  expect(currentChoices([started(), offered, legacy])).toBeNull();
});
