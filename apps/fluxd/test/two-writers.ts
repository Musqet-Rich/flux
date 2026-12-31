import type { LogStore } from '../src/log/log-store.ts';
import { logs } from '../src/log/test/logs.ts';
import type { Random } from '../src/log/test/random.ts';
import { entryOfEach } from './entry-of-each.ts';

export interface TwoWriters {
  // Of the first one, to which all this happens.
  store: LogStore;
  // One thing that happens.
  act: () => void;
  close: () => void;
}

const info = { kind: 'box.info', body: { version: '3.0.0', features: [] } } as const;
const day = 24 * 60 * 60 * 1000;
const [me, other] = [logs.boxId('me'), logs.boxId('other')];

// The disk damages one entry that came from the other box, and somebody reads it.
const damage = (folder: string, store: LogStore, log: string, dice: Random): void => {
  const last = store.last(log);
  if (last === 0) return;
  const seq = 1 + dice.below(last);
  const place = `log = '${log}' AND seq = ${String(seq)}`;
  logs.edit(folder, `UPDATE entries SET text = '{' WHERE ${place}`);
  store.after(log, seq - 1);
};

// The next ones that it lacks, at most so many.
const copy = (from: LogStore, to: LogStore, most: number): void => {
  to.take(from.after(from.log, to.last(from.log)).slice(0, most));
};

const eraseAll = (store: LogStore): void => {
  for (const one of store.toErase()) store.erase(one);
};

// Two boxes that write entries of every kind about the same few sessions, in any order. What the other one
// wrote comes late, its clock is found to be ahead, it stops being a full member and is one again, the disk
// damages what came from it, and sessions are deleted, brought back and erased.
export const twoWriters = (dice: Random): TwoWriters => {
  const next = entryOfEach.names();
  const [ours, away] = [logs.world(), logs.world()];
  let time = 1_000_000;
  let isFull = true;
  const now = (): number => time;
  const store = ours.open({ now, isFull: (box) => box === me || isFull });
  const theirs = away.open({ now, box: other });
  for (const one of [store, theirs]) one.append([info]);
  const write = (often = entryOfEach.kinds): void => {
    const [box, by] = dice.pick([[me, store] as const, [other, theirs] as const]);
    // Others after some days, as those before are erased by then.
    const name = `${dice.pick(['a', 'b'])}${String(Math.floor(time / (12 * day)))}`;
    const about = { dice, box, next, session: `${dice.pick([me, other])}-${name}` };
    by.append([entryOfEach.draft(dice.pick(often), { ...about, term: 1 + dice.below(2) })]);
  };
  const begin = (): void => {
    write(['session.created']);
  };
  const bring = (): void => {
    copy(theirs, store, 1 + dice.below(6));
  };
  const seldom = [
    () => {
      store.met(other, time + dice.below(1_000_000));
    },
    () => {
      isFull = !isFull;
      store.membersChanged();
    },
    () => {
      damage(ours.folder, store, theirs.log, dice);
    },
    () => {
      time += 3 * day;
      eraseAll(store);
    },
  ];
  return {
    store,
    act: () => {
      time += dice.below(5000);
      dice.pick([write, write, write, write, begin, bring, bring, dice.pick(seldom)])();
    },
    close: () => {
      ours.close();
      away.close();
    },
  };
};
