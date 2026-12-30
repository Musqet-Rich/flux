// @full-writes
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { payingBox, waits } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const { subscription, api, nobody, key, repoKey, cloud, address, headers, managed } = signIns;
const { and, answer, pick } = signIns;
const MINUTE = 60_000;

test('who would pay is looked at before every turn, and written with it', async () => {
  const { box, looks, starts } = await payingBox(subscription);
  const { session } = box.open('one');
  await box.turns(session, 1);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(looks()).toBe(2);
  expect(starts).toMatchObject([{ agreed: { beside: [] } }]);
  const id = signIns.idOf(subscription);
  expect(box.bodies('turn.ended', session).map(({ account }) => account)).toEqual([id, id]);
  expect(box.bodies('account')).toEqual([
    { id, name: 'operator@example.invalid', type: 'subscription' },
  ]);
  expect(box.bodies('account.using')).toEqual([{ account: id }]);
  expect(box.bodies('account.state')).toMatchObject([{ account: id, signedIn: true }]);
});

test.each([
  ['a key in the environment', key, 'environment'],
  ['a key of the repo', repoKey, '/work/settings.json'],
  ['a cloud', cloud, '/work/settings.json'],
  ['a server address', address, '/work/settings.json'],
  ['managed settings', managed, '/managed.json'],
])('with %s nothing is sent until the person said so', async (_, found, place) => {
  const { box, starts } = await payingBox(and(found));
  const { session, id } = box.open('hello');
  await waits(box, session, 'sign_in');
  expect(box.state(session)).toMatchObject({
    run: 'needs_you',
    foundSignIns: [{ name: found.name, place, from: found.from }],
  });
  expect(starts).toEqual([]);
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'finished', read: [id] }]);
  expect(box.state(session)?.foundSignIns).toBeNull();
});

test('a key the person agreed to pays, and the account in use stays as it was', async () => {
  const { box, starts } = await payingBox(and(key, address));
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  const id = box.state(session)?.foundSignIns?.[0]?.id;
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  expect(starts).toMatchObject([{ agreed: { pays: key, beside: [address] } }]);
  expect(box.bodies('turn.ended', session)[0]?.account).toBe(`${BOX}.${id}`);
  expect(box.bodies('account.using')).toEqual([]);
});

test('with the picked account chosen, the agent starts without the key', async () => {
  const { box, starts } = await payingBox(and(key));
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  answer(box, session, 'picked');
  box.sessions.look();
  await box.turns(session, 1);
  expect(starts[0]?.agreed).toEqual({ beside: [] });
  expect(box.bodies('turn.ended', session)[0]?.account).toBe(signIns.idOf(subscription));
});

test('an answer holds for that name, place and address, and for nothing else', async () => {
  const { box, finds, starts } = await payingBox(and(address));
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  finds(and({ ...address, hash: 'cd'.repeat(32) }));
  box.send(session, 'two');
  await waits(box, session, 'sign_in');
  finds(and({ ...address, file: '/other.json' }));
  box.command('session.continue', {}, { to: session });
  await box.until(() => box.state(session)?.foundSignIns?.[0]?.place === '/other.json');
  finds(and(address));
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 2);
  expect(starts).toHaveLength(1);
});

test('headers that come to carry a sign-in are asked about again, and then pay', async () => {
  const { box, finds } = await payingBox(and(headers));
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  finds(and({ ...headers, carriesSignIn: true }));
  box.send(session, 'two');
  await waits(box, session, 'sign_in');
  const [asked] = answer(box, session, 'use');
  expect(asked).toMatchObject({ name: headers.name, carriesSignIn: true });
  box.sessions.look();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).map(({ account }) => account)).toEqual([
    signIns.idOf(subscription),
    `${BOX}.${asked?.id}`,
  ]);
});

test('why a session waits is told as soon as it can be written', async () => {
  const disk = fullDisk((kinds) => kinds.join() === 'session.state');
  const agent = scriptedAgent(() => [], { signIn: () => and(key) });
  const box = await runningBox(agent, { around: disk.around });
  const { session } = box.open('hello');
  await box.until(() => box.troubles.length > 0);
  disk.full = false;
  box.sessions.look();
  await waits(box, session, 'sign_in');
  expect(box.state(session)?.run).toBe('needs_you');
});

test('an address that nobody could tell from another one cannot be agreed to', async () => {
  const { hash: _, ...unsafe } = address;
  const { box } = await payingBox(and(unsafe));
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  expect(box.state(session)?.foundSignIns).toMatchObject([{ address: { hash: null } }]);
  expect(() => {
    answer(box, session, 'use');
  }).toThrow('senseless');
});

test.each([
  ['two that would pay', [key, cloud], 2],
  ['the same name in a place not agreed to', [repoKey, key], 2],
])('of %s only one can be agreed to', async (_, others, count) => {
  const { box, starts, looks } = await payingBox(and(...others));
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.command('session.continue', {}, { to: session });
  await box.until(() => looks() === 2);
  await box.sessions.close();
  expect(box.state(session)?.foundSignIns).toHaveLength(count);
  expect(starts).toEqual([]);
});

test('at most 20 are asked about at once', async () => {
  const many = Array.from({ length: 25 }, (_, at) => ({ ...cloud, name: `CLOUD_${at}` }));
  const { box } = await payingBox(and(...many));
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  expect(box.state(session)?.foundSignIns).toHaveLength(20);
});

test('a session that waits is looked at again only when it can help', async () => {
  const { box, looks, pass } = await payingBox(and(key));
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  const before = box.written(session).length;
  box.sessions.look();
  expect(looks()).toBe(1);
  pass(5 * MINUTE);
  box.sessions.look();
  expect(looks()).toBe(2);
  await box.sessions.close();
  // Nothing new was found, so nothing is written.
  expect(box.written(session)).toHaveLength(before);
});

test('an agent that does not say who is signed in is not started', async () => {
  const { box, starts, finds } = await payingBox('no answer');
  const { session } = box.open('hello');
  await waits(box, session, 'no_answer');
  expect(box.state(session)?.run).toBe('needs_you');
  expect(box.bodies('note', session)).toEqual([]);
  expect(starts).toEqual([]);
  finds(subscription);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 1);
});

test('settings that cannot be read are named', async () => {
  const error = new Error('made up');
  const agent = { ...scriptedAgent(() => []), signIn: () => Promise.reject(error) };
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await waits(box, session, 'no_answer');
  expect(box.bodies('note', session)).toEqual([{ text: error.message }]);
});

test('nobody signed in: the session waits for an account', async () => {
  const { box, finds } = await payingBox(subscription);
  const { session } = box.open('one');
  await box.turns(session, 1);
  finds(nobody);
  box.send(session, 'two');
  await waits(box, session, 'no_account');
  expect(box.state(session)?.run).toBe('waiting_for_account');
  expect(box.store.values('account.state')[0]?.body.signedIn).toBe(false);
  finds(subscription);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 2);
  expect(box.store.values('account.state')[0]?.body.signedIn).toBe(true);
});

test('an account that costs money for each turn is used only once the person picked it', async () => {
  const { box, starts } = await payingBox(api);
  const { session } = box.open('hello');
  await waits(box, session, 'no_account');
  const id = signIns.idOf(api);
  // The app can offer it now.
  expect(box.bodies('account')).toMatchObject([{ id, type: 'api' }]);
  expect(box.bodies('account.using')).toEqual([]);
  expect(starts).toEqual([]);
  pick(box, id);
  box.sessions.look();
  await box.turns(session, 1);
  expect(box.bodies('account.using')).toEqual([{ account: id }]);
});

test.each([
  [
    'the one that was picked',
    (box: RunningBox): void => {
      pick(box, 'org/other/subscription');
    },
  ],
  [
    'the one in use',
    (box: RunningBox): void => {
      box.store.append([{ kind: 'account.using', body: { account: 'org/other/subscription' } }]);
    },
  ],
])('an account that is not %s is not used', async (_, before) => {
  const { box, starts } = await payingBox(subscription);
  before(box);
  const { session } = box.open('hello');
  await waits(box, session, 'other_account');
  expect(box.state(session)?.run).toBe('needs_you');
  expect(starts).toEqual([]);
});
