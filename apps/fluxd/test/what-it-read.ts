import type { Agent } from '../src/agent/agent.ts';

// The same agent, and in `read` the id of each message that one of its turns read and kept. One that
// two turns read is in there twice.
export const whatItRead = (agent: Agent, read: string[]): Agent => ({
  ...agent,
  start: (options) => {
    let inTurn: string[] = [];
    return agent.start({
      ...options,
      onEvent: (event) => {
        if (event.kind === 'message' && event.state === 'read') inTurn.push(event.id);
        if (event.kind === 'turn-ended') read.push(...inTurn.splice(0));
        // Only its history says what is left of a turn that was cut.
        if (event.kind === 'exited') {
          const cut = inTurn;
          inTurn = [];
          void agent.history(options).then((kept) => {
            read.push(...cut.filter((id) => kept?.read.has(id) === true));
            return kept;
          });
        }
        options.onEvent(event);
      },
    });
  },
});
