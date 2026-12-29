import type { Message } from '@flux/protocol';
import { expect, test } from 'vitest';

import { aFile, putFile } from '../../test/a-file.ts';
import { type PayingBox, payingBox, waits } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { SignInFound } from '../agent/agent.ts';
import type { Script } from '../agent/script.ts';

// A message that waits for its files cannot go, so work that was cut does not wait for it
// (5-accounts, 3.4).

const { subscription, api, pick, idOf } = signIns;
const MINUTE = 60_000;
const file = aFile('abc');
const late: Message = { text: 'late', attachments: [file.named] };
const carryOn = expect.stringContaining('carry on');

interface World extends Pick<PayingBox, 'box'> {
  readonly session: string;
  // What the agent was given, by the first line of each.
  readonly given: string[];
  readonly send: (message: Message) => string;
  // Until so many turns are over, and five minutes more.
  readonly after: (turns: number) => Promise<void>;
  readonly waiting: () => unknown[];
}

// The service ends the first turns of a session, this many. Its first runs until `goes`.
const world = async (
  fails: number,
  found: SignInFound = subscription,
): Promise<World & { goes: () => void }> => {
  const given: string[] = [];
  const first = Promise.withResolvers<void>();
  const script: Script = (messages) => {
    given.push(...messages.map(({ text }) => text.split('\n')[0] ?? ''));
    const isOut = given.length <= fails;
    return [
      { do: 'wait', until: first.promise },
      ...(isOut
        ? [
            {
              do: 'end-turn',
              as: { how: 'out', why: 'service', reason: 'Out of reach.' },
            } as const,
          ]
        : []),
    ];
  };
  const { box, pass } = await payingBox(found, script);
  const { session } = box.open('hello');
  return {
    box,
    session,
    given,
    goes: () => {
      first.resolve();
    },
    send: (message) => box.command('session.send', { message, mode: 'queue' }, { to: session }),
    after: async (turns) => {
      await box.turns(session, turns);
      pass(5 * MINUTE);
      box.sessions.look();
    },
    waiting: () =>
      box.queue(session).map(({ from, message }) => (from === 'flux' ? 'carry on' : message?.text)),
  };
};

test('the agent carries on while a message waits for its file', async () => {
  const { box, session, given, send, after, goes, waiting } = await world(1);
  await box.running(session);
  send(late);
  goes();
  await box.turns(session, 1);
  expect(waiting()).toEqual(expect.arrayContaining(['late', 'carry on']));
  await after(1);
  await box.turns(session, 2);
  expect(given).toEqual(['hello', carryOn]);
  putFile(box.attachments, file);
  box.sessions.look();
  await box.turns(session, 3);
  expect(given).toEqual(['hello', carryOn, 'late']);
});

test('one that comes later goes in place of "carry on" only if its files are here', async () => {
  const { box, session, send, goes, waiting } = await world(1);
  goes();
  await box.turns(session, 1);
  const id = send(late);
  expect(waiting()).toEqual(expect.arrayContaining(['late', 'carry on']));
  box.command('queue.remove', { message: id }, { to: session });
  putFile(box.attachments, file);
  send(late);
  expect(waiting()).toEqual(['late']);
});

test('work that may cost money is not tried for ever because of it, and "Go on" goes on', async () => {
  const { box, session, given, send, after, goes, waiting } = await world(3, api);
  await waits(box, session, 'no_account');
  pick(box, idOf(api));
  box.sessions.look();
  await box.running(session);
  send(late);
  goes();
  await after(1);
  await after(2);
  await after(3);
  expect(given).toHaveLength(3);
  expect(waiting()).toEqual(['late']);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'service' });
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 4);
  expect(given).toEqual(['hello', carryOn, carryOn, carryOn]);
  expect(waiting()).toEqual(['late']);
});
