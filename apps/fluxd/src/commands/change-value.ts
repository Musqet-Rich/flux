import type { Requests, SettingSort } from '@flux/protocol';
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

// All that an agent may set. A value that is not here is for a person only.
const forDirector: ReadonlySet<SettingSort | undefined> = new Set<SettingSort>(['current', 'next']);

const isDirector = (log: LogStore, by: string): boolean => {
  const found = log.values('setting').find(({ body }) => body.name === 'director');
  const director = settings.resolve('director', found?.body.value, 'full');
  return director !== null && by === `session:${director}`;
};

// The Director picks which account a box uses, between subscriptions (5-accounts, 2; 6-director,
// 2). It may also pick none, as that never leads to an account that costs money for each turn.
const mayAgent = (log: LogStore, { kind, body }: Change, by: string): boolean => {
  const { name, value } = body;
  if (kind !== 'setting' || typeof name !== 'string') return false;
  if (!forDirector.has(settings.readName(name)?.sort) || !isDirector(log, by)) return false;
  return value === null || isKnownSubscription(log, value);
};

// What this box makes of a change somebody asks for with `value.set`, before it is written. `by`:
// who asks, as in a command. The time of a place in the inbox is by the clock of this box, whatever
// the app says (4-session-life, 2.3).
export const changeValue = (
  { log, now }: { readonly log: LogStore; readonly now: () => number },
  change: Change,
  by: string,
): ChangeVerdict => {
  if (!by.startsWith('app:') && !mayAgent(log, change, by)) return { refused: 'not_allowed' };
  const { kind, body } = change;
  const { name, value } = body;
  return kind === 'session.mark' && name === 'place' && isRecord(value)
    ? { body: { ...body, value: { ...value, at: now() } } }
    : { body };
};
