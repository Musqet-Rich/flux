import type { Agent } from '../src/agent/agent.ts';

// The end of its first process waits for `gone`.
export const slowToEnd = (
  agent: Agent,
): { agent: Agent; ending: Promise<void>; gone: () => void } => {
  const [ending, gone] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const waiting = [gone.promise].values();
  const start: Agent['start'] = async (options) => {
    const session = await agent.start(options);
    const inner = session.end.bind(session);
    return Object.assign(session, {
      end: async (): Promise<void> => {
        ending.resolve();
        await waiting.next().value;
        await inner();
      },
    });
  };
  return { agent: { ...agent, start }, ending: ending.promise, gone: gone.resolve };
};
