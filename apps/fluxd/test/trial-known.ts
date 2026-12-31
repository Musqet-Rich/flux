import type { Reported } from './what-it-reported.ts';

// All that the agents of a trial know, noted beside the log.
export interface TrialKnown {
  // The ids of what they read and kept.
  readonly read: string[];
  // Of each message all that its agent got, by its id.
  readonly texts: Map<string, string>;
  // What they reported of the turns that they finished, by the ids of what they read in them.
  readonly reported: Reported;
  // Each pull request that one was told it waits for, once for each time.
  readonly waits: string[];
  // What a manager wrote into its notes, and when.
  // When fluxd was started again.
  readonly restarts: number[];
  readonly noted: { readonly session: string; readonly at: number; readonly text: string }[];
}

export const trialKnown = (): TrialKnown => ({
  read: [],
  texts: new Map(),
  reported: new Map(),
  waits: [],
  noted: [],
  restarts: [],
});
