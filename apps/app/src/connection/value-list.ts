import type { Entry, Hole, KnownEntry } from '@flux/protocol';
import { entryKinds, stamps } from '@flux/protocol';

import type { Asker } from './asker.ts';
import type { Standing } from './kept-up.ts';
import { KeptUp } from './kept-up.ts';
import { readEntries } from './read-entries.ts';
import type { Watchable } from './watched.ts';
import { watched } from './watched.ts';

// `log` says whose `box.info` or `account.using` it is, and `stamp` is what `set` asks for.
export type Value = Extract<
  KnownEntry,
  { kind: 'setting' | 'account' | 'account.state' | 'account.using' | 'box.info' }
>;

export interface ValuesView extends Standing {
  // Those in force, one of each. A setting that nobody has changed is not among them.
  values: readonly Value[];
}

// None of these is ever about a session.
const isValue = (one: Entry | Hole): one is Value =>
  one.type === 'entry' &&
  entryKinds.understands(one) &&
  ['setting', 'account', 'account.state', 'account.using', 'box.info'].includes(one.kind);

type Held = ReadonlyMap<string | undefined, Value>;

// Of two versions of one value the later counts, whichever came last (1-log, 2.3).
const withNew = (held: Held, entries: readonly (Entry | Hole)[]): Held => {
  const next = new Map(held);
  for (const one of entries.filter((entry) => isValue(entry))) {
    const key = entryKinds.valueKey(one);
    const before = next.get(key);
    if (before === undefined || stamps.byForce(one, before) > 0) next.set(key, one);
  }
  return next;
};

// The values in force that are not about a session: settings, accounts and how they stand, and what
// each box is (2-messages-versions, 2.4). The box gives them all, then each new one comes live.
export class ValueList {
  readonly view: Watchable<ValuesView> = watched<ValuesView>({ state: 'loading', values: [] });
  readonly keptUp: KeptUp<'values.list'>;
  #held: Held = new Map();
  // What came live while the answer was on its way: it may be newer, or be in there.
  #early: (Entry | Hole)[] = [];

  constructor(asker: Asker) {
    this.keptUp = new KeptUp({
      asker,
      method: 'values.list',
      answered: ({ entries }) => {
        this.#held = withNew(new Map(), [...readEntries(entries), ...this.#early]);
        this.#early = [];
      },
      stands: (standing) => {
        this.view.set({ ...standing, values: [...this.#held.values()] });
      },
    });
  }

  // Entries of every kind come by, as they arrive.
  entries(entries: readonly (Entry | Hole)[]): void {
    const values = entries.filter((one) => isValue(one));
    if (values.length === 0) return;
    if (this.keptUp.isAsked()) this.#early.push(...values);
    this.#held = withNew(this.#held, values);
    this.view.set({ ...this.view.now(), values: [...this.#held.values()] });
  }
}
