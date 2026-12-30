import type { BoxRepo } from '@flux/protocol';
import { setImmediate as round } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { HandApp } from '../../test/hand-app.ts';
import type { Leaving, Taken } from '../repos/leave-worktree.ts';
import type { Repos } from '../repos/open-repos.ts';

type List = Awaited<ReturnType<Repos['list']>>;

const repo = (name: string): BoxRepo => ({
  repo: { remote: `example.invalid/${name}`, box: null, folder: null },
  folder: `/code/${name}`,
  branch: 'main',
});

const world = async (): Promise<{
  greeted: () => HandApp;
  app: Awaited<ReturnType<typeof answersWorld>>['app'];
  listed: PromiseWithResolvers<List>;
  warnings: string[];
}> => {
  const listed = Promise.withResolvers<List>();
  const { greeted, app, warnings } = await answersWorld({ list: () => listed.promise });
  return { greeted, app, listed, warnings };
};

const answers = (app: HandApp, id: string): unknown[] =>
  app.frames.flatMap((one) => (one.type === 'res' && one.id === id ? [one] : []));

test('an app gets the repos of the box, and no other question waits for them', async () => {
  const { greeted, listed } = await world();
  const app = greeted();
  const id = app.request('box.repos', {});
  expect(app.parts('sessions.list', {})).toHaveLength(1);
  expect(answers(app, id)).toEqual([]);
  listed.resolve({ repos: [repo('a/b')], cut: true });
  await round();
  expect(answers(app, id)).toEqual([
    { type: 'res', id, ok: true, result: { repos: [repo('a/b')], cut: true }, more: false },
  ]);
});

test('a long list comes in parts, after an answer that is on its way', async () => {
  const { app: open, listed } = await world();
  const app = open({ isHeld: true });
  app.hello();
  app.left();
  const repos = app.request('box.repos', {});
  const other = app.request('sessions.list', {});
  const many = Array.from({ length: 5000 }, (_, at) => repo(`team/${String(at)}`));
  listed.resolve({ repos: many });
  await round();
  expect(answers(app, other)).toHaveLength(1);
  expect(answers(app, repos)).toEqual([]);
  app.left();
  expect(answers(app, repos)).toHaveLength(1);
  app.left();
  app.left();
  expect(answers(app, repos).length).toBeGreaterThan(1);
});

test('if they cannot be listed the app hears it, and what comes after the line is dropped', async () => {
  const { greeted, listed, warnings } = await world();
  const [app, gone] = [greeted(), greeted()];
  const id = app.request('box.repos', {});
  const late = gone.request('box.repos', {});
  gone.gone();
  listed.reject(new Error('hunter2'));
  await round();
  expect(answers(app, id)).toMatchObject([{ ok: false, error: { code: 'failed' } }]);
  expect(answers(gone, late)).toEqual([]);
  expect(warnings.join()).not.toContain('hunter2');
});

test('one that asks without end is cut off, and another box gets no answer', async () => {
  const { greeted, app: open } = await world();
  const app = greeted();
  for (let at = 0; at < 257; at += 1) app.request('box.repos', {});
  expect(app.closed()).toBe(1);
  const box = open({ type: 'full' });
  box.hello();
  expect(box.refusal('box.repos', {})).toBe('unsupported');
});

test('an app hears what would go with a worktree, or why it stays', async () => {
  const found = Promise.withResolvers<Leaving>();
  const leaving = vi.fn<Repos['leaving']>().mockReturnValue(found.promise);
  const { greeted, append, session, box } = await answersWorld({ leaving });
  const app = greeted();
  const look = (of = session): string => app.request('worktree.look', { session: of });
  const nothing = { ignored: [], count: 0 };
  const without = look();
  await round();
  expect(answers(app, without)).toMatchObject([
    { ok: true, result: { ...nothing, why: 'The session has no worktree.' } },
  ]);
  const body = { run: 'finished', doing: 'none', folder: '/a/worktree', branch: 'topic' } as const;
  append({ kind: 'session.state', session, term: 1, body });
  const id = look();
  expect(app.parts('sessions.list', {})).toHaveLength(1);
  expect(leaving.mock.calls).toEqual([[{ session: 'one', folder: '/a/worktree', merged: [] }]]);
  const ignored = Array.from({ length: 30 }, (_, at) => `file\n${String(at)}`);
  found.resolve({ ignored, take: vi.fn<() => Taken>() });
  await round();
  const first = ignored.slice(0, 20).map((name) => name.replace('\n', '?'));
  expect(answers(app, id)).toMatchObject([{ result: { why: null, ignored: first, count: 30 } }]);
  leaving.mockResolvedValue({ why: 'It has changes.' });
  const kept = look();
  await round();
  expect(answers(app, kept)).toMatchObject([{ result: { ...nothing, why: 'It has changes.' } }]);
  expect(app.refusal('worktree.look', { session: `${box.id}-two` })).toBe('not_found');
  append({ kind: 'session.deleted', session, body: { deleted: true } });
  expect(app.refusal('worktree.look', { session })).toBe('not_found');
});

test('while its agent is at work it stays, and only the box that runs it is asked', async () => {
  const leaving = vi.fn<Repos['leaving']>();
  const { greeted, append, session, store } = await answersWorld({ leaving });
  const app = greeted();
  const body = { run: 'working', doing: 'turn', folder: '/a/worktree', branch: 'topic' } as const;
  append({ kind: 'session.state', session, term: 1, body });
  const id = app.request('worktree.look', { session });
  await round();
  expect(answers(app, id)).toMatchObject([{ result: { why: 'The agent is at work.' } }]);
  const position = { log: store.log, seq: 1000 };
  const owner = { box: 'another'.padEnd(22, '_'), how: 'taken', position };
  append({ kind: 'session.owner', session, term: 2, body: owner });
  expect(app.refusal('worktree.look', { session })).toBe('not_found');
  expect(leaving).not.toHaveBeenCalled();
});
