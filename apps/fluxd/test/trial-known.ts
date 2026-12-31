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
  // When the account is there again, as it was said at a limit, by the ids of what was given in that turn.
  readonly resets: Map<string, number>;
  // When each file of a message came, by its id. Not in it: it is still on its way.
  readonly came: Map<string, number>;
  // When fluxd was started again.
  readonly restarts: number[];
  // How long there was none before each of those.
  readonly gone: { readonly from: number; readonly to: number }[];
  // What a manager wrote into its notes, and when.
  readonly noted: { readonly session: string; readonly at: number; readonly text: string }[];
}

export const trialKnown = (): TrialKnown => ({
  read: [],
  texts: new Map(),
  reported: new Map(),
  waits: [],
  resets: new Map(),
  came: new Map(),
  noted: [],
  restarts: [],
  gone: [],
});
