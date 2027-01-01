import type { QueueItem, Reply } from '@flux/protocol';
import { useMemo, useState } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import type { Names } from '../chat/name-text.ts';
import { nameText } from '../chat/name-text.ts';
import { namedIn } from '../chat/named-in.ts';
import { senderOf } from '../chat/sender-of.ts';
import type { AppParts } from '../page/app-parts.ts';
import { valuesNow } from '../page/values-now.ts';
import { useKept } from './useKept.ts';
import { useWatched } from './useWatched.ts';

interface Kept {
  // Of all there is in it.
  key: string;
  names: Names;
}

const sessionOf = (from: string | null | undefined): readonly string[] => {
  const sender = typeof from === 'string' ? senderOf(from) : undefined;
  return typeof sender === 'object' ? [sender.session] : [];
};

const waitingFrom = (queue: readonly QueueItem[]): readonly string[] =>
  queue.flatMap(({ from, message }) => [...sessionOf(from), ...sessionOf(message?.reply?.from)]);

// What the sessions are called that a chat speaks of. The same thing for as long as none of them is
// called otherwise, or a long chat would be drawn anew whenever something happens in any session.
export const useNames = (
  { connection }: Pick<AppParts, 'connection'>,
  items: readonly ChatItem[],
  queue: readonly QueueItem[],
  // What the next message answers.
  chosen: Reply | undefined,
): Names => {
  const { sessions } = useWatched(connection.sessions);
  const director = valuesNow.director(useWatched(connection.values));
  const inItems = useKept(items, namedIn);
  const inQueue = useKept(queue, waitingFrom);
  const now = useMemo((): Kept => {
    const all = nameText.of(
      new Set([...inItems, ...inQueue, ...sessionOf(chosen?.from)]),
      sessions,
      director,
    );
    return {
      key: JSON.stringify([...all].toSorted(([a], [b]) => (a < b ? -1 : 1))),
      names: (session) => all.get(session) ?? nameText.nobody,
    };
  }, [inItems, inQueue, chosen, sessions, director]);
  const [kept, keep] = useState(now);
  if (kept.key === now.key) return kept.names;
  keep(now);
  return now.names;
};
