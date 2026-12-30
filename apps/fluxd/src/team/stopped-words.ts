import type { SessionRow } from '@flux/protocol';

import { timeAgo } from '../time-ago.ts';
import type { Reader } from './reader.ts';
import { whoSettled } from './who-settled.ts';
import { whoStopped } from './who-stopped.ts';

const forOperator = 'leave it unless they ask';
const whoOf = ({ manager }: Reader, session: string): string =>
  session === manager.session ? 'you' : 'another session that leads it';

const settled = (reader: Reader, row: SessionRow): string[] => {
  const by = whoSettled(row);
  if (by === undefined) return [];
  return [
    by === 'operator'
      ? `Settled by the operator: ${forOperator}.`
      : `Settled by ${whoOf(reader, by)}.`,
  ];
};

const stopped = (reader: Reader, { session }: SessionRow): string[] => {
  const { log, now } = reader;
  const last = whoStopped(log, session);
  if (last?.did !== 'stopped') return [];
  const { by, at } = last;
  if (by === 'operator') {
    return [`Stopped by the operator ${timeAgo(at, now)}: ${forOperator}.`];
  }
  return [`Stopped by ${whoOf(reader, by)} ${timeAgo(at, now)}.`];
};

// Who stopped a session or settled it. Nothing if it is open, and was not stopped or somebody had it go on
// since.
export const stoppedWords = (reader: Reader, row: SessionRow): string[] => [
  ...settled(reader, row),
  ...stopped(reader, row),
];
