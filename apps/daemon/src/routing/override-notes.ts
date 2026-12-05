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
const line = (e: Pick<InboxEntry, 'kind' | 'text'>, at: number, max: number): string =>
  entryText.cut(`(${String(at + 1)}) ${e.kind}${e.text === '' ? '' : `: ${e.text}`}`, max);

// `words`, then how many entries went and each one's line, so nothing the manager was owed goes
// unread. Copies of one entry in several inboxes share its id (§ 5) and are named once. The lines
// share what the cap leaves after the words, each cut to its share; when that share would fall
// below `least`, the last entries are counted ("and 3 more") instead. Lines are already escaped
// (entry-text.ts), so they are not escaped again.
const dropped = (
  words: string,
  all: readonly Pick<InboxEntry, 'id' | 'kind' | 'text'>[],
): string => {
  const entries = [...new Map(all.map((e) => [e.id, e])).values()];
  if (entries.length === 0) return words;
  const n = entries.length;
  const head = `${words}; ${n === 1 ? '1 undelivered entry' : `${String(n)} undelivered entries`} about it dropped`;
  // What each of the first `shown` lines may take, with the rest counted after them; `prefixed`
  // and the join each put a three-character separator before a line.
  const rest = (shown: number) => (shown === n ? '' : ` | and ${String(n - shown)} more`);
  const share = (shown: number) =>
    Math.floor((entryText.cap - head.length - rest(shown).length - 3 * shown) / shown);
  let shown = n;
  while (shown > 1 && share(shown) < least) shown -= 1;
  const lines = entries.slice(0, shown).map((e, at) => line(e, at, share(shown)));
  return `${entryText.prefixed(head, lines.join(' | '))}${rest(shown)}`;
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
