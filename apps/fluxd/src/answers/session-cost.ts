import type { EntryBodies, Requests } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Answered } from './reading.ts';
import { refusal } from './refusal.ts';
import { type UsageFrom, usageThatCounts } from './usage-that-counts.ts';

type Usage = NonNullable<EntryBodies['turn.ended']['usage']>[number];

// With a price that the agent had to guess it is no more known than with none.
const priceOf = ({ cost, guess }: Usage): number | undefined =>
  guess === true ? undefined : (cost ?? undefined);

// What all turns of a session came to, each as its own entry has it (5-accounts, 3.5), as far as that counts.
export const sessionCost = (
  store: Pick<LogStore, 'values'> & UsageFrom,
  isFull: (box: string) => boolean,
  { session }: Requests['session.cost']['params'],
): Answered<'session.cost'> => {
  if (store.values('session.created', session).length === 0) {
    return refusal('not_found', 'there is no such session');
  }
  const turns = usageThatCounts(store, isFull, session);
  const usage = turns.flatMap((one) => one ?? []);
  const prices = usage.map((one) => priceOf(one)).filter((price) => price !== undefined);
  const unpriced = usage.filter((one) => priceOf(one) === undefined).map(({ name }) => name);
  return {
    parts: [
      {
        dollars: prices.length === 0 ? null : prices.reduce((sum, price) => sum + price, 0),
        unpriced: [...new Set(unpriced)],
        // Nothing that comes later has what such a turn used, or it does not count.
        ...(turns.includes(undefined) && { partial: true }),
      },
    ],
  };
};
