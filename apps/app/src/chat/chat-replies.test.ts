import type { Reply } from '@flux/protocol';
import { expect, test } from 'vitest';

import { chatBench } from '../../test/chat-bench.ts';
import { idOf } from '../../test/made-row.ts';

const session = idOf('one');
const reply: Reply = {
  entry: { log: 'box-box-box-box-box-01.run1', seq: 7 },
  from: 'agent',
  text: 'Done',
};

const bench = () => {
  const one = chatBench();
  one.seam.line.hello();
  const asked = (): unknown[] => one.seam.line.asked('command.send').map(({ params }) => params);
  return { ...one, asked, chosen: one.written.replyOf(session) };
};

test('a message names the place of what it answers and no words, and only a box that knows of it takes it', () => {
  const { actions, asked, chosen } = bench();
  actions.reply(session, reply);
  actions.send(session, 'Thanks', 'steer');
  expect(asked()).toMatchObject([
    { needs: ['reply'], args: { message: { text: 'Thanks', reply: { entry: reply.entry } } } },
  ]);
  expect(JSON.stringify(asked())).not.toContain('Done');
  expect(chosen.now()).toBeUndefined();
});

test('no message with an answer goes without that need, and none without an answer has it', () => {
  const { actions, asked } = bench();
  actions.send(session, 'None', 'steer');
  actions.reply(session, reply);
  actions.answer(session, 'Yes', 'steer');
  actions.send(session, '/compact', 'queue');
  actions.send(session, 'This one', 'queue');
  actions.send(session, 'None again', 'queue');
  const both = asked().map((one) => {
    const text = JSON.stringify(one);
    return [text.includes('"needs":["reply"]'), text.includes('"reply":{')];
  });
  expect(both).toEqual([
    [false, false],
    [false, false],
    [false, false],
    [true, true],
    [false, false],
  ]);
});

test('what was chosen stays after an offered answer, a command, and nothing at all', () => {
  const { actions, chosen } = bench();
  actions.reply(session, reply);
  actions.answer(session, 'Yes', 'steer');
  actions.send(session, '/compact', 'steer');
  expect(actions.send(session, ' ', 'steer')).toBe(false);
  expect(chosen.now()).toEqual(reply);
  actions.reply(session);
  expect(chosen.now()).toBeUndefined();
});

const sent = { id: 'm1', text: 'Thanks', files: [], reply: { entry: reply.entry } };
const unquoted = { ...sent, id: 'm2', text: 'Hello', reply: undefined };
const other = { ...reply, entry: { ...reply.entry, seq: 9 } };

test('a message that was not sent comes back to an empty box with what it answers', () => {
  const { actions, chosen, written } = bench();
  actions.reply(session, reply);
  actions.send(session, 'Thanks', 'steer');
  expect(actions.writeAgain(session, sent)).toBe(true);
  expect(chosen.now()).toEqual(reply);
  expect(written.of(session).now()).toBe('Thanks');
});

test('below a text that answers the same, or nothing either, it is added', () => {
  const { actions, chosen, written } = bench();
  written.of(session).set('Hi');
  expect(actions.writeAgain(session, unquoted)).toBe(true);
  expect(written.of(session).now()).toBe('Hi\nHello');
  actions.reply(session, reply);
  expect(actions.writeAgain(session, sent)).toBe(true);
  expect(written.of(session).now()).toBe('Hi\nHello\nThanks');
  expect(chosen.now()).toEqual(reply);
});

test.each([
  ['another message', 'about two', other, sent],
  ['another message, with no text yet', '', other, sent],
  ['nothing', 'about nothing', undefined, sent],
  ['a message, and the one that comes back does not', 'about one', reply, unquoted],
])('nothing moves while what is written answers %s', (_name, text, chosenNow, back) => {
  const { actions, chosen, written } = bench();
  written.of(session).set(text);
  actions.reply(session, chosenNow);
  expect(actions.writeAgain(session, back)).toBe(false);
  expect(actions.writeOn(session, back.text, back.reply)).toBe(false);
  expect(written.of(session).now()).toBe(text);
  expect(chosen.now()).toEqual(chosenNow);
});

test('nor while files are attached, as they would answer it too', () => {
  const { actions, attached, chosen } = bench();
  attached.add(session, [new File(['abc'], 'a.txt')]);
  expect(actions.writeAgain(session, sent)).toBe(false);
  expect(chosen.now()).toBeUndefined();
  expect(actions.writeAgain(session, unquoted)).toBe(true);
});

test('of one that was chosen on another page no more comes back than its place', () => {
  const { actions, chosen } = bench();
  actions.writeAgain(session, sent);
  expect(chosen.now()).toEqual(sent.reply);
});
