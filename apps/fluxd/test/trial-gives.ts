import type { Step } from '../src/agent/script.ts';
import type { Random } from '../src/log/test/random.ts';

interface Giving {
  readonly dice: Random;
  // Of each manager its members, as it is now.
  readonly managers: () => ReadonlyMap<string, readonly string[]>;
  // Those that no manager gives an order to for now.
  readonly leftAlone: ReadonlySet<string>;
}

// The order that a session gives in its turn, if it leads somebody: to one or to all of them, to be read at
// once, later, or only to be known, or in place of all that its agent knew.
export const trialGives = ({
  dice,
  managers,
  leftAlone,
}: Giving): ((session: string) => Step[]) => {
  let orders = 0;
  return (session) => {
    const members = (managers().get(session) ?? []).filter((one) => !leftAlone.has(one));
    if (members.length === 0 || dice.below(2) === 0) return [];
    orders += 1;
    const message = `order-${String(orders)}`;
    const to = dice.below(4) === 0 ? members : dice.pick(members);
    const how = dice.pick([
      { mode: 'queue' },
      { mode: 'steer' },
      { mode: dice.pick(['queue', 'steer']) },
      { onlyToKnow: true },
      { fresh: true, mode: 'queue' },
    ]);
    return [{ do: 'call', tool: 'flux_send', input: { to, message, ...how } }];
  };
};
