import type { ContextSize, ModelUsage, TurnEnded } from './agent.ts';
import type { Step } from './script.ts';

export interface ScriptedMeter {
  readonly use: (step: Extract<Step, { do: 'use' }>) => void;
  readonly changed: (files: readonly string[] | undefined) => void;
  readonly size: () => ContextSize;
  readonly compactTo: (size: number) => void;
  readonly takeUsage: () => readonly ModelUsage[];
  // What a `turn-ended` says of its turn. Starts the count of the next one.
  readonly takeTurn: () => Pick<TurnEnded, 'usage' | 'files' | 'fast'>;
}

// What a scripted session counts. What no step mentioned is left out, as agent.ts asks.
export const scriptedMeter = (compactsAt: number | undefined): ScriptedMeter => {
  let size = 0;
  let used: ModelUsage[] = [];
  let files: Set<string> | undefined;
  let fast: boolean | undefined;

  const takeUsage = (): readonly ModelUsage[] => {
    const taken = used;
    used = [];
    return taken;
  };

  return {
    use: (step) => {
      used.push(step.usage);
      size += step.usage.input ?? 0;
      if (step.fast !== undefined) fast = fast === true || step.fast;
    },
    changed: (names) => {
      if (names) files = new Set([...(files ?? []), ...names]);
    },
    size: () => ({ size, window: 1_000_000, ...(compactsAt !== undefined && { compactsAt }) }),
    compactTo: (after) => {
      size = after;
    },
    takeUsage,
    takeTurn: () => {
      const turn = {
        usage: takeUsage(),
        ...(files && { files: files.size }),
        ...(fast !== undefined && { fast }),
      };
      files = undefined;
      fast = undefined;
      return turn;
    },
  };
};
