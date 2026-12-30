import type { AgentStart } from '../src/agent/agent.ts';
import type { Script, ScriptedOptions } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';

export interface ClearWorld {
  readonly box: RunningBox;
  // What each agent was started with.
  readonly starts: AgentStart[];
  // What the agents were given to read, word by word.
  readonly given: string[];
  // Gives back what came of it.
  readonly clear: (session: string, box?: RunningBox) => string | undefined;
  // Another fluxd in the same folder. `isNew`: its agent has none of the histories.
  readonly again: (options?: { readonly isNew?: boolean }) => Promise<RunningBox>;
}

// A box whose agent holds 50,000 tokens after each turn, unless the script says otherwise.
export const clearWorld = async (
  script: Script = () => [],
  { agent: more, ...options }: BoxOptions & { readonly agent?: ScriptedOptions } = {},
): Promise<ClearWorld> => {
  const starts: AgentStart[] = [];
  const given: string[] = [];
  const make = (): ReturnType<typeof scriptedAgent> => {
    const inner = scriptedAgent((messages) => {
      given.push(...messages.map(({ text }) => text));
      return [{ do: 'use', usage: { model: 'large', input: 50_000 } }, ...script(messages)];
    }, more);
    return {
      ...inner,
      start: (start) => {
        starts.push(start);
        return inner.start(start);
      },
    };
  };
  const agent = make();
  const box = await runningBox(agent, options);
  return {
    box,
    starts,
    given,
    clear: (session, on = box) => {
      const result = on.result(on.command('session.clear', {}, { to: session }));
      return result?.code ?? result?.state;
    },
    again: ({ isNew = false } = {}) => runningBox(isNew ? make() : agent, { in: box.folder }),
  };
};
