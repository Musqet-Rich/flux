import { expect, test } from 'vitest';

import { letKnow } from '../../test/let-know.ts';
import { payingBox, waits } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const { api, key, and, subscription } = signIns;
const { email: _email, ...nameless } = subscription.account;

test.each([
  ['a sign-in that was found', and(key), 'sign_in'],
  ['an account', api, 'no_account'],
  [
    'a word on an account nobody can tell from others',
    { ...subscription, account: nameless },
    'other_account',
  ],
  ['an agent that says who is signed in', 'no answer', 'no_answer'],
] as const)(
  'a session waits for %s no more once its only message is removed',
  async (_, found, why) => {
    const { box } = await payingBox(found);
    const { session, id } = box.open('one');
    await waits(box, session, why);
    const second = box.send(session, 'two');
    box.command('queue.remove', { message: second }, { to: session });
    expect(box.state(session)?.why).toBe(why);
    box.command('queue.remove', { message: id }, { to: session });
    const over = { run: 'finished', why: null, doing: 'none', foundSignIns: null };
    expect(box.state(session)).toMatchObject(over);
  },
);

test('one that is only to be known is removed, and the message still waits for an account', async () => {
  const { box } = await payingBox(api);
  const { session } = box.open('one');
  await waits(box, session, 'no_account');
  const message = letKnow(box, session, 'Note.');
  const before = box.state(session);
  box.command('queue.remove', { message }, { to: session });
  expect(box.store.toKnow(session)).toEqual([]);
  expect(box.state(session)).toEqual(before);
});

test('a turn that ran out still waits for an account when a message is removed', async () => {
  const out = { how: 'out', why: 'limit', reason: 'made up' } as const;
  const { box } = await payingBox(subscription, () => [{ do: 'end-turn', as: out }]);
  const { session } = box.open('one');
  await box.turns(session, 1);
  const before = box.state(session);
  box.command('queue.remove', { message: box.send(session, 'two') }, { to: session });
  expect(before?.run).toBe('waiting_for_account');
  expect(box.state(session)).toMatchObject({ run: before?.run, why: before?.why });
});

test('one that needs the person for another reason still does when a message is removed', async () => {
  const failed = { how: 'failed', why: 'other', reason: 'made up' } as const;
  const box = await runningBox(scriptedAgent(() => [{ do: 'end-turn', as: failed }]));
  const { session } = box.open('one');
  await box.turns(session, 1);
  const failure = { run: 'needs_you', why: 'failed' };
  expect(box.state(session)).toMatchObject(failure);
  const message = box.send(session, 'two');
  box.command('queue.remove', { message }, { to: session });
  expect(box.state(session)).toMatchObject(failure);
});

test('"send now" has a session that waits for an account look again', async () => {
  const { box, looks } = await payingBox(api);
  const { session, id } = box.open('one');
  await waits(box, session, 'no_account');
  box.sessions.look();
  expect(looks()).toBe(1);
  box.command('queue.now', { message: id }, { to: session });
  expect(looks()).toBe(2);
});
