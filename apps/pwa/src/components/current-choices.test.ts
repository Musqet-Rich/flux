import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { currentChoices } from './current-choices.ts';

// ADR 0063 § 3: only a turn's latest `choices` is current, and it goes when the operator answers
// or the next turn starts.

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

test('the operator answering or the next turn starting ends them', () => {
  const answered = row('msg.user', { text: 'A' });
  expect(currentChoices([started(), choices('A'), answered])).toBeNull();
  expect(currentChoices([started(), choices('A'), reply, started()])).toBeNull();
});

test('none offered, or only an unknown row after them, reads as before', () => {
  expect(currentChoices([])).toBeNull();
  expect(currentChoices([started(), reply])).toBeNull();
  expect(currentChoices([started(), choices('A'), row('later.kind', {})])).toEqual(['A']);
});
