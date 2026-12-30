import { expect, test } from 'vitest';

import { stateWords } from './state-words.ts';

const words = (run: 'working' | 'waiting_for_account' | 'needs_you', why: string | null): string =>
  stateWords({ state: { run, why, doing: 'none' }, queued: 0 });

test('a state is told with its reason, as far as this version knows it', () => {
  expect(words('needs_you', 'question')).toBe('needs somebody, as it asks something');
  expect(words('needs_you', 'from_later')).toBe('needs somebody');
  expect(words('waiting_for_account', 'service')).toBe(
    'waiting for an account, as the service cannot be reached',
  );
  expect(words('working', 'failed')).toBe('working');
  expect(words('working', null)).toBe('working');
});

const turn = { id: 'a-turn', openedBy: 'message', how: 'finished', ended: 1 } as const;
const cleared = { id: 'a-history', after: turn.id };
const rests = { run: 'finished', doing: 'none' } as const;

test.each<[string, Parameters<typeof stateWords>[0], string]>([
  ['its first turn is to come', { state: rests, queued: 1 }, 'not begun yet'],
  ['it had a turn', { state: { ...rests, turn }, queued: 0 }, 'its turn is over'],
  ['more waits after a turn', { state: { ...rests, turn }, queued: 1 }, 'its turn is over'],
  [
    'it was cleared and has new work',
    { state: { ...rests, turn, history: cleared }, queued: 1 },
    'not begun yet',
  ],
  [
    'it was cleared and has none',
    { state: { ...rests, turn, history: cleared }, queued: 0 },
    'its turn is over',
  ],
  [
    'it had a turn since',
    { state: { ...rests, turn: { ...turn, id: 'the-next' }, history: cleared }, queued: 1 },
    'its turn is over',
  ],
])('%s', (_, row, said) => {
  expect(stateWords(row)).toBe(said);
});
