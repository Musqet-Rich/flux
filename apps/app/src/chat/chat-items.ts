import type { Entry, KnownEntry } from '@flux/protocol';
import { entryKinds, ids } from '@flux/protocol';

import type { ChatItem, UsedTools } from './chat-item.ts';
import { givenItem } from './given-item.ts';
import { isKnown } from './is-known.ts';
import type { ItemFacts } from './item-facts.ts';
import { itemFacts } from './item-facts.ts';
import type { Fate } from './message-fates.ts';
import { messageFates } from './message-fates.ts';
import { turnText } from './turn-text.ts';
import type { WhoStopped } from './who-stopped.ts';
import { whoStopped } from './who-stopped.ts';

interface Around extends ItemFacts {
  fateOf: (id: string) => Fate;
  stopped: ReadonlyMap<string, WhoStopped>;
}

type Of<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

// What is shown of an entry, and all that this goes by beside the entry itself.
interface Making {
  from: readonly unknown[];
  make: (key: string) => ChatItem | undefined;
}

const ofMessage = (entry: Of<'msg.user'>, { fateOf, item, report }: Around): Making => {
  const { id } = entry.body;
  const fate = fateOf(id);
  const queued = item(id);
  const reports = (queued?.reports ?? []).flatMap((one) => report(one.id) ?? []);
  return {
    from: [fate, queued, ...reports],
    // One that is in the queue, or nowhere, is not also here.
    make: (key) =>
      fate === 'queued' ? undefined : givenItem(key, entry.body, { fate, item: queued, reports }),
  };
};

const usedIn = ({ log, body: { turn, tools } }: Of<'turn.ended'>): UsedTools | undefined =>
  typeof tools === 'number' && tools > 0 ? { turn, box: ids.boxOf(log), count: tools } : undefined;

const ofTurn = (entry: Of<'turn.ended'>, { stopped }: Around): Making => {
  const { body } = entry;
  const used = usedIn(entry);
  const who = body.how === 'stopped' ? stopped.get(body.turn) : undefined;
  const line = (key: string): ChatItem | undefined => {
    const text = turnText.whole(body);
    return text === undefined
      ? undefined
      : { key, kind: 'line', text, isBad: body.how === 'failed', used };
  };
  if (who === undefined) return { from: [], make: line };
  const { by, startedBy, isByMessage } = who;
  const starter = isByMessage ? undefined : startedBy;
  return {
    from: [JSON.stringify([by, starter])],
    make: (key) => ({
      key,
      kind: 'stopped',
      by,
      startedBy: starter,
      more: turnText.did(body),
      used,
    }),
  };
};

const ofReport = (entry: Of<'report'>, { saidBefore }: Around): Making => {
  const isSaid = saidBefore(entry)?.trim() === entry.body.status.trim();
  return {
    from: [isSaid],
    make: (key) => ({ key, kind: 'report', report: entry.body, isSaid }),
  };
};

const plain = (entry: KnownEntry, key: string): ChatItem | undefined => {
  if (entry.kind === 'msg.agent') {
    const { text, whole } = entry.body;
    return { key, kind: 'answer', words: { text, whole: whole ?? undefined } };
  }
  if (entry.kind === 'msg.file') {
    return { key, kind: 'sent', file: entry.body, box: ids.boxOf(entry.log) };
  }
  // The page of a visual is not shown yet, only what it says in words.
  if (entry.kind === 'note' || entry.kind === 'visual') {
    return { key, kind: 'line', text: entry.body.text, isBad: false };
  }
  // The rest changes how a session stands, and is seen elsewhere.
  return undefined;
};

const nothing = (): undefined => undefined;

const making = (entry: Entry, around: Around): Making => {
  if (isKnown(entry)) {
    if (entry.kind === 'msg.user') return ofMessage(entry, around);
    if (entry.kind === 'turn.ended') return ofTurn(entry, around);
    if (entry.kind === 'report') return ofReport(entry, around);
    return { from: [], make: (key) => plain(entry, key) };
  }
  // One of a kind we know that makes no sense is not used (2-messages-versions, 2.6).
  if (entryKinds.has(entry.kind)) return { from: [], make: nothing };
  const text = 'Something newer happened here. Reload this page, or update Flux on your box.';
  return { from: [], make: (key) => ({ key, kind: 'line', text, isBad: false }) };
};

// An entry never changes, so what is shown of it is the same thing for as long as nothing else is
// known of it, and React can leave it alone.
const made = new WeakMap<Entry, { item: ChatItem | undefined; from: readonly unknown[] }>();

const itemOf = (entry: Entry, around: Around): ChatItem | undefined => {
  const { from, make } = making(entry, around);
  const before = made.get(entry);
  if (before?.from.length === from.length && before.from.every((one, at) => one === from[at])) {
    return before.item;
  }
  const item = make(`${entry.log} ${String(entry.seq)}`);
  made.set(entry, { item, from });
  return item;
};

// A message that the agent had and did not read, as at a Stop, is given to it again under the same id.
// It is shown once, where it was given last.
const givenAgain = (entries: readonly Entry[]): ReadonlySet<Entry> => {
  const last = new Map<string, Entry>();
  const again = new Set<Entry>();
  for (const entry of entries) {
    if (!isKnown(entry) || entry.kind !== 'msg.user') continue;
    const before = last.get(entry.body.id);
    if (before) again.add(before);
    last.set(entry.body.id, entry);
  }
  return again;
};

// What a chat shows of its entries, in the order the box has them. `beside`: what is known of them from
// elsewhere (`SessionBeside`).
export const chatItems = (
  entries: readonly Entry[],
  beside: readonly KnownEntry[] = [],
): readonly ChatItem[] => {
  const facts = itemFacts(entries, beside);
  const stopped = whoStopped(entries, beside, (id) => facts.item(id)?.onlyToKnow === true);
  const around = { ...facts, stopped, fateOf: messageFates(entries) };
  const again = givenAgain(entries);
  return entries.flatMap((entry) => (again.has(entry) ? [] : (itemOf(entry, around) ?? [])));
};
