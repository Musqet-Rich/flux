// @full-writes
import { expect, test } from 'vitest';

import { type PretendPi, pretendPi, said, settled, user } from '../../../test/pretend-pi.ts';
import { kinds } from '../../../test/running-agent.ts';

const soon = (look: () => unknown): ReturnType<typeof expect.poll> =>
  expect.poll(look, { interval: 1 });

// Has Pi begin a turn by itself, as an extension of the person can make it.
const ownTurn = async (isFull = false): Promise<PretendPi> => {
  const pi = await pretendPi({ isFull });
  pi.say({ type: 'agent_start' });
  return pi;
};

test('a turn that Pi begins by itself is the turn of the agent', async () => {
  const pi = await ownTurn();
  pi.say(user('from an extension'), said('hello'), { type: 'agent_start' }, settled);
  expect(pi.events).toEqual([
    { kind: 'turn-opened', by: 'agent' },
    { kind: 'answering', model: 'here/large' },
    { kind: 'text', text: 'hello' },
    {
      kind: 'turn-ended',
      answered: [],
      usage: [{ model: 'here/large', input: 10, output: 5, cacheRead: 0, cacheWrite5m: 0 }],
      files: 0,
      how: 'finished',
    },
  ]);
});

test.each([
  ['Connection error.: bad port', { how: 'out', why: 'service' }],
  ['529 {"type":"overloaded_error"}', { how: 'out', why: 'service' }],
  ['503: Service Unavailable', { how: 'out', why: 'service' }],
  ["404: model 'none' not found", { how: 'failed', why: 'other' }],
  ['401: invalid key', { how: 'failed', why: 'other' }],
  ['429: too many requests', { how: 'failed', why: 'other' }],
])('a turn that ends with %s', async (errorMessage, end) => {
  const pi = await ownTurn();
  pi.say(said('', { stopReason: 'error', errorMessage, content: [] }), settled);
  expect(pi.events.at(-1)).toMatchObject({ ...end, reason: errorMessage });
});

test('an error that Pi got over is none', async () => {
  const pi = await ownTurn();
  pi.say(said('', { stopReason: 'error', content: [] }), said('hello'), settled);
  expect(pi.events.at(-1)).toMatchObject({ how: 'finished' });
});

test('a failure without a reason is one all the same', async () => {
  const pi = await ownTurn();
  pi.say(said('', { stopReason: 'error', content: [] }), settled);
  expect(pi.events.at(-1)).toMatchObject({ how: 'failed', reason: 'it gave no reason' });
});

test('a message that Pi refuses beside a turn is over, with what Pi said', async () => {
  const pi = await ownTurn();
  pi.answers['prompt'] = () => ({ error: 'No.' });
  pi.session.send({ id: 'a', text: 'work' });
  await soon(() => kinds(pi.events)).toEqual(['turn-opened', 'a waiting', 'a read', 'text']);
  pi.say(settled);
  expect(pi.events.at(-1)).toMatchObject({ how: 'finished', answered: ['a'] });
});

test('live text, and the files that its own tools changed', async () => {
  const pi = await ownTurn();
  const start = { type: 'tool_execution_start' };
  const end = { type: 'tool_execution_end', result: { content: [{ type: 'text', text: 'ok' }] } };
  pi.say(
    {
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'hel' },
    },
    { type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: 'hm' } },
    { ...start, toolCallId: '1', toolName: 'write', args: { path: 'one' } },
    { ...end, toolCallId: '1' },
    { ...start, toolCallId: '2', toolName: 'edit', args: { path: 'one' } },
    { ...end, toolCallId: '2' },
    { ...start, toolCallId: '3', toolName: 'edit', args: { path: 'two' } },
    { ...end, toolCallId: '3', isError: true },
    settled,
  );
  expect(pi.events.slice(1, 4)).toEqual([
    { kind: 'text-part', text: 'hel' },
    { kind: 'tool-started', id: '1', tool: 'write', input: { path: 'one' } },
    { kind: 'tool-ended', id: '1', output: 'ok', failed: false },
  ]);
  expect(pi.events.at(-1)).toMatchObject({ files: 1 });
});

test('a kind that is not known is logged once', async () => {
  const pi = await ownTurn();
  pi.say({ type: 'something new' }, { type: 'something new' }, { type: 'turn_start' });
  expect(pi.logged).toEqual(['a message of a kind not known: somethingnew']);
});

test('a full disk stops nothing once Pi has the message', async () => {
  const pi = await ownTurn(true);
  pi.say(user('from an extension'), settled);
  expect(pi.logged).toEqual(['what Pi read could not be written down']);
  expect(pi.events.at(-1)).toMatchObject({ how: 'finished' });
});

test('the model is told when it changes, and an answer by another one as well', async () => {
  const pi = await ownTurn();
  await pi.session.setModel('here/plain');
  pi.say(said('hello'), said('again', { model: 'small' }), said('', { stopReason: 'aborted' }));
  expect(pi.events.filter(({ kind }) => ['model', 'answering'].includes(kind))).toEqual([
    { kind: 'model', model: 'here/plain' },
    { kind: 'model', model: 'here/large' },
    { kind: 'answering', model: 'here/large' },
    { kind: 'model', model: 'here/small' },
    { kind: 'answering', model: 'here/small' },
  ]);
});
