import { expect, test } from 'vitest';

import { madeEntries, said } from '../../test/made-entries.ts';
import { chatItems } from './chat-items.ts';
import { replyTo } from './reply-to.ts';

const lead = 'session:box-box-box-box-box-01-two';
const log = 'box-box-box-box-box-01.run1';

const repliesTo = (...all: [string, unknown][]): unknown[] =>
  chatItems(madeEntries(...all)).map((item) => replyTo(item));

test('an answer, a message of the operator and one of another session can be answered', () => {
  const answer: [string, unknown] = ['msg.agent', { turn: 't1', text: '\n All of it\nis done' }];
  expect(repliesTo(said('m1'), answer, said('m2', { from: lead }))).toEqual([
    { entry: { log, seq: 1 }, from: 'operator', text: 'text of m1' },
    { entry: { log, seq: 2 }, from: 'agent', text: 'All of it' },
    { entry: { log, seq: 3 }, from: lead, text: 'text of m2' },
  ]);
});

test('what Flux told the agent and how a turn ended cannot', () => {
  const ended: [string, unknown] = ['turn.ended', { turn: 't1', how: 'cut', read: [] }];
  expect(repliesTo(said('m1', { from: 'flux' }), ended)).toEqual([undefined, undefined]);
});

test('a message that is nothing but files is known by their names', () => {
  const attachments = [
    { id: 'a1', name: 'plan.md', size: 3 },
    { id: 'a2', name: 'b.png', size: 3 },
  ];
  expect(repliesTo(said('m1', { text: '', attachments }))).toMatchObject([
    { text: 'With files: plan.md, b.png' },
  ]);
});

test('a long line is cut, and no letter of it in two', () => {
  const text = `${'a'.repeat(299)}🙂 more`;
  expect(repliesTo(said('m1', { text }))).toMatchObject([{ text: 'a'.repeat(299) }]);
});
