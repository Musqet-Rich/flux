import { expect, test } from 'vitest';

import { type PayingBox, payingBox, waits } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { Script } from '../agent/script.ts';

// How often fluxd has the agent carry on by itself if the service fails and that may cost money
// (5-accounts, 3.4).

const { subscription, api, key, and, answer, pick, idOf } = signIns;
type RunningBox = PayingBox['box'];
const MINUTE = 60_000;

// Lets the service fail this many turns, one after the other.
const failing = async (
  { box, pass }: Pick<PayingBox, 'box' | 'pass'>,
  session: string,
  most: number,
): Promise<void> => {
  const go = async (count: number): Promise<void> => {
    await box.turns(session, count);
    pass(5 * MINUTE);
    box.sessions.look();
    if (count < most) await go(count + 1);
  };
  await go(1);
};
// An agent whose turns all end so.
const always = (): { script: Script; given: string[] } => {
  const given: string[] = [];
  const script: Script = (messages) => {
    given.push(...messages.map(({ text }) => text));
    return [{ do: 'end-turn', as: { how: 'out', why: 'service', reason: 'Out of reach.' } }];
  };
  return { script, given };
};

test.each([
  [
    'an API account',
    api,
    'no_account',
    (box: RunningBox): void => {
      pick(box, idOf(api));
    },
  ],
  [
    'a key',
    and(key),
    'sign_in',
    (box: RunningBox, session: string): void => {
      answer(box, session, 'use');
    },
  ],
] as const)('the service is not tried for ever with %s', async (_, found, why, agree) => {
  const { script, given } = always();
  const { box, pass } = await payingBox(found, script);
  const { session } = box.open('hello');
  await waits(box, session, why);
  agree(box, session);
  box.sessions.look();
  await failing({ box, pass }, session, 3);
  pass(60 * MINUTE);
  box.sessions.look();
  await box.sessions.close();
  expect(given).toHaveLength(3);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'service' });
  expect(box.queue(session)).toEqual([]);
  const notes = box.bodies('note', session).map(({ text }) => text);
  expect(notes.at(-1)).toContain('does not try again by itself');
});

test('with a subscription it goes on trying', async () => {
  const { script, given } = always();
  const { box, pass } = await payingBox(subscription, script);
  const { session } = box.open('hello');
  await failing({ box, pass }, session, 4);
  await box.turns(session, 5);
  expect(given).toHaveLength(5);
});

test('told to go on, it tries that often once more', async () => {
  const { script } = always();
  const { box, pass } = await payingBox(api, script);
  const { session } = box.open('hello');
  await waits(box, session, 'no_account');
  pick(box, idOf(api));
  box.sessions.look();
  await failing({ box, pass }, session, 3);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 4);
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
});
