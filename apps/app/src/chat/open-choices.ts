import type { Entry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

const none: readonly string[] = [];

// The answers the agent offers, for as long as no later message is there (4-session-life, 2.1). A
// later set in the same turn takes the place of the earlier one. What the agent still says in
// that turn is part of the question.
export const openChoices = (entries: readonly Entry[]): readonly string[] => {
  for (const entry of entries.toReversed()) {
    if (!entryKinds.understands(entry)) continue;
    if (entry.kind === 'choices') return entry.body.options;
    if (entry.kind === 'msg.user') return none;
  }
  return none;
};
