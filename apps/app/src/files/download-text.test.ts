import { expect, test } from 'vitest';

import { downloadText } from './download-text.ts';

const going = { state: 'going', has: 50 * 1_048_576, size: 110 * 1_048_576 } as const;

test('how much is here, and never all of it before it is', () => {
  expect(downloadText.howMuch(going)).toBe('45% of 110 MB');
  expect(downloadText.howMuch({ ...going, has: going.size })).toBe('99% of 110 MB');
  expect(downloadText.howMuch({ state: 'going', has: 0, size: 0 })).toBe('0% of 0 bytes');
});

test('how it stands, in words', () => {
  expect(downloadText.standing(going, true)).toBe('Downloading.');
  expect(downloadText.standing(going, false)).toContain('There is no connection.');
  const failed = { ...going, state: 'failed' } as const;
  expect(downloadText.standing({ ...failed, code: 'not_found' }, true)).toBe(
    'This file is no longer there.',
  );
  expect(downloadText.standing({ ...failed, code: 'no_place' }, true)).toContain(
    'no room for a file of 110 MB, so nothing was downloaded',
  );
  expect(downloadText.standing({ ...failed, code: 'closed' }, true)).toBe(
    'Not downloaded: the connection was closed.',
  );
});

test('what a press does', () => {
  const states = [undefined, 'done', 'failed', 'ready'] as const;
  expect(states.map((state) => downloadText.press(state))).toEqual([
    'Download',
    'Download again',
    'Try again',
    'Save',
  ]);
});
