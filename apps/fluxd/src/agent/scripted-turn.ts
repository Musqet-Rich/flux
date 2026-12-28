import type { Step } from './script.ts';

export interface ScriptedTurn {
  readonly answered: string[];
  readonly steps: Step[];
  // Resolves when the turn is over, for any reason. A waiting step races with it.
  readonly over: PromiseWithResolvers<void>;
  open: boolean;
  announced: boolean;
  // Opened by the agent itself.
  readonly own: boolean;
}
