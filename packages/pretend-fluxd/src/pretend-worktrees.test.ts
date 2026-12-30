import { expect, test } from 'vitest';

import { first, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const { harbour } = network;

const open = (app: TestApp, more: object): string => {
  const args = { agent: 'claude', title: 'Mend it', message: { text: 'Mend it' }, ...more };
  app.command(harbour, 'session.open', args, { needs: ['worktree'] });
  const made = app.entries().findLast(({ kind }) => kind === 'session.created');
  return String(made?.session);
};
const notes = (app: TestApp): string[] => app.bodies('note').map(({ text }) => text);

test('a session in a repo gets its worktree before its first turn', () => {
  const app = new TestApp();
  const session = open(app, { repo: { remote: 'example.invalid/team/lantern' } });
  expect(app.row(session)).toMatchObject({
    repo: { remote: 'example.invalid/team/lantern' },
    queued: 1,
    state: { run: 'working', doing: 'worktree', folder: null },
  });
  app.clock.pass(300);
  const { state, queued } = app.row(session);
  expect(state).toMatchObject({ run: 'working', doing: 'turn' });
  expect(state?.folder).toContain('/worktrees/lantern-');
  expect(state?.branch).toMatch(/^flux\//u);
  expect(queued).toBe(0);
  expect(notes(app)).toEqual([
    `It works in ${String(state?.folder)}, on the branch ${String(state?.branch)}.`,
  ]);
});

test('one that cannot be made says so and waits, and works at the next try', () => {
  const app = new TestApp();
  const repo = { remote: 'example.invalid/team/paper-boats' };
  const session = open(app, { repo, branch: 'mend' });
  app.clock.pass(300);
  expect(app.row(session)).toMatchObject({
    queued: 1,
    state: { run: 'needs_you', why: 'worktree_failed', doing: 'none', folder: null },
  });
  // What is written meanwhile does not start it without a folder.
  app.command(session, 'session.send', { message: { text: 'And?' }, mode: 'steer' });
  app.clock.pass(300);
  expect(app.row(session)).toMatchObject({ queued: 2, state: { why: 'worktree_failed' } });
  app.command(session, 'session.continue', {});
  expect(app.row(session).state).toMatchObject({ run: 'working', why: null, doing: 'worktree' });
  app.clock.pass(300);
  // The steer goes first, and the other waits for its own turn.
  expect(app.row(session)).toMatchObject({ queued: 1, state: { doing: 'turn', branch: 'mend' } });
});

test('a folder gets a worktree only if that is asked for', () => {
  const app = new TestApp();
  const repo = { box: harbour, folder: '/home/you/scratch' };
  expect(app.row(open(app, { repo })).state).toMatchObject({ doing: 'turn' });
  expect(app.row(open(app, { repo, worktree: true })).state).toMatchObject({ doing: 'worktree' });
});

test('each box says which repos it has', () => {
  const app = new TestApp();
  const { repos } = app.ask('box.repos', {});
  expect(first(repos)).toEqual({
    repo: { remote: 'example.invalid/team/lantern' },
    folder: '/home/you/lantern',
    branch: 'main',
  });
  expect(repos).toHaveLength(5);
});
