import type { Requests } from '@flux/protocol';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { person } from '../../test/people.ts';
import { drafts } from '../../test/drafts.ts';
import type { HandApp } from '../../test/hand-app.ts';
import { logs } from '../log/test/logs.ts';

const { say, queued } = drafts;

type Asked = Partial<Requests['session.page']['params']>;
const page = (app: HandApp, session: string, more: Asked = {}) =>
  app.parts('session.page', { session, seen: {}, ...more });

test('a page has the entries, what waits, and what this box holds', async () => {
  const { session, append, greeted, store } = await answersWorld();
  append(say(session, 'one'), queued(session, 'a'), queued(session, 'b', { mode: 'steer' }));
  const parts = page(greeted(), session);
  const [part] = parts;
  expect(parts).toHaveLength(1);
  expect(logs.bodies(parts.flatMap(({ queue = [] }) => queue))).toMatchObject([
    { id: 'b' },
    { id: 'a' },
  ]);
  expect(logs.bodies(parts.flatMap(({ entries }) => entries)).at(1)).toEqual({
    turn: 't',
    text: 'one',
  });
  const { log } = store;
  expect(part).toMatchObject({ seen: { [log]: 5 }, older: false });
});

test('an older page has no queue, and does not open the session', async () => {
  const { session, append, greeted, store } = await answersWorld();
  append(say(session, 'one'), say(session, 'two'));
  const app = greeted();
  const before = { log: store.log, seq: 4 };
  const [part] = page(app, session, { before });
  expect(part?.queue).toBeUndefined();
  expect(part?.entries).toHaveLength(2);
  append(queued(session, 'a'));
  expect(app.live('queue')).toEqual([]);
});

test('a long page comes in parts, and none is much longer than 256 KB', async () => {
  const { session, append, greeted } = await answersWorld();
  const text = 'x'.repeat(100_000);
  append(queued(session, 'a', { message: { text } }));
  append(...Array.from({ length: 6 }, () => say(session, text)));
  const parts = page(greeted(), session);
  const sizes = parts.map((part) => JSON.stringify(part).length);
  expect(Math.max(...sizes)).toBeLessThan(270_000);
  expect(parts.length).toBeGreaterThan(3);
  expect(parts.flatMap(({ entries }) => entries)).toHaveLength(8);
  expect(parts.flatMap(({ queue = [] }) => queue)).toHaveLength(1);
});

test('a page that cannot be given says why, and opens nothing', async () => {
  const { box, session, append, greeted, store } = await answersWorld();
  const app = greeted();
  const { log } = store;
  const nobody = `${box.id}-nobody`;
  expect(app.refusal('session.page', { session: nobody, seen: {} })).toBe('not_found');
  const before = { log, seq: 99 };
  expect(app.refusal('session.page', { session, seen: {}, before })).toBe('not_found');
  expect(app.refusal('session.page', { session, seen: { [log]: 99 } })).toBe('behind');
  expect(app.refusal('session.page', { session: nobody, seen: { [log]: 99 } })).toBe('behind');
  append(queued(session, 'a'));
  expect(app.live('queue')).toEqual([]);
});

test('a question for elsewhere is not answered here', async () => {
  const { box, session, append, greeted, store } = await answersWorld();
  const app = greeted();
  const there = 'other-box'.padEnd(22, '_');
  const refusal = (to: string): string => app.refusal('detail.get', { a: 1 }, to);
  expect([refusal(there), refusal(`${box.id}-nobody`)]).toEqual(['not_found', 'not_found']);
  // These are for this box, which then looks at the question.
  expect([refusal(box.id), refusal(session)]).toEqual(['bad_request', 'bad_request']);
  const position = { log: store.log, seq: 1 };
  append({
    kind: 'session.owner',
    session,
    term: 2,
    body: { box: there, how: 'handed', position },
  });
  expect(refusal(session)).toBe('not_found');
});

test('another box is away, and one that was removed, or an app, is not found', async () => {
  const { box, session, append, greeted, store } = await answersWorld();
  const [other, gone, phone] = [await person(), await person(), await person()];
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  await box.members.add({ key: gone.key, type: 'full', name: undefined });
  await box.members.add({ key: phone.key, type: 'app', name: undefined });
  box.members.remove(gone.id);
  const app = greeted();
  const refusals = (...to: string[]): string[] =>
    to.map((one) => app.refusal('sessions.list', {}, one));
  expect(refusals(other.id, gone.id, phone.id)).toEqual(['away', 'not_found', 'not_found']);
  const position = { log: store.log, seq: 1 };
  append({
    kind: 'session.owner',
    session,
    term: 2,
    body: { box: other.id, how: 'handed', position },
  });
  expect(refusals(session)).toEqual(['away']);
});

test('what this box cannot do is unsupported, and what makes no sense is refused', async () => {
  const { greeted } = await answersWorld();
  const app = greeted();
  expect(app.refusal('later.method', {})).toBe('unsupported');
  expect(app.refusal('pairing.open', { type: 'app' })).toBe('unsupported');
  expect(app.refusal('session.page', { session: 7 })).toBe('bad_request');
  expect(app.refusal('detail.get', { sort: 'text', id: 'x', from: 0 })).toBe('not_found');
  expect(app.parts('sessions.list', {})).toHaveLength(1);
});
