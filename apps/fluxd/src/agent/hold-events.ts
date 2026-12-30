import type { AgentEvent } from './agent.ts';

export interface HeldEvents {
  readonly emit: (event: AgentEvent) => void;
  readonly release: () => void;
}

// Keeps events back until whoever starts the session has it in hand.
export const holdEvents = (onEvent: (event: AgentEvent) => void): HeldEvents => {
  const held: AgentEvent[] = [];
  let free = false;
  return {
    emit: (event) => {
      if (free) onEvent(event);
      else held.push(event);
    },
    release: () => {
      // One that comes while these are handed on joins the end of the list, so it keeps its place.
      for (const event of held) onEvent(event);
      free = true;
    },
  };
};
