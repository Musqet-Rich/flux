import type { BoxPresence, Entry, Hole, KnownEntry } from '@flux/protocol';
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

export interface BoxesView extends Standing {
  // Every box there is, and whether it can be reached, as the one connected to knows it.
  boxes: readonly BoxPresence[];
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

type Known = ReadonlyMap<string, BoxPresence>;

const withLater = (known: Known, later: readonly BoxPresence[]): Known =>
  new Map([...known, ...later.map((one) => [one.box, one] as const)]);

// The values in force that are not about a session: settings, accounts and how they stand, and what
// each box is (2-messages-versions, 2.4). The box gives them all, then each new one comes live. In
// the same answer is which boxes are awake.
export class ValueList {
  readonly view: Watchable<ValuesView> = watched<ValuesView>({ state: 'loading', values: [] });
  readonly boxes: Watchable<BoxesView> = watched<BoxesView>({ state: 'loading', boxes: [] });
  readonly keptUp: KeptUp<'values.list'>;
  #held: Held = new Map();
  // What came live while the answer was on its way: it may be newer, or be in there.
  #early: (Entry | Hole)[] = [];
  #known: Known = new Map();
  // The same of the boxes, but of this line only: they have no stamps, and what comes on one line
  // comes in order.
  #earlyBoxes: BoxPresence[] = [];

  constructor(asker: Asker) {
    this.keptUp = new KeptUp({
      asker,
      method: 'values.list',
      answered: ({ entries, boxes }) => {
        this.#held = withNew(new Map(), [...readEntries(entries), ...this.#early]);
        this.#early = [];
        this.#known = withLater(new Map(), [...boxes, ...this.#earlyBoxes]);
        this.#earlyBoxes = [];
      },
      stands: (standing) => {
        this.view.set({ ...standing, values: [...this.#held.values()] });
        this.boxes.set({ ...standing, boxes: [...this.#known.values()] });
      },
    });
  }

  lost(): void {
    this.#earlyBoxes = [];
    this.keptUp.lost();
  }

  // One that has woken or gone away.
  box(presence: BoxPresence): void {
    if (this.keptUp.isAsked()) this.#earlyBoxes.push(presence);
    this.#known = withLater(this.#known, [presence]);
    this.boxes.set({ ...this.boxes.now(), boxes: [...this.#known.values()] });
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
