import type { TreeIndex } from '../tree/tree-index.ts';
import { entryText } from './entry-text.ts';
import type { InboxEntry } from './inbox-entry.ts';
import type { OverrideOptions } from './override-parts.ts';
import { overrideParts } from './override-parts.ts';
import { routePlan } from './route-plan.ts';

// The notes the operator's override (ADR 0042 § 15, override.ts) leaves a manager about a session
// whose undelivered entries it drops.

const { dropAbout, unrouted } = overrideParts;

// The shortest share of the cap a line gets: past that, the last entries are only counted.
const least = 60;

// One entry's line, numbered so it stands apart from the ` | ` inside a report's own text, kind
// first; an entry with no text (a bare `restarted`) is its kind alone.
const line = (e: Pick<InboxEntry, 'kind' | 'text'>, at: number): string =>
  `(${String(at + 1)}) ${e.kind}${e.text === '' ? '' : `: ${e.text}`}`;

// The most any one of `lines` may take so that all of them fit in `budget`, a line shorter than
// that giving its slack to the longer ones; Infinity when every line fits whole.
const level = (lines: readonly string[], budget: number): number => {
  const lengths = lines.map((l) => l.length).toSorted((a, b) => a - b);
  let left = budget;
  for (const [i, length] of lengths.entries()) {
    const even = Math.floor(left / (lengths.length - i));
    if (length > even) return even;
    left -= length;
  }
  return Number.POSITIVE_INFINITY;
};

// `words`, then how many entries went and each one's line, so nothing the manager was owed goes
// unread. Copies of one entry in several inboxes share its id (§ 5) and are named once. The lines
// share what the cap leaves after the words, a long one cut only as far as the others need; when
// that would cut a line below `least`, the last entries are counted ("and 3 more") instead. Lines
// are already escaped (entry-text.ts), so they are not escaped again.
const dropped = (
  words: string,
  all: readonly Pick<InboxEntry, 'id' | 'kind' | 'text'>[],
): string => {
  const entries = [...new Map(all.map((e) => [e.id, e])).values()];
  if (entries.length === 0) return words;
  const n = entries.length;
  const count = n === 1 ? '1 undelivered entry' : `${String(n)} undelivered entries`;
  const head = `${words}; ${count} about it dropped`;
  const lines = entries.map((e, at) => line(e, at));
  // The first `shown` lines, with the rest counted after them; `prefixed` and the join each put a
  // three-character separator before a line.
  const rest = (shown: number) => (shown === n ? '' : ` | and ${String(n - shown)} more`);
  const most = (shown: number) =>
    level(lines.slice(0, shown), entryText.cap - head.length - rest(shown).length - 3 * shown);
  let shown = n;
  while (shown > 1 && most(shown) < least) shown -= 1;
  const kept = lines.slice(0, shown).map((l) => entryText.cut(l, most(shown)));
  return `${entryText.prefixed(head, kept.join(' | '))}${rest(shown)}`;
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
