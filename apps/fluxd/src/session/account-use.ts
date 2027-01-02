import type { AccountState } from '@flux/protocol';

import type { AccountUsed, PartUsed } from '../agent/agent.ts';
import { boxAccounts } from './box-accounts.ts';
import type { AccountUse, SessionParts } from './session-parts.ts';
import { writeEntries } from './write-entries.ts';

type Use = Partial<AccountState>;

interface Heard extends AccountUsed {
  readonly at: number;
}

const minute = 60_000;
const hour = 60 * minute;
// Between two entries about one account (5-accounts, 2).
const pause = 15 * minute;
const longest = { fiveHour: 5 * hour, weekly: 7 * 24 * hour };
// By so much the clock of this box may be behind.
const margin = hour;

const isSound = ({ resets }: PartUsed, length: number, now: number): boolean =>
  Number.isInteger(resets) && resets > now && resets <= now + length + margin;

// As the entry has it. Left out is what was not said, or makes no sense: then the last one stays.
const entryOf = ({ fiveHour, weekly, at }: Heard, now: number): Use => {
  const short = fiveHour && isSound(fiveHour, longest.fiveHour, now) ? fiveHour : undefined;
  const long = weekly && isSound(weekly, longest.weekly, now) ? weekly : undefined;
  if (!short && !long) return {};
  return {
    ...(short && { fiveHour: short.percent, fiveHourResets: short.resets }),
    ...(long && { weekly: long.percent, weeklyResets: long.resets }),
    usageReadAt: at,
  };
};

const hasMoved = (use: Use, last: AccountState): boolean =>
  (['fiveHour', 'fiveHourResets', 'weekly', 'weeklyResets'] as const).some(
    (name) => use[name] !== undefined && use[name] !== last[name],
  );

// How much of each account is used, as the agents of this box say it: written when it has changed, and not
// more often than every 15 minutes (5-accounts, 2). It never says that an account is used up.
export const accountUse = (
  parts: Pick<SessionParts, 'log' | 'live' | 'box' | 'now'>,
): AccountUse => {
  const { log, box, now } = parts;
  const accounts = boxAccounts(log, box, now);
  // What is not written yet, and when something was.
  const waiting = new Map<string, Heard>();
  const written = new Map<string, number>();

  const mayWrite = ({ account, usageReadAt }: AccountState): boolean => {
    const passed = now() - (written.get(account) ?? usageReadAt ?? -Infinity);
    // Below zero if the clock was put back meanwhile.
    return passed < 0 || passed >= pause;
  };
  const write = (account: string, isUrgent = false): void => {
    // One that was refused stays so, whatever a session says that still ran on it. One that only is not
    // there any more is still used by the agents that began on it, and stays not signed in.
    const last = accounts.usable(account);
    const heard = waiting.get(account);
    if (!last || !heard || !(isUrgent || mayWrite(last))) return;
    waiting.delete(account);
    const use = entryOf(heard, now());
    if (!hasMoved(use, last)) return;
    // `readAt` is about the sign-in, and nobody has looked at that now.
    const body = { account, signedIn: last.signedIn, ...use, readAt: last.readAt };
    writeEntries(parts, [{ kind: 'account.state', body }]);
    written.set(account, now());
  };
  return {
    heard: (account, used) => {
      waiting.set(account, { ...waiting.get(account), ...used, at: now() });
      write(account);
    },
    writeNow: (account) => {
      write(account, true);
    },
    writeDue: () => {
      for (const account of waiting.keys()) write(account);
    },
  };
};
