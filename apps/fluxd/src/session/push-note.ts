import type { EntryBodies, KnownEntry } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { chatBack } from './chat-back.ts';

const before = 'To the phone: ';

export interface PushSaid {
  // Its stamp, for what came first.
  readonly at: number;
  // By the clock, for how long ago.
  readonly time: number;
  // The turn whose agent said it.
  readonly turn: string;
  readonly words: string;
}

// How the chat keeps what an agent had the phone say, so that it can be read there too.
const of = (words: string, turn: string): EntryBodies['note'] => ({
  text: `${before}${words}`,
  push: turn,
});

const saidIn = ({ kind, body, stamp, time }: KnownEntry): PushSaid | undefined =>
  kind === 'note' && typeof body.push === 'string'
    ? { at: stamp, time, turn: body.push, words: body.text.slice(before.length) }
    : undefined;

// The last one of a session, if it is not from before `since`. No more of the chat is read than that.
const last = (log: LogStore, session: string, since: number): PushSaid | undefined => {
  for (const entry of chatBack(log, session)) {
    if (entry.stamp < since) return undefined;
    const said = saidIn(entry);
    if (said) return said;
  }
  return undefined;
};

export const pushNote = { of, last };
