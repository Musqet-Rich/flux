import type { ComputedRef } from 'vue';
import { computed } from 'vue';

import { buildSessionTree } from '../tree/build-session-tree.ts';
import type { SessionTree, TreeSession, TreeView } from '../tree/tree-types.ts';

// The session tree (ADR 0042 § 17) kept up with the session list and the device's view of it:
// which generals are folded and where each session was last seen. Both getters are read inside
// the computed, so a reactive list, a reactive Set of folded generals and a reactive seen map
// all rebuild it.
export const useSessionTree = (
  sessions: () => readonly TreeSession[],
  view: () => TreeView,
): ComputedRef<SessionTree> => computed(() => buildSessionTree(sessions(), view()));
