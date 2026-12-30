import type { PullRequest } from '@flux/protocol';
import { vi } from 'vitest';

import type { LogStore } from '../src/log/log-store.ts';
import { PullRequestLooks } from '../src/pull-requests/pull-request-looks.ts';
import {
  type PullRequestWatchParts,
  watchPullRequests,
} from '../src/pull-requests/watch-pull-requests.ts';
import { type AnswersWorld, answersWorld } from './answers-world.ts';
import { type HandGithub, handGithub } from './hand-github.ts';

const minute = 60_000;

export const openPullRequest = (id: string, more: Partial<PullRequest> = {}): PullRequest => ({
  id,
  state: 'open',
  waits: false,
  ...more,
});

// A box whose pull requests are watched, with a GitHub and a clock made by hand.
export interface WatchWorld {
  world: AnswersWorld;
  hub: HandGithub;
  looks: PullRequestLooks;
  // The sessions for which something new was put into the queue.
  poked: string[];
  time: () => number;
  // Says that a session has these.
  has: (pullRequests: readonly PullRequest[], session?: string) => void;
  // Opens one more session.
  another: (name: string) => string;
  now: (session?: string) => PullRequest[];
  // The place in the log of what the session has now.
  written: () => number;
  start: (log?: LogStore) => Promise<void>;
  // So many minutes go by.
  pass: (minutes: number) => Promise<void>;
  // So many minutes go by in which no clock rings, as the box sleeps.
  sleep: (minutes: number) => void;
  // A fault makes the run fail, unless they are kept here.
  keepFaults: () => unknown[];
  end: () => Promise<void>;
  // Ends the watch and gives the clock back.
  done: () => Promise<void>;
}

const sessionsOf = (
  world: AnswersWorld,
): Pick<WatchWorld, 'has' | 'another' | 'now' | 'written'> => ({
  has: (pullRequests, session = world.session) => {
    const body = { run: 'finished', doing: 'none', pullRequests };
    world.append({ kind: 'session.state', session, term: 1, body });
  },
  another: (name) => {
    const session = `${world.box.id}-${name}`;
    const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
    world.append({ kind: 'session.created', session, body });
    return session;
  },
  now: (session = world.session) =>
    world.store.values('session.state', session)[0]?.body.pullRequests ?? [],
  written: () => world.store.values('session.state', world.session)[0]?.seq ?? 0,
});

const partsWith = (
  box: string,
  github: HandGithub,
): Omit<PullRequestWatchParts, 'log' | 'now' | 'fault'> & Pick<WatchWorld, 'poked'> => {
  const poked: string[] = [];
  return {
    github,
    looks: new PullRequestLooks(),
    box,
    live: () => {},
    newId: () => crypto.randomUUID(),
    poke: (session) => {
      poked.push(session);
    },
    poked,
  };
};

export const watchWorld = async (): Promise<WatchWorld> => {
  const world = await answersWorld();
  const hub = handGithub();
  const parts = partsWith(world.box.id, hub);
  let time = 1_000_000;
  let faults: unknown[] | undefined;
  let end: WatchWorld['end'] | undefined;
  const pass = async (minutes: number): Promise<void> => {
    if (minutes === 0) return;
    time += minute;
    await vi.advanceTimersByTimeAsync(minute);
    await pass(minutes - 1);
  };
  const fault = (error: unknown): void => {
    // Nobody catches it, so the run fails.
    if (faults === undefined) throw error;
    faults.push(error);
  };
  vi.useFakeTimers();
  return {
    ...sessionsOf(world),
    world,
    hub,
    looks: parts.looks,
    poked: parts.poked,
    time: () => time,
    start: async (log = world.store) => {
      end = watchPullRequests({ ...parts, log, now: () => time, fault });
      await vi.advanceTimersByTimeAsync(0);
    },
    pass,
    sleep: (minutes) => {
      time += minutes * minute;
    },
    keepFaults: () => {
      faults = [];
      return faults;
    },
    end: async () => {
      await end?.();
    },
    done: async () => {
      await end?.();
      vi.useRealTimers();
    },
  };
};
