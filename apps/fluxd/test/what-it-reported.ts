import type { Agent } from '../src/agent/agent.ts';

// What an agent said of a turn that it finished, by the ids of the messages that it read in it.
export type Reported = Map<string, unknown>;

interface Turn {
  // The input of each `flux_report` that has no answer yet.
  readonly asked: Map<string, unknown>;
  // The last one that was taken.
  report: unknown;
}

const none = (): Turn => ({ asked: new Map(), report: undefined });

// The same agent, and in `reported` what it was told is noted. That is all it knows of its reports: whether
// one came into the log is for the rules to say.
export const whatItReported = (agent: Agent, reported: Reported): Agent => ({
  ...agent,
  start: (options) => {
    let turn = none();
    return agent.start({
      ...options,
      onEvent: (event) => {
        if (event.kind === 'tool-started' && event.tool === 'flux_report')
          turn.asked.set(event.id, event.input);
        if (event.kind === 'tool-ended' && !event.failed && turn.asked.has(event.id))
          turn.report = turn.asked.get(event.id);
        if (event.kind === 'turn-ended') {
          const { report } = turn;
          turn = none();
          if (event.how === 'finished' && report !== undefined)
            for (const id of event.answered) reported.set(id, report);
        }
        options.onEvent(event);
      },
    });
  },
});
