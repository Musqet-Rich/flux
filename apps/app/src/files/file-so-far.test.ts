import { expect, test } from 'vitest';

import type { ReadPart } from './file-so-far.ts';
import { fileSoFar } from './file-so-far.ts';

const part = (text: string, size: number, version = 'v1'): Awaited<ReturnType<ReadPart>> => ({
  data: btoa(text).replaceAll('=', ''),
  size,
  version,
});

// Answers with these, one after the other, and keeps what it was asked.
const reads = (...answers: ReturnType<typeof part>[]) => {
  const asked: number[] = [];
  const left = [...answers];
  const read: ReadPart = (from) => {
    asked.push(from);
    const next = left.shift();
    return next === undefined ? Promise.reject(new Error('nothing left')) : Promise.resolve(next);
  };
  return { asked, read };
};

const textOf = ({ parts }: { parts: readonly Uint8Array<ArrayBuffer>[] }): Promise<string> =>
  new Blob([...parts]).text();

test('all of a file, part by part', async () => {
  const { asked, read } = reads(part('one', 8), part('two', 8), part('ab', 8));
  const all = await fileSoFar.all(read, await fileSoFar.start(read));
  expect(asked).toEqual([0, 3, 6]);
  expect(await textOf(all)).toBe('onetwoab');
});

test('one that changes on the way is read anew, and not for ever', async () => {
  const changes = reads(
    part('old', 6),
    part('new', 6, 'v2'),
    part('new', 5, 'v2'),
    part('er', 5, 'v2'),
  );
  const all = await fileSoFar.all(changes.read, await fileSoFar.start(changes.read));
  expect(changes.asked).toEqual([0, 3, 0, 3]);
  expect(await textOf(all)).toBe('newer');
  const never = reads(...Array.from({ length: 20 }, (_, at) => part('a', 2, `v${String(at)}`)));
  const first = await fileSoFar.start(never.read);
  await expect(fileSoFar.all(never.read, first)).rejects.toMatchObject({ code: 'bad_answer' });
});

test('a box that sends nothing more, or too much, is not asked again', async () => {
  const wrong = { code: 'bad_answer' };
  const stops = reads(part('one', 6), part('', 6));
  const file = await fileSoFar.start(stops.read);
  await expect(fileSoFar.all(stops.read, file)).rejects.toMatchObject(wrong);
  await expect(fileSoFar.start(reads(part('', 6)).read)).rejects.toMatchObject(wrong);
  await expect(fileSoFar.start(reads(part('three', 3)).read)).rejects.toMatchObject(wrong);
  expect(await fileSoFar.start(reads(part('', 0)).read)).toMatchObject({ has: 0, size: 0 });
});
