import type { CommandArgs, SessionCreated } from '@flux/protocol';
import { onTestFinished } from 'vitest';

import type { AgentStart, ToolAnswer } from '../src/agent/agent.ts';
import { busyAgents } from './busy-agents.ts';
import { type HandRepos, handRepos } from './hand-repos.ts';
import { lookAlways } from './look-always.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { teamIn, type TeamWorld } from './team-world.ts';

export interface OpenWorld extends HandRepos {
  readonly box: RunningBox;
  readonly team: Omit<TeamWorld, 'log'>;
  // The one whose agent is in the middle of a turn and may ask.
  readonly manager: string;
  // What each agent was started with.
  readonly starts: AgentStart[];
  // As that agent, by a call with this id.
  readonly ask: (input: object, id?: string, isSubagent?: boolean) => Promise<ToolAnswer>;
  // What was opened by it, in order.
  readonly opened: () => SessionCreated[];
  // The id of the last of them.
  readonly newest: () => string;
  readonly orders: () => CommandArgs['session.open'][];
}

export type Role = 'director' | 'lead' | 'builder' | 'ordinary';

const whatCameOf = (
  box: RunningBox,
  manager: string,
): Pick<OpenWorld, 'opened' | 'newest' | 'orders'> => {
  const opened = (): SessionCreated[] =>
    box.bodies('session.created').filter(({ message }) => message.text.startsWith('Do '));
  return {
    opened,
    newest: () => {
      const created = box.store.values('session.created');
      const [last] = opened().slice(-1);
      return created.find(({ body }) => body.message.text === last?.message.text)?.session ?? '';
    },
    orders: () =>
      box
        .bodies('command')
        .filter(({ by }) => by === `session:${manager}`)
        .map(({ args }) => args as CommandArgs['session.open']),
  };
};

// A box with a session of this role, whose agent may use its tools now, and both kinds of agent.
export const openWorld = async (
  role: Role = 'lead',
  options: BoxOptions = {},
): Promise<OpenWorld> => {
  const hand = handRepos();
  const { claude, agents, starts } = busyAgents();
  const box = await runningBox(claude, {
    repos: hand.repos,
    features: ['worktree', 'only-to-know', 'fresh'],
    agents,
    ...options,
  });
  // Before the box is closed, as it waits for each worktree that it asked for.
  onTestFinished(() => {
    for (const _ of hand.asked) hand.failed();
  });
  const team = teamIn(box.store);
  const boss = team.add('boss');
  team.direct(boss);
  const under = { director: null, ordinary: null, lead: 'director', builder: '' }[role];
  const reportsTo = under === '' ? team.add('its lead', 'director') : under;
  const { session: manager } = box.open('go', { reportsTo });
  await box.until(() => box.bodies('msg.agent', manager).length > 0);
  if (role === 'director') team.direct(manager);
  lookAlways(box);
  return {
    ...hand,
    box,
    team,
    manager,
    starts,
    ask: (input, id, isSubagent = false) => {
      const answer = starts[0]?.tools?.call('flux_open', input, isSubagent, id);
      return answer ?? Promise.reject(new TypeError('it has no tools'));
    },
    ...whatCameOf(box, manager),
  };
};
