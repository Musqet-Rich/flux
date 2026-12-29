import type { Agent } from '../src/agent/agent.ts';

// The same agent, but it writes its text in many bits, as a real one does.
export const wordByWord = (agent: Agent): Agent => ({
  ...agent,
  start: (options) =>
    agent.start({
      ...options,
      onEvent: (event) => {
        if (event.kind !== 'text-part') {
          options.onEvent(event);
          return;
        }
        for (const text of event.text.match(/\S+\s*/gu) ?? []) {
          options.onEvent({ ...event, text });
        }
      },
    }),
});
