import type { Script, ScriptedOptions } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { byText } from './by-text.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';

export interface CompactWorld {
  readonly box: RunningBox;
  // The size of each context that was to be compacted, and the words for it.
  readonly compacted: (readonly [number, string])[];
  // At which size each process was told to compact by itself.
  readonly started: (number | undefined)[];
  readonly set: (compactAt: number | null) => void;
  readonly notes: (session: string) => string[];
}

const fill = (input: number): ReturnType<Script>[number] => ({
  do: 'use',
  usage: { model: 'large', input },
});

// Messages that add so much to the context.
const script = byText({
  '10k': [fill(10_000)],
  '60k': [fill(60_000)],
  '100k': [fill(100_000)],
  '250k': [fill(250_000)],
});

// A box whose agent holds as much as it was given to read. `compact` and `compactsAtMost`: see
// `ScriptedOptions`.
export const compactWorld = async (
  { compact, ...more }: ScriptedOptions & { readonly script?: Script } = {},
  options: BoxOptions = {},
): Promise<CompactWorld> => {
  const compacted: [number, string][] = [];
  const started: (number | undefined)[] = [];
  const agent = scriptedAgent(more.script ?? script, {
    ...more,
    compact: async (before, keep) => {
      compacted.push([before, keep]);
      return compact?.(before, keep) ?? 5000;
    },
  });
  const box = await runningBox(
    {
      ...agent,
      start: (start) => {
        started.push(start.compactAt);
        return agent.start(start);
      },
    },
    options,
  );
  return {
    box,
    compacted,
    started,
    set: (value) => {
      box.store.append([{ kind: 'setting', body: { name: 'compact-at', value } }]);
      box.sessions.look();
    },
    notes: (session) => box.bodies('note', session).map(({ text }) => text),
  };
};
