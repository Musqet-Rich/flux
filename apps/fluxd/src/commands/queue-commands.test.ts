import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { byText } from '../../test/by-text.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentEvent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const later = '00000000-0000-4000-8000-00000000000f';

// The texts an agent was given, in order.
const texts = (box: RunningBox, session: string): string[] =>
  box.bodies('msg.user', session).map(({ text }) => text);

// A turn runs until `go`, and these wait behind it.
const busy = async (
  ...waiting: string[]
): Promise<{ box: RunningBox; session: string; first: string; ids: string[]; go: () => void }> => {
  const turn = Promise.withResolvers<void>();
  const script = byText({ first: [say('I begin.'), { do: 'wait', until: turn.promise }] });
  const box = await runningBox(scriptedAgent(script));
  const { session, id: first } = box.open('first');
  // It has read that one.
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const ids = waiting.map((text) => box.send(session, text));
  return { box, session, first, ids, go: turn.resolve };
};

const codes = (box: RunningBox, session: string, message = later): unknown[] =>
  [
    box.command('queue.edit', { message, edited: { text: 'Late' } }, { to: session }),
    box.command('queue.remove', { message }, { to: session }),
    box.command('queue.now', { message }, { to: session }),
  ].map((id) => box.result(id)?.code);

const refused = ['not_possible', 'not_possible', 'not_possible'];

test('what waits can be edited, removed or sent now', async () => {
  const { box, session, ids, go } = await busy('one', 'two', 'three', 'four');
  const [one = '', two = '', three = ''] = ids;
  const to = { to: session };
  const done = [
    box.command('queue.edit', { message: one, edited: { text: 'better' } }, to),
    box.command('queue.remove', { message: two }, to),
    box.command('queue.now', { message: three }, to),
  ];
  expect(done.map((id) => box.result(id)?.state)).toEqual(['done', 'done', 'done']);
  const removed = box.bodies('queue', session).filter(({ status }) => status === 'removed');
  expect(removed).toMatchObject([{ id: two, message: null }]);
  // The turn that runs gets it.
  expect(texts(box, session)).toEqual(['first', 'three']);
  go();
  await box.turns(session, 4);
  expect(texts(box, session)).toEqual(['first', 'three', 'better', 'four']);
});

test('of an edited message nothing of the old one stays', async () => {
  const { box, session, ids } = await busy('one');
  const [message = ''] = ids;
  box.command('queue.edit', { message, edited: { text: 'better' } }, { to: session });
  expect(box.queue(session)[0]).toMatchObject({ id: message, mode: 'queue', status: 'waiting' });
  expect(box.queue(session)[0]?.message).toEqual({
    text: 'better',
    attachments: null,
    whole: null,
  });
});

test('an edit with a file, or cut short, is refused, and the message stays as it was', async () => {
  const { box, session, ids } = await busy('one');
  const [message = ''] = ids;
  const attachments = [{ id: later, name: 'a', size: 1 }];
  const edits = [
    { text: 'better', attachments },
    { text: 'better', whole: later },
  ].map((edited) => box.command('queue.edit', { message, edited }, { to: session }));
  expect(edits.map((id) => box.result(id)?.code)).toEqual(['unsupported', 'unsupported']);
  expect(box.queue(session)[0]?.message).toEqual({ text: 'one' });
});

test('one that the agent has, was removed or never came is too late for all of them', async () => {
  const { box, session, first, ids, go } = await busy('one');
  const [one = ''] = ids;
  expect(codes(box, session, first)).toEqual(refused);
  box.command('queue.remove', { message: one }, { to: session });
  expect(codes(box, session, one)).toEqual(refused);
  expect(codes(box, session)).toEqual(refused);
  go();
  await box.turns(session, 1);
  expect(codes(box, session, first)).toEqual(refused);
  expect(texts(box, session)).toEqual(['first']);
  expect(box.queue(session)).toEqual([]);
});

test('one that is held can be edited or removed, and all stays held', async () => {
  const { box, session, ids } = await busy('one', 'two');
  const [one = '', two = ''] = ids;
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  await box.turns(session, 1);
  box.command('queue.edit', { message: one, edited: { text: 'better' } }, { to: session });
  box.command('queue.remove', { message: two }, { to: session });
  box.sessions.look();
  expect(box.queue(session)).toMatchObject([{ id: one, status: 'held' }]);
  expect(texts(box, session)).toEqual(['first']);
});

test('"send now" on a held one lets go of all, and an older steer still goes before it', async () => {
  const { box, session } = await busy('one');
  box.send(session, 'steer', 'steer');
  const message = box.send(session, 'two');
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  await box.turns(session, 1);
  box.command('queue.now', { message }, { to: session });
  await box.turns(session, 3);
  // The agent had the steer before the Stop, and had not read it.
  expect(texts(box, session)).toEqual(['first', 'steer', 'steer', 'two', 'one']);
});

test('one that came back unread is as it was edited, and is given once', async () => {
  const hand = handAgent();
  const nothing = { read: new Set<string>(), doubtful: false };
  const box = await runningBox({ ...hand.agent, history: () => Promise.resolve(nothing) });
  const { session, id } = box.open('one');
  await hand.gave(1);
  hand.tell(opened);
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  hand.tell({ kind: 'message', id, state: 'dropped' }, {
    ...ended([]),
    how: 'stopped',
  } as AgentEvent);
  await box.turns(session, 1);
  box.command('queue.edit', { message: id, edited: { text: 'better' } }, { to: session });
  box.command('queue.now', { message: id }, { to: session });
  await hand.gave(2);
  expect(hand.given.map(({ text }) => text)).toEqual(['one', 'better']);
  hand.tell(opened, ended([id]));
  await box.turns(session, 2);
  expect(box.queue(session)).toEqual([]);
});

test('a turn that runs is not touched when the only message behind it is removed', async () => {
  const box = await runningBox(
    scriptedAgent(byText({ first: [say('I begin.'), { do: 'wait', until: never }] })),
  );
  const { session } = box.open('first');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.command('queue.remove', { message: box.send(session, 'two') }, { to: session });
  expect(box.state(session)).toMatchObject({ run: 'working', doing: 'turn' });
});

test('a box has no queue of its own', async () => {
  const box = await runningBox(scriptedAgent(() => []));
  expect(codes(box, BOX)).toEqual(refused);
});
