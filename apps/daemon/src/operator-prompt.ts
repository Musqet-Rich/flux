import type { SessionSummary } from '@flux/protocol';

import { fluxPrompt } from './flux-prompt.ts';
import { treeIndex } from './tree/tree-index.ts';

// ADR 0049's line, appended after the Flux prompt at each spawn, only for a session with no live
// parent: a flat session, the field marshal, or one whose parent is archived. Its only input that
// is not the operator's is a wake, which says so in its prefix, so it can tell when it is
// answering the operator. A session with a live parent cannot tell its manager's send from the
// operator's message (both arrive as plain text), so it keeps reporting through flux_notify on
// every turn; the report gate never blocks the operator's turns anyway.
export const operatorPrompt = (
  sessions: { list: () => SessionSummary[] },
  session: string,
): string | undefined => {
  const tree = treeIndex(sessions);
  const id = tree.get(session)?.parent;
  const parent = id === undefined ? undefined : tree.get(id);
  return parent === undefined || parent.archived === true ? fluxPrompt.operatorReply : undefined;
};
