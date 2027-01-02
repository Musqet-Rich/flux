import { randomUUID } from 'node:crypto';

import type { Agent } from '../src/agent/agent.ts';
import type { CommandParts } from '../src/commands/may-do.ts';
import { runSessions } from '../src/commands/run-sessions.ts';
import type { Live } from '../src/session/live.ts';
import { bell } from './bell.ts';
import { besideLog } from './beside-log.ts';
import { type BoxAsks, boxAsks } from './box-asks.ts';
import { BOX, type BoxLog, boxLog } from './box-log.ts';
import { named } from './named.ts';

export interface Box extends BoxLog {
  readonly folder: string;
  readonly sessions: ReturnType<typeof runSessions>;
  // Of messages, really on the disk.
  readonly attachments: ReturnType<typeof besideLog>['attachments'];
  readonly live: Live[];
  readonly troubles: unknown[];
  // Resolves once this holds. Looks again whenever something was written or shown, or a worktree is asked for.
  readonly until: (holds: () => boolean) => Promise<void>;
}

export type RunningBox = Box & BoxAsks;

export interface BoxOptions extends Partial<CommandParts> {
  // Between the store and all that writes to it.
  readonly around?: (store: Box['store']) => Box['store'];
  // Left out, it was never away.
  readonly awake?: Parameters<typeof runSessions>[1];
}

// The same, and it rings once a worktree is asked for.
const ringing = (repos: CommandParts['repos'], ring: () => void): CommandParts['repos'] => ({
  list: () => repos.list(),
  check: (wanted) => repos.check(wanted),
  files: repos.files,
  leaving: (wanted) => {
    const looking = repos.leaving(wanted);
    ring();
    return looking;
  },
  isClean: (folder) => repos.isClean(folder),
  isGone: (folder) => repos.isGone(folder),
  forget: (folder) => repos.forget(folder),
  finish: (isNamed) => repos.finish(isNamed),
  worktree: (wanted) => {
    const making = repos.worktree(wanted);
    ring();
    return making;
  },
});

// A box with a real log in this folder, and this agent under the name `claude`. Whoever starts it
// also closes it and its store.
export const startBox = (agent: Agent, folder: string, options: BoxOptions = {}): RunningBox => {
  const { around = (one: Box['store']): Box['store'] => one, awake, ...parts } = options;
  const { now = (): number => 1000, newId = randomUUID } = parts;
  const written = boxLog(folder, now);
  const beside = besideLog(folder, now);
  const { repos = beside.repos } = parts;
  const live: Live[] = [];
  const troubles: unknown[] = [];
  const { ring, until } = bell();
  const keepIn =
    <T>(list: T[]) =>
    (one: T): void => {
      list.push(one);
      ring();
    };
  const sessions = runSessions(
    {
      box: BOX,
      log: around(written.store),
      agents: new Map([['claude', { agent: named(agent), ownModel: 'large' }]]),
      signIn: () => ({ env: {} }),
      reposFolder: folder,
      features: [],
      endLeftovers: () => Promise.resolve(),
      eraseHistory: () => Promise.resolve(),
      live: keepIn(live),
      ...beside,
      trouble: keepIn(troubles),
      waking: () => {},
      isPaused: () => false,
      cutsAt: () => {},
      now,
      newId,
      isFromMember: () => true,
      ...parts,
      repos: ringing(repos, ring),
    },
    awake,
  );
  const box = {
    folder,
    sessions,
    attachments: beside.attachments,
    live,
    troubles,
    until,
    ...written,
  };
  return { ...box, ...boxAsks(box, { now, newId }) };
};
