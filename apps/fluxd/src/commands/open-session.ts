import type { CommandArgs, RefusedCode, SessionState } from '@flux/protocol';
import { repoName } from '@flux/protocol';
import { statSync } from 'node:fs';

import type { Draft } from '../log/log-store.ts';
import { sessionLog } from '../session/session-log.ts';
import { sessionNames } from '../session/session-names.ts';
import type { SessionParts } from '../session/session-parts.ts';
import { messageEntries } from './message-entries.ts';
import type { Outcome } from './outcome.ts';

type Asked = CommandArgs['session.open'];

// One that cannot be looked at is no place for an agent either.
const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

// Where the session starts: in a folder that is there, or in a worktree that is still to be made.
interface Start {
  readonly folder: string | null;
  readonly branch: string | null;
}

// Every field, as `null` says "none" and a missing one "I do not know it".
const fresh = (args: Asked, { folder, branch }: Start, now: number): SessionState => ({
  run: folder === null ? 'working' : 'finished',
  since: now,
  why: null,
  doing: folder === null ? 'worktree' : 'none',
  afterTurn: null,
  turn: null,
  background: null,
  context: null,
  contextCompacted: null,
  folder,
  repo: args.repo ?? null,
  branch,
  pullRequests: null,
  foundSignIns: null,
  model: args.model ?? null,
  effort: args.effort ?? null,
  answered: null,
});

const startOf = (
  { box, reposFolder }: SessionParts,
  { repo, branch = null, worktree }: Asked,
): Start | { refused: RefusedCode } => {
  const isNamed = typeof repo?.remote === 'string';
  const hasWorktree = isNamed || worktree === true;
  // A branch of a folder that others work in as well would be changed under them.
  if (branch !== null && !hasWorktree) return { refused: 'unsupported' };
  if (typeof repo?.box === 'string' && repo.box !== box) return { refused: 'not_possible' };
  const folder = repo?.folder ?? reposFolder;
  const isThere = isNamed ? repoName.isName(repo.remote) : isFolder(folder);
  if (!isThere || (hasWorktree && !repo)) return { refused: 'not_possible' };
  return { folder: hasWorktree ? null : folder, branch };
};

// A session in the folder of the repos, in one that is named, or in a worktree of a repo
// (4-session-life, 3.1).
export const openSession = (parts: SessionParts, id: string, args: Asked): Outcome => {
  const { box, agents, newId, now } = parts;
  const { agent, title, message, repo, reportsTo } = args;
  // A manager needs its reports.
  if (typeof reportsTo === 'string' || !agents.has(agent)) return { refused: 'unsupported' };
  const start = startOf(parts, args);
  if ('refused' in start) return start;
  const session = sessionNames.of(box, newId());
  const log = sessionLog(parts, session);
  const created: Draft = {
    kind: 'session.created',
    session,
    body: { agent, title, message, repo: repo ?? null, reportsTo: null },
  };
  return {
    entries: [
      created,
      { kind: 'session.state', session, term: 1, body: fresh(args, start, now()) },
      ...messageEntries(log, { id, newId }, { message, mode: 'queue' }),
    ],
    answer: { session },
    session,
  };
};
