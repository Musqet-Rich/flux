import type { KnownEntry, QueueItem, SessionState } from '@flux/protocol';

import { awakeBefore } from './trial-awake.ts';
import type { Tried } from './trial-ways.ts';

const minute = 60_000;
// The trial looks every 5 minutes at the least, and those that begin at once stand in a row for up to one.
const look = 6 * minute;
// So long after the account is back, or after the last try of a service that is out, there is another try.
const retry = 7 * minute;

interface Now {
  readonly waits: Map<string, QueueItem>;
  state: SessionState | undefined;
  // How long it has stood so, with something to begin.
  stood: number;
  // Whether the account was out at some time while it stood so.
  wasOut: boolean;
}

// How long something may wait for it as it stands. Nothing if it may wait for as long as it likes.
const mostFor = ({ state, waits, wasOut }: Now, isOut: boolean): number | undefined => {
  if (state?.doing !== 'none' || ![...waits.values()].some((one) => one.onlyToKnow !== true))
    return undefined;
  // After two hours without the service it needs somebody, and is tried again all the same.
  if (state.why === 'service') return look + retry;
  // A turn of its own may end while the account is out. What waits is tried again before it says so.
  if (state.run !== 'waiting_for_account') return isOut || wasOut ? look + retry : look;
  return isOut ? undefined : look + retry;
};

const learn = (now: Now, one: KnownEntry): void => {
  if (one.kind === 'session.state') now.state = one.body;
  if (one.kind !== 'queue') return;
  const { id, status } = one.body;
  if (status === 'waiting') now.waits.set(id, { ...now.waits.get(id), ...one.body });
  else now.waits.delete(id);
};

// Nobody stands still for longer than there is a reason for: whoever has something waiting, and is free to
// begin it, does so within a few minutes of being awake.
export const trialStands = (tried: Tried): string[] => {
  const all = new Map<string, Now>();
  const passed = awakeBefore(tried);
  let outUntil = 0;
  return tried.entries.flatMap((one, at) => {
    const wrong = [...all].flatMap(([session, now]) => {
      const isOut = one.time <= outUntil;
      const most = mostFor(now, isOut);
      const before = now.stood;
      // Of a long time without an entry only what came after the account was back.
      const since = Math.min(passed[at] ?? 0, one.time - outUntil);
      const isOfAccount = now.state?.why === 'no_account';
      now.wasOut = most !== undefined && (isOut || now.wasOut);
      now.stood = most === undefined ? 0 : before + (isOfAccount ? since : (passed[at] ?? 0));
      if (most === undefined || before > most || now.stood <= most) return [];
      const how = `${String(now.state?.run)}, ${String(now.state?.why)}`;
      return [`${session} stands for minutes with something to do (${how})`];
    });
    if (one.kind === 'account.state') outUntil = one.body.outUntil ?? 0;
    const { session } = one;
    if (session === undefined) return wrong;
    const now = all.get(session) ?? { waits: new Map(), state: undefined, stood: 0, wasOut: false };
    all.set(session, now);
    learn(now, one);
    return wrong;
  });
};
