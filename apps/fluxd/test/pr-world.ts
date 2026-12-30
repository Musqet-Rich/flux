import type { PullRequest } from '@flux/protocol';

import type { ToolAnswer } from '../src/agent/agent.ts';
import { type LookCame, PullRequestLooks } from '../src/pull-requests/pull-request-looks.ts';
import type { Seen, SeenDetails } from '../src/pull-requests/pull-request-answer.ts';
import { detailsAs, seenAs } from './hand-github.ts';
import { type OrderWorld, orderWorld } from './order-world.ts';
import type { Role } from './open-world.ts';

export interface PrWorld extends OrderWorld {
  readonly pr: (input: object, isSubagent?: boolean) => Promise<ToolAnswer>;
  // Those that somebody wanted a look at, and what comes of it.
  readonly looked: string[];
  readonly github: { comes: () => LookCame | Promise<LookCame> };
  // It was seen like this so many milliseconds ago.
  readonly saw: (id: string, seen: Partial<Seen>, details?: SeenDetails, ago?: number) => void;
  readonly has: (session: string, pullRequests: readonly PullRequest[]) => void;
  readonly now: (session?: string) => PullRequest[];
}

export const prNow = 10_000_000;

// A session in the middle of a turn, with a box whose looks at GitHub are made by hand.
export const prWorld = async (role?: Role): Promise<PrWorld> => {
  const looks = new PullRequestLooks();
  const looked: string[] = [];
  const github: PrWorld['github'] = {
    comes: () => ({ at: prNow, seen: seenAs(), details: detailsAs({ build: 'running' }) }),
  };
  const world = await orderWorld(role, {
    now: () => prNow,
    pullRequests: {
      last: (id) => looks.last(id),
      look: async (id) => {
        looked.push(id);
        return github.comes();
      },
    },
  });
  const { box, manager } = world;
  return {
    ...world,
    pr: (input, isSubagent) => world.call('flux_pr', input, isSubagent),
    looked,
    github,
    saw: (id, seen, details = detailsAs(), ago = 0) => {
      looks.keep(id, { at: prNow - ago, seen: seenAs(seen), details });
    },
    has: (session, pullRequests) => {
      const before = box.state(session) ?? { run: 'finished', doing: 'none' };
      const body = { ...before, pullRequests };
      box.store.append([{ kind: 'session.state', session, term: 1, body }]);
    },
    now: (session = manager) => box.state(session)?.pullRequests ?? [],
  };
};
