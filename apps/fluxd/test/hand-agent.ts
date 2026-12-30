import type { Agent, AgentEvent, AgentMessage, AgentSession } from '../src/agent/agent.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { bell } from './bell.ts';

export interface HandAgent {
  readonly agent: Agent;
  readonly given: AgentMessage[];
  // Until it was given this many.
  readonly gave: (count: number) => Promise<void>;
  // As if the latest process of it said this.
  readonly tell: (...events: readonly AgentEvent[]) => void;
}

const nothing = (): Promise<never> => Promise.reject(new Error('not by hand'));

// An agent that does nothing by itself: the test says what it says, for what a script cannot do.
// `more`: what is different about its sessions.
export const handAgent = (more: Partial<AgentSession> = {}): HandAgent => {
  const given: AgentMessage[] = [];
  const { ring, until } = bell();
  let onEvent: ((event: AgentEvent) => void) | undefined;
  const agent: Agent = {
    ...scriptedAgent(() => []),
    start: (options) => {
      onEvent = options.onEvent;
      return Promise.resolve({
        id: options.session,
        offers: { models: [] },
        cancel: nothing,
        stop: nothing,
        answer: () => {},
        setModel: nothing,
        setEffort: nothing,
        compact: nothing,
        contextSize: nothing,
        takeUsage: () => Promise.resolve([]),
        stopBackground: nothing,
        end: () => Promise.resolve(),
        ...more,
        send: (message) => {
          given.push(message);
          ring();
          return more.send?.(message) ?? 'given';
        },
      });
    },
  };
  return {
    agent,
    given,
    gave: (count) => until(() => given.length >= count),
    tell: (...events) => {
      for (const event of events) onEvent?.(event);
    },
  };
};

export const ended = (answered: readonly string[]): AgentEvent => ({
  kind: 'turn-ended',
  how: 'finished',
  answered,
  usage: [],
});
