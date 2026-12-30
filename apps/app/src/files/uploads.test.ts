import type { Requests } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { AskError } from '../connection/ask-error.ts';
import type { PutPart } from './uploads.ts';
import { Uploads } from './uploads.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

type Part = Requests['attachment.put']['params'];
const { part } = attachmentLimits;
const bytes = (count: number): Blob =>
  new Blob([Uint8Array.from({ length: count }, (_, at) => at % 251)]);
const decoded = ({ data }: Part): number[] =>
  Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), (one) =>
    Number(one.codePointAt(0)),
  );
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

// A box that says what `answers` gives, one after the other, and then takes all it is sent.
const boxOf = (...answers: (number | string)[]): { put: PutPart; parts: Part[] } => {
  const parts: Part[] = [];
  const put = (asked: Part): Promise<{ has: number }> => {
    parts.push(asked);
    const answer = answers.shift() ?? asked.from + decoded(asked).length;
    return typeof answer === 'number'
      ? Promise.resolve({ has: answer })
      : Promise.reject(new AskError({ code: answer, text: answer }));
  };
  return { put, parts };
};
const states = (uploads: Uploads): unknown[] =>
  [...uploads.now().values()].map(({ state, has }) => [state, has]);

test('a file goes in parts, one after the other, and comes out the same', async () => {
  const { put, parts } = boxOf();
  const uploads = new Uploads(put);
  const file = bytes(part * 2 + 5);
  uploads.send([{ id: 'a', blob: file }]);
  expect(uploads.isBusy).toBe(true);
  await settle();
  expect(parts.map(({ from }) => from)).toEqual([0, part, part * 2]);
  expect(parts.flatMap((one) => decoded(one))).toEqual([
    ...new Uint8Array(await file.arrayBuffer()),
  ]);
  expect(states(uploads)).toEqual([['done', part * 2 + 5]]);
  expect(uploads.isBusy).toBe(false);
});

test('it goes on from where the box is, forward or back', async () => {
  const { put, parts } = boxOf(part, 10);
  const uploads = new Uploads(put);
  uploads.send([{ id: 'a', blob: bytes(part * 2) }]);
  await settle();
  expect(parts.map(({ from }) => from)).toEqual([0, part, 10, 10 + part]);
  expect(states(uploads)).toEqual([['done', part * 2]]);
});

test('an empty file is sent as well', async () => {
  const { put, parts } = boxOf();
  const uploads = new Uploads(put);
  uploads.send([{ id: 'a', blob: new Blob([]) }]);
  await settle();
  expect(parts).toEqual([{ id: 'a', from: 0, data: '', size: 0 }]);
  expect(states(uploads)).toEqual([['done', 0]]);
});

test('a box that never has more ends it, and the next file goes all the same', async () => {
  const { put } = boxOf(0, 0, 0, 0);
  const uploads = new Uploads(put);
  uploads.send([
    { id: 'a', blob: bytes(9) },
    { id: 'b', blob: bytes(3) },
  ]);
  await settle();
  expect(uploads.now().get('a')).toMatchObject({ state: 'failed', code: 'bad_answer' });
  expect(uploads.now().get('b')).toMatchObject({ state: 'done', has: 3 });
  uploads.send([{ id: 'a', blob: bytes(9) }]);
  await settle();
  expect(uploads.now().get('a')).toMatchObject({ state: 'done', has: 9 });
});

test('a box without room is asked again after a while, and is not a failure', async () => {
  const { put, parts } = boxOf('disk_full', 'too_much');
  const uploads = new Uploads(put);
  uploads.send([{ id: 'a', blob: bytes(9) }]);
  await settle();
  expect(uploads.now().get('a')).toMatchObject({ state: 'waits', code: 'disk_full' });
  expect(uploads.isBusy).toBe(true);
  // Asked for once more, it does not go twice.
  uploads.send([{ id: 'a', blob: bytes(9) }]);
  await vi.advanceTimersByTimeAsync(29_000);
  expect(parts).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(uploads.now().get('a')).toMatchObject({ state: 'waits', code: 'too_much' });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(states(uploads)).toEqual([['done', 9]]);
  expect(parts).toHaveLength(3);
});

test('what the box refuses and what cannot be read has failed, and says why', async () => {
  const uploads = new Uploads(boxOf('bad_request').put);
  const gone = Object.assign(bytes(4), {
    slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('gone')) }),
  });
  uploads.send([
    { id: 'a', blob: bytes(9) },
    { id: 'b', blob: gone },
  ]);
  await settle();
  expect([...uploads.now().values()].map(({ state, code }) => [state, code])).toEqual([
    ['failed', 'bad_request'],
    ['failed', 'unread'],
  ]);
});

test('one that is stopped sends no more parts', async () => {
  const { put, parts } = boxOf();
  const uploads = new Uploads(async (asked) => {
    const answer = await put(asked);
    uploads.stop(['a', 'unknown']);
    return answer;
  });
  uploads.send([{ id: 'a', blob: bytes(part * 3) }]);
  await settle();
  expect(parts).toHaveLength(1);
  expect([...uploads.now()]).toEqual([]);
});

test('one that its box cannot take now does not hold up the others', async () => {
  const { put, parts } = boxOf('too_much');
  const uploads = new Uploads(put);
  uploads.send([
    { id: 'large', blob: bytes(9) },
    { id: 'small', blob: bytes(3) },
  ]);
  await settle();
  expect(states(uploads)).toEqual([
    ['waits', 0],
    ['done', 3],
  ]);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(states(uploads)).toEqual([
    ['done', 9],
    ['done', 3],
  ]);
  expect(parts.map(({ id }) => id)).toEqual(['large', 'small', 'large']);
});
