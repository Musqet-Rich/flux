import { expect, test } from 'vitest';

import { stateWords } from './state-words.ts';

const words = (run: 'working' | 'waiting_for_account' | 'needs_you', why: string | null): string =>
  stateWords({ state: { run, why, doing: 'none' } });

test('a state is told with its reason, as far as this version knows it', () => {
  expect(words('needs_you', 'question')).toBe('needs somebody, as it asks something');
  expect(words('needs_you', 'from_later')).toBe('needs somebody');
  expect(words('waiting_for_account', 'service')).toBe(
    'waiting for an account, as the service cannot be reached',
  );
  expect(words('working', 'failed')).toBe('working');
  expect(words('working', null)).toBe('working');
});
