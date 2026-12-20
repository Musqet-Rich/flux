import type { FluxEvent } from '@flux/protocol';
import { fluxEvent, guards } from '@flux/protocol';
import { mkdirSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

// Who wrote each file in the shared folder (ADR 0063 § 9, resolved question 8): read from the
// sessions' own write events, a Write or Edit tool call whose path is inside the root, as each one
// is emitted. A file written another way (a shell command, by hand) has no writer. No filesystem
// watcher, so it works the same on every OS. Paths are stored under the root's real path, so a
// call that names the folder through a symlink and one that names it directly agree.

export interface SharedWriters {
  observe: (event: FluxEvent) => void;
  // The session that last wrote the file at this real absolute path, if any.
  writer: (real: string) => string | undefined;
}

export interface SharedWritersOptions {
  db: DatabaseSync;
  // The shared folder's root now, re-read at each event so a changed setting applies at once.
  root: () => string | undefined;
  // The session's worktree, against which a relative tool path resolves; undefined when gone.
  worktree: (session: string) => string | undefined;
}

const { isRecord, isString } = guards;

// Each harness's file-writing tools (claude, then pi and opencode), and the input keys their
// path comes in.
const tools = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'write', 'edit']);
const keys = ['file_path', 'notebook_path', 'filePath', 'path'];

const pathOf = (input: unknown): string | undefined => {
  if (!isRecord(input)) return undefined;
  return keys.map((k) => input[k]).find((v): v is string => isString(v) && v !== '');
};

const realOf = (path: string): string | undefined => {
  try {
    return realpathSync(path);
  } catch {
    return undefined;
  }
};

const under = (root: string, path: string): string | undefined => {
  const rel = relative(root, path);
  const out = rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  return out ? undefined : rel;
};

// The root's real path. A write is seen before it runs, and the first one into a new folder comes
// before anything has made the root, so it is made here as `shared.*` would make it on first use;
// only for a write that names a path under it, so no other write creates it.
const rootReal = (root: string, path: string): string | undefined => {
  const real = realOf(root);
  if (real !== undefined || under(root, path) === undefined) return real;
  try {
    mkdirSync(root, { recursive: true });
  } catch {
    return undefined;
  }
  return realOf(root);
};

// The file's path under the root's real path, or undefined when it is outside the root.
const inRoot = (root: string, path: string): string | undefined => {
  const real = rootReal(root, path);
  if (real === undefined) return undefined;
  const rel = under(root, path) ?? under(real, path);
  return rel === undefined ? undefined : real + sep + rel;
};

export const createSharedWriters = (options: SharedWritersOptions): SharedWriters => {
  const upsert = options.db.prepare(
    'INSERT OR REPLACE INTO shared_writers (path, session, ts) VALUES (?, ?, ?)',
  );
  const select = options.db.prepare('SELECT session FROM shared_writers WHERE path = ?');
  return {
    observe: (event) => {
      if (!fluxEvent.isKnown(event) || event.type !== 'tool.start') return;
      if (!tools.has(event.payload.name)) return;
      const path = pathOf(event.payload.input);
      const root = options.root();
      if (path === undefined || root === undefined) return;
      const cwd = isAbsolute(path) ? undefined : options.worktree(event.session);
      if (!isAbsolute(path) && cwd === undefined) return;
      const key = inRoot(root, resolve(cwd ?? '/', path));
      if (key !== undefined) upsert.run(key, event.session, event.ts);
    },
    writer: (real) => {
      const session = select.get(real)?.['session'];
      return isString(session) ? session : undefined;
    },
  };
};
