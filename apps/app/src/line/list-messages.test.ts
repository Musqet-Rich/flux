import { channelMessage } from '@flux/protocol';
import { expect, test } from 'vitest';

import { listMessages } from './list-messages.ts';

test('an empty list is one message', () => {
  expect(listMessages([])).toEqual(['{"type":"members","records":[]}']);
});

test('a long list goes in parts that a box takes, each but the last with more to come', () => {
  const records = Array.from({ length: 120 }, (_, at) => `${at} ${'\u00EB"'.repeat(3000)}`);
  const parts = listMessages(records).map((text) => channelMessage(text));
  expect(parts.length).toBeGreaterThan(2);
  const values = parts.map((part) => (part as { value: { records: string[]; more?: true } }).value);
  expect(values.flatMap((one) => one.records)).toEqual(records);
  expect(values.map(({ more }) => more)).toEqual([...values.slice(1).map(() => true), undefined]);
});
