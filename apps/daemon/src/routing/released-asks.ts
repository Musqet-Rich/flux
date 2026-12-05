import { openAsks } from '../open-asks.ts';
import type { InboxEntry } from './inbox-entry.ts';
import type { OverrideOptions } from './override-parts.ts';

// A session leaving the tree alive (a detach, a move to Unassigned): its own open asks then behave
// flat (ADR 0042 § 15). Each ask still open in its log goes to the phone once, by ask id, whether
// its entry was just dropped (`dropped`) or already delivered to a manager that has not answered
// it, unless the phone already has it: an entry marked `operatorPushed`, or an ask this override
// call already pushed or escalated (`told`, which this adds to).
export const releasedAsks = (
  o: OverrideOptions,
  session: string,
  dropped: readonly InboxEntry[],
  told: Set<string>,
): void => {
  const open = new Set(openAsks(o.log, session));
  const managers = o.sessions.list().filter((s) => s.chain === true);
  const delivered = managers.flatMap((m) => o.inbox.entries(m.session, ['delivered']));
  const asks = [...dropped, ...delivered].filter(
    (e) => e.kind === 'ask' && e.child === session && open.has(e.askId ?? ''),
  );
  for (const e of asks.filter((a) => a.operatorPushed)) told.add(e.askId ?? '');
  for (const e of asks) {
    if (told.has(e.askId ?? '')) continue;
    told.add(e.askId ?? '');
    o.phone(e);
  }
};
