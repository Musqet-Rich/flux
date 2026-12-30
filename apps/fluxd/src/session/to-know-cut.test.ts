import { expect, test } from 'vitest';

import { ended, handAgent } from '../../test/hand-agent.ts';
import { letKnow } from '../../test/let-know.ts';
import { runningBox } from '../../test/running-box.ts';
import type { AgentEvent } from '../agent/agent.ts';

const reads = (id: string): AgentEvent[] => [
  { kind: 'turn-opened', by: 'message' },
  { kind: 'message', id, state: 'read' },
  ended([id]),
];

// Its first turn is over, and then it was given "two" with a note in front.
const givenByHand = async (read: () => readonly string[]) => {
  const hand = handAgent({ stop: () => Promise.resolve() });
  const box = await runningBox({
    ...hand.agent,
    history: () => Promise.resolve({ read: new Set(read()), doubtful: false }),
  });
  const { session, id: first } = box.open('one');
  await hand.gave(1);
  hand.tell(...reads(first));
  const note = letKnow(box, session, 'Note.');
  const two = box.send(session, 'two');
  await hand.gave(2);
  return { hand, box, session, note, two };
};

const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };

test('if the agent dies before it read the message, it comes again with it', async () => {
  const { hand, box, session, note, two } = await givenByHand(() => ['earlier']);
  hand.tell({ kind: 'turn-opened', by: 'message' }, died);
  await hand.gave(3);
  hand.tell(...reads(two));
  await box.turns(session, 3);
  expect(hand.given.slice(1).map(({ text }) => text.match(/Note\./gu)?.length)).toEqual([1, 1]);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([
    [box.bodies('msg.user', session)[0]?.id],
    [],
    [note, two],
  ]);
  expect(box.store.toKnow(session)).toEqual([]);
});

test('if it had read the message, it had read that too', async () => {
  const known: string[] = ['earlier'];
  const { hand, box, session, note, two } = await givenByHand(() => known);
  known.push(two);
  hand.tell({ kind: 'turn-opened', by: 'message' }, died);
  await box.until(() => box.bodies('turn.ended', session).length === 2);
  expect(box.bodies('turn.ended', session)[1]?.read).toEqual([note, two]);
  expect(box.store.toKnow(session)).toEqual([]);
});

test('stopped before it was read, the message is held and it is not', async () => {
  const { hand, box, session, note, two } = await givenByHand(() => ['earlier']);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  hand.tell(died);
  await box.turns(session, 2);
  expect(box.queue(session)).toMatchObject([{ id: two, status: 'held', mode: 'steer' }]);
  expect(box.store.toKnow(session)).toMatchObject([
    { body: { id: note, status: 'waiting', mode: 'queue', onlyToKnow: true } },
  ]);
});
