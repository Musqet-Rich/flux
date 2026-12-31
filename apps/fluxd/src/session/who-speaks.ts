import type { QueueItem } from '@flux/protocol';

import { lineEnd } from '../line-end.ts';
import type { LogStore } from '../log/log-store.ts';
import { team } from '../team/team.ts';
import { quotedTitle } from './quoted-title.ts';

type Sent = Pick<QueueItem, 'from' | 'sentTo'>;

const asSession = 'session:';

// A command of the agent counts as one only at the start of a message. A path is none.
const isCommand = (text: string): boolean => /^\s*\/[\w:-]+(?:\s|$)/u.test(text);

// Who sent a message to a session that has a role, by what stands in the queue and never by its text.
// Nothing for an ordinary session.
const nameOf = (log: LogStore, session: string, { from }: Sent): string | undefined => {
  const row = team.row(log, session);
  if (!row || team.roleOf(log, row) === 'ordinary') return undefined;
  if (from === 'operator') return 'the operator';
  if (!from.startsWith(asSession)) return 'Flux';
  const id = from.slice(asSession.length);
  const sender = team.row(log, id);
  const title = quotedTitle(sender?.title);
  if (id === row.reportsTo) return `your Lead${title}`;
  // Whoever else may order it was the Director then, and may have been replaced since.
  const isNow = sender !== undefined && team.director(log)?.session === id;
  return `${isNow ? 'the Director' : 'a former Director'}${title}`;
};

// How many have the same from the same sender.
const alsoTo = (sentTo: Sent['sentTo']): string => {
  const others = (sentTo ?? 1) - 1;
  if (others < 1) return '';
  return `, to you and ${others === 1 ? 'one other session' : `${String(others)} other sessions`}`;
};

// The line that says so. Nothing in front of a command of the operator's, which would be none any
// more. A manager's is to be read as plain text, so it has the line.
const lineFor = (
  log: LogStore,
  session: string,
  { from, sentTo, text }: Sent & { readonly text: string },
): string | undefined => {
  if (from === 'operator' && isCommand(text)) return undefined;
  const name = nameOf(log, session, { from });
  return name === undefined ? undefined : `[From ${name}${alsoTo(sentTo)}]`;
};

// The same of an order that is only to be known. One that has no role any more hears of it as well, and
// who sent it, or it would take it for the message that comes after it.
const lineToKnow = (log: LogStore, session: string, sent: Sent): string => {
  const former = `a session that led you before${quotedTitle(team.row(log, sent.from.slice(asSession.length))?.title)}`;
  const name = nameOf(log, session, sent) ?? (sent.from === 'operator' ? 'the operator' : former);
  return `[From ${name}${alsoTo(sent.sentTo)}, only for you to know]`;
};

// What nobody sees, but for a tab.
const unseen = /[\p{Cf}\p{Default_Ignorable_Code_Point}]|(?!\t)\p{Cc}/gu;
// U+2800 is a sign without a dot, and looks like a space.
const blank = /[\s\u2800]/gu;
// Also with signs of Markdown around the bracket. Not a word that only begins so, as in `[from_date]`.
// U+200B stands for whatever is not seen: it may be anywhere, and ends the word, as some are drawn as
// a blank.
const ours =
  /^[ *_#>\u200B]*\[[ *_#>\u200B]*f\u200B*r\u200B*o\u200B*m(?![\p{L}\p{N}]|_[\p{L}\p{N}])/iu;

// Whether a line could be taken for one of Flux's, however it is written. One that begins with `>` has
// the mark already.
const isLikeOurs = (line: string): boolean =>
  !line.startsWith('>') &&
  ours.test(line.normalize('NFKC').replaceAll(unseen, '\u200B').replaceAll(blank, ' '));

// With what ends each line, which stays as it is.
const withEnds = new RegExp(`(${lineEnd.source})`, 'u');

const marked = (text: string): string =>
  text
    .split(withEnds)
    .map((part) => (isLikeOurs(part) ? `> ${part}` : part))
    .join('');

// The first line of every message to a session in a team (6-director, 3.3), above all else that it gets
// with it. An agent may run messages that waited together into one text, so a line that somebody wrote
// is marked, and each that is not marked is Flux's. The chat shows neither.
const withLine = (line: string | undefined, text: string): string =>
  line === undefined ? text : `${line}\n\n${marked(text)}`;

export const whoSpeaks = { isCommand, nameOf, lineFor, lineToKnow, withLine };
