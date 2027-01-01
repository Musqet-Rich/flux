import type { Place, Reply } from '@flux/protocol';

import type { Watchable } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

// What is written and not sent, one for each session. It outlives the screen of the session and
// every break of the line, and ends with the page, unless `carryOver` hands it to the next one.
export interface Drafts {
  of: (session: string) => Watchable<string>;
  // Every one that has something in it, by its session.
  written: () => (readonly [session: string, text: string])[];
  // The earlier message that the next one answers.
  replyOf: (session: string) => Watchable<Reply | undefined>;
  replies: () => (readonly [session: string, reply: Reply])[];
  // A message that was sent from here names only the place of the one that it answers, until its box has
  // taken it. This is what was known of that one as it was chosen.
  asChosen: (entry: Place) => Reply | undefined;
}

const keyOf = ({ log, seq }: Place): string => `${log} ${String(seq)}`;

const replyOf = (chosen: Map<string, Reply>): Watchable<Reply | undefined> => {
  const none: Reply | undefined = undefined;
  const { now, watch, set } = watched<Reply | undefined>(none);
  return {
    now,
    watch,
    set: (reply) => {
      if (reply) chosen.set(keyOf(reply.entry), reply);
      set(reply);
    },
  };
};

export const drafts = (): Drafts => {
  const all = new Map<string, Watchable<string>>();
  const replies = new Map<string, Watchable<Reply | undefined>>();
  const chosen = new Map<string, Reply>();
  return {
    of: (session) => {
      const draft = all.get(session) ?? watched('');
      all.set(session, draft);
      return draft;
    },
    written: () =>
      [...all]
        .map(([session, { now }]) => [session, now()] as const)
        .filter(([, text]) => text !== ''),
    replyOf: (session) => {
      const reply = replies.get(session) ?? replyOf(chosen);
      replies.set(session, reply);
      return reply;
    },
    replies: () =>
      [...replies].flatMap(([session, { now }]) => {
        const reply = now();
        return reply ? [[session, reply] as const] : [];
      }),
    asChosen: (entry) => chosen.get(keyOf(entry)),
  };
};
