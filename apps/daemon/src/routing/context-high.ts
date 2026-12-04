import { contextPushes } from '../context-pushes.ts';
import type { SessionStore } from '../create-session-store.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { entryText } from './entry-text.ts';
import type { Drafts } from './route-drafts.ts';
import { routePlan } from './route-plan.ts';

// § 20's `context-high` entry (ADR 0042): a routed session whose context rose past a level from a
// reading tells its nearest live `chain` ancestor, digest at both levels, instead of the phone. The
// manager sees it at its next wake, and its next send to the session is nudged first anyway. A
// `chain` manager gets none about itself (§ 12 compacts it), and a session with no live ancestor
// is not routed, so the tracker pushes at red as before. Coalescing keeps one queued entry per
// child (coalesce-entry.ts). False when nothing was routed, a fault included, so the tracker
// falls back to its push.

export const contextHigh =
  (o: { sessions: SessionStore }, write: (child: string, drafts: Drafts) => void) =>
  (session: string, level: 'high' | 'red', tokens: number): boolean => {
    try {
      const tree = treeIndex(o.sessions);
      if (tree.get(session)?.chain === true) return false;
      const ancestor = routePlan.nearestLive(tree, session);
      if (ancestor === null) return false;
      const text = entryText.clip(`context ${contextPushes.thousands(tokens)} tokens (${level})`);
      const note = { manager: ancestor, kind: 'context-high', waking: false, text };
      write(session, { copies: [], notes: [note] });
      return true;
    } catch (error) {
      console.error(`flux daemon: session ${session}: context routing failed: ${String(error)}`);
      return false;
    }
  };
