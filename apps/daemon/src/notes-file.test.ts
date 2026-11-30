import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { gitIn } from '../test/git-in.ts';
import { tempRepo } from '../test/temp-repo.ts';
import { notesFile } from './notes-file.ts';

// The notes a nudged session writes (ADR 0042 § 20): `.flux/` kept out of git through the exclude
// file every worktree of the repo shares, and whether the nudge turn wrote the file.

test("the exclude goes in the repo's shared info/exclude, from a linked worktree, once", async () => {
  const { root, repo } = await tempRepo();
  const worktree = join(root, 'wt');
  gitIn(repo, ['worktree', 'add', '-q', '-b', 'flux/s1', worktree]);
  await notesFile.exclude(worktree);
  await notesFile.exclude(worktree);
  const exclude = await readFile(join(repo, '.git', 'info', 'exclude'), 'utf8');
  expect(exclude.split('\n').filter((l) => l === '/.flux/')).toHaveLength(1);
  await mkdir(join(worktree, '.flux'));
  await writeFile(join(worktree, '.flux', 'state.md'), 'notes\n');
  expect(gitIn(worktree, ['status', '--porcelain'])).toBe('');
});

test('an exclude file with no final newline gets one first; a non-repository is left alone', async () => {
  const { root, repo } = await tempRepo();
  await writeFile(join(repo, '.git', 'info', 'exclude'), '*.log');
  await notesFile.exclude(repo);
  expect(await readFile(join(repo, '.git', 'info', 'exclude'), 'utf8')).toBe('*.log\n/.flux/\n');
  await expect(notesFile.exclude(join(root, 'missing'))).resolves.toBeUndefined();
});

test('the notes count as written only if the file appeared or changed', async () => {
  const { repo } = await tempRepo();
  expect(await notesFile.stamp(repo)).toBeNull();
  expect(notesFile.changed(null, null)).toBe(false);
  await mkdir(join(repo, '.flux'));
  await writeFile(join(repo, '.flux', 'state.md'), 'a');
  const first = await notesFile.stamp(repo);
  expect(notesFile.changed(null, first)).toBe(true);
  expect(notesFile.changed(first, first)).toBe(false);
  const written = first as { mtimeMs: number; size: number };
  expect(notesFile.changed(written, { ...written, size: 2 })).toBe(true);
});

test('a session with no tool that writes a file has no notes turn', () => {
  expect(notesFile.readOnly()).toBe(false);
  expect(notesFile.readOnly({ mode: 'all' })).toBe(false);
  expect(notesFile.readOnly({ mode: 'none' })).toBe(true);
  const help = ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
  expect(notesFile.readOnly({ mode: 'deny', list: help })).toBe(true);
  expect(notesFile.readOnly({ mode: 'deny', list: ['Bash', 'Edit', 'Write'] })).toBe(false);
  expect(notesFile.readOnly({ mode: 'allow', list: ['Read', 'Grep'] })).toBe(true);
  expect(notesFile.readOnly({ mode: 'allow', list: ['Read', 'Edit'] })).toBe(false);
  expect(notesFile.readOnly({ mode: 'deny' })).toBe(false);
});
