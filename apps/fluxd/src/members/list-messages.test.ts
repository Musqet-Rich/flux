import { channelMessage } from '@flux/protocol';
import { expect, test } from 'vitest';

import { listMessages } from './list-messages.ts';
import type { ListPart } from './member-news.ts';

const heard = { ['b'.repeat(22)]: 5 };

test('a short list is one message, and an empty one too', () => {
  expect(listMessages({ records: ['a', 'b'], heard })).toEqual([
    `{"type":"members","records":["a","b"],"heard":{"${'b'.repeat(22)}":5}}`,
  ]);
  expect(listMessages({ records: [] })).toEqual(['{"type":"members","records":[]}']);
});

test('a long one is in parts that each can be read, with nothing lost or moved', () => {
  // The longest there are, and each byte takes six in JSON.
  const records = Array.from({ length: 60 }, (_, at) => `${at}${'\u0001'.repeat(16_000)}`);
  const lists = listMessages({ records, heard }).map((text) => {
    const message = channelMessage(text);
    expect(message).toMatchObject({ ok: true, value: { type: 'members' } });
    return JSON.parse(text) as ListPart & { more?: boolean };
  });
  expect(lists.length).toBeGreaterThan(20);
  expect(lists.flatMap((one) => one.records)).toEqual(records);
  expect(lists.map(({ more = false }) => more)).toEqual(
    lists.map((_, at) => at < lists.length - 1),
  );
  // It is needed only once.
  expect(lists.filter((one) => one.heard !== undefined)).toEqual(lists.slice(0, 1));
});
