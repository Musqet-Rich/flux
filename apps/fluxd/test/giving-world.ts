import type { QueueItem, Report, SessionState } from '@flux/protocol';

import type { Agent, AgentMessage, SignInFound } from '../src/agent/agent.ts';
import type { Script, ScriptedOptions } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { Draft } from '../src/log/log-store.ts';
import { lookAlways } from './look-always.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { teamIn, type TeamWorld } from './team-world.ts';
import { twoAgents } from './two-agents.ts';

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
  // The computer sleeps for so long, and wakes.
  readonly sleep: (time: number) => void;
  // The wakes of a session as they stand now, also those that came back, in the order that this was written.
  readonly wakes: (session?: string) => QueueItem[];
  // Until it was given so many, and is at rest again.
  readonly woken: (count: number, session?: string) => Promise<void>;
  // Another fluxd in the same folder.
  readonly again: (options?: BoxOptions) => Promise<void>;
}

export const second = 1000;
export const minute = 60 * second;
// What its clock says at first.
export const firstTime = 1_800_000_000_000;

export interface GivingOptions extends Pick<ScriptedOptions, 'compact' | 'stop'> {
  readonly script?: Script;
  // It throws if the agent cannot be used.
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
    signIn: async (place) => {
      const found = await inner.signIn(place);
      return found;
    },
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

// The box, its clock and what moves both.
type Moving = Pick<GivingWorld, 'box' | 'read' | 'pass' | 'sleep' | 'again'>;

const movingBox = async (given: GivingOptions, options: BoxOptions): Promise<Moving> => {
  let time = firstTime;
  const read: string[] = [];
  const agent = noting(read, given);
  const now = (): number => time;
  const start = (its: Parameters<typeof runningBox>[1] = {}): Promise<RunningBox> =>
    runningBox(agent, { now, agents: twoAgents(agent), ...options, ...its });
  let running = await start();
  lookAlways(running);
  const box = (): RunningBox => running;
  return {
    box,
    read,
    pass: (passed) => {
      time += passed;
      box().sessions.retry();
    },
    sleep: (slept) => {
      time += slept;
      box().sessions.woke();
      box().sessions.look();
    },
    again: async (its = {}) => {
      await box().sessions.close();
      running = await start({ in: box().folder, ...its });
      lookAlways(running);
      running.sessions.look();
    },
  };
};

// A box with a clock that stands still, a Director, its Lead and a Builder of that one. What the Builder
// reports is written by hand, and the Lead is given it.
export const givingWorld = async (
  given: GivingOptions = {},
  options: BoxOptions = {},
): Promise<GivingWorld> => {
  const moving = await movingBox(given, options);
  const { box } = moving;
  const team = teamIn(box().store);
  const state: GivingWorld['state'] = (session, of = {}) => {
    box().store.append([write.state(session, of)]);
  };
  const [boss, lead, builder] = aTeam(team);
  for (const one of [lead, builder]) state(one);
  const wakes = (session = lead): QueueItem[] => wakesIn(box(), session);
  return {
    ...team,
    ...moving,
    boss,
    lead,
    builder,
    state,
    wakes,
    report: (id, its = {}, session = builder) => {
      box().store.append([write.report(session, id, its)]);
      box().sessions.look();
    },
    woken: (count, session = lead) =>
      box().until(
        () =>
          wakes(session).filter(({ status }) => status === 'given').length >= count &&
          box().state(session)?.doing === 'none',
      ),
  };
};
