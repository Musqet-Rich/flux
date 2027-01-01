import type { Entry, Message, QueueItem } from '@flux/protocol';
import { entryKinds, isAgentCommand } from '@flux/protocol';

import { cutEnds } from './cut-ends.ts';
import type { Edit } from './edits.ts';

export interface EditStands {
  // The message as it is in the queue. Missing if it is not there any more, so nothing can be saved.
  now: Message | undefined;
  note: string;
}

const keyOf = ({ text, attachments, whole }: Message): string =>
  JSON.stringify([text, (attachments ?? []).map(({ id }) => id), whole ?? null]);

// Enough to see what became of it. The whole stands in the queue again once this is over.
const mostQuoted = 200;

const quoted = ({ text, whole }: Message): string => {
  const letters = Array.from(text);
  const isCut = letters.length > mostQuoted || (whole ?? undefined) !== undefined;
  return isCut ? `“${letters.slice(0, mostQuoted).join('').trimEnd()}…”` : `“${text}”`;
};

const whereItWent = (id: string, entries: readonly Entry[]): string => {
  const status = entries
    .flatMap((one) =>
      entryKinds.understands(one) && one.kind === 'queue' && one.body.id === id
        ? [one.body.status]
        : [],
    )
    .at(-1);
  if (status === 'given') return `The agent has this message already, so it can't be changed.`;
  if (status === 'removed') return 'This message was removed from the queue.';
  return `This message is not in the queue any more, so it can't be changed.`;
};

// A command for the agent goes alone.
const unquoted = ({ reply }: Message, text: string): string =>
  reply && isAgentCommand(text) ? ' This is a command, so the quote goes once you save.' : '';

// How a message stands while it is being changed: somebody else can change or remove it, and the
// agent can be given it.
export const editStands = (
  { id, seen, text }: Edit,
  item: QueueItem | undefined,
  entries: readonly Entry[],
): EditStands => {
  const now = item?.message ?? undefined;
  if (now === undefined) {
    const files = (seen.attachments ?? []).length > 0 ? ' Without its files.' : '';
    return { now, note: `${whereItWent(id, entries)} What you wrote is kept here.${files}` };
  }
  if (cutEnds(text) === '' && (now.attachments ?? []).length === 0)
    return { now, note: 'There is nothing to save. Write something, or cancel and remove it.' };
  if (keyOf(now) === keyOf(seen))
    return {
      now,
      note: `Until you save, the agent can still be given it as it was.${unquoted(now, text)}`,
    };
  if (now.text === text && (now.whole ?? undefined) === undefined)
    return { now, note: 'It has been changed, and now says this.' };
  return {
    now,
    note: `It was changed somewhere else, and now says: ${quoted(now)} Save puts yours in its place.${unquoted(now, text)}`,
  };
};
