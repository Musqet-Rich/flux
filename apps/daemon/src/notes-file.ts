import type { AgentTools } from '@flux/protocol';
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { runCommand } from './run-command.ts';

// The notes a nudged session writes before it compacts (ADR 0042 § 20): `.flux/state.md` in its
// worktree. Before the first nudge the daemon adds `/.flux/` to the exclude file git names for
// the worktree (a linked worktree's `.git` is a file, and `info/exclude` is shared by every
// worktree of the repo), so `git add -A` never commits it. The file's modification time and size
// are recorded when the nudge is sent, to tell whether the nudge turn wrote it.

export interface NotesStamp {
  mtimeMs: number;
  size: number;
}

const notesPath = (worktree: string): string => resolve(worktree, '.flux', 'state.md');

const stamp = async (worktree: string): Promise<NotesStamp | null> => {
  try {
    const s = await stat(notesPath(worktree));
    return { mtimeMs: s.mtimeMs, size: s.size };
  } catch {
    return null;
  }
};

const changed = (before: NotesStamp | null, after: NotesStamp | null): boolean =>
  after !== null &&
  (before === null || before.mtimeMs !== after.mtimeMs || before.size !== after.size);

const line = '/.flux/';

// Best effort: a worktree git cannot read (gone, or not a repository) is left alone, and the
// nudge still goes out.
const exclude = async (worktree: string): Promise<void> => {
  try {
    // Git's own selectors are dropped, so the worktree, not an inherited GIT_DIR, decides.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
    );
    const args = ['rev-parse', '--git-path', 'info/exclude'];
    const out = await runCommand('git', args, { cwd: worktree, env, code: 'internal' });
    const path = resolve(worktree, out.trim());
    const current = await readFile(path, 'utf8').catch(() => '');
    if (current.split('\n').some((l) => l.trim() === line)) return;
    await mkdir(dirname(path), { recursive: true });
    const lead = current === '' || current.endsWith('\n') ? '' : '\n';
    await appendFile(path, `${lead}${line}\n`);
  } catch {
    // See above.
  }
};

// A session with none of the tools that write a file has no notes turn: its sequence goes
// straight to the compaction (the seeded Help Agent, `tools: none`).
const writers = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash'];

const readOnly = (tools?: AgentTools): boolean => {
  if (tools === undefined || tools.mode === 'all') return false;
  if (tools.mode === 'none') return true;
  const list = tools.list ?? [];
  return tools.mode === 'deny'
    ? writers.every((w) => list.includes(w))
    : !writers.some((w) => list.includes(w));
};

export const notesFile: {
  stamp: typeof stamp;
  changed: typeof changed;
  exclude: typeof exclude;
  readOnly: typeof readOnly;
} = { stamp, changed, exclude, readOnly };
