import type { KnownEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';
import { pretendClear } from './pretend-clear.ts';

const director = `${network.harbour}-director`;

const clear = (app: TestApp): string[] => {
  const id = app.command(director, 'session.clear', {});
  return app.bodies('command.result').flatMap((one) => (one.id === id ? [one.state] : []));
};
const say = (app: TestApp, text: string): string =>
  app.command(director, 'session.send', { message: { text }, mode: 'queue' });

test('it leaves the chat, with a line, and is refused while a turn runs', () => {
  const app = new TestApp();
  say(app, 'Hello');
  expect(clear(app)).toEqual(['refused']);
  app.clock.pass(60_000);
  const before = app.bodies('msg.user').length;
  expect(clear(app)).toEqual(['done']);
  const { state } = app.row(director);
  expect(app.bodies('note').at(-1)).toMatchObject({ history: state?.history?.id });
  expect(app.bodies('msg.user')).toHaveLength(before);
  expect(state).toMatchObject({ doing: 'none', context: null });
  // Nothing is in the new one yet.
  expect(clear(app)).toEqual(['refused']);
  say(app, 'And then this');
  app.clock.pass(60_000);
  expect(clear(app)).toEqual(['done']);
});

test('a "carry on" and a compacting that still wait go with it, and what the person wrote stays', () => {
  const waits = (
    id: string,
    from: string,
    what?: string,
  ): Extract<KnownEntry, { kind: 'queue' }> => ({
    type: 'entry',
    kind: 'queue',
    text: '',
    log: network.harbour,
    seq: 1,
    stamp: 1,
    time: 1,
    session: director,
    body: { id, from, what, mode: 'queue', status: 'waiting', message: { text: id } },
  });
  const drafts = pretendClear(
    {
      state: () => ({
        run: 'finished',
        doing: 'none',
        turn: { id: 'last', openedBy: 'message' },
        afterTurn: { compact: { keep: null } },
      }),
      owner: () => ({ box: network.harbour, term: 1 }),
      waiting: () => [
        waits('on', 'flux'),
        waits('mine', 'operator'),
        waits('passed', 'flux', 'pull_request'),
      ],
    },
    director,
    {
      id: 'new',
      state: (body) => ({
        kind: 'session.state',
        body: { run: 'finished', doing: 'none', ...body },
      }),
      item: (body) => ({ kind: 'queue', body }),
    },
  );
  expect(drafts).toMatchObject([
    { kind: 'note', body: { history: 'new', text: expect.stringContaining('is left out') } },
    { kind: 'queue', body: { id: 'on', status: 'removed', message: null } },
    { kind: 'session.state', body: { afterTurn: null } },
  ]);
});
