import { fluxItem } from './flux-item.ts';
import type { QueueItem } from './session-bodies.ts';

type Sent = Pick<QueueItem, 'from' | 'what' | 'mode'>;

// What goes first when several things wait: the work that the agent was at, the operator, orders, wakes
// (6-director, 3.3). News of a pull request, and what a later 3.x puts in, stand with the orders.
const rankOf = (item: Sent): number => {
  if (fluxItem.isOfItsWork(item)) return 0;
  if (item.from === 'operator') return 1;
  return item.from === 'flux' && item.what === 'wake' ? 3 : 2;
};

// The items of a queue in the order they run. It takes them by the first entry of each. Those of one rank
// keep their places by that, and in the places of one sender its steers go first: so nobody's steer gets
// before what another one sent. `of`: the item itself.
export const queueOrder = <T>(items: readonly T[], of: (item: T) => Sent): T[] => {
  const ranked = items
    .map((item) => {
      const sent = of(item);
      const rank = rankOf(sent);
      return { item, rank, sender: `${String(rank)} ${sent.from}`, isSteer: sent.mode === 'steer' };
    })
    .toSorted((a, b) => a.rank - b.rank)
    .entries();
  const bySender = Map.groupBy(ranked, ([, { sender }]) => sender);
  return [...bySender.values()]
    .flatMap((all) => {
      const places = all.map(([place]) => place).values();
      return all
        .toSorted(([, a], [, b]) => Number(b.isSteer) - Number(a.isSteer))
        .map(([, { item }]) => ({ item, place: Number(places.next().value) }));
    })
    .toSorted((a, b) => a.place - b.place)
    .map(({ item }) => item);
};
