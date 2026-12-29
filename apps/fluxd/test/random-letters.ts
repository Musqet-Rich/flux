import type { Random } from '../src/log/test/random.ts';
import { random } from '../src/log/test/random.ts';
import type { Person } from './people.ts';
import { added, person, removed } from './people.ts';

// What members bring to a box, at random: they add, remove and accuse each other, and the box too.
export interface RandomLetters extends Random {
  box: Person;
  // Those whom the box knows to begin with, and two whom it does not.
  others: readonly Person[];
  // The texts in the list of the box to begin with.
  start: readonly string[];
  letters: (count: number) => { from: string; texts: string[] }[];
  shuffled: <T>(all: readonly T[]) => T[];
}

const box = await person();
const others = await Promise.all(Array.from({ length: 7 }, () => person()));
const start = [added(box, box), ...others.slice(0, 5).map((one) => added(one, box))];

export const randomLetters = (seed: number): RandomLetters => {
  const { below, pick } = random(seed);
  const text = (): string => {
    const about = pick([box, ...others]);
    const type = pick(['full', 'full', 'full', 'app', 'limited'] as const);
    const add = added(about, pick([box, ...others]), { type });
    return pick([removed(about), removed(about), add]);
  };
  return {
    below,
    pick,
    box,
    others,
    start,
    letters: (count) =>
      Array.from({ length: count }, () => ({
        from: pick(others).id,
        texts: Array.from({ length: 1 + below(4) }, () => text()),
      })),
    shuffled: (all) =>
      all
        .map((one) => ({ one, at: below(1_000_000) }))
        .toSorted((a, b) => a.at - b.at)
        .map(({ one }) => one),
  };
};
