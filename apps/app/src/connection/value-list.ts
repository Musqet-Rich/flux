import type { BoxPresence, Entry, Hole, KnownEntry } from '@flux/protocol';
import { entryKinds, ids, stamps, topics } from '@flux/protocol';

import type { Asker } from './asker.ts';
import type { Standing } from './kept-up.ts';
import { KeptUp } from './kept-up.ts';
import { LeftOut } from './left-out.ts';
import { readEntries } from './read-entries.ts';
import type { Watchable } from './watched.ts';
import { watched } from './watched.ts';

type ValueEntry = Extract<
  KnownEntry,
  { kind: 'setting' | 'account' | 'account.state' | 'account.using' | 'box.info' | 'box.update' }
>;

// `box` wrote it: whose `box.info`, `box.update`, `account.state` or `account.using` it is. `stamp` is what `set`
// asks for.
export type Value = ValueEntry & { box: string };

export interface ValuesView extends Standing {
  // Those in force, one of each. A setting that nobody has changed is not among them.
  values: readonly Value[];
}

export interface BoxesView extends Standing {
  // Every box there is, and whether it can be reached, as the one connected to knows it.
  boxes: readonly BoxPresence[];
  // How many the box sent that this app can make no sense of. Each is missing from `boxes`, or is
  // there as it was before.
  leftOut: number;
}

// None of these is ever about a session.
const isValue = (one: Entry | Hole): one is ValueEntry =>
  one.type === 'entry' &&
  entryKinds.understands(one) &&
  ['setting', 'account', 'account.state', 'account.using', 'box.info', 'box.update'].includes(
    one.kind,
  );

type Held = ReadonlyMap<string | undefined, Value>;

// Of two versions of one value the later counts, whichever came last (1-log, 2.3).
const withNew = (held: Held, entries: readonly (Entry | Hole)[]): Held => {
  const next = new Map(held);
  for (const one of entries.filter((entry) => isValue(entry))) {
    const key = entryKinds.valueKey(one);
    const before = next.get(key);
    if (before === undefined || stamps.byForce(one, before) > 0) {
      next.set(key, { ...one, box: ids.boxOf(one.log) });
    }
  }
  return next;
};

// One of each box, the later one.
const withLater = (
  boxes: readonly BoxPresence[],
  ...later: readonly BoxPresence[]
): readonly BoxPresence[] => [
  ...new Map([...boxes, ...later].map((one) => [one.box, one])).values(),
];

// The values in force that are not about a session: settings, accounts and how they stand, and what
// each box is (2-messages-versions, 2.4). The box gives them all, then each new one comes live. In
// the same answer is which boxes are awake.
export class ValueList {
  readonly view: Watchable<ValuesView> = watched<ValuesView>({ state: 'loading', values: [] });
  readonly boxes: Watchable<BoxesView> = watched<BoxesView>({
    state: 'loading',
    boxes: [],
    leftOut: 0,
  });
  readonly keptUp: KeptUp<'values.list'>;
  #held: Held = new Map();
  // What came live on this line while the answer was on its way: it may be newer, or be in there.
  #early: (Entry | Hole)[] = [];
  #boxes: readonly BoxPresence[] = [];
  readonly #leftOut = new LeftOut('box', ids.isMember);
  // What was said live of the boxes on this line. It has no stamps, but it comes in order: it is
  // never older than an answer on the same line. The last of each box, as it came.
  readonly #heard = new Map<string, unknown>();

  constructor(asker: Asker) {
    this.keptUp = new KeptUp({
      asker,
      method: 'values.list',
      answered: ({ entries, boxes }, leftOut) => {
        this.#held = withNew(new Map(), [...readEntries(entries), ...this.#early]);
        this.#early = [];
        this.#boxes = withLater(boxes);
        this.#leftOut.reset(leftOut);
        for (const [box, data] of this.#heard) this.#take(box, data);
      },
      stands: (standing) => {
        this.view.set({ ...standing, values: [...this.#held.values()] });
        this.boxes.set({ ...standing, boxes: this.#boxes, leftOut: this.#leftOut.count() });
      },
    });
  }

  // The next box may not have what this one said, and then it is not in force there.
  lost(): void {
    this.#early = [];
    this.#heard.clear();
    this.keptUp.lost();
  }

  // One that has woken or gone away.
  box(data: unknown): void {
    const box = this.#leftOut.idOf(data);
    if (box === undefined) return;
    this.#heard.set(box, data);
    this.#take(box, data);
    const [boxes, leftOut] = [this.#boxes, this.#leftOut.count()];
    this.boxes.set({ ...this.boxes.now(), boxes, leftOut });
  }

  // Entries of every kind come by, as they arrive.
  entries(entries: readonly (Entry | Hole)[]): void {
    const values = entries.filter((one) => isValue(one));
    if (values.length === 0) return;
    if (this.keptUp.isAsked()) this.#early.push(...values);
    this.#held = withNew(this.#held, values);
    this.view.set({ ...this.view.now(), values: [...this.#held.values()] });
  }

  // If it makes no sense, what there was stays, and counts as left out until a good one comes.
  #take(box: string, data: unknown): void {
    if (topics.understands('boxes', data)) {
      this.#boxes = withLater(this.#boxes, data);
      this.#leftOut.remove(box);
    } else this.#leftOut.add(box);
  }
}
