import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { HandApp } from '../../test/hand-app.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { logs } from '../log/test/logs.ts';

const id = 'c'.repeat(22);
const sent = (session: string, more: object = {}): object => ({
  id,
  to: session,
  name: 'session.send',
  args: { message: { text: 'Hello' }, mode: 'queue' },
  until: 2_000_000,
  ...more,
});
const send = (app: HandApp, params: object): void => {
  app.request('command.send', params);
};
const bodiesIn = (app: HandApp): unknown[] =>
  logs.bodies(app.live('entries').flatMap(({ entries }) => entries));
const result = { kind: 'command.result' as const, body: { id, state: 'refused', code: 'expired' } };

test('a command is stored before it is answered, with who sent it as the box knows it', async () => {
  const { store, session, greeted } = await answersWorld();
  const app = greeted();
  send(app, sent(session, { by: 'app:somebody-else' }));
  expect(app.frames.map(({ type }) => type)).toEqual(['hello', 'live', 'res']);
  const by = `app:${'an-app'.padEnd(22, '_')}`;
  expect(store.command(id)?.body).toEqual({ ...sent(session), by });
  expect(app.frames.at(-1)).toMatchObject({ ok: true, result: {} });
});

test('a command sent twice is stored once, also from two apps', async () => {
  const { store, session, greeted } = await answersWorld();
  const [app, other] = [greeted(), greeted()];
  send(app, sent(session));
  send(app, sent(session));
  send(other, sent(session, { until: 5 }));
  expect(store.openCommands()).toHaveLength(1);
  expect(store.command(id)?.body.until).toBe(2_000_000);
  expect(bodiesIn(other)).toHaveLength(1);
  expect(other.frames.at(-1)).toMatchObject({ ok: true, result: {} });
});

test('if there is a result it comes again before the answer, and only to who asked', async () => {
  const { session, append, greeted } = await answersWorld();
  const [app, other] = [greeted(), greeted()];
  send(app, sent(session));
  append({ kind: 'command.result', body: { id, state: 'started' } }, result);
  const later = greeted();
  const count = other.frames.length;
  send(later, sent(session));
  expect(later.frames.map(({ type }) => type)).toEqual(['hello', 'live', 'res']);
  expect(bodiesIn(later)).toMatchObject([result.body]);
  expect(other.frames).toHaveLength(count);
});

test('a result whose command is not here is enough not to store it', async () => {
  const { store, session, append, greeted } = await answersWorld();
  append(result);
  const app = greeted();
  send(app, sent(session));
  expect(store.command(id)).toBeUndefined();
  expect(bodiesIn(app)).toMatchObject([result.body]);
});

test('what is too long for the log is refused, and a full disk is said', async () => {
  const { store, session, greeted, warnings } = await answersWorld();
  const app = greeted();
  const args = { message: { text: 'x'.repeat(300_000) }, mode: 'queue' };
  expect(app.refusal('command.send', sent(session, { args }))).toBe('bad_request');
  expect(store.command(id)).toBeUndefined();
  const { append } = store;
  store.append = () => {
    throw new DiskFullError(undefined);
  };
  const body = { name: 'settle-after', value: 5 };
  expect(app.refusal('command.send', sent(session))).toBe('disk_full');
  expect(app.refusal('value.set', { kind: 'setting', stamp: null, body })).toBe('disk_full');
  // With room again the same thing goes through.
  store.append = append;
  send(app, sent(session));
  expect(store.command(id)?.body.to).toBe(session);
  expect(warnings).toEqual([]);
});

test('any other fault while storing is a failure, and says nothing of what was sent', async () => {
  const { store, session, greeted, warnings } = await answersWorld();
  const app = greeted();
  store.append = () => {
    throw new TypeError('secret words');
  };
  expect(app.refusal('command.send', sent(session))).toBe('failed');
  expect(JSON.stringify([app.frames, warnings])).not.toContain('secret');
});

test('an app that has not said hello can have nothing stored', async () => {
  const { session, store, app } = await answersWorld();
  const silent = app();
  send(silent, sent(session));
  expect(store.command(id)).toBeUndefined();
});

test('only an app hands in commands and changes values, and not another box', async () => {
  const { store, session, app } = await answersWorld();
  const box = app({ type: 'full' });
  box.hello();
  expect(box.refusal('command.send', sent(session))).toBe('unsupported');
  const setting = { kind: 'setting', body: { name: 'send', value: 'steer' }, stamp: null };
  expect(box.refusal('value.set', setting)).toBe('unsupported');
  expect(store.command(id)).toBeUndefined();
  expect(store.values('setting')).toEqual([]);
});

const web = { remote: 'example.com/team/web' };
const withToken = 'https://me:made-up-token@example.com/team/web'; // secrets-allow: made up

test.each([
  { repo: { remote: withToken } },
  { repo: { remote: 'https://example.com/team/web?token=made-up-token' } },
  { repo: { remote: 'git@example.com:team/web' } },
  { repo: { remote: 'me/made-up-token%40example.com/team/web' } },
  // In the wrong field.
  { repo: { box: 'b'.repeat(22), folder: withToken } },
  { repo: web, branch: withToken },
  { repo: web, branch: 'me:made-up-token@example.com/team/web' },
  { repo: web, branch: '--upload-pack=made-up-token' },
])('a session with %j is refused before anything of it is written', async (place) => {
  const { store, session, greeted } = await answersWorld();
  const app = greeted();
  const open = (more: object): object =>
    sent(session, {
      name: 'session.open',
      args: { agent: 'claude', title: 'Go', message: { text: 'Go' }, ...more },
    });
  expect(app.refusal('command.send', open(place))).toBe('bad_request');
  expect(store.command(id)).toBeUndefined();
  expect(JSON.stringify(app.frames)).not.toContain('made-up-token');
  send(app, open({ repo: web, branch: 'mend/cart' }));
  expect(store.command(id)).toBeDefined();
});
