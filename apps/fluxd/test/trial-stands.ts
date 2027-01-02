import type { KnownEntry, QueueItem, SessionState } from '@flux/protocol';

import { awakeBetween } from './trial-awake.ts';
import { trialHeld } from './trial-held.ts';
import type { Tried } from './trial-ways.ts';

const minute = 60_000;
// The trial looks every 5 minutes at the least, and those that begin at once stand in a row for up to one.
const look = 6 * minute;
// So long after the account is back, or after the last try of a service that is out, there is another try.
const retry = 7 * minute;

// So long a message whose files are missing holds up what its sender wrote after it.
const patience = 10 * minute;

interface Waiting {
  readonly item: QueueItem;
  // Since when it waits, also if it is written again meanwhile, and from when on it can go: not before its
  // files are here.
  readonly since: number;
  readonly from: number;
}

interface Now {
  readonly waits: Map<string, Waiting>;
  state: SessionState | undefined;
  // How long it has stood so, with something to begin.
  stood: number;
  // Whether the account was out at some time while it stood so.
  wasOut: boolean;
}

// How long something may wait for it as it stands. Nothing if it may wait for as long as it likes.
const mostFor = (now: Now, isOut: boolean, readySince: number): number | undefined => {
  const { state, wasOut } = now;
  if (state?.doing !== 'none' || readySince === Infinity) return undefined;
  // After two hours without the service it needs somebody, and is tried again all the same.
  if (state.why === 'service') return look + retry;
  // A turn of its own may end while the account is out. What waits is tried again before it says so.
  if (state.run !== 'waiting_for_account') return isOut || wasOut ? look + retry : look;
  return isOut ? undefined : look + retry;
};

// From when on there is something that it could begin. Never, if there is nothing. What the sender of a
// message wrote after it may wait as well while the files of that one are missing, but not for ever.
const readyFrom = ({ waits }: Now, time: number): number => {
  const all = [...waits.values()];
  const each = all.flatMap(({ item, from }, place) => {
    if (item.onlyToKnow === true || from > time) return [];
    const before = all.slice(0, place);
    const late = before.filter((one) => one.item.from === item.from && one.from > time);
    return [Math.max(from, ...late.map(({ since }) => since + patience))];
  });
  const first = Math.min(...each);
  return first > time ? Infinity : first;
};

const learn = (now: Now, one: KnownEntry, came: Tried['came']): void => {
  if (one.kind === 'session.state') now.state = one.body;
  if (one.kind !== 'queue') return;
  const { id, status } = one.body;
  if (status !== 'waiting') {
    now.waits.delete(id);
    return;
  }
  const known = now.waits.get(id);
  const item = { ...known?.item, ...one.body };
  const files = item.message?.attachments ?? [];
  const from = Math.max(0, ...files.map((file) => came.get(file.id) ?? Infinity));
  now.waits.set(id, { item, since: known?.since ?? one.time, from });
};

// Nobody stands still for longer than there is a reason for: whoever has something waiting, and is free to
// begin it, does so within a few minutes of being awake. Nor does anybody begin while an update waits.
export const trialStands = (
  tried: Pick<Tried, 'entries' | 'asleep' | 'gone' | 'came' | 'restarts'>,
): string[] => {
  const all = new Map<string, Now>();
  const { entries, came } = tried;
  // Nothing begins either while there is no fluxd, or while an update waits.
  const away = tried.asleep.concat(tried.gone, trialHeld.spans(tried));
  let outUntil = 0;
  const held = trialHeld.wrong(entries);
  const stands = entries.flatMap((one, at) => {
    const wrong = [...all].flatMap(([session, now]) => {
      const isOut = one.time <= outUntil;
      const from = readyFrom(now, one.time);
      const most = mostFor(now, isOut, from);
      const before = now.stood;
      // Of a long time without an entry only what came after the account, or the files, were there.
      const free = now.state?.why === 'no_account' ? Math.max(from, outUntil) : from;
      const since = Math.max(entries[at - 1]?.time ?? one.time, free);
      now.wasOut = most !== undefined && (isOut || now.wasOut);
      now.stood = most === undefined ? 0 : before + awakeBetween(away, since, one.time);
      if (most === undefined || before > most || now.stood <= most) return [];
      const how = `${String(now.state?.run)}, ${String(now.state?.why)}`;
      return [`${session} stands for minutes with something to do (${how})`];
    });
    if (one.kind === 'account.state') outUntil = one.body.outUntil ?? 0;
    const { session } = one;
    if (session === undefined) return wrong;
    const now = all.get(session) ?? { waits: new Map(), state: undefined, stood: 0, wasOut: false };
    all.set(session, now);
    learn(now, one, came);
    return wrong;
  });
  return [...held, ...stands];
};
