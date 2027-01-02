import type { QueueItem } from '@flux/protocol';
import { expect } from 'vitest';

import type { AgentEvent, AgentHistory } from '../src/agent/agent.ts';
import { type HandAgent, handAgent } from './hand-agent.ts';
import { managedIn } from './managed-in.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { withHistory } from './watched-agent.ts';

// A box with one agent at work, and an update that waits for it once the test says so.

export const cutsAt = new Date(2027, 0, 2, 14, 32).getTime();
// More than any test has its agent given.
const most = 10;
// What its agent says.
export const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
export const byItself: AgentEvent = { kind: 'turn-opened', by: 'agent' };
export const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };
export const say = (text: string): AgentEvent => ({ kind: 'text', text });
// Its answer came from a model.
export const answers = (text: string): AgentEvent[] => [
  { kind: 'answering', model: 'large' },
  say(text),
];
export const used = { model: 'large', input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
type End = Extract<AgentEvent, { kind: 'turn-ended' }>;
// As `ended`, of a turn in which a model answered.
export const worked = (answered: readonly string[]): End => ({
  kind: 'turn-ended',
  how: 'finished',
  answered,
  usage: [used],
});
// The same of one that failed.
export const failed = (answered: readonly string[]): End => ({
  kind: 'turn-ended',
  how: 'failed',
  why: 'other',
  reason: 'made up',
  answered,
  usage: [used],
});
// The service failed.
export const out = (answered: readonly string[]): AgentEvent => ({
  kind: 'turn-ended',
  how: 'out',
  why: 'service',
  reason: 'made up',
  answered,
  usage: [],
});
export const begins = (id: string, within?: string): AgentEvent => ({
  kind: 'tool-started',
  id,
  tool: 'Bash',
  input: {},
  ...(within !== undefined && { within }),
});
export const ends = (id: string): AgentEvent => ({
  kind: 'tool-ended',
  id,
  output: '',
  failed: false,
});
export const read = (id: string): AgentEvent => ({ kind: 'message', id, state: 'read' });

export interface WarnedWorld extends HandAgent {
  readonly box: RunningBox;
  readonly session: string;
  // The message that its turn was begun with.
  readonly id: string;
  // An update begins to wait for it, or does not wait any more.
  readonly waits: (until?: number) => void;
  // So much later it looks again.
  readonly later: (time: number) => void;
  readonly warnings: () => QueueItem[];
  // The id of the only one.
  readonly warning: () => string;
}

interface Options extends BoxOptions {
  readonly hand?: HandAgent;
  // What its history says once its process is gone.
  readonly history?: () => AgentHistory;
  readonly isManaged?: boolean;
}

// Its first message is read, and its turn runs.
export const warnedWorld = async (options: Options = {}): Promise<WarnedWorld> => {
  const { hand = handAgent(), history, isManaged = false, ...more } = options;
  let cuts: number | undefined;
  let time = 1000;
  const agent = history ? withHistory(hand.agent, () => Promise.resolve(history())) : hand.agent;
  // Once it was warned so often, no update waits any more, so that a slip in "once" fails and does not go on
  // for ever.
  const cutsAtNow = (): number | undefined => (hand.given.length > most ? undefined : cuts);
  const box = await runningBox(agent, { now: () => time, ...more, cutsAt: cutsAtNow });
  const open = (): { session: string; id: string } => {
    if (!isManaged) return box.open('hello');
    const { session, order } = managedIn(box);
    return { session, id: order('hello') };
  };
  const { session, id } = open();
  await hand.gave(1);
  hand.tell(opened, read(id));
  const warnings = (): QueueItem[] =>
    box.bodies('queue', session).filter((one) => one.what === 'update');
  return {
    ...hand,
    box,
    session,
    id,
    waits: (until) => {
      cuts = until;
      box.sessions.look();
    },
    later: (passed) => {
      time += passed;
      box.sessions.look();
    },
    warnings,
    warning: () => {
      expect(warnings()).toHaveLength(1);
      return warnings()[0]?.id ?? '';
    },
  };
};

export interface Reporting extends WarnedWorld {
  // What the agent is asked as its turn is about to end.
  readonly asked: () => string | undefined;
  readonly report: () => Promise<unknown>;
}

// An agent with a manager, warned in its tool.
export const reporting = async (more: object = {}): Promise<Reporting> => {
  let atEnd: (() => string | undefined) | undefined;
  let report: (() => Promise<unknown>) | undefined;
  const plain = handAgent();
  const hand: HandAgent = {
    ...plain,
    agent: {
      ...plain.agent,
      start: (options) => {
        ({ atEnd } = options);
        const input = { kind: 'done', needs: 'none', status: 'All of it.', ...more };
        report = async () => options.tools?.call('flux_report', input);
        return plain.agent.start(options);
      },
    },
  };
  const world = await warnedWorld({ hand, isManaged: true });
  world.tell(begins('one'));
  world.waits(cutsAt);
  return { ...world, asked: () => atEnd?.(), report: async () => report?.() };
};
