import type { Agent, AgentHistory } from '../src/agent/agent.ts';
import { SessionRunningError } from '../src/agent/session-running-error.ts';

export interface SlowAgent {
  readonly agent: Agent;
  // Of how many processes the history was asked while they still ran.
  readonly early: () => number;
}

// An agent that takes its time to end, and until then its history lacks what its process has read.
// It refuses a second process of a session, as the real one does. `pause`: how long an end takes.
export const slowAgent = (agent: Agent, pause: () => Promise<void>): SlowAgent => {
  // Of the sessions with a process: their history as it was when that started.
  const old = new Map<string, AgentHistory | undefined>();
  let early = 0;
  const start: Agent['start'] = async (options) => {
    const { session, onEvent } = options;
    if (old.has(session)) throw new SessionRunningError(session);
    old.set(session, await agent.history(options));
    try {
      const inner = await agent.start({
        ...options,
        onEvent: (event) => {
          if (event.kind === 'exited') old.delete(session);
          onEvent(event);
        },
      });
      const end = async (): Promise<void> => {
        await pause();
        await inner.end();
      };
      return {
        id: inner.id,
        offers: inner.offers,
        send: (message) => inner.send(message),
        cancel: (id) => inner.cancel(id),
        stop: () => inner.stop(),
        answer: (id, answer) => {
          inner.answer(id, answer);
        },
        setModel: (model) => inner.setModel(model),
        setEffort: (effort) => inner.setEffort(effort),
        compact: (keep) => inner.compact(keep),
        contextSize: () => inner.contextSize(),
        takeUsage: () => inner.takeUsage(),
        stopBackground: (id) => inner.stopBackground(id),
        end,
      };
    } catch (error) {
      old.delete(session);
      throw error;
    }
  };
  const history: Agent['history'] = (place) => {
    if (!old.has(place.session)) return agent.history(place);
    early += 1;
    return Promise.resolve(old.get(place.session));
  };
  return { agent: { ...agent, start, history }, early: () => early };
};
