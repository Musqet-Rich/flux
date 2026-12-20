import type { AttentionSummary, SessionState, SessionSummary } from '@flux/protocol';

import { attentionChip } from './attention-chip.ts';

// The session row's attention columns as the summary sends them (ADR 0042 § 17), read by the
// session store. `needs_you` is NULL until the attention tracker has seen the session, which it
// does only behind the chain gate, so with the gate closed every summary reads as it did before.
// `with_manager` is read from the inbox in the same query, so it is never stale, and `held` from
// the operator holds (§ 5): only an interrupt's hold shows, since a send's lapses by itself, and
// only on a session still in the tree, so a hold not yet swept never shows on a flat one. § 12's
// deliveries pause is read in the same query too (`deliveries_paused`), and the number of the PR
// the session subscribed to last (`pr_watch`, ADR 0063 § 7), which its next change wakes it on.

// The summary's fields read here.
type Columns = AttentionSummary & Pick<SessionSummary, 'prWait'>;

const read = `needs_you, crashed, last_status, unread_seq, breaker, EXISTS (SELECT 1 FROM inbox
  WHERE inbox.child = sessions.session AND inbox.manager = sessions.parent
  AND inbox.state IN ('queued', 'in_flight')) AS with_manager, EXISTS (SELECT 1 FROM operator_holds
  WHERE operator_holds.session = sessions.session AND operator_holds.kind = 'interrupt'
  AND sessions.archived = 0 AND (sessions.chain = 1 OR sessions.parent IS NOT NULL)) AS held,
  EXISTS (SELECT 1 FROM deliveries_paused) AS restart_paused, (SELECT number FROM pr_watch
  WHERE pr_watch.session = sessions.session ORDER BY rowid DESC LIMIT 1) AS pr_wait`;

const fields = (row: Record<string, unknown>, state: SessionState): Columns => {
  if (typeof row['needs_you'] !== 'number') return {};
  const status = row['last_status'];
  const unread = row['unread_seq'];
  const wait = row['pr_wait'];
  const attention = attentionChip({
    state,
    routed: typeof row['parent'] === 'string' && row['parent'] !== '',
    needsYou: row['needs_you'] !== 0,
    crashed: typeof row['crashed'] === 'number',
    down: row['down'] === 1,
    withManager: row['with_manager'] === 1,
    paused: typeof row['breaker'] === 'string',
    pausedSinceRestart: row['restart_paused'] === 1 && row['chain'] === 1,
    held: row['held'] === 1,
    waitingOnPr: typeof wait === 'number',
  });
  return {
    attention,
    ...(typeof status === 'string' ? { lastStatus: status } : {}),
    ...(typeof unread === 'number' ? { unreadSeq: unread } : {}),
    ...(typeof wait === 'number' ? { prWait: wait } : {}),
  };
};

// The four fields copied from a record onto its summary, each only when present.
const copy = (r: Columns): Columns => ({
  ...(r.attention === undefined ? {} : { attention: r.attention }),
  ...(r.lastStatus === undefined ? {} : { lastStatus: r.lastStatus }),
  ...(r.unreadSeq === undefined ? {} : { unreadSeq: r.unreadSeq }),
  ...(r.prWait === undefined ? {} : { prWait: r.prWait }),
});

export const attentionColumns: {
  read: string;
  fields: typeof fields;
  copy: typeof copy;
} = { read, fields, copy };
