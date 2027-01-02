import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { payingBox, waits } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { Step } from '../agent/script.ts';

const { subscription, api, address, answer, pick, idOf } = signIns;
const WORK = '00000000-0000-4000-8000-000000000001';
const OTHER = 'org/other/subscription';
const own: Step = { do: 'say', text: 'My own turn.' };
const other = {
  ...subscription,
  account: { ...subscription.account, email: 'other@example.invalid' },
};

// One turn has ended, its work still runs, and by now another subscription is picked.
const working = async (
  next: string | null = OTHER,
  two: readonly Step[] = [],
): Promise<Awaited<ReturnType<typeof payingBox>> & { session: string; end: () => void }> => {
  const work = Promise.withResolvers<void>();
  const script = byText({
    one: [{ do: 'background', id: WORK, until: work.promise, reply: [own] }],
    two,
  });
  const paying = await payingBox(subscription, script);
  const { box } = paying;
  const { session } = box.open('one');
  await box.turns(session, 1);
  pick(box, next);
  box.sessions.look();
  expect(paying.running()).toBe(1);
  return { ...paying, session, end: work.resolve };
};

const accounts = (box: RunningBox, session: string): unknown[] =>
  box.bodies('turn.ended', session).map(({ account }) => account);

test('a subscription is kept while its work runs, and left once the agent heard of the end', async () => {
  const { box, session, running, end } = await working();
  expect(box.state(session)?.background).toHaveLength(1);
  end();
  // Nobody looks after this, and no message waits.
  await box.turns(session, 2);
  await box.until(() => running() === 0);
  expect(box.bodies('msg.agent', session)).toMatchObject([{ text: 'My own turn.' }]);
  expect(accounts(box, session)).toEqual([idOf(subscription), idOf(subscription)]);
  // Nothing was lost.
  expect(box.bodies('note', session)).toEqual([]);
});

test('so it is a while later, if the work ended and the agent says nothing of it', async () => {
  const { box, session, running, pass } = await working();
  box.command('task.stop', { task: WORK }, { to: session });
  await box.until(() => box.state(session)?.background === null);
  box.sessions.look();
  // It may still have to hear of it.
  expect(running()).toBe(1);
  pass(10_000);
  box.sessions.look();
  expect(running()).toBe(0);
  expect(box.bodies('note', session)).toEqual([]);
});

test.each([
  ['the old one is still signed in', subscription],
  ['the new one is signed in by now', other],
])('a message meanwhile runs on the old account, if %s', async (_, found) => {
  const { box, session, starts, finds, end } = await working(idOf(other));
  finds(found);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(accounts(box, session)).toEqual([idOf(subscription), idOf(subscription)]);
  expect(starts).toHaveLength(1);
  finds(other);
  end();
  await box.turns(session, 3);
  box.send(session, 'three');
  await box.turns(session, 4);
  expect(accounts(box, session)[3]).toBe(idOf(other));
  expect(starts).toHaveLength(2);
});

test('once it runs out it is not kept any more, and the chat says what was lost', async () => {
  const { box, session, running, finds } = await working(idOf(other), [
    { do: 'end-turn', as: { how: 'out', why: 'limit', reason: 'made up' } },
  ]);
  finds(other);
  box.send(session, 'two');
  await box.until(() => box.state(session)?.background === null);
  expect(running()).toBe(0);
  expect(box.bodies('note', session).at(-1)?.text).toContain(WORK);
  box.send(session, 'three');
  await box.turns(session, 3);
  expect(accounts(box, session)[2]).toBe(idOf(other));
});

test('nor is it kept once it was signed out', async () => {
  const { box, session, running } = await working(idOf(other));
  const account = idOf(subscription);
  box.store.append([{ kind: 'account.state', body: { account, signedIn: false, readAt: 0 } }]);
  box.sessions.look();
  expect(running()).toBe(0);
  expect(box.bodies('note', session).at(-1)?.text).toContain(WORK);
});

test('but it is, if only another account has taken its place on the box', async () => {
  const { box, session, running } = await working(idOf(other));
  const account = idOf(subscription);
  const gone = { account, signedIn: false, outUntil: 0, readAt: 0 };
  box.store.append([{ kind: 'account.state', body: gone }]);
  box.sessions.look();
  expect(running()).toBe(1);
  expect(box.state(session)?.background).toHaveLength(1);
});

test('a third account that is signed in by now is asked about, and nothing is sent', async () => {
  const { box, session, finds, running } = await working();
  finds(api);
  box.send(session, 'two');
  await waits(box, session, 'other_account');
  expect(accounts(box, session)).toHaveLength(1);
  // The work goes on.
  expect(running()).toBe(1);
});

test('an account that costs money for each turn may be picked meanwhile, and is not used yet', async () => {
  const { box, session, finds } = await working(idOf(api));
  finds(api);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(accounts(box, session)[1]).toBe(idOf(subscription));
});

test('an agent that has to start anew for another reason starts with the picked account', async () => {
  const { box, session, starts, finds } = await working(idOf(other));
  finds({ ...other, others: [address] });
  box.send(session, 'two');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 2);
  expect(starts).toHaveLength(2);
  expect(accounts(box, session)[1]).toBe(idOf(other));
});

test.each([
  ['the same is picked', idOf(subscription)],
  ['none is picked', null],
])('if %s, another one that is signed in by now is still asked about', async (_, next) => {
  const { box, session, finds } = await working(next);
  finds(other);
  box.send(session, 'two');
  await waits(box, session, 'other_account');
  expect(accounts(box, session)).toHaveLength(1);
});
