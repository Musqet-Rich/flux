import type { CommandName, EntryBodies, Report, SessionState } from '@flux/protocol';

import type { ToolAnswer } from '../src/agent/agent.ts';
import { whoStopped } from '../src/team/who-stopped.ts';
import { APP } from './box-log.ts';
import { ended, handAgent } from './hand-agent.ts';
import { noDetails } from './no-details.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { teamIn, type TeamWorld } from './team-world.ts';
import { watchedAgent } from './watched-agent.ts';

export interface ReadWorld extends Omit<TeamWorld, 'log'> {
  readonly box: RunningBox;
  // The one whose agent is in the middle of a turn, and reads.
  readonly manager: string;
  readonly read: (input?: object, isSubagent?: boolean) => Promise<ToolAnswer>;
  // The names of the tools that its agent has.
  readonly tools: () => string[];
  // Its turn ends as finished.
  readonly finish: () => Promise<void>;
  // The next one begins with this.
  readonly goOn: (text?: string) => Promise<void>;
  readonly die: () => void;
  readonly report: (session: string, id: string, more?: Partial<Report>) => void;
  readonly state: (session: string, state: Partial<SessionState>) => void;
  // As if this had been asked of a session, and what came of it. An app asks, unless `by` says more.
  readonly asked: (session: string, name: CommandName, more?: Asked) => void;
  // The reports that were written as read by the manager itself.
  readonly given: () => string[][];
}

// Who stopped a session, or had it go on: `stopped by operator`.
export const lastDone = ({ store }: RunningBox, session: string): string | undefined => {
  const found = whoStopped(store, session);
  return found && `${found.did} by ${found.by}`;
};

export interface Asked {
  readonly args?: object;
  readonly by?: string;
  readonly result?: Partial<EntryBodies['command.result']>;
}

const writing = ({ store }: RunningBox): Pick<ReadWorld, 'report' | 'state' | 'asked'> => {
  let count = 0;
  return {
    report: (session, id, more = {}) => {
      const body = { id, kind: 'done', needs: 'none', status: `I am done with ${id}.`, ...more };
      store.append([{ kind: 'report', session, term: 1, body }]);
    },
    state: (session, more) => {
      const body = { run: 'finished', doing: 'none', ...more };
      store.append([{ kind: 'session.state', session, term: 1, body }]);
    },
    asked: (session, name, { args = {}, by = `app:${APP}`, result = { state: 'done' } } = {}) => {
      count += 1;
      const id = `asked-${String(count)}`;
      const until = 24 * 60 * 60_000;
      store.append([
        { kind: 'command', body: { id, to: session, name, args, by, until } },
        { kind: 'command.result', body: { id, ...result } },
      ]);
    },
  };
};

// A box with a Lead, or the Director, that is in the middle of a turn.
export const readWorld = async (
  role: 'director' | 'lead' | 'builder' | 'ordinary' = 'lead',
  options: BoxOptions = {},
  agent: Parameters<typeof handAgent>[0] = {},
): Promise<ReadWorld> => {
  const hand = handAgent(agent);
  const { watched, starts } = watchedAgent(hand.agent);
  const box = await runningBox(watched, { details: noDetails, ...options });
  const team = teamIn(box.store);
  team.direct(team.add('boss'));
  const reportsTo = {
    director: null,
    ordinary: null,
    lead: 'director',
    builder: team.add('its lead', 'director'),
  }[role];
  const { session: manager } = box.open('go', { reportsTo });
  await hand.gave(1);
  if (role === 'director') team.direct(manager);
  return {
    ...team,
    ...writing(box),
    box,
    manager,
    read: (input = {}, isSubagent = false) => {
      const answer = starts.at(-1)?.tools?.call('flux_read', input, isSubagent);
      return answer ?? Promise.reject(new TypeError('it has no tools'));
    },
    tools: () => (starts.at(-1)?.tools?.list ?? []).map(({ name }) => name),
    finish: async () => {
      const count = box.bodies('turn.ended', manager).length + 1;
      hand.tell(ended(hand.given.slice(-1).map(({ id }) => id)));
      await box.turns(manager, count);
    },
    goOn: async (text = 'more') => {
      const count = hand.given.length + 1;
      box.send(manager, text);
      await hand.gave(count);
    },
    die: () => {
      hand.tell({ kind: 'exited', how: 'died', reason: 'it broke' });
    },
    given: () =>
      box
        .bodies('queue', manager)
        .filter(({ what }) => what === 'reports_read')
        .map(({ reports }) => (reports ?? []).map(({ id }) => id)),
  };
};
