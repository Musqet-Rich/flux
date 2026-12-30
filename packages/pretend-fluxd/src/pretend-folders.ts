import type { FrameError } from '@flux/protocol';
import { requests } from '@flux/protocol';

import { network } from './network.ts';
import { pretendChanges } from './pretend-changes.ts';
import { pretendFolderFiles } from './pretend-folder-files.ts';
import type { PretendSessions } from './pretend-sessions.ts';
import { pretendWorktree } from './pretend-worktree.ts';

type Answered = { parts: unknown[] } | { error: FrameError };

const answer = (
  sessions: PretendSessions,
  method: string,
  params: unknown,
): Answered | undefined => {
  if (method === 'diff.list' && requests.isParams(method, params)) {
    return pretendChanges.list(sessions, params);
  }
  if (method === 'diff.file' && requests.isParams(method, params)) {
    return pretendChanges.file(sessions, params);
  }
  if (method === 'files.list' && requests.isParams(method, params)) {
    return pretendFolderFiles.list(sessions, params);
  }
  if (method === 'files.read' && requests.isParams(method, params)) {
    return pretendFolderFiles.read(sessions, params);
  }
  if (method === 'files.sent' && requests.isParams(method, params)) {
    return pretendFolderFiles.sent(sessions, params);
  }
  if (method === 'worktree.look' && requests.isParams(method, params)) {
    return sessions.has(params.session)
      ? { parts: [pretendWorktree(sessions, params.session)] }
      : { error: { code: 'not_found', text: 'there is no such session' } };
  }
  return undefined;
};

const methods = ['diff.list', 'diff.file', 'files.list', 'files.read'] as const;

// Only the box of a session has its folder, so whoever asks about that has to say where it is.
const away = (sessions: PretendSessions, method: string, params: unknown): Answered | undefined => {
  const known = methods.find((one) => one === method);
  if (known === undefined || !requests.isParams(known, params)) return undefined;
  const { session } = params;
  if (!sessions.has(session) || sessions.owner(session).box === network.harbour) return undefined;
  return { error: { code: 'away', text: 'the box of this session cannot be reached now' } };
};

// What is asked about the folder of a session, and what its agent gave the person. Nothing if it is another question.
export const pretendFolders: { answer: typeof answer; away: typeof away } = { answer, away };
