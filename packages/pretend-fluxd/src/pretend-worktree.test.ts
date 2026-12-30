import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { clocks } from './clocks.ts';
import { freshState } from './fresh-state.ts';
import { network } from './network.ts';
import { PretendLog } from './pretend-log.ts';
import { PretendSessions } from './pretend-sessions.ts';
import { pretendWorktree } from './pretend-worktree.ts';

const free = `${network.workshop}-export`;
const kept = `${network.harbour}-settled`;

const remove = (app: TestApp, session: string) => {
  const id = app.command(session, 'worktree.remove', {});
  return app.bodies('command.result').find((one) => one.id === id);
};

test('a worktree with nothing of its own is removed, once', () => {
  const app = new TestApp();
  expect(app.ask('worktree.look', { session: free })).toEqual({
    why: null,
    ignored: ['.env', 'node_modules/', 'reports/totals.csv'],
    count: 3,
  });
  expect(remove(app, free)).toMatchObject({ state: 'done' });
  expect(app.row(free)?.state).toMatchObject({ folder: null, branch: 'export-rounding' });
  expect(remove(app, free)).toMatchObject({ state: 'refused', code: 'not_possible' });
});

test('one with changes stays, and a note says why', () => {
  const app = new TestApp();
  const why = 'It has changes or new files without a commit.';
  expect(app.ask('worktree.look', { session: kept })).toEqual({ why, ignored: [], count: 0 });
  expect(remove(app, kept)).toMatchObject({ state: 'failed', code: 'not_possible' });
  expect(app.bodies('note').at(-1)).toEqual({ text: `The worktree was not removed. ${why}` });
});

test('what the session is at keeps it, and one that is not there is not found', () => {
  const session = `${network.workshop}-one`;
  const log = new PretendLog(network.workshop, clocks.manual(1_800_000_000_000));
  const at = { box: network.workshop, session, term: 1 };
  const why = (more: Partial<SessionState> = {}) => {
    const body = { ...freshState, run: 'finished' as const, folder: '/a', branch: 'b', ...more };
    log.write([{ kind: 'session.state', ...at, body }]);
    return pretendWorktree(new PretendSessions(log), session).why;
  };
  expect(why()).toBeNull();
  expect(why({ run: 'working' })).toBe('The agent is at work.');
  const background = [{ id: 'b1', title: 'pnpm dev', sort: 'command' } as const];
  expect(why({ background })).toBe('Something that the agent started still runs.');
  const message = { id: 'q1', from: 'operator', message: { text: 'a' } };
  log.write([{ kind: 'queue', ...at, body: { ...message, mode: 'queue', status: 'waiting' } }]);
  expect(why()).toBe('A message waits for the agent.');
  expect(new TestApp().code('worktree.look', { session })).toBe('not_found');
});
