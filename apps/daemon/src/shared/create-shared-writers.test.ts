import type { FluxEvent } from '@flux/protocol';
import { mkdir, mkdtemp, realpath, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { openDatabase } from '../open-database.ts';
import { createSharedWriters } from './create-shared-writers.ts';

// The writer of a shared-folder file comes from the session's own Write or Edit tool calls
// (ADR 0063, resolved question 8); anything else leaves no writer.

const toolStart = (session: string, name: string, input: unknown, seq = 1): FluxEvent => ({
  seq,
  ts: '2026-12-20T10:00:00.000Z',
  session,
  type: 'tool.start',
  payload: { toolId: `t${String(seq)}`, name, input, summary: name },
});

const setup = async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'flux-writers-')));
  const root = join(base, 'files');
  await mkdir(root);
  const state = { root: root as string | undefined };
  const worktrees = new Map([['pi1', join(root, 'sub')]]);
  const writers = createSharedWriters({
    db: openDatabase(':memory:'),
    root: () => state.root,
    worktree: (session) => worktrees.get(session),
  });
  return { base, root, state, writers };
};

test("each harness's write and edit calls inside the root name their session, the last wins", async () => {
  const { root, writers } = await setup();
  writers.observe(toolStart('c1', 'Write', { file_path: join(root, 'a.md') }));
  writers.observe(toolStart('c1', 'NotebookEdit', { notebook_path: join(root, 'n.ipynb') }));
  writers.observe(toolStart('o1', 'edit', { filePath: join(root, 'b.md') }));
  // pi's relative path resolves against its worktree.
  writers.observe(toolStart('pi1', 'write', { path: '../c.md' }));
  expect(writers.writer(join(root, 'a.md'))).toBe('c1');
  expect(writers.writer(join(root, 'n.ipynb'))).toBe('c1');
  expect(writers.writer(join(root, 'b.md'))).toBe('o1');
  expect(writers.writer(join(root, 'c.md'))).toBe('pi1');
  writers.observe(toolStart('c2', 'Edit', { file_path: join(root, 'a.md') }, 2));
  expect(writers.writer(join(root, 'a.md'))).toBe('c2');
});

test('a path outside the root, another tool, or a session with no worktree records nothing', async () => {
  const { base, root, writers } = await setup();
  writers.observe(toolStart('c1', 'Write', { file_path: join(base, 'files-other', 'x.md') }));
  writers.observe(toolStart('c1', 'Write', { file_path: join(root, '..', 'y.md') }));
  writers.observe(toolStart('c1', 'Write', { file_path: root }));
  writers.observe(toolStart('c1', 'Bash', { command: `echo > ${join(root, 'z.md')}` }));
  writers.observe(toolStart('c1', 'Read', { file_path: join(root, 'r.md') }));
  writers.observe(toolStart('gone', 'write', { path: 'q.md' }));
  writers.observe(toolStart('c1', 'Write', 'not an object'));
  writers.observe({ ...toolStart('c1', 'Write', {}), type: 'msg.user', payload: { text: 'hi' } });
  for (const name of ['files-other/x.md', 'y.md', 'files/z.md', 'files/r.md', 'files/q.md']) {
    expect(writers.writer(join(base, name))).toBeUndefined();
  }
});

test('a root reached through a symlink and the real one agree, and a new root applies at once', async () => {
  const { base, root, state, writers } = await setup();
  const linked = join(base, 'linked');
  await symlink(root, linked);
  state.root = linked;
  writers.observe(toolStart('c1', 'Write', { file_path: join(linked, 'a.md') }));
  writers.observe(toolStart('c2', 'Write', { file_path: join(root, 'b.md') }));
  expect(writers.writer(join(root, 'a.md'))).toBe('c1');
  expect(writers.writer(join(root, 'b.md'))).toBe('c2');
  state.root = undefined;
  writers.observe(toolStart('c3', 'Write', { file_path: join(root, 'd.md') }));
  expect(writers.writer(join(root, 'd.md'))).toBeUndefined();
});

// The first write into a new shared folder is seen before it runs, when nothing has made the root.
test('a write into a root that does not exist yet makes the root and records its writer', async () => {
  const { base, state, writers } = await setup();
  state.root = join(base, 'fresh', 'files');
  writers.observe(toolStart('c1', 'Write', { file_path: join(base, 'fresh', 'files', 'r.md') }));
  expect((await stat(state.root)).isDirectory()).toBe(true);
  expect(writers.writer(join(base, 'fresh', 'files', 'r.md'))).toBe('c1');
  // A write elsewhere does not make a missing root.
  state.root = join(base, 'unmade', 'files');
  writers.observe(toolStart('c1', 'Write', { file_path: join(base, 'elsewhere.md') }));
  await expect(stat(join(base, 'unmade'))).rejects.toThrow('ENOENT');
  // A root that cannot be made (under a regular file) records nothing.
  await writeFile(join(base, 'plain'), 'x');
  state.root = join(base, 'plain', 'files');
  writers.observe(toolStart('c2', 'Write', { file_path: join(base, 'plain', 'files', 's.md') }));
  expect(writers.writer(join(base, 'plain', 'files', 's.md'))).toBeUndefined();
});
