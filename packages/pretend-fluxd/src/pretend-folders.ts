import type { FrameError } from '@flux/protocol';
import { requests } from '@flux/protocol';

import { network } from './network.ts';
import { pretendChanges } from './pretend-changes.ts';
import type { FoldersFrom } from './pretend-folder-files.ts';
import { pretendFolderFiles } from './pretend-folder-files.ts';
import type { PretendSessions } from './pretend-sessions.ts';
import { pretendWorktree } from './pretend-worktree.ts';

type Answered = { parts: unknown[] } | { error: FrameError };

const answer = (from: FoldersFrom, method: string, params: unknown): Answered | undefined => {
  if (method === 'diff.list' && requests.isParams(method, params)) {
    return pretendChanges.list(from.sessions, params);
  }
  if (method === 'diff.file' && requests.isParams(method, params)) {
    return pretendChanges.file(from.sessions, params);
  }
  if (method === 'files.list' && requests.isParams(method, params)) {
    return pretendFolderFiles.list(from, params);
  }
  if (method === 'files.read' && requests.isParams(method, params)) {
    return pretendFolderFiles.read(from, params);
  }
  if (method === 'files.sent' && requests.isParams(method, params)) {
    return pretendFolderFiles.sent(from, params);
  }
  if (method === 'worktree.look' && requests.isParams(method, params)) {
    return from.sessions.has(params.session)
      ? { parts: [pretendWorktree(from.sessions, params.session)] }
      : { error: { code: 'not_found', text: 'there is no such session' } };
  }
  return undefined;
};

const others = new Set([network.workshop, network.attic]);
const methods = ['diff.list', 'diff.file', 'files.list', 'files.read'] as const;

// Only the box of a session has its folder, and each box its shared one, so whoever asks about one has
// to say where it is.
const away = (sessions: PretendSessions, method: string, params: unknown): Answered | undefined => {
  const known = methods.find((one) => one === method);
  if (known === undefined || !requests.isParams(known, params)) return undefined;
  const { session = '' } = params;
  const box = 'box' in params ? params.box : undefined;
  const at = box ?? (sessions.has(session) ? sessions.owner(session).box : network.harbour);
  if (at === network.harbour || !others.has(at)) return undefined;
  return { error: { code: 'away', text: 'the box of this session cannot be reached now' } };
};

// What is asked about the folder of a session, and what its agent gave the person. Nothing if it is another question.
export const pretendFolders: { answer: typeof answer; away: typeof away } = { answer, away };
