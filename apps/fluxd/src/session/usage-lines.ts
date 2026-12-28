import type { Usage } from '@flux/protocol';

import type { ModelUsage } from '../agent/agent.ts';

// What a turn used, as the log has it. A count the agent did not give stays left out.
export const usageLines = (usage: readonly ModelUsage[]): Usage[] =>
  usage.map(({ model, costIsGuess, ...counts }) => ({
    name: model,
    ...counts,
    ...(costIsGuess !== undefined && { guess: costIsGuess }),
  }));
