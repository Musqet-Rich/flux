import type { TreeIndex } from '../tree/tree-index.ts';
import { entryText } from './entry-text.ts';
import type { InboxEntry } from './inbox-entry.ts';
import type { OverrideOptions } from './override-parts.ts';
import { overrideParts } from './override-parts.ts';
import { routePlan } from './route-plan.ts';

// The notes the operator's override (ADR 0042 § 15, override.ts) leaves a manager about a session
// whose undelivered entries it drops.

const { dropAbout, unrouted } = overrideParts;

// `words`, then how many entries went and each one's line (kind first), so nothing the manager
// was owed is lost unread. The lines share what the cap leaves after the words, each cut to its
// share; already escaped (entry-text.ts), they are not escaped again.
const dropped = (words: string, entries: readonly Pick<InboxEntry, 'kind' | 'text'>[]): string => {
  if (entries.length === 0) return words;
  const count =
    entries.length === 1 ? '1 undelivered entry' : `${String(entries.length)} undelivered entries`;
  const head = `${words}; ${count} about it dropped`;
  // Each line is preceded by the three-character separator `prefixed` and the join use.
  const room = entryText.cap - head.length - 3 * entries.length;
  const share = Math.max(20, Math.floor(room / entries.length));
  const lines = entries.map((e) => entryText.cut(`${e.kind}: ${e.text}`, share));
  return entryText.prefixed(head, lines.join(' | '));
};

// § 15's "drops entries about it, and leaves a note": the note goes, digest, to the nearest live
// ancestor it had, and the session stops being routed (§ 20's drop rule). With no live ancestor
// (a `down` manager's captain) the entries still go, with no note. Returns the entries dropped.
const leaving = (o: OverrideOptions, tree: TreeIndex, session: string, words: string) => {
  const entries = dropAbout(o, session);
  const manager = routePlan.nearestLive(tree, session);
  if (manager === null || tree.get(session)?.chain === true) return entries;
  const note = { manager, kind: 'note', waking: false, text: dropped(words, entries) };
  o.write(session, { copies: [], notes: [note] });
  unrouted(o, session);
  return entries;
};

export const overrideNotes: { dropped: typeof dropped; leaving: typeof leaving } = {
  dropped,
  leaving,
};
