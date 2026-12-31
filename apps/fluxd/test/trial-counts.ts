import { trialCommands } from './trial-commands.ts';
import { trialCount, type TrialCounts } from './trial-count.ts';
import { trialEvents } from './trial-events.ts';
import type { Tried } from './trial-ways.ts';

// What became of each kind of step among the first so many entries, which are those before the ending: that
// one goes through some of them each time. Only waits for a pull request, and work that went with its process,
// are counted to the very end. `seen`: what only the run itself could count.
export const trialCounts = (tried: Tried, first: number, seen: TrialCounts): TrialCounts =>
  trialCount.sum([trialCommands(tried, first), trialEvents(tried, first), seen]);
