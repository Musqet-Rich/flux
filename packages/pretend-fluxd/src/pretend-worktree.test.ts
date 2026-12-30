import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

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
