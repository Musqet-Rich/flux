import type { Agent, AgentHistory, AgentStart } from '../src/agent/agent.ts';

export interface WatchedAgent {
  readonly watched: Agent;
  // What it was started with, each time.
  readonly starts: AgentStart[];
  // How many of its processes run now.
  readonly running: () => number;
}

// The same agent, and what a test wants to know of how it is used.
export const watchedAgent = (
  agent: Agent,
  // Each start waits for this.
  ready: Promise<void> = Promise.resolve(),
): WatchedAgent => {
  const starts: AgentStart[] = [];
  let running = 0;
  const start: Agent['start'] = async (options) => {
    starts.push(options);
    await ready;
    running += 1;
    return agent.start({
      ...options,
      onEvent: (event) => {
        if (event.kind === 'exited') running -= 1;
        options.onEvent(event);
      },
    });
  };
  return { watched: { ...agent, start }, starts, running: () => running };
};

// It tells the truth about its history when it starts, and this from then on.
export const withHistory = (agent: Agent, later: () => Promise<AgentHistory>): Agent => {
  let calls = 0;
  return {
    ...agent,
    history: (place) => {
      calls += 1;
      return calls === 1 ? agent.history(place) : later();
    },
  };
};
