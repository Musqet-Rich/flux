import { expect, test, vi } from 'vitest';

import { askYes } from './ask-yes.ts';

const given = async (answer: string | undefined): Promise<[boolean, string[]]> => {
  const ask = vi.fn<(question: string) => Promise<string | undefined>>().mockResolvedValue(answer);
  const is = await askYes({ say: () => {}, ask, gone: new AbortController().signal }, 'Delete?');
  return [is, ask.mock.calls.flat()];
};

test.each([
  ['yes', true],
  [' yes ', true],
  ['', false],
  ['y', false],
  ['Y', false],
  ['YES', false],
  ['Yes', false],
  ['yes.', false],
  ['yes yes', false],
  ['no', false],
  ['ja', false],
  [undefined, false],
])('%j is %j, and it is asked once', async (answer, is) => {
  expect(await given(answer)).toEqual([is, ['Delete? ']]);
});
