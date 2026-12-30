import type { QueueItem, Report, SessionState } from '@flux/protocol';

import type { Agent, AgentMessage, SignInFound } from '../src/agent/agent.ts';
import type { Script, ScriptedOptions } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { Draft } from '../src/log/log-store.ts';
import { lookAlways } from './look-always.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { teamIn, type TeamWorld } from './team-world.ts';

export interface GivingWorld extends Omit<TeamWorld, 'log'> {
  // The one that runs now.
  readonly box: () => RunningBox;
  readonly boss: string;
  // A Lead at rest, and its Builder. Their agents do what the script says.
  readonly lead: string;
  readonly builder: string;
  // What the agents have read, the oldest first.
  readonly read: string[];
  // The Builder reports, unless another is named, and the box hears of it.
  readonly report: (id: string, more?: Partial<Report>, session?: string) => void;
  readonly state: (session: string, state?: Partial<SessionState>) => void;
  // Its clock goes on by so much, and then comes the look of every few seconds.
  readonly pass: (time: number) => void;
  // The wakes of a session as they stand now, also those that came back, in the order that this was written.
  readonly wakes: (session?: string) => QueueItem[];
  // Until it was given so many, and is at rest again.
  readonly woken: (count: number, session?: string) => Promise<void>;
  // Another fluxd in the same folder.
  readonly again: (options?: BoxOptions) => Promise<void>;
}

export const second = 1000;
export const minute = 60 * second;

export interface GivingOptions extends Pick<ScriptedOptions, 'compact' | 'stop'> {
  readonly script?: Script;
  readonly signIn?: () => SignInFound | 'no answer';
  // Before each start of an agent, by which it is of all. Left out, nothing holds it.
  readonly starting?: (attempt: number) => Promise<unknown>;
}

const write = {
  state: (session: string, of: Partial<SessionState>): Draft => {
    const body = { run: 'finished', doing: 'none', ...of } as const;
    return { kind: 'session.state', session, term: 1, body };
  },
  report: (session: string, id: string, its: Partial<Report>): Draft => {
    const body: Report = { id, kind: 'done', needs: 'none', status: `says ${id}`, ...its };
    return { kind: 'report', session, term: 1, body };
  },
};

const isWake = ({ what }: Pick<QueueItem, 'what'>): boolean => what === 'wake';

// An agent that does what it is told here, and what it has read goes into this list.
const noting = (
  read: string[],
  {
    script = (): [] => [],
    starting = (): Promise<void> => Promise.resolve(),
    ...more
  }: GivingOptions,
): Agent => {
  let starts = 0;
  const inner = scriptedAgent((messages: readonly AgentMessage[]) => {
    read.push(...messages.map(({ text }) => text));
    return script(messages);
  }, more);
  return {
    ...inner,
    start: async (start) => {
      starts += 1;
      await starting(starts);
      return inner.start(start);
    },
  };
};

// The oldest first.
const wakesIn = ({ store }: RunningBox, session: string): QueueItem[] =>
  store
    .values('queue', session)
    .toSorted((a, b) => a.stamp - b.stamp)
    .map(({ body }) => body)
    .filter((one) => isWake(one));

const aTeam = ({ add, direct }: Pick<TeamWorld, 'add' | 'direct'>): [string, string, string] => {
  const boss = add('boss');
  direct(boss);
  const lead = add('its lead', 'director');
  return [boss, lead, add('its builder', lead)];
};

// A box with a clock that stands still, a Director, its Lead and a Builder of that one. What the Builder
// reports is written by hand, and the Lead is given it.
export const givingWorld = async (
  given: GivingOptions = {},
  options: BoxOptions = {},
): Promise<GivingWorld> => {
  let time = 1_800_000_000_000;
  const read: string[] = [];
  const agent = noting(read, given);
  const now = (): number => time;
  let running = await runningBox(agent, { now, ...options });
  lookAlways(running);
  const box = (): RunningBox => running;
  const team = teamIn(running.store);
  const state: GivingWorld['state'] = (session, of = {}) => {
    box().store.append([write.state(session, of)]);
  };
  const [boss, lead, builder] = aTeam(team);
  for (const one of [lead, builder]) state(one);
  const wakes = (session = lead): QueueItem[] => wakesIn(box(), session);
  return {
    ...team,
    box,
    boss,
    lead,
    builder,
    read,
    state,
    wakes,
    report: (id, its = {}, session = builder) => {
      box().store.append([write.report(session, id, its)]);
      box().sessions.look();
    },
    pass: (passed) => {
      time += passed;
      box().sessions.retry();
    },
    woken: (count, session = lead) =>
      box().until(
        () =>
          wakes(session).filter(({ status }) => status === 'given').length >= count &&
          box().state(session)?.doing === 'none',
      ),
    again: async (its = {}) => {
      await box().sessions.close();
      running = await runningBox(agent, { in: box().folder, now, ...options, ...its });
      lookAlways(running);
      running.sessions.look();
    },
  };
};
