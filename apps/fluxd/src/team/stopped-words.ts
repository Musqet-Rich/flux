import type { SessionRow } from '@flux/protocol';

import { timeAgo } from '../time-ago.ts';
import type { Reader } from './reader.ts';
import { whoStopped } from './who-stopped.ts';

// Nothing if it was not stopped, or somebody had it go on since.
export const stoppedWords = ({ log, manager, now }: Reader, { session }: SessionRow): string[] => {
  const last = whoStopped(log, session);
  if (last?.did !== 'stopped') return [];
  const { by, at } = last;
  if (by === 'operator') {
    return [`Stopped by the operator ${timeAgo(at, now)}: leave it unless they ask.`];
  }
  const who = by === manager.session ? 'you' : 'another session that leads it';
  return [`Stopped by ${who} ${timeAgo(at, now)}.`];
};
