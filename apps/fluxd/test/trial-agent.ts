import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import type { Random } from '../src/log/test/random.ts';
import { type KillableAgent, killableAgent } from './killable-agent.ts';
import { oddStart } from './odd-start.ts';
import { whatItRead } from './what-it-read.ts';
import { type Reported, whatItReported } from './what-it-reported.ts';

// The agent of a trial: it plays this script, starts oddly while it is not calm, and its processes can die.
// The ids of what it reads and keeps go into `read`, and what it reports into `reported`.
export const trialAgent = (options: {
  readonly script: Parameters<typeof scriptedAgent>[0];
  readonly dice: Random;
  readonly read: string[];
  readonly reported: Reported;
  readonly sessionOf: (id: string) => string;
  readonly isCalm: () => boolean;
}): KillableAgent => {
  const { script, dice, read, reported, sessionOf, isCalm } = options;
  const agent = whatItReported(oddStart(scriptedAgent(script), dice, isCalm), reported);
  return killableAgent(whatItRead(agent, read), sessionOf);
};
