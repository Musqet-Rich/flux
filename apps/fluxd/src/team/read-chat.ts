import type { Place, SessionRow } from '@flux/protocol';

import { chatBack } from '../session/chat-back.ts';
import { chatPieces, type Titles } from './chat-pieces.ts';
import { readLimits } from './read-limits.ts';
import type { Reader } from './reader.ts';

const placeOf = ({ log, seq }: Place): string => `${log}:${String(seq)}`;

// The recent chat of a session, or what was before a place in it. The newest that fit are taken, and
// shown with the oldest first. It reads no further back in the log than that.
export const readChat = (
  reader: Reader,
  titles: Titles,
  { session, state }: SessionRow,
  before?: Place,
): string => {
  const { turn } = state ?? {};
  // Of a turn that runs no end tells what was used in it.
  const running = before || (turn?.how ?? null) !== null ? undefined : turn;
  const pieces = running ? [chatPieces.tools(titles, running.id, 0).join('\n')] : [];
  let size = pieces.join('').length;
  let oldest: Place | undefined;
  let isMore = false;
  for (const one of chatBack(reader.log, session, before)) {
    const piece = chatPieces.entry(reader, titles, one);
    if (piece === undefined || piece === '') continue;
    size += piece.length + 2;
    // One at least, or nobody would ever get past it.
    isMore = oldest !== undefined && size > readLimits.chat;
    if (isMore) break;
    pieces.push(piece);
    oldest = one;
  }
  if (!oldest)
    return before ? 'There is nothing before that place.' : 'Nothing was said in it yet.';
  const start = isMore
    ? `What was before this is left out. To read it, call flux_read with this session and "before": "${placeOf(oldest)}".`
    : 'This is where it begins.';
  return [start, ...pieces.filter(Boolean).toReversed()].join('\n\n');
};
