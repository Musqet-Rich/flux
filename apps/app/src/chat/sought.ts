import type { Entry, Place } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Chat } from './open-chat.ts';

export interface Goal {
  session: string;
  place: Place;
  // `looking`: older messages are loaded until it is there. `here`: it is. `gone`: all are loaded
  // and it is none of them. `stuck`: older ones could not be loaded.
  state: 'looking' | 'here' | 'gone' | 'stuck';
  // If it is a message of the operator, its id: one that was given again is shown where that was last.
  message?: string | undefined;
  // The operator began to write while it was looked for. It is shown where it is, and no more: neither
  // the focus nor what is in sight is taken from under their hands.
  isWriting?: boolean;
}

// The message that the operator wants to see in the chat that is open, if there is one.
export interface Sought extends Watched<Goal | undefined> {
  // In the session that is open by now.
  to: (place: Place) => void;
  // The operator writes something.
  typed: () => void;
  // It need not be looked for any more.
  drop: () => void;
  // It was looked for, and is not in its chat any more.
  isGone: (place: Place) => boolean;
}

interface Gone {
  add: (place: Place) => void;
  has: (place: Place) => boolean;
}

const keyOf = ({ log, seq }: Place): string => `${log} ${String(seq)}`;

const messageIn = (entry: Entry): string | undefined =>
  entryKinds.understands(entry) && entry.kind === 'msg.user' ? entry.body.id : undefined;

const goneOnes = (): Gone => {
  const keys = new Set<string>();
  return {
    add: (place) => {
      keys.add(keyOf(place));
    },
    has: (place) => keys.has(keyOf(place)),
  };
};

// Leads to a message, however far back it is. What is held of a chat is one unbroken stretch up to
// its end (1-log, 3.3), so all that came after it is loaded as well.
export const sought = (chat: Chat): Sought => {
  const nothing: Goal | undefined = undefined;
  const goal = watched<Goal | undefined>(nothing);
  const gone = goneOnes();

  const look = (mayTryAgain: boolean): void => {
    const wanted = goal.now();
    if (wanted?.state !== 'looking') return;
    const { view } = chat.now() ?? {};
    if (view === undefined || view.state === 'loading') return;
    const { log, seq } = wanted.place;
    const entry = view.entries.find((one) => one.seq === seq && one.log === log);
    if (entry !== undefined) {
      goal.set({ ...wanted, state: 'here', message: messageIn(entry) });
    } else if (view.olderPage === 'failed' && !mayTryAgain) {
      goal.set({ ...wanted, state: 'stuck' });
    } else if (view.older) {
      chat.loadOlder(wanted.place);
    } else if (view.state === 'ready') {
      gone.add(wanted.place);
      goal.set({ ...wanted, state: 'gone' });
    }
  };
  chat.watch(() => {
    const wanted = goal.now();
    if (wanted === undefined) return;
    if (chat.now()?.session === wanted.session) look(false);
    else goal.set(undefined);
  });

  return {
    now: goal.now,
    watch: goal.watch,
    to: (place) => {
      const { session } = chat.now() ?? {};
      if (session === undefined) return;
      goal.set({ session, place, state: 'looking' });
      look(true);
    },
    typed: () => {
      const wanted = goal.now();
      if (wanted?.state !== 'looking' || wanted.isWriting === true) return;
      goal.set({ ...wanted, isWriting: true });
    },
    drop: () => {
      if (goal.now() !== undefined) goal.set(undefined);
    },
    isGone: gone.has,
  };
};
