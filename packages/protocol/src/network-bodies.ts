import type { BoxUpdate } from './box-update.ts';
import { boxUpdate } from './box-update.ts';
import { features } from './features.ts';
import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { OfferedAgent } from './offered-agent.ts';
import { offeredAgent } from './offered-agent.ts';
import { settings } from './settings.ts';

// What the entries hold that are not about how a session runs. As in `session-bodies`, a field
// with `null` in its type may be missing too.

export interface Setting {
  name: string;
  // `null` is back at the default.
  value: unknown;
}

export interface BoxInfo {
  // What its computer is called. The setting `box/<box>/name` wins over it.
  name?: string | null | undefined;
  // For people. Only `features` decides what a box can do.
  version: string;
  features: string[];
  // The kind of system it runs on: `mac` or `linux`. Missing if it is another one.
  system?: string | null | undefined;
  // Where it can be reached without the relay, such as `ws://192.0.2.7:8798`.
  addresses?: string[] | null | undefined;
  // Where it hosts its room.
  relays?: string[] | null | undefined;
  // The agents it can run. Missing if it does not know yet.
  agents?: OfferedAgent[] | null | undefined;
  // Since when it has had little room on its disk. Missing while it has enough (1-log, 3.5).
  diskLow?: number | null | undefined;
  // When a session was refused another one, as those of this box had opened as many as they may
  // (6-director, 2). Missing again a day later.
  opensRefused?: number | null | undefined;
}

// The pair of keys that signs notifications. Full boxes only (3-security, 2.2).
export interface PushKey {
  public: string;
  private: string;
}

// Where the notifications of one app go, or `null` if it wants none.
export interface PushTarget {
  app: string;
  target: { endpoint: string; p256dh: string; auth: string } | null;
}

export interface Command {
  // Random, made by the asker before the first try. However often it is sent, it is done once.
  id: string;
  // A session, whose owner acts on it, or a box.
  to: string;
  name: string;
  args: unknown;
  // Names of features, for `features.meets` alone to read: a box that lacks one, or cannot read
  // this, refuses the command.
  needs?: unknown;
  // `app:<id>`, or `session:<id>` with its term. Filled in by the box that accepts it.
  by: string;
  term?: number | null | undefined;
  // Must not be started after this.
  until: number;
}

export interface CommandResult {
  id: string;
  state: 'started' | 'done' | 'refused' | 'failed';
  // Why it was refused or failed. The reader may meet one from a later 3.x.
  code?: string | null | undefined;
  answer?: unknown;
}

// Where a session is in the inbox.
export interface InboxPlace {
  place: 'normal' | 'settled' | 'snoozed';
  until?: number | null | undefined;
  // The latest turn when it was set.
  turn?: string | null | undefined;
  // When it was set, by the clock of the box that writes the entry. That box fills it in, and
  // does not trust a time from an app: a fast phone would hide a Needs you that comes just after.
  at?: number | null | undefined;
  // The manager that set it, by the id of its session. `null`, or not there: the operator. The box fills
  // it in, whatever an app says.
  by?: string | null | undefined;
}

export type SessionMark =
  | {
      name: 'title';
      value: string | null;
      // Who gave it. `null`: the operator, and then no manager changes it. Else the manager, by the id of its
      // session. Not there: nobody knows, as with one from before. The box fills it in, whatever an app says.
      by?: string | null | undefined;
    }
  | { name: 'place'; value: InboxPlace | null }
  | { name: 'order'; value: number | null }
  // The last turn whose result the operator has had on screen.
  | { name: 'seen'; value: string | null };

export interface Account {
  // As the agent has it: organisation, email and type. Of an account made from a key that was found,
  // `<box id>.<id of the FoundSignIn>`.
  id: string;
  // The email until it is changed.
  name: string;
  type: 'subscription' | 'api';
  // Dollars a month. API only.
  limit?: number | null | undefined;
}

export interface AccountOut {
  // `limit`: it is used up. `billing`: its payment was refused. A reader that meets another one goes by
  // `outUntil` alone.
  why: string;
  // When it can be used again, as the agent said it. `null` if it did not: then `outUntil` is only when it is
  // tried again.
  resets?: number | null | undefined;
}

export interface AccountState {
  account: string;
  signedIn: boolean;
  // When the operator has to sign in again. `null` has no end, as an API key has.
  signInEnds?: number | null | undefined;
  // Per cent used of what 5 hours and a week allow, from 0 to 100. Once its time in `...Resets` has passed, a
  // number says nothing any more, and the box does not write that it is 0 again.
  fiveHour?: number | null | undefined;
  weekly?: number | null | undefined;
  // When each begins anew. These three are missing from a box before 3.0.0-rc.4.
  fiveHourResets?: number | null | undefined;
  weeklyResets?: number | null | undefined;
  // When the agent said these numbers. `readAt` is about the sign-in, and can be much later.
  usageReadAt?: number | null | undefined;
  outUntil?: number | null | undefined;
  // Why it is out. Counts only beside an `outUntil`. Missing from a box before 3.0.0-rc.4.
  out?: AccountOut | null | undefined;
  readAt: number;
}

export interface NetworkBodies {
  setting: Setting;
  'box.info': BoxInfo;
  'box.update': BoxUpdate;
  'push.key': PushKey;
  'push.target': PushTarget;
  command: Command;
  'command.result': CommandResult;
  'session.mark': SessionMark;
  account: Account;
  'account.state': AccountState;
  'account.using': { account: string | null };
}

const {
  isShape,
  isOneOf,
  isMaybe,
  isEither,
  isList,
  isText,
  isMatch,
  isBoolean,
  isNumber,
  isWhole,
} = guards;
const { isTime, isName } = fields;

const isNull = (value: unknown): value is null => value === null;
const isAnything = (value: unknown): value is unknown => value !== undefined;
const isAddresses = isMaybe(isList(isText(2048)));
const isAmount: Guard<number> = (value): value is number => isNumber(value) && value >= 0;

const isSetting: Guard<Setting> = (value): value is Setting =>
  guards.isRecord(value) &&
  typeof value['name'] === 'string' &&
  settings.understands(value['name'], value['value']);

const isMarkPlace = isShape<InboxPlace>({
  place: isOneOf(['normal', 'settled', 'snoozed']),
  until: isMaybe(isTime),
  turn: isMaybe(ids.isRandom),
  at: isMaybe(isTime),
  by: isMaybe(ids.isSession),
});

const isGiver = isMaybe(ids.isSession);

const isMark: Guard<SessionMark> = (value): value is SessionMark => {
  if (!guards.isRecord(value)) return false;
  const { name, value: mark, by } = value;
  if (name === 'title' && !isGiver(by)) return false;
  if (mark === null) return isOneOf(['title', 'place', 'order', 'seen'])(name);
  if (name === 'title') return guards.isString(mark);
  if (name === 'place') return isMarkPlace(mark);
  if (name === 'order') return isNumber(mark);
  return name === 'seen' && ids.isRandom(mark);
};

export const networkBodies: { [K in keyof NetworkBodies]: Guard<NetworkBodies[K]> } = {
  setting: isSetting,
  'box.info': isShape<BoxInfo>({
    name: isMaybe(isName),
    version: isText(64),
    features: features.isFeatures,
    system: isMaybe(isText(64)),
    addresses: isAddresses,
    relays: isAddresses,
    agents: isMaybe(isList(offeredAgent)),
    diskLow: isMaybe(isTime),
    opensRefused: isMaybe(isTime),
  }),
  'box.update': boxUpdate,
  'push.key': isShape<PushKey>({ public: isText(200), private: isText(200) }),
  'push.target': isShape<PushTarget>({
    app: ids.isMember,
    target: isEither(
      isNull,
      isShape<{ endpoint: string; p256dh: string; auth: string }>({
        endpoint: isMatch(/^https:\/\/.{1,2000}$/u),
        p256dh: isText(200),
        auth: isText(200),
      }),
    ),
  }),
  command: isShape<Command>({
    id: ids.isRandom,
    to: isEither(ids.isSession, ids.isMember),
    name: isName,
    args: isAnything,
    needs: (_value): _value is unknown => true,
    by: isEither(isMatch(/^app:[\w-]{22}$/u), isMatch(/^session:[\w-]{22}-[\w-]{1,64}$/u)),
    term: isMaybe(isWhole(1)),
    until: isTime,
  }),
  'command.result': isShape<CommandResult>({
    id: ids.isRandom,
    state: isOneOf(['started', 'done', 'refused', 'failed']),
    code: isMaybe(isText(64)),
    answer: (_value): _value is unknown => true,
  }),
  'session.mark': isMark,
  account: isShape<Account>({
    id: isName,
    name: isName,
    type: isOneOf(['subscription', 'api']),
    limit: isMaybe(isAmount),
  }),
  'account.state': isShape<AccountState>({
    account: isName,
    signedIn: isBoolean,
    signInEnds: isMaybe(isTime),
    fiveHour: isMaybe(isNumber),
    weekly: isMaybe(isNumber),
    fiveHourResets: isMaybe(isTime),
    weeklyResets: isMaybe(isTime),
    usageReadAt: isMaybe(isTime),
    outUntil: isMaybe(isTime),
    out: isMaybe(isShape<AccountOut>({ why: isName, resets: isMaybe(isTime) })),
    readAt: isTime,
  }),
  'account.using': isShape<{ account: string | null }>({ account: isEither(isNull, isName) }),
};
