import { handshake, limits, rcFormat } from '@flux/protocol';
import { expect, test } from 'vitest';

import { besideLog } from '../../test/beside-log.ts';
import type { DoorWorld } from '../../test/door-world.ts';
import { doorWorld } from '../../test/door-world.ts';
import type { Visitor } from '../../test/hand-room.ts';
import { drafts } from '../../test/drafts.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { Serve } from '../connection/member-line.ts';
import type { LogStore } from '../log/log-store.ts';
import { Answers } from './answers.ts';

// The whole way: sealed frames in, and sealed frames out.

const nobody: Serve = () => ({ frame: () => {}, gone: () => {} });

interface Reader extends Pick<DoorWorld, 'warnings' | 'jam' | 'free'> {
  app: Visitor;
  // Removes the member that this app is.
  remove: () => void;
  store: LogStore;
  session: string;
  // Calls the box as a limited member, and gives what comes of it.
  limited: (asks: object) => Promise<{ got: number; isDropped: boolean }>;
}

// An app that has said hello to a box with one session, in which this is written.
const reader = async (write: (store: LogStore, session: string) => void): Promise<Reader> => {
  let serve = nobody;
  const world = await doorWorld({ serve: (line) => serve(line) });
  const { box, door, member, visit, warnings, warn, jam, free } = world;
  const { store } = box.log;
  const session = `${box.id}-one`;
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  store.append([{ kind: 'session.created', session, body }]);
  write(store, session);
  const own = { self: box.id, store, members: box.members, ...besideLog(await tempFolder()) };
  const rest = { ...own, now: () => 1000, warn };
  ({ serve } = new Answers({ ...rest, version: '3.0.0', features: [] }));
  const who = await member();
  const app = visit(who);
  await app.greet();
  await app.read();
  const hello = { type: 'hello', version: '3.0.0', features: [], clock: 1, rcFormat };
  await app.data(await app.seal(hello));
  const remove = (): void => {
    door.pass(box.members.remove(who.id));
  };
  const limited: Reader['limited'] = async (asks) => {
    const small = await member('limited');
    const guest = visit(small);
    const { hello: call } = await handshake.call(small.pair, box.pair.publicKey);
    await guest.data(call);
    await guest.data(new TextEncoder().encode(JSON.stringify(asks)));
    return { got: guest.got.size(), isDropped: guest.isDropped() };
  };
  return { app, store, session, warnings, jam, free, remove, limited };
};

test('an app gets past the door, reads a page in parts, and hears what is new', async () => {
  const text = 'x'.repeat(150_000);
  const { app, store, session, warnings } = await reader((log, one) => {
    log.append([drafts.say(one, text), drafts.say(one, text)]);
  });
  const page = { method: 'session.page', params: { session, seen: {} } };
  await app.say({ type: 'req', id: 'a', ...page });
  await app.say({ type: 'req', id: 'b', method: 'sessions.list', params: {} });
  expect(await app.read()).toMatchObject({ type: 'res', id: 'a', more: true });
  expect(await app.read()).toMatchObject({ type: 'res', id: 'a', more: false });
  expect(await app.read()).toMatchObject({ type: 'res', id: 'b', more: false });
  store.append([drafts.queued(session, 'm')]);
  const live = [await app.read(), await app.read(), await app.read()];
  expect(live.map(({ topic }) => topic)).toEqual(['entries', 'session', 'queue']);
  expect(warnings).toEqual([]);
});

// Nine as long as an entry can be. Each quote is two letters in it, and four in the frame.
const nineLongest = (log: LogStore, session: string): void => {
  const [short] = log.append([drafts.say(session, '')]);
  const count = Math.floor((limits.entry - Buffer.byteLength(short?.text ?? '')) / 2) - 1;
  log.append(Array.from({ length: 9 }, () => drafts.say(session, '"'.repeat(count))));
};

test('a full page of the longest entries there can be gets through', async () => {
  const { app, store, session, warnings } = await reader(nineLongest);
  const last = store.last(store.log);
  const long = store.shown(store.log, last - 9).map(({ text }) => text);
  const sizes = long.map((text) => Buffer.byteLength(text));
  expect(Math.max(...sizes)).toBeLessThanOrEqual(limits.entry);
  expect(Math.min(...sizes)).toBeGreaterThan(limits.entry - 10);

  const params = { session, seen: {} };
  await app.say({ type: 'req', id: 'a', method: 'session.page', params });
  const parts = await Promise.all(Array.from({ length: 8 }, () => app.read()));
  expect(parts.map(({ more }) => more).indexOf(false)).toBe(7);
  const page = parts.map(({ result }) => result) as { entries: string[]; older: boolean }[];
  expect(page.map(({ entries }) => entries)).toEqual(long.slice(1).map((text) => [text]));
  expect(page.map(({ older }) => older)).not.toContain(false);
  expect(warnings).toEqual([]);
});

// Hands in a command while an answer is still on its way, so that it waits. Gives its id.
const waitingCommand = async ({ app, jam, session }: Reader): Promise<string> => {
  jam();
  await app.say({ type: 'req', id: 'a', method: 'sessions.list', params: {} });
  expect(await app.read()).toMatchObject({ type: 'res', id: 'a' });
  const id = crypto.randomUUID();
  const args = { message: { text: 'Hello' }, mode: 'queue' };
  const params = { id, to: session, name: 'session.send', args, until: 2_000_000 };
  await app.data(await app.seal({ type: 'req', id: 'b', method: 'command.send', params }));
  return id;
};

test('a command that waits is run once the answer before it has left', async () => {
  const one = await reader(() => {});
  const id = await waitingCommand(one);
  expect(one.store.command(id)).toBeUndefined();
  one.free();
  expect(one.store.command(id)).toBeDefined();
});

test('a command that still waits when its app is removed is not run', async () => {
  const one = await reader(() => {});
  const id = await waitingCommand(one);
  one.remove();
  await one.app.dropped;
  one.free();
  expect(one.store.command(id)).toBeUndefined();
  expect(one.warnings).toEqual([]);
});

const pageOf = (session: string): object => ({
  type: 'req',
  id: 'a',
  method: 'session.page',
  params: { session, seen: {} },
});

test('a limited member gets the same for a session of long ago as for none: nothing', async () => {
  const one = await reader((log, session) => {
    const place = { place: 'settled', at: 1 };
    log.append([{ kind: 'session.mark', session, body: { name: 'place', value: place } }]);
  });
  const nothing = { got: 0, isDropped: true };
  expect(await one.limited(pageOf(one.session))).toEqual(nothing);
  expect(await one.limited(pageOf(`${one.session}-none`))).toEqual(nothing);
});
