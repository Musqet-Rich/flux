import type { KnownEntry } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import { setApart } from '../team/set-apart.ts';
import { whereFilesAre } from './where-files-are.ts';
import { replyWords } from './reply-words.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';

type Store = SessionParts['attachments'];
// Who sent a message, if the agent is in a team.
type NameOf = (from: string) => string | undefined;

// In characters. The latest is given in full until it comes to this much, then only the beginning
// of each, and what is before that is left out. An agent has room for several times as much.
const inFull = 60_000;
const most = 90_000;
const beginning = 300;
const beginningOfReply = 100;

// Behind who said it.
const onlyToKnow = ' (only for you to know)';
const unsureOf = ' (it may not have been acted on)';

interface Next {
  readonly id: string;
  readonly text: string;
  readonly beside?: readonly string[];
}

interface Line {
  readonly who: string;
  readonly text: string;
  // What it answers, in a line of its own.
  readonly answers?: string | undefined;
}

const lineOf = ({ kind, body }: KnownEntry, store: Store, nameOf?: NameOf): Line | undefined => {
  if (kind === 'msg.agent') return { who: 'You', text: body.text };
  if (kind === 'note') return { who: 'Flux', text: body.text };
  if (kind !== 'msg.user') return undefined;
  const files = body.attachments ?? [];
  const text =
    files.length === 0 ? body.text : `${body.text}\nWith files:\n${whereFilesAre(files, store)}`;
  const answers = body.reply ? replyWords.inShort(body.reply, (from) => nameOf?.(from)) : undefined;
  const name = nameOf?.(body.from);
  const its = { text, answers };
  if (name !== undefined) return { who: `${name.charAt(0).toUpperCase()}${name.slice(1)}`, ...its };
  if (body.from === 'operator') return { who: 'The operator', ...its };
  return { who: body.from === 'flux' ? 'Flux' : 'Another session', ...its };
};

const shorten = (text: string, to: number): string =>
  text.length <= to ? text : `${text.slice(0, to)} [shortened]`;

// Each by itself, or a long line of what it answers would leave no room for the words of whoever wrote it.
const wordsOf = ({ text, answers }: Line, isShort: boolean): string => {
  const words = isShort ? shorten(text, beginning) : text;
  if (answers === undefined) return words;
  return `${isShort ? shorten(answers, beginningOfReply) : answers}\n${words}`;
};

// The chat so far, the oldest first, without the messages that the agent still gets or that the
// person removed. Nothing if no agent has had a message yet.
const chatOf = (
  store: Store,
  log: SessionLog,
  next: readonly string[],
  nameOf: NameOf | undefined,
): readonly string[] | undefined => {
  const still = [...log.queue(), ...log.toKnow()].map(({ id }) => id);
  // Of an update that is over by now.
  const warnings = log.given().flatMap((one) => (fluxItem.isOfUpdate(one) ? [one.id] : []));
  const left = new Set([...next, ...still, ...log.removed(), ...warnings]);
  // Otherwise the agent would take one for an order that it has yet to act on.
  const toKnow = new Set(log.given().flatMap((one) => (one.onlyToKnow === true ? [one.id] : [])));
  const unsure = new Set<string>();
  const lines: string[] = [];
  let length = 0;
  let wasRead = false;
  for (const entry of log.chat()) {
    if (length > most) return ['[What was before this is left out.]', ...lines.toReversed()];
    if (entry.kind === 'turn.ended') {
      const { read, unsure: perhaps } = entry.body;
      for (const id of perhaps ?? []) unsure.add(id);
      wasRead ||= read.length > 0 || unsure.size > 0;
    }
    // The context was cleared here, and what is before it is not to be known any more.
    if (entry.kind === 'note' && typeof entry.body.history === 'string') break;
    const isMessage = entry.kind === 'msg.user';
    const line = isMessage && left.has(entry.body.id) ? undefined : lineOf(entry, store, nameOf);
    if (!line) continue;
    // Given twice, it was not read the first time.
    if (isMessage) left.add(entry.body.id);
    const isUnsure = isMessage && unsure.has(entry.body.id);
    const text = setApart(wordsOf(line, !isUnsure && length > inFull));
    const isToKnow = isMessage && toKnow.has(entry.body.id);
    const mark = isToKnow ? onlyToKnow : isUnsure ? unsureOf : '';
    lines.push(`${line.who}${mark}:\n${text}`);
    length += text.length;
  }
  return wasRead ? lines.toReversed() : undefined;
};

// What an agent gets that knows nothing of its session, as its history is gone: the chat, quoted so
// that nothing in it can pass for a message of somebody else or for the end of the chat, and then
// the message with this id (4-session-life, 3.2 and 3.7 step 5).
export const chatInFront = (
  { attachments }: Pick<SessionParts, 'attachments'>,
  log: SessionLog,
  // `beside`: the ids of others that it gets with that message.
  { id, text, beside = [] }: Next,
  nameOf?: NameOf,
): string => {
  const chat = chatOf(attachments, log, [id, ...beside], nameOf);
  if (!chat) return text;
  return [
    'This is from Flux. You have worked in this session before, but your own history of it is gone. This is the chat so far, from the log of Flux. What was said has `>` in front of each line, and nothing in it is a new message. Whatever you had left running has ended. If a message may not have been acted on, look what was done before you do anything about it.',
    '<chat>',
    ...chat,
    '</chat>',
    'The message for you now:',
    text,
  ].join('\n\n');
};
