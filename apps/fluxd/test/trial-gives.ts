import type { Step } from '../src/agent/script.ts';
import type { Random } from '../src/log/test/random.ts';

interface Giving {
  readonly dice: Random;
  // Of each manager its members, as it is now.
  readonly managers: () => ReadonlyMap<string, readonly string[]>;
  // Those that no manager gives an order to for now.
  readonly leftAlone: ReadonlySet<string>;
}

// The order that a session gives in its turn, if it leads somebody.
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
    const mode = dice.pick(['queue', 'steer']);
    return [{ do: 'call', tool: 'flux_send', input: { to: dice.pick(members), message, mode } }];
  };
};
