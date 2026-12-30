import type { FrameError, Repo, Requests } from '@flux/protocol';
import { requests } from '@flux/protocol';

import type { MadeUpChange } from './made-up-changes.ts';
import { madeUpChanges } from './made-up-changes.ts';
import { network } from './network.ts';
import type { PretendSessions } from './pretend-sessions.ts';

type Answered<M extends 'diff.list' | 'diff.file'> =
  | { parts: Requests[M]['result'][] }
  | { error: FrameError };

const no = (code: string, text: string): { error: FrameError } => ({ error: { code, text } });

interface Changed {
  // Only of a session that got a copy of the repo for itself.
  since?: string;
  // Its repo uses Git LFS.
  filtered?: true;
  all: readonly MadeUpChange[];
}

// Each repo with a remote but the first is one in which nothing has changed.
const changedIn = (repo: Repo): Changed => {
  if (typeof repo.remote !== 'string') return { all: madeUpChanges };
  const isChanged = repo.remote.endsWith('/lantern');
  return isChanged
    ? { since: 'origin/main', filtered: true, all: madeUpChanges }
    : { since: 'origin/main', all: [] };
};

const find = (sessions: PretendSessions, session: string): Changed | { error: FrameError } => {
  if (!sessions.has(session)) return no('not_found', 'there is no such session');
  const repo = sessions.state(session)?.repo;
  return repo ? changedIn(repo) : no('no_repo', 'The folder of this session is not in a git repo.');
};

const list = (
  sessions: PretendSessions,
  { session }: Requests['diff.list']['params'],
): Answered<'diff.list'> => {
  const found = find(sessions, session);
  if ('error' in found) return found;
  const { all, ...about } = found;
  return { parts: [{ ...about, files: all.map(({ file }) => file) }] };
};

// The counts are in the list only, as with the real one.
const file = (
  sessions: PretendSessions,
  { session, path }: Requests['diff.file']['params'],
): Answered<'diff.file'> => {
  const found = find(sessions, session);
  if ('error' in found) return found;
  const change = found.all.find((one) => one.file.path === path);
  if (!change) return no('not_found', 'This is not one of the changed files, or no longer.');
  const { file: row, pieces, cut } = change;
  const { added: _added, removed: _removed, ...about } = row;
  return { parts: [{ file: about, pieces, ...(cut && { cut }) }] };
};

// Only the box of a session has its files, so whoever asks for them has to say where that is.
const away = (
  sessions: PretendSessions,
  method: string,
  params: unknown,
): { error: FrameError } | undefined => {
  if (method !== 'diff.list' && method !== 'diff.file') return undefined;
  if (!requests.isParams(method, params) || !sessions.has(params.session)) return undefined;
  const isHere = sessions.owner(params.session).box === network.harbour;
  return isHere ? undefined : no('away', 'the box of this session cannot be reached now');
};

// What the sessions here have changed. Nothing an agent does here changes it.
export const pretendChanges: { away: typeof away; list: typeof list; file: typeof file } = {
  away,
  list,
  file,
};
