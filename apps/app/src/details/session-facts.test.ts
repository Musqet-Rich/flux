import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeRow, madeState } from '../../test/made-row.ts';
import type { FoundSession } from '../list/find-session.ts';
import { sessionFacts } from './session-facts.ts';

const found = (more: Partial<FoundSession>): FoundSession => ({
  row: madeRow('one'),
  standing: 'finished',
  since: 1,
  line: 'Finished',
  stands: 'Finished',
  box: 'Harbour',
  canPutAway: true,
  ...more,
});
// The lines there are, as they are read.
const lines = (one: FoundSession, isAwake?: boolean): string[] =>
  sessionFacts
    .place(one, isAwake)
    .filter(({ value }) => value !== undefined)
    .map(({ name, value }) => `${name}: ${String(value)}`);

test('the status has the reason with it, and is not said twice', () => {
  expect(sessionFacts.status(found({}))).toBe('Finished');
  expect(sessionFacts.status(found({ line: 'Finished. 1 message waits' }))).toBe(
    'Finished. 1 message waits',
  );
  const line = 'Has a question for you';
  expect(sessionFacts.status(found({ stands: 'Needs you', line }))).toBe(
    'Needs you. Has a question for you',
  );
});

test('a session in a repo has its repo, branch and context', () => {
  const state = madeState({
    repo: { remote: 'example.com/team/web' },
    branch: 'fix',
    folder: '/work/web-1',
    context: 84_000,
    contextCompacted: 9000,
  });
  expect(lines(found({ row: madeRow('one', { state }) }), true)).toEqual([
    'Box: Harbour',
    'Repo: example.com/team/web',
    'Branch: fix',
    'Context: 84,000 tokens. It was 9,000 tokens after it last made room.',
  ]);
});

test('a worktree that was removed is named as gone, and not while the next one is made', () => {
  const its = { repo: { remote: 'example.com/team/web' }, branch: 'fix', folder: null };
  const about = (more: Partial<SessionState>): string[] =>
    lines(found({ row: madeRow('one', { state: madeState({ ...its, ...more }) }) }));
  const gone = 'Worktree: None now. The next message makes one.';
  expect(about({})).toContain(gone);
  expect(about({ doing: 'worktree' })).not.toContain(gone);
  expect(about({ folder: '/work/web-1' })).not.toContain(gone);
});

test('what nobody knows has no line, and without a repo the folder has one', () => {
  expect(lines(found({ box: undefined }))).toEqual(['Repo: None']);
  const row = madeRow('one', { state: madeState({ folder: '/work' }) });
  expect(lines(found({ row }), false)).toEqual([
    'Box: Harbour, asleep',
    'Repo: None',
    'Folder: /work',
  ]);
});

test('a session that has not begun has the repo it was opened for', () => {
  const repo = { box: 'boxA', folder: '/code/notes' };
  const row = madeRow('one', { repo, state: undefined });
  expect(lines(found({ row }))).toEqual(['Box: Harbour', 'Repo: /code/notes']);
});
