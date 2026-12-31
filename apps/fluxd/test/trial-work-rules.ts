import { trialAnew } from './trial-anew.ts';
import { trialGoesOn } from './trial-goes-on.ts';
import { trialLoops } from './trial-loops.ts';
import { trialLostWork } from './trial-lost-work.ts';
import { trialNeeds } from './trial-needs.ts';
import { trialOwnCrash } from './trial-own-crash.ts';
import { trialResets } from './trial-resets.ts';
import { trialStands } from './trial-stands.ts';
import { trialWaits } from './trial-waits.ts';
import type { Tried, Way } from './trial-ways.ts';

// What is not as it should be with the work of each: that it goes on, but not for ever, that nothing of it is
// lost unheard, and that nobody waits for longer than there is a reason for.
export const trialWorkRules = (tried: Tried, ways: readonly Way[]): string[] => [
  ...trialGoesOn(tried),
  ...trialLoops(tried),
  ...trialOwnCrash(tried),
  ...trialResets(tried),
  ...trialLostWork(tried),
  ...trialWaits(tried),
  ...trialStands(tried),
  ...trialNeeds(tried),
  ...trialAnew(tried, ways),
];
