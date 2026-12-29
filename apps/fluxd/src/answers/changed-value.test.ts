import type { Requests } from '@flux/protocol';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { HandApp } from '../../test/hand-app.ts';

type Change = Requests['value.set']['params'];

const settle = (value: unknown, stamp: number | null = null): Change => ({
  kind: 'setting',
  stamp,
  body: { name: 'settle-after', value },
});
const mark = (of: string, name: string, value: unknown): Change => ({
  kind: 'session.mark',
  session: of,
  stamp: null,
  body: { name, value },
});
const notify = (value: object, stamp: number | null): Change => ({
  kind: 'setting',
  stamp,
  body: { name: 'notifications', value },
});
const set = (app: HandApp, change: Change): number =>
  app.parts('value.set', change).map(({ stamp }) => stamp)[0] ?? -1;

test('a value is in force once it is answered, with the stamp of the answer', async () => {
  const { store, greeted } = await answersWorld();
  const [app, other] = [greeted(), greeted()];
  const stamp = set(app, settle(5));
  expect(store.values('setting')).toMatchObject([{ stamp, body: settle(5).body }]);
  expect(other.live('entries')).toHaveLength(1);
});

test('a repeat is answered as before, and the same choice made again is a new one', async () => {
  const { store, greeted } = await answersWorld();
  const app = greeted();
  const stamp = set(app, settle(5));
  expect(set(app, settle(5))).toBe(stamp);
  expect(app.live('entries')).toHaveLength(1);
  expect(set(app, settle(5, stamp))).toBeGreaterThan(stamp);
  expect(store.values('setting')).toHaveLength(1);
});

test('one that is newer than what the app saw stands, and comes with the refusal', async () => {
  const { store, greeted } = await answersWorld();
  const app = greeted();
  const first = set(app, settle(5));
  set(app, settle(6, first));
  expect(app.refusal('value.set', settle(5, first))).toBe('newer');
  const [force] = store.values('setting');
  expect(app.frames.at(-1)).toMatchObject({ error: { entry: force?.text } });
  expect(force?.body.value).toBe(6);
});

test('an app that saw a newer one than this box has does not get the old one as its repeat', async () => {
  const { greeted } = await answersWorld();
  const app = greeted();
  const stamp = set(app, settle(5));
  expect(app.refusal('value.set', settle(5, stamp + 100))).toBe('newer');
});

test('values are told apart by their name, or their id, and by their session', async () => {
  const { box, store, append, session, greeted } = await answersWorld();
  const other = `${box.id}-other`;
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  append({ kind: 'session.created', session: other, body });
  const app = greeted();
  set(app, settle(5));
  set(app, { kind: 'setting', stamp: null, body: { name: 'send', value: 'queue' } });
  set(app, mark(session, 'title', 'One'));
  set(app, mark(other, 'title', 'Two'));
  set(app, mark(session, 'order', 5));
  const account = { name: 'Same name', type: 'api' };
  set(app, { kind: 'account', stamp: null, body: { id: 'a', ...account } });
  set(app, { kind: 'account', stamp: null, body: { id: 'b', ...account } });
  set(app, { kind: 'session.deleted', session, stamp: null, body: { deleted: true } });
  expect(store.values('setting')).toHaveLength(2);
  expect(store.values('session.mark')).toHaveLength(3);
  expect(store.values('account')).toHaveLength(2);
  expect(store.values('session.deleted', session)[0]?.body.deleted).toBe(true);
  expect(app.refusal('value.set', mark(session, 'title', 'Three'))).toBe('newer');
});

test('a change keeps what it does not name', async () => {
  const { store, greeted } = await answersWorld();
  const app = greeted();
  const stamp = set(app, notify({ idle: true, glow: 'green' }, null));
  const next = set(app, notify({ done: true }, stamp));
  const whole = { idle: true, glow: 'green', done: true };
  expect(store.values('setting')[0]?.body.value).toEqual(whole);
  // The app sends only what it changed, so that is what a repeat has too.
  expect(set(app, notify({ done: true }, stamp))).toBe(next);
});

test('when a session was put somewhere goes by the clock of the box, also in a repeat', async () => {
  const { store, session, greeted, setTime } = await answersWorld();
  const app = greeted();
  const value = { place: 'settled', until: null, at: 1 };
  const change: Change = {
    kind: 'session.mark',
    session,
    stamp: null,
    body: { name: 'place', value },
  };
  const stamp = set(app, change);
  setTime(1_500_000);
  expect(set(app, change)).toBe(stamp);
  const [force] = store.values('session.mark', session);
  expect(force?.body.value).toMatchObject({ place: 'settled', at: 1_000_000 });
});

test('what no box could read, and a session that is not there, are refused', async () => {
  const { box, store, greeted } = await answersWorld();
  const app = greeted();
  const strange = { kind: 'setting', stamp: null, body: { name: 'settle-after', value: 'x' } };
  expect(app.refusal('value.set', { ...strange, body: { value: 5 } })).toBe('bad_request');
  expect(app.refusal('value.set', { ...strange, kind: 'push.key' })).toBe('bad_request');
  const body = { deleted: true };
  const gone = { kind: 'session.deleted', session: `${box.id}-gone`, stamp: null, body };
  expect(app.refusal('value.set', gone)).toBe('not_found');
  expect(store.values('setting')).toEqual([]);
});
