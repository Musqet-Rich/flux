import type { QueueItem } from '@flux/protocol';
import { onTestFinished, vi } from 'vitest';

import { PullRequestLooks } from '../src/pull-requests/pull-request-looks.ts';
import { watchPullRequests } from '../src/pull-requests/watch-pull-requests.ts';
import { BOX } from './box-log.ts';
import { type HandGithub, handGithub } from './hand-github.ts';
import { type WakeWorld, wakeWorld } from './wake-world.ts';
import { openPullRequest } from './watch-world.ts';

const minute = 60_000;
export const watchedOne = 'github.com/team/web#1';

export interface WatchedTeam extends Omit<WakeWorld, 'pass'> {
  readonly hub: HandGithub;
  readonly pass: (minutes: number) => Promise<void>;
  // Ends its turn, and waits for the pull request from now on.
  readonly waits: (session: string) => void;
  readonly news: (session: string) => QueueItem[];
  // Its agent is given what became of the pull request, and is done with that at once.
  readonly takes: (session: string) => void;
}

// A team whose log is written by hand, but for what the watch over its pull requests writes.
export const watchedTeam = async (): Promise<WatchedTeam> => {
  const world = await wakeWorld();
  const { log, now, state, item } = world;
  const hub = handGithub();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const end = watchPullRequests({
    github: hub,
    looks: new PullRequestLooks(),
    box: BOX,
    live: () => {},
    newId: () => crypto.randomUUID(),
    poke: () => {},
    log,
    now,
    fault: (error) => {
      throw error;
    },
  });
  onTestFinished(async () => {
    await end();
    vi.useRealTimers();
  });
  const pass = async (minutes: number): Promise<void> => {
    if (minutes === 0) return;
    world.pass(minute);
    await vi.advanceTimersByTimeAsync(minute);
    await pass(minutes - 1);
  };
  const news = (session: string): QueueItem[] =>
    log
      .values('queue', session)
      .map(({ body }) => body)
      .filter(({ what }) => what === 'pull_request');
  return {
    ...world,
    hub,
    pass,
    news,
    waits: (session) => {
      const wait = { since: now() };
      state(session, { pullRequests: [openPullRequest(watchedOne, { waits: true, wait })] });
    },
    takes: (session) => {
      for (const one of news(session)) item(session, { ...one, status: 'given' });
      state(session);
    },
  };
};
