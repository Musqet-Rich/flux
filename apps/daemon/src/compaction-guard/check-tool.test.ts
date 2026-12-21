import { realpathSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { checkTool } from './check-tool.ts';

// The daemon's half of the guard: who is managed, which call is on the notes file, and that only
// a Claude session's main thread is guarded.

const store = () => {
  const sessions = createSessionStore({ db: openDatabase(':memory:'), lastSeq: () => 0 });
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'lead', harness: 'claude', manager: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'lead' });
  sessions.create({ ...row, session: 'pi', harness: 'pi', parent: 'lead' });
  const bash = { mode: 'allow' as const, list: ['Bash', 'Read'] };
  sessions.create({ ...row, session: 'shell', harness: 'claude', parent: 'lead', tools: bash });
  return sessions;
};

const due = { toolCalled: () => ({ sinceWarning: null, overDeny: true }) };

test('a managed session is told to report; a top-level one to reply', () => {
  const sessions = store();
  const options = { sessions, supervisor: due };
  expect(checkTool(options, { session: 'cap', tool: 'Bash' }).deny).toMatch(/report/u);
  expect(checkTool(options, { session: 'lead', tool: 'Bash' }).deny).toMatch(/reply/u);
});

test("the notes file in the session's worktree is the notes write, relative or absolute", () => {
  const options = { sessions: store(), supervisor: due };
  for (const path of ['.flux/state.md', '/w/.flux/state.md', './.flux/../.flux/state.md']) {
    expect(checkTool(options, { session: 'cap', tool: 'Write', path })).toEqual({});
  }
  for (const tool of ['Edit', 'Read']) {
    expect(checkTool(options, { session: 'cap', tool, path: '.flux/state.md' })).toEqual({});
  }
  expect(checkTool(options, { session: 'cap', tool: 'Read', path: 'a.ts' }).deny).toBeDefined();
  expect(
    checkTool(options, { session: 'cap', tool: 'Write', path: 'state.md' }).deny,
  ).toBeDefined();
  expect(
    checkTool(options, { session: 'cap', tool: 'Bash', path: '.flux/state.md' }).deny,
  ).toBeDefined();
});

test('a session on another harness is never guarded, nor counted', () => {
  let calls = 0;
  const supervisor = {
    toolCalled: () => {
      calls += 1;
      return { sinceWarning: null, overDeny: true };
    },
  };
  expect(checkTool({ sessions: store(), supervisor }, { session: 'pi', tool: 'bash' })).toEqual({});
  expect(calls).toBe(0);
});

test("a symlinked worktree's notes file passes under its real path", async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-guard-'));
  await mkdir(join(dir, 'real'));
  await symlink(join(dir, 'real'), join(dir, 'link'));
  const sessions = createSessionStore({ db: openDatabase(':memory:'), lastSeq: () => 0 });
  const row = { title: 't', repo: '/r', branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'lead', harness: 'claude', manager: true, worktree: '/w' });
  sessions.create({
    ...row,
    session: 'cap',
    harness: 'claude',
    parent: 'lead',
    worktree: join(dir, 'link'),
  });
  const path = join(realpathSync(join(dir, 'real')), '.flux', 'state.md');
  expect(checkTool({ sessions, supervisor: due }, { session: 'cap', tool: 'Write', path })).toEqual(
    {},
  );
  await rm(dir, { recursive: true });
});

test('a session that writes files only with Bash keeps Bash for its notes', () => {
  const options = { sessions: store(), supervisor: due };
  expect(checkTool(options, { session: 'shell', tool: 'Bash' })).toEqual({});
  expect(checkTool(options, { session: 'shell', tool: 'Read', path: 'a.ts' }).deny).toBeDefined();
});

test("a subagent's call is neither denied nor counted", () => {
  let calls = 0;
  const supervisor = {
    toolCalled: () => {
      calls += 1;
      return { sinceWarning: null, overDeny: true };
    },
  };
  const options = { sessions: store(), supervisor };
  expect(checkTool(options, { session: 'cap', tool: 'Bash', subagent: true })).toEqual({});
  expect(calls).toBe(0);
});
