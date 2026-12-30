import type { PullRequest, QueueItem } from '@flux/protocol';
import { onTestFinished, vi } from 'vitest';

import type { Agent } from '../src/agent/agent.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { LogStore } from '../src/log/log-store.ts';
import { byText } from './by-text.ts';
import { type HandGithub, handGithub } from './hand-github.ts';
import { say } from './running-agent.ts';
import { runningWhole } from './running-whole.ts';
import { sessionsWorld } from './sessions-world.ts';

export const waitedFor = 'github.com/team/web#12';
const address = 'https://github.com/team/web/pull/12';
const app = `app:${'an-app'.padEnd(22, '_')}`;

export interface WaitingBox {
  readonly store: LogStore;
  readonly hub: HandGithub;
  // All that the agents were given.
  readonly given: string[];
  readonly session: () => string;
  readonly mine: () => PullRequest | undefined;
  readonly queue: () => QueueItem[];
  // What was put there of a pull request.
  readonly news: () => QueueItem[];
  // Until this holds, with no time going by.
  readonly until: (holds: () => boolean) => Promise<void>;
  readonly pass: (minutes: number) => Promise<void>;
  // At the message "work" the agent works until then.
  readonly endWork: () => void;
  // Ends the fluxd that runs.
  readonly end: () => Promise<void>;
  // Another one on the same log. `around`: what is between that and all that it writes.
  readonly again: (around?: (store: LogStore) => LogStore) => void;
  // From the operator. Gives back its id.
  readonly command: (name: string, args: object) => string;
}

const agentThat = (given: string[], worked: Promise<void>): Agent => {
  const steps = byText({
    begin: [
      { do: 'publish', address },
      { do: 'call', tool: 'flux_pr', input: { pr: address } },
      say('I wait.'),
    ],
    work: [say('I begin.'), { do: 'wait', until: worked }],
  });
  return scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return [...steps(messages), say('I see.')];
  });
};

const until: WaitingBox['until'] = async (holds) => {
  await vi.waitUntil(holds, { interval: 5 });
};

const readIn = (store: LogStore): Pick<WaitingBox, 'session' | 'mine' | 'queue' | 'news'> => {
  const session = (): string => store.values('session.created')[0]?.session ?? '';
  const queue = (): QueueItem[] => store.values('queue', session()).map(({ body }) => body);
  return {
    session,
    news: () => queue().filter(({ what }) => what === 'pull_request'),
    mine: () => store.values('session.state')[0]?.body.pullRequests?.[0],
    queue,
  };
};

// All of a box, with a GitHub made by hand, whose one session has opened a pull request, waits for it and
// has ended its turn. Its minutes go by when the test says so.
export const waitingBox = async (): Promise<WaitingBox> => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const world = await sessionsWorld();
  const { store } = world;
  const hub = handGithub();
  const given: string[] = [];
  const clock = { now: 1000 };
  const work = Promise.withResolvers<void>();
  const { end, again } = await runningWhole(world, agentThat(given, work.promise), hub, clock);
  const args = { agent: 'claude', title: 'x', message: { text: 'begin' } };
  store.append([world.order({ args })[1]]);
  again();
  await until(() => store.values('session.state')[0]?.body.turn?.how === 'finished');
  const pass = async (minutes: number): Promise<void> => {
    if (minutes === 0) return;
    clock.now += 60_000;
    await vi.advanceTimersByTimeAsync(60_000);
    await pass(minutes - 1);
  };
  const read = readIn(store);
  return {
    ...read,
    store,
    hub,
    given,
    until,
    pass,
    endWork: work.resolve,
    end,
    again,
    command: (name, more) => {
      const id = crypto.randomUUID();
      const body = { id, to: read.session(), name, args: more, by: app, until: clock.now + 60_000 };
      store.append([{ kind: 'command', body }]);
      return id;
    },
  };
};
