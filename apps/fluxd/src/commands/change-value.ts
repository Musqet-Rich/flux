import type { Requests, SettingName } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

type Change = Requests['value.set']['params'];

export type ChangeVerdict =
  // What to write.
  { readonly body: Change['body'] } | { readonly refused: 'not_allowed' };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isKnownSubscription = (log: LogStore, account: unknown): boolean =>
  log.values('account').some(({ body }) => body.id === account && body.type === 'subscription');

// Which account a box uses, and for how long, is the person's to say. But between subscriptions the
// Director may pick (5-accounts, 2), and none, as that never leads to an API account.
const maySet = (log: LogStore, { sort, box }: SettingName, value: unknown): boolean => {
  if (sort === 'current' || sort === 'next')
    return value === null || isKnownSubscription(log, value);
  return box === undefined;
};

// Whether an agent may do it. What costs money, or says who gets a sign-in, only a person does.
const maySession = (log: LogStore, { kind, body }: Change): boolean => {
  if (kind === 'account' || kind === 'session.deleted') return false;
  if (kind === 'session.mark') return true;
  const { name, value } = body;
  if (typeof name !== 'string' || settings.onlyApp(name)) return false;
  const found = settings.readName(name);
  return found !== undefined && maySet(log, found, value);
};

// What this box makes of a change somebody asks for with `value.set`, before it is written. `by`:
// who asks, as in a command. The time of a place in the inbox is by the clock of this box, whatever
// the app says (4-session-life, 2.3).
export const changeValue = (
  { log, now }: { readonly log: LogStore; readonly now: () => number },
  change: Change,
  by: string,
): ChangeVerdict => {
  if (!by.startsWith('app:') && !maySession(log, change)) return { refused: 'not_allowed' };
  const { kind, body } = change;
  const { name, value } = body;
  return kind === 'session.mark' && name === 'place' && isRecord(value)
    ? { body: { ...body, value: { ...value, at: now() } } }
    : { body };
};
