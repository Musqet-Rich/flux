import { PassThrough } from 'node:stream';
import { expect, test } from 'vitest';

import { askHere } from './ask-here.ts';

// One line for each question, and then nobody is there any more.
const asked = (...typed: readonly string[]): Promise<boolean> => {
  const [input, output] = [new PassThrough(), new PassThrough()];
  const left = [...typed];
  output.setEncoding('utf8').on('data', (text: string) => {
    if (!text.includes('?') && !text.includes('Type yes or no.')) return;
    const line = left.shift();
    if (line === undefined) input.end();
    else input.write(`${line}\n`);
  });
  return askHere({ input, output }, 'Now?');
};

test.each([
  [['yes'], true],
  [['no'], false],
  [['y', 'yes'], true],
  [['y'], false],
  [[], false],
])('%j typed is %j', async (typed, is) => {
  expect(await asked(...typed)).toBe(is);
});
