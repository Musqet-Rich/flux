import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { person } from '../../test/people.ts';
import type { Draft } from '../log/log-store.ts';
import { logs } from '../log/test/logs.ts';

const day = 24 * 60 * 60 * 1000;

test('a session that was only opened has a row', async () => {
  const { box, session, greeted } = await answersWorld();
  const app = greeted();
  const [plain] = app.parts('sessions.list', {}).flatMap(({ sessions }) => sessions);
  expect(plain).toMatchObject({
    session,
    agent: 'claude',
    title: 'A title',
    owner: box.id,
    term: 1,
    state: null,
    queued: 0,
    active: 1_000_000,
    deleted: null,
    stamps: {},
  });
});

test('a row holds what the box knows of the session, and the stamps of what can be set', async () => {
  const { session, append, greeted, setTime, store } = await answersWorld();
  const app = greeted();
  setTime(2_000_000);
  const state = { run: 'working', doing: 'turn' };
  const waits = { id: 'm1', from: 'operator', mode: 'queue', status: 'waiting' };
  append(
    { kind: 'session.state', session, term: 1, body: state },
    { kind: 'queue', session, term: 1, body: { ...waits, message: { text: 'x' } } },
    { kind: 'msg.agent', session, term: 1, body: { turn: 't', text: 'x' } },
    { kind: 'session.mark', session, body: { name: 'title', value: 'Another' } },
    { kind: 'session.mark', session, body: { name: 'place', value: { place: 'snoozed' } } },
    { kind: 'session.mark', session, body: { name: 'order', value: 7 } },
    { kind: 'session.mark', session, body: { name: 'seen', value: 't' } },
    { kind: 'session.deleted', session, body: { deleted: true } },
  );
  const [row] = app.parts('sessions.list', {}).flatMap(({ sessions }) => sessions);
  const count: unknown = expect.any(Number);
  expect(row).toMatchObject({
    title: 'Another',
    place: { place: 'snoozed' },
    order: 7,
    seen: 't',
    state,
    queued: 1,
    active: 2_000_000,
    deleted: 2_000_000,
    stamps: { title: count, place: count, order: count, seen: count, deleted: count },
  });
  const title = store.values('session.mark').find(({ body }) => body.name === 'title');
  expect(row?.stamps?.title).toBe(title?.stamp);
  append(
    { kind: 'session.mark', session, body: { name: 'title', value: null } },
    { kind: 'session.deleted', session, body: { deleted: false } },
  );
  const [back] = app.parts('sessions.list', {}).flatMap(({ sessions }) => sessions);
  expect(back).toMatchObject({ title: 'A title', deleted: null, stamps: { deleted: count } });
});

test('who took a session over is its owner, and times are by our clock', async () => {
  const { box, greeted, store } = await answersWorld();
  const other = await person();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  // Its clock is ahead by this much.
  store.met(other.id, 1_000_000 + 60_000);
  const by = logs.writer(other.id);
  const theirs = `${other.id}-two`;
  const created = { agent: 'claude', title: 'Theirs', message: { text: 'x' } };
  const at = { session: theirs, time: 1_060_000 };
  logs.give(store, by.text('session.created', created, at));
  logs.give(store, by.text('session.deleted', { deleted: true }, at));
  const position = { log: by.log, seq: 1 };
  store.append([
    {
      kind: 'session.owner',
      session: theirs,
      term: 2,
      body: { box: box.id, how: 'taken', position },
    },
  ]);
  const rows = greeted().parts('sessions.list', {});
  const row = rows.flatMap(({ sessions }) => sessions).find((one) => one.session === theirs);
  expect(row).toMatchObject({ owner: box.id, term: 2, deleted: 1_000_000, active: 1_000_000 });
});

test('what was settled by hand leaves the list after 30 days, unless something happened', async () => {
  const { box, session: opened, append, greeted, setTime } = await answersWorld();
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  const names = ['settled', 'busy', 'waits', 'normal', 'late'].map((name) => `${box.id}-${name}`);
  const [settled = '', busy = '', waits = '', normal = '', late = ''] = names;
  const place = { place: 'settled', at: 1_000_000 };
  append(
    ...names.map((session) => ({ kind: 'session.created' as const, session, body })),
    ...[settled, busy, waits].map((session) => ({
      kind: 'session.mark' as const,
      session,
      body: { name: 'place', value: place },
    })),
    {
      kind: 'queue',
      session: waits,
      term: 1,
      body: { id: 'm', from: 'operator', mode: 'queue', status: 'held', message: { text: 'x' } },
    },
  );
  const app = greeted();
  const listed = (): string[] =>
    app
      .parts('sessions.list', {})
      .flatMap(({ sessions }) => sessions.map(({ session }) => session))
      .filter((one) => one !== opened)
      .toSorted();
  setTime(1_000_000 + 30 * day);
  expect(listed()).toEqual(names.toSorted());
  append({ kind: 'msg.agent', session: busy, term: 1, body: { turn: 't', text: 'x' } });
  // Nothing happened in it for as long, but it was settled only now.
  const settledNow = { place: 'settled', at: 2_000_000 };
  append({
    kind: 'session.mark',
    session: late,
    body: { name: 'place', value: settledNow },
  });
  setTime(1_000_001 + 30 * day);
  expect(listed()).toEqual([busy, late, normal, waits].toSorted());
});

test('a deleted one is in the list for as long as it can be brought back', async () => {
  const { session, append, greeted, setTime } = await answersWorld();
  // It was settled long before.
  const place = { place: 'settled', at: 1_000_000 };
  append({ kind: 'session.mark', session, body: { name: 'place', value: place } });
  setTime(40 * day);
  append({ kind: 'session.deleted', session, body: { deleted: true } });
  const app = greeted();
  const listed = (): number => app.parts('sessions.list', {}).flatMap((one) => one.sessions).length;
  setTime(47 * day - 1);
  expect(listed()).toBe(1);
  setTime(47 * day);
  expect(listed()).toBe(0);
});

test('a row has the question that its last turn ended with, for as long as it waits', async () => {
  const { session, append, greeted } = await answersWorld();
  const app = greeted();
  const asks = (): unknown =>
    app.parts('sessions.list', {}).flatMap(({ sessions }) => sessions)[0]?.asks;
  const says = (text: string): Draft => ({
    kind: 'msg.agent',
    session,
    term: 1,
    body: { turn: 't', text },
  });
  const stands = (run: string, why: string | null): Draft => ({
    kind: 'session.state',
    session,
    term: 1,
    body: { run, doing: 'none', why },
  });
  append(says('Is this the one? It is.'), says('Done. Shall I push it?'));
  expect(asks()).toBeUndefined();
  append(stands('needs_you', 'question'));
  expect(asks()).toBe('Shall I push it?');
  append(stands('needs_you', 'failed'));
  expect(asks()).toBeUndefined();
  // A card with buttons, and no question in the words.
  append(says('Choose one.'), stands('needs_you', 'question'));
  expect(asks()).toBeUndefined();
});

// A session that was settled so long ago that the list leaves it out, and an app.
const longAgo = async () => {
  const world = await answersWorld();
  const { box, append, greeted, setTime } = world;
  const session = `${box.id}-old`;
  const body = { agent: 'claude', title: 'Old', message: { text: 'x' } };
  const place = { place: 'settled', at: 1_000_000 };
  append(
    { kind: 'session.created', session, body },
    { kind: 'session.mark', session, body: { name: 'place', value: place } },
  );
  setTime(1_000_001 + 30 * day);
  const app = greeted();
  const open = (one: string): unknown => app.parts('session.page', { session: one, seen: {} });
  return { ...world, world, old: session, place, app, open };
};

test('who opens a session that the list leaves out is given its line, and nothing changes', async () => {
  const { app, old, place, open, session, store } = await longAgo();
  const before = store.last(store.log);
  open(session);
  expect(app.live('session')).toEqual([]);
  open(old);
  expect(app.live('session')).toMatchObject([{ session: old, place, unlisted: true }]);
  // Only an app that opens it hears of it, and only the end of a chat opens it.
  app.parts('session.page', { session: old, seen: {}, before: { log: store.log, seq: before } });
  expect(app.live('session')).toHaveLength(1);
  expect(store.last(store.log)).toBe(before);
  const listed = app.parts('sessions.list', {}).flatMap(({ sessions }) => sessions);
  expect(listed).toMatchObject([{ session }]);
  expect(listed[0]).not.toHaveProperty('unlisted');
});

test('its line says that it is left out until something happens in it', async () => {
  const { app, append, old } = await longAgo();
  const lineAfter = (draft: Parameters<typeof append>[0]): unknown => {
    append(draft);
    return app.live('session').at(-1);
  };
  const title = { name: 'title', value: 'Older' } as const;
  expect(lineAfter({ kind: 'session.mark', session: old, body: title })).toMatchObject({
    title: 'Older',
    unlisted: true,
  });
  const said = { turn: 't', text: 'x' };
  expect(lineAfter({ kind: 'msg.agent', session: old, term: 1, body: said })).not.toHaveProperty(
    'unlisted',
  );
});

test('one that was deleted is in the list, so that it can be brought back, however old it is', async () => {
  const { app, append, old, session } = await longAgo();
  append({ kind: 'session.deleted', session: old, body: { deleted: true } });
  const deleted: unknown = expect.any(Number);
  expect(app.live('session').at(-1)).toMatchObject({ session: old, deleted });
  expect(app.live('session').at(-1)).not.toHaveProperty('unlisted');
  const listed = app.parts('sessions.list', {}).flatMap(({ sessions }) => sessions);
  expect(listed.map((row) => row.session).toSorted()).toEqual([old, session].toSorted());
});

test('the line of one that was deleted is not sent, also if that comes while the page is sent', async () => {
  const { app: opener, append, old, open, world } = await longAgo();
  const slow = world.app({ isHeld: true });
  slow.hello();
  slow.request('sessions.list', {});
  slow.request('session.page', { session: old, seen: {} });
  append({ kind: 'session.deleted', session: old, body: { deleted: true } });
  slow.left();
  slow.left();
  const deleted: unknown = expect.any(Number);
  // That it was deleted is told, as of any session. Nothing says afterwards that it was not.
  expect(slow.live('session')).toMatchObject([{ session: old, deleted }]);
  const told = opener.live('session').length;
  open(old);
  expect(opener.live('session')).toHaveLength(told);
});

test('the values in force come once, and nothing of sessions or of notifications', async () => {
  const { box, session, append, greeted, setTime } = await answersWorld();
  const other = await person();
  const small = await person();
  const phone = await person();
  const gone = await person();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  await box.members.add({ key: small.key, type: 'limited', name: undefined });
  await box.members.add({ key: phone.key, type: 'app', name: undefined });
  await box.members.add({ key: gone.key, type: 'full', name: undefined });
  box.members.remove(gone.id);
  const readAt = 5;
  append(
    { kind: 'setting', body: { name: 'send', value: 'queue' } },
    { kind: 'setting', body: { name: 'send', value: 'steer' } },
    { kind: 'account', body: { id: 'a', name: 'An account', type: 'api' } },
    { kind: 'account.state', body: { account: 'a', signedIn: true, readAt } },
    { kind: 'account.using', body: { account: 'a' } },
    { kind: 'push.key', body: { public: 'p', private: 'q' } },
    { kind: 'push.target', body: { app: phone.id, target: null } },
    { kind: 'session.mark', session, body: { name: 'order', value: 7 } },
  );
  setTime(3_000_000);
  const values = greeted().parts('values.list', {});
  expect(logs.bodies(values.flatMap(({ entries }) => entries))).toEqual([
    { name: 'send', value: 'steer' },
    { version: '3.0.0', features: ['x'] },
    { id: 'a', name: 'An account', type: 'api' },
    { account: 'a', signedIn: true, readAt },
    { account: 'a' },
  ]);
  expect(values.flatMap(({ boxes }) => boxes)).toEqual([
    { box: box.id, awake: true, last: 3_000_000 },
    { box: other.id, awake: false },
    { box: small.id, awake: false },
  ]);
});

test('a long list comes in parts', async () => {
  const { box, greeted, store } = await answersWorld();
  const features = Array.from({ length: 1600 }, (_one, at) => `${'x'.repeat(56)}${at}`);
  const others = await Promise.all([person(), person(), person(), person()]);
  for (const { key } of others) {
    // eslint-disable-next-line no-await-in-loop -- one member at a time
    await box.members.add({ key, type: 'full', name: undefined });
  }
  for (const { id } of others) {
    logs.give(store, logs.writer(id).text('box.info', { version: '3.0.0', features }));
  }
  const parts = greeted().parts('values.list', {});
  expect(parts.map(({ boxes }) => boxes.length)).toEqual([5, 0]);
  expect(parts.flatMap(({ entries }) => entries)).toHaveLength(5);
});
