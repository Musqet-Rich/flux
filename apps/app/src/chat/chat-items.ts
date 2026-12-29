import type { Attachment, Entry, KnownEntry, TurnEnded } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import { countOf } from './count-of.ts';
import { unsureMessages } from './unsure-messages.ts';

export interface Words {
  text: string;
  // The detail with all of it, if `text` was cut.
  whole?: string | undefined;
}

// One thing in a chat. `key` is the same for as long as the entry is held.
export type ChatItem = { key: string } & (
  | {
      kind: 'said';
      // The id of the message.
      id: string;
      from: 'operator' | 'flux' | 'session';
      words: Words;
      files: readonly Pick<Attachment, 'id' | 'name'>[];
      // The agent went, and may not have read it.
      isUnsure: boolean;
    }
  | { kind: 'answer'; words: Words }
  // A line of Flux's own. `bad`: something went wrong.
  | { kind: 'line'; text: string; isBad: boolean }
);

const wordsOf = ({ text, whole }: { text: string; whole?: string | null | undefined }): Words => ({
  text,
  whole: whole ?? undefined,
});

const ending = ({ how, reason }: TurnEnded): string | undefined => {
  switch (how) {
    case 'finished':
      return undefined;
    case 'stopped':
      return 'Stopped';
    case 'cut':
      return 'Its work was cut off';
    case 'failed':
      return typeof reason === 'string' ? `This turn failed (${reason})` : 'This turn failed';
    case 'out':
      return reason === 'service' ? 'The service could not be reached' : 'No account could be used';
    default:
      return how satisfies never;
  }
};

// What came of a turn. What the box does not say is left out, and is never shown as 0. The tools are
// a sum: the log does not say between which messages they were used, so the words name the turn.
const turnText = (turn: TurnEnded): string | undefined => {
  const { tools, files } = turn;
  const did = [
    typeof tools === 'number' && tools > 0 ? `used ${countOf(tools, 'tool')}` : undefined,
    typeof files === 'number' && files > 0 ? `changed ${countOf(files, 'file')}` : undefined,
  ].filter((part) => part !== undefined);
  const sum = did.length === 0 ? undefined : `This turn ${did.join(' and ')}`;
  const parts = [ending(turn), sum].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join('. ');
};

const reports = {
  progress: 'progress',
  done: 'done',
  blocked: 'blocked',
  question: 'a question',
  stopped: 'stopped',
} as const;

const sender = (from: string): 'operator' | 'flux' | 'session' =>
  from === 'operator' || from === 'flux' ? from : 'session';

const known = (
  entry: KnownEntry,
  key: string,
  unsure: ReadonlySet<string>,
): ChatItem | undefined => {
  const line = (text: string, isBad = false): ChatItem => ({ key, kind: 'line', text, isBad });
  const { kind } = entry;
  if (kind === 'msg.user') {
    const { id, from, attachments } = entry.body;
    const words = wordsOf(entry.body);
    const files = attachments ?? [];
    return { key, kind: 'said', id, from: sender(from), words, files, isUnsure: unsure.has(id) };
  }
  if (kind === 'msg.agent') return { key, kind: 'answer', words: wordsOf(entry.body) };
  if (kind === 'turn.ended') {
    const text = turnText(entry.body);
    return text === undefined ? undefined : line(text, entry.body.how === 'failed');
  }
  // The page of a visual is not shown yet, only what it says in words.
  if (kind === 'note' || kind === 'visual') return line(entry.body.text);
  if (kind === 'report') return line(`Reported ${reports[entry.body.kind]}: ${entry.body.status}`);
  // The rest changes how a session stands, and is seen elsewhere.
  return undefined;
};

const make = (entry: Entry, unsure: ReadonlySet<string>): ChatItem | undefined => {
  const key = `${entry.log} ${String(entry.seq)}`;
  if (entryKinds.understands(entry)) return known(entry, key, unsure);
  // One of a kind we know that makes no sense is not used (2-messages-versions, 2.6).
  if (entryKinds.has(entry.kind)) return undefined;
  const text = 'Something newer happened here. Reload this page, or update Flux on your box.';
  return { key, kind: 'line', text, isBad: false };
};

// An entry never changes, so what is shown of it is the same thing for as long as nothing else is
// known of it, and React can leave it alone.
const made = new WeakMap<Entry, { item: ChatItem | undefined; isUnsure: boolean }>();

const itemOf = (entry: Entry, unsure: ReadonlySet<string>): ChatItem | undefined => {
  const isUnsure =
    entryKinds.understands(entry) && entry.kind === 'msg.user' && unsure.has(entry.body.id);
  const before = made.get(entry);
  if (before?.isUnsure === isUnsure) return before.item;
  const item = make(entry, unsure);
  made.set(entry, { item, isUnsure });
  return item;
};

// A message that the agent had and did not read, as at a Stop, is given to it again under the same id.
// It is shown once, where it was given last.
const givenAgain = (entries: readonly Entry[]): ReadonlySet<Entry> => {
  const last = new Map<string, Entry>();
  const again = new Set<Entry>();
  for (const entry of entries) {
    if (!entryKinds.understands(entry) || entry.kind !== 'msg.user') continue;
    const before = last.get(entry.body.id);
    if (before) again.add(before);
    last.set(entry.body.id, entry);
  }
  return again;
};

// What a chat shows of its entries, in the order the box has them.
export const chatItems = (entries: readonly Entry[]): readonly ChatItem[] => {
  const unsure = unsureMessages(entries);
  const again = givenAgain(entries);
  return entries.flatMap((entry) => (again.has(entry) ? [] : (itemOf(entry, unsure) ?? [])));
};
