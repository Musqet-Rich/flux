import { mayWake } from './may-wake.ts';
import { reportWeight } from './report-weight.ts';
import type { RestingMember, WakeFacts } from './wake-facts.ts';
import { wakeWords } from './wake-words.ts';
import { whatFits } from './what-fits.ts';
import { type Due, whenDue } from './when-due.ts';

export interface WakeHolds {
  readonly text: string;
  // The ids of those that count as given with it.
  readonly reports: readonly string[];
  readonly orders: readonly string[];
  // The Leads that it is told of, as they get nothing.
  readonly stuck: readonly string[];
}

export type WhichWake =
  | { readonly do: 'nothing' }
  // Ask again then, if nothing changes before.
  | { readonly do: 'look'; readonly at: number }
  | { readonly do: 'wake'; readonly holds: WakeHolds };

type Holding = Pick<WakeFacts, 'reports' | 'orders' | 'stuck'>;

// What goes along with an order from above that opens a turn, whether or not anything is a cause. Nothing
// if nothing waits.
const along = (
  { reports, orders, stuck }: Holding,
  now: number,
  resting: readonly RestingMember[] = [],
): WakeHolds | undefined => {
  if (reports.length + orders.length + stuck.length + resting.length === 0) return undefined;
  const fits = whatFits({
    orders,
    reports,
    needsSomebody: ({ body }) => reportWeight.needsSomebody(body),
    isCause: ({ wakes }) => wakes,
    orderText: (one) => wakeWords.orderLine(one, now),
    reportText: (one) => wakeWords.reportText(one, now),
  });
  return {
    text: wakeWords.all(fits, { stuck, resting, now }),
    reports: fits.reports.map(({ of }) => of.body.id),
    orders: fits.orders.map(({ of }) => of.id),
    stuck: stuck.map(({ of }) => of.id),
  };
};

const dueOf = (
  { reports, orders, stuck, resting, lastGiven, wakes }: WakeFacts,
  now: number,
): Due | undefined => {
  const causes = reports.filter((one) => one.wakes);
  const times = [
    ...[...causes, ...orders.filter((one) => one.wakes)].map(({ at }) => at),
    ...stuck.filter((one) => one.wakes).map(({ since }) => since),
  ];
  return whenDue.next(
    {
      ...(times.length > 0 && { first: Math.min(...times) }),
      isUrgent: causes.some(({ body }) => reportWeight.isUrgent(body)),
      resting: resting.map(({ since }) => since),
      lastGiven,
      wakes,
    },
    now,
  );
};

// Whether a manager is to be woken now, with what, or when to ask again (6-director, 3.3).
const now = (facts: WakeFacts, at: number): WhichWake => {
  const due = mayWake(facts.stands) ? dueOf(facts, at) : undefined;
  if (!due) return { do: 'nothing' };
  if (due.at > at) return { do: 'look', at: due.at };
  const rested = due.isRest
    ? facts.resting.filter(({ since }) => whenDue.hasRested(since, at))
    : [];
  const holds = along(facts, at, rested);
  return holds ? { do: 'wake', holds } : { do: 'nothing' };
};

export const whichWake = { now, along };
