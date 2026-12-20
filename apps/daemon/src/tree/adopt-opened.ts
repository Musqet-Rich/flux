import type { TreeChange } from '@flux/protocol';

import type { SessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { treeIndex } from './tree-index.ts';
import { treeRules } from './tree-rules.ts';

// A plain 0025 manager made `chain` adopts the parentless, non-archived sessions it opened (ADR
// 0042 § 1), found from the opener recorded at open (migration 002 filled it in from older
// `manager.acted` events), oldest first, each placed only if the tree rules pass: under the tiers
// (ADR 0063 § 1) the Director takes none of them (it takes Leads only), and a Lead takes Builders
// up to its cap, a manager among them skipped. The rest stay Unassigned, and are named in
// `unassigned` so the operator can place them by hand.

export const adoptOpened = (sessions: SessionStore, manager: string): TreeChange => {
  const opened = sessions
    .list()
    .filter((s) => s.archived !== true && s.parent === undefined && s.chain !== true)
    .map((s) => sessions.get(s.session))
    .filter((r) => r.opener === manager && r.session !== manager)
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
  const change: TreeChange = { adopted: [], unassigned: [] };
  for (const record of opened) {
    try {
      treeRules(treeIndex(sessions), {
        session: record.session,
        parent: manager,
        manager: record.manager === true,
        chain: false,
      });
    } catch (error) {
      if (!(error instanceof DaemonError)) throw error;
      change.unassigned.push(record.session);
      continue;
    }
    sessions.setParent(record.session, manager);
    change.adopted.push(record.session);
  }
  return change;
};
