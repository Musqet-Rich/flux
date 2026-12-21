import { expect, test } from 'vitest';

import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { checkTool } from './check-tool.ts';

// The daemon's half of the guard: who is managed, which call is the notes write, and that only a
// Claude session is guarded.

const store = () => {
  const sessions = createSessionStore({ db: openDatabase(':memory:'), lastSeq: () => 0 });
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'lead', harness: 'claude', manager: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'lead' });
  sessions.create({ ...row, session: 'pi', harness: 'pi', parent: 'lead' });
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
  expect(checkTool(options, { session: 'cap', tool: 'Edit', path: '.flux/state.md' })).toEqual({});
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
