import type { CommandArgs, SessionState } from '@flux/protocol';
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

// Every field, as `null` says "none" and a missing one "I do not know it".
const fresh = (args: Asked, folder: string, now: number): SessionState => ({
  run: 'finished',
  since: now,
  why: null,
  doing: 'none',
  afterTurn: null,
  turn: null,
  background: null,
  context: null,
  contextCompacted: null,
  folder,
  repo: args.repo ?? null,
  branch: null,
  pullRequests: null,
  foundSignIns: null,
  model: args.model ?? null,
  effort: args.effort ?? null,
  answered: null,
});

// A session in the folder of the repos, or in one that is named (4-session-life, 3.1).
export const openSession = (parts: SessionParts, id: string, args: Asked): Outcome => {
  const { box, agents, reposFolder, newId, now } = parts;
  const { agent, title, message, repo, branch, reportsTo } = args;
  // A repo named by its address needs a clone and a worktree, and a manager needs its reports.
  const isLater = [repo?.remote, branch, reportsTo].some((one) => typeof one === 'string');
  if (isLater || !agents.has(agent)) return { refused: 'unsupported' };
  if (typeof repo?.box === 'string' && repo.box !== box) return { refused: 'not_possible' };
  const folder = repo?.folder ?? reposFolder;
  if (!isFolder(folder)) return { refused: 'not_possible' };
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
      { kind: 'session.state', session, term: 1, body: fresh(args, folder, now()) },
      ...messageEntries(log, id, { message, mode: 'queue' }),
    ],
    answer: { session },
    session,
  };
};
