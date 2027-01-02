import type { SessionState } from '@flux/protocol';
import { onTestFinished } from 'vitest';

import type { LogStore } from '../src/log/log-store.ts';
import { type SessionLog, sessionLog } from '../src/session/session-log.ts';
import type { SessionParts } from '../src/session/session-parts.ts';
import { WorktreeStep } from '../src/session/worktree-step.ts';
import { BOX, boxLog, type BoxLog } from './box-log.ts';
import { drafts } from './drafts.ts';
import { type HandRepos, handRepos } from './hand-repos.ts';
import { tempFolder } from './temp-folder.ts';

const session = `${BOX}-one`;
const folder = '/a/worktree';
const clock = (): number => 1000;

export interface RemovalWorld extends HandRepos, Pick<BoxLog, 'store' | 'bodies' | 'state'> {
  readonly session: string;
  readonly folder: string;
  readonly parts: SessionParts;
  readonly log: SessionLog;
  readonly step: WorktreeStep;
  // Whether no turn is in the way, and what was done, in order.
  readonly now: { isFree: boolean };
  // The folders in which a command of the terminal runs.
  readonly commandsIn: Set<string>;
  readonly calls: string[];
  readonly change: (more: Partial<SessionState>) => void;
  // This box takes the session, or another one.
  readonly take: (box: string, term: number) => void;
  // A message comes.
  readonly send: () => void;
}

const partsWith = (
  log: LogStore,
  repos: SessionParts['repos'],
  calls: string[],
  commandsIn: ReadonlySet<string>,
): SessionParts => ({
  box: BOX,
  log,
  agents: new Map(),
  signIn: () => ({ env: {} }),
  reposFolder: '/a',
  repos,
  github: { ask: () => Promise.resolve('no_program') },
  features: [],
  patience: {
    started: () => {},
    beat: () => [],
    stuckSince: (one) => new Map<string, number>().get(one),
  },
  endLeftovers: () => Promise.resolve(),
  hasCommand: (at) => commandsIn.has(at),
  live: () => {},
  details: {
    started: () => {},
    ended: () => {},
    over: () => {},
    titlesOf: () => ({ titles: [], all: 0 }),
  },
  attachments: {
    path: () => '',
    content: () => Buffer.from(''),
    hasAll: () => true,
    at: () => 0,
    take: () => true,
    watch: () => () => {},
  },
  notes: { path: () => '', begin: () => {}, read: () => {} },
  pullRequests: { last: () => {}, look: () => Promise.resolve('no_program') },
  accountUse: { heard: () => {}, writeNow: () => {}, writeDue: () => {} },
  waking: () => {},
  isPaused: () => false,
  cutsAt: () => {},
  trouble: (error) => {
    calls.push(String(error));
  },
  now: clock,
  newId: () => 'new',
});

const steps = (
  { parts, log }: Pick<RemovalWorld, 'parts' | 'log'>,
  calls: string[],
): Pick<RemovalWorld, 'step' | 'now'> => {
  const now = { isFree: true };
  const step = new WorktreeStep({
    parts,
    log,
    isFree: () => now.isFree,
    leave: () => {
      calls.push('leave');
      return Promise.resolve();
    },
    made: () => {},
    over: () => {
      calls.push('over');
    },
  });
  return { step, now };
};

// A session with a worktree that rests, and nothing that runs it but what removes that.
export const removalWorld = async (): Promise<RemovalWorld> => {
  const { store, bodies, state } = boxLog(await tempFolder(), clock);
  onTestFinished(() => {
    store.close();
  });
  const hand = handRepos();
  const calls: string[] = [];
  const commandsIn = new Set<string>();
  const parts = partsWith(store, hand.repos, calls, commandsIn);
  const body = { agent: 'claude', title: 'A title', message: { text: 'one' } };
  store.append([{ kind: 'session.created', session, body }]);
  const log = sessionLog(parts, session);
  store.append([log.change({ run: 'finished', doing: 'none', folder, branch: 'topic' })]);
  return {
    ...hand,
    ...steps({ parts, log }, calls),
    session,
    folder,
    store,
    bodies,
    state,
    parts,
    log,
    calls,
    commandsIn,
    change: (more) => {
      store.append([sessionLog(parts, session).change(more)]);
    },
    take: (box, term) => {
      const owner = { box, how: 'taken', position: { log: store.log, seq: 1000 } };
      store.append([{ kind: 'session.owner', session, term, body: owner }]);
    },
    send: () => {
      store.append([drafts.queued(session, 'waits')]);
    },
  };
};
