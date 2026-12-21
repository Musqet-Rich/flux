import type { SessionSummary } from '@flux/protocol';

import { fluxPrompt } from './flux-prompt.ts';
import { treeIndex } from './tree/tree-index.ts';

// ADR 0049's line, as ADR 0063 § 3 widens it, appended after the Flux prompt at each spawn, only
// for a session with no live parent: a flat session, the field marshal, or one whose parent is
// archived. Its reply is its status on every turn. A session with a live parent reports through
// flux_report instead (ADR 0063 § 4).
export const operatorPrompt = (
  sessions: { list: () => SessionSummary[] },
  session: string,
): string | undefined => {
  const tree = treeIndex(sessions);
  const id = tree.get(session)?.parent;
  const parent = id === undefined ? undefined : tree.get(id);
  return parent === undefined || parent.archived === true ? fluxPrompt.operatorReply : undefined;
};
