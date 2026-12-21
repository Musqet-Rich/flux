import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { clipLine } from './clip-line.ts';

// A top-level session's crash outside a paced wake turn pages once (ADR 0063 § 8), the notifier's
// to send (create-notifier.ts): a flat session's, or a top manager's own, ride-along or `self` turn
// (the Director's resume after a compaction). A crash is the process ending mid-turn (running or
// asking) with nobody causing it: not a close, which logs no `ended`, nor an operator interrupt,
// the same test as the tree chip's (attention-fold.ts). A crash in a paced wake turn is delivery's
// to page, as a down manager (manager-down.ts, delivery-types.ts `pagesDown`), so this stays
// quiet, as for a session a device shows. A session with a live `chain` ancestor never pages;
// its rule mutes it.

export interface CrashWatch {
  // The session's process exited; `caused` by a close or an operator interrupt.
  exited: (session: string, caused: boolean) => void;
  // Each event, in order: true for the `ended` that is a crash.
  crashed: (event: FluxEvent) => boolean;
}

const watch = (): CrashWatch => {
  const inTurn = new Set<string>();
  const uncaused = new Set<string>();
  return {
    exited: (session, caused) => {
      if (caused) uncaused.delete(session);
      else uncaused.add(session);
    },
    crashed: (event) => {
      if (!fluxEvent.isKnown(event) || event.type !== 'session.state') return false;
      const { session } = event;
      const { state } = event.payload;
      if (state === 'running' || state === 'waiting_user') {
        inTurn.add(session);
        return false;
      }
      const was = inTurn.delete(session);
      if (state !== 'ended') return false;
      return uncaused.delete(session) && was;
    },
  };
};

// The page: "needs you", so under `notifyOnAsk` and held by quiet hours and a mute as any is.
const summary = (reason: string | undefined): string => {
  const why = reason === undefined || reason === '' ? '' : ` (${clipLine(reason)})`;
  return `Agent crashed${why}. Send to it to carry on.`;
};

export const crashPage: { watch: typeof watch; summary: typeof summary } = { watch, summary };
