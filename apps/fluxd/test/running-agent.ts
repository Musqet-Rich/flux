// Shared by the tests of the agent layer. Not a test itself.
import { randomUUID } from 'node:crypto';

import type { Agent, AgentEvent, AgentSession, AgentStart } from '../src/agent/agent.ts';
import type { Script, Step } from '../src/agent/script.ts';

export interface Running {
  readonly session: AgentSession;
  readonly events: AgentEvent[];
  // Resolves with the first event of this kind that nobody has waited for yet.
  readonly next: <K extends AgentEvent['kind']>(kind: K) => Promise<AgentEvent & { kind: K }>;
}

export const open = async (
  agent: Agent,
  more: Partial<AgentStart> = {},
  // Called with each event at the very moment it comes, which `next` is too late for.
  hear: (event: AgentEvent) => void = () => {},
): Promise<Running> => {
  const events: AgentEvent[] = [];
  const taken = new Set<AgentEvent>();
  let wake = Promise.withResolvers<void>();
  const next = async (kind: AgentEvent['kind']): Promise<AgentEvent> => {
    const found = events.find((event) => event.kind === kind && !taken.has(event));
    if (found) {
      taken.add(found);
      return found;
    }
    await wake.promise;
    return next(kind);
  };
  const session = await agent.start({
    session: randomUUID(),
    folder: '/work',
    model: 'large',
    permission: 'allow-all',
    agreed: { beside: [] },
    env: {},
    onEvent: (event) => {
      events.push(event);
      wake.resolve();
      wake = Promise.withResolvers();
      hear(event);
    },
    ...more,
  });
  return { session, events, next: next as Running['next'] };
};

export const never = new Promise<never>(() => {});
export const say = (text: string): Step => ({ do: 'say', text });
// Steps by message id; a message not named here ends its turn at once.
export const byId =
  (steps: Readonly<Record<string, readonly Step[]>>): Script =>
  ([message]) =>
    steps[message?.id ?? ''] ?? [];
export const kinds = (events: readonly AgentEvent[]): string[] =>
  events.map((event) => (event.kind === 'message' ? `${event.id} ${event.state}` : event.kind));
