import type { KnownEntry, TurnHow } from '@flux/protocol';
import { ids } from '@flux/protocol';

import { cutText } from '../cut-text.ts';
import type { Details } from '../details/details.ts';
import { timeAgo } from '../time-ago.ts';
import { readLimits } from './read-limits.ts';
import type { Reader } from './reader.ts';
import { setApart } from './set-apart.ts';
import { whoSpoke } from './who-spoke.ts';

export type Titles = Pick<Details, 'titlesOf'>;

const mostTitles = 20;

const endings: Record<TurnHow, string> = {
  finished: '',
  stopped: 'Its turn was stopped here.',
  failed: 'Its turn failed here.',
  cut: 'Its turn was cut off here.',
  out: 'Its turn ended here, as the service or the account gave out.',
};

// The beginning and the end of a text that is too long, with a line of Flux between them.
const shortened = (text: string): string => {
  const most = readLimits.message;
  if (text.length <= most) return setApart(text);
  const start = cutText(text, most / 2);
  const end = text.slice(-most / 2).replace(/^[\uDC00-\uDFFF]/u, '');
  const left = text.length - start.length - end.length;
  return [setApart(start), `(${String(left)} characters are left out here.)`, setApart(end)].join(
    '\n',
  );
};

// What the agent used in a turn, by the titles alone. Nothing if it used none.
const tools = (titles: Titles, turn: string, counted: number): string[] => {
  const { titles: last, all } = titles.titlesOf(turn, mostTitles);
  if (last.length === 0) return counted === 0 ? [] : [`Tools it used: ${String(counted)}.`];
  const some = all > last.length ? `, the last ${String(last.length)}` : '';
  return [`Tools it used: ${String(all)}${some}:`, setApart(last.join('\n'))];
};

// How an entry of a chat is shown to the manager of that session. Nothing for one that says nothing.
const entry = (reader: Reader, titles: Titles, one: KnownEntry): string | undefined => {
  const ago = timeAgo(reader.log.toOurs(ids.boxOf(one.log), one.time), reader.now);
  if (one.kind === 'msg.user') {
    const { from, text, whole, attachments } = one.body;
    const files = (attachments ?? []).length;
    return [
      `${whoSpoke(reader, from)}, ${ago}:`,
      shortened(text),
      ...(typeof whole === 'string' ? ['(That is only the beginning of it.)'] : []),
      ...(files > 0 ? [`(Files that came with it: ${String(files)}.)`] : []),
    ].join('\n');
  }
  if (one.kind === 'msg.agent') return [`It, ${ago}:`, shortened(one.body.text)].join('\n');
  if (one.kind === 'note') return [`Flux noted, ${ago}:`, shortened(one.body.text)].join('\n');
  if (one.kind !== 'turn.ended') return undefined;
  const { turn, how, tools: counted } = one.body;
  return [...tools(titles, turn, counted ?? 0), endings[how]].filter(Boolean).join('\n');
};

export const chatPieces = { entry, tools };
