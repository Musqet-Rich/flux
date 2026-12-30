import { expect, test } from 'vitest';

import { managedIn, type ManagedIn, obeys } from '../../test/managed-in.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

interface World extends ManagedIn {
  readonly box: RunningBox;
  // Its manager wants it closed. Gives back what came of that so far.
  readonly close: () => string | undefined;
  // Where it was put, the latest last.
  readonly places: () => unknown[];
}

const world = async (): Promise<World> => {
  const box = await runningBox(scriptedAgent(obeys));
  const managed = managedIn(box);
  const { session, lead } = managed;
  return {
    ...managed,
    box,
    close: () => {
      const by = { to: session, by: `session:${lead}`, term: 1 };
      const result = box.result(box.command('session.update', { closed: true }, by));
      return result?.code ?? result?.state;
    },
    places: () =>
      box
        .bodies('session.mark', session)
        .filter(({ name }) => name === 'place')
        .map(({ value }) => value),
  };
};

test('three failures in a row are for the operator to look at, by the report that Flux wrote', async () => {
  const { orderAll, told, close, places } = await world();
  await orderAll('fail', 'fail', 'fail');
  expect(told().at(-1)).toBe('failed_again operator');
  expect(close()).toBe('needs_somebody');
  expect(places()).toEqual([]);
  await orderAll('fine', 'fail');
  expect(told().at(-1)).toBe('failed manager');
  expect(close()).not.toBe('needs_somebody');
  expect(places()).toMatchObject([{ place: 'settled' }]);
});

test('one that its agent is only to know does not keep it open, and stays unread', async () => {
  const { box, session, lead, orderAll, close, places } = await world();
  await orderAll('fine');
  box.command(
    'session.send',
    { message: { text: 'The port is 1.' }, mode: 'queue', onlyToKnow: true },
    { to: session, by: `session:${lead}`, term: 1 },
  );
  expect(box.store.toKnow(session)).toHaveLength(1);
  expect(close()).not.toBe('messages_wait');
  expect(places()).toMatchObject([{ place: 'settled' }]);
  expect(box.bodies('msg.user', session).map(({ text }) => text)).toEqual(['fine']);
});

test('closing it is reported by nobody, and what was reported before stays', async () => {
  const { box, session, begin, stops, told, close, places } = await world();
  await begin('wait');
  expect(close()).toBe('in_turn');
  stops.lead();
  await box.turns(session, 1);
  expect(told()).toEqual(['stopped none']);
  close();
  await box.until(() => box.bodies('command.result').at(-1)?.state === 'done');
  expect(places()).toMatchObject([{ place: 'settled' }]);
  expect(told()).toEqual(['stopped none']);
});
