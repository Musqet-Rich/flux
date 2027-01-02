import { PassThrough } from 'node:stream';
import { expect, test, vi } from 'vitest';

import { askForGood } from '../remove/ask-for-good.ts';
import { drainInput } from './drain-input.ts';

const answered = (input: PassThrough, answer: string): Promise<boolean> => {
  const output = new PassThrough();
  output.setEncoding('utf8').on('data', (text: string) => {
    if (text.includes('Delete?')) input.write(answer);
  });
  return askForGood({ input, output }, 'Delete?');
};

test('what was typed before the question is no answer to it', async () => {
  const input = new PassThrough();
  input.write('yes\n');
  expect(await answered(input, 'no\n')).toBe(false);
});

test('what is typed after it is one, whatever came before', async () => {
  const input = new PassThrough();
  input.write('no\nye');
  expect(await answered(input, 'yes\n')).toBe(true);
});

test('Ctrl-C before the question is a no, and so is a terminal that is gone', async () => {
  const input = new PassThrough();
  input.write('\u0003');
  expect(await answered(input, 'yes\n')).toBe(false);
  const gone = new PassThrough();
  gone.end();
  expect(await drainInput(gone)).toBe(false);
});

test('a terminal is as before afterwards', async () => {
  const setRawMode = vi.fn<(isRaw: boolean) => unknown>();
  expect(await drainInput(Object.assign(new PassThrough(), { setRawMode }))).toBe(true);
  expect(setRawMode.mock.calls).toEqual([[true], [false]]);
});
