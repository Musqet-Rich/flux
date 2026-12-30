// @full-writes
import { afterEach, expect, test } from 'vitest';

import { compare } from './test/compare.ts';
import { memberRules } from './test/member-rules.ts';
import type { Model } from './test/model.ts';
import { model } from './test/model.ts';
import { random } from './test/random.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

let running: Model | undefined;
afterEach(() => {
  running?.close();
});

// Three boxes meet more trouble; two have nobody else to ask. A run that fails is run again by its
// seed, which is in the name of the test.
test.each([
  [2, 1],
  [2, 2],
  [3, 3],
  [3, 4],
  [3, 5],
  [3, 6],
  // In these a result comes when its command is erased already.
  [3, 9013],
  [3, 9104],
])(
  '%i boxes that anything may happen to end up the same, seed %i',
  { timeout: 60_000 },
  (size, seed) => {
    const all = model(random(seed), size, memberRules);
    running = all;
    for (let count = 0; count < 150; count += 1) all.act();
    const most = all.gather();
    const members = all.members();
    expect(members.length).toBeGreaterThan(1);

    // Nothing that one of them held is lost, and each knows that it has everything.
    for (const { store } of members) expect(store.held()).toEqual(most);
    expect(compare.areCaughtUp(members)).toBe(true);

    all.eraseAll();
    // Whether these are holes may differ. `wrong` below looks at each of them.
    const late = compare.lateResults(members);
    const [first, ...others] = members.map((one) => ({
      entries: Object.entries(compare.entries(one)).filter(([place]) => !late.has(place)),
      workedOut: compare.workedOut(one, late),
    }));
    for (const other of others) expect(other).toEqual(first);

    for (const one of members) {
      expect(compare.wrong(one, all.written)).toEqual([]);
      const { said, byHand } = compare.openCommands(one);
      expect(said).toEqual(byHand);
      one.reopen('3.0.1');
      expect(compare.workedOut(one, late)).toEqual(first?.workedOut);
    }
  },
);
