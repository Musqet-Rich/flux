import type { Agent } from '../src/agent/agent.ts';

// The same agent, and in `waits` each pull request that it was told it waits for now, once for each time.
export const whatItWaitsFor = (agent: Agent, waits: string[]): Agent => ({
  ...agent,
  start: (options) =>
    agent.start({
      ...options,
      onEvent: (event) => {
        if (event.kind === 'tool-ended' && !event.failed) {
          const id = /^You wait for (\S+#\d+)\. /u.exec(event.output ?? '')?.[1];
          if (id !== undefined) waits.push(id);
        }
        options.onEvent(event);
      },
    }),
});
