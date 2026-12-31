import { join } from 'node:path';
import { expect, onTestFinished } from 'vitest';

import { EntryRefusedError } from '../entry-refused-error.ts';
import type { Draft, LogStore } from '../log-store.ts';
import { differsFromFile } from './differs-from-file.ts';
import { logs } from './logs.ts';
import { random, type Random } from './random.ts';

export interface KeptWorld {
  // A few things happen to the store. Says what.
  readonly act: () => string[];
  // Where what it keeps in memory is not what its file says.
  readonly differs: () => string[];
}

// All sessions are of the first, which writes most: what others write in them does not count, unless they took one.
const boxes = ['a', 'a', 'a', 'b', 'c'];
const sessions = ['boss', 'lead', 'one', 'two'].map((name) => logs.session('a', name));
const managers = sessions.slice(0, 2);
const names = ['1', '2', '3', '4', '5', '6'];
const newOne = { agent: 'x', title: 'x', message: { text: 'go' } };
const day = 24 * 60 * 60 * 1000;

interface Desk {
  readonly dice: Random;
  readonly folder: ReturnType<typeof logs.world>;
  readonly writers: readonly ReturnType<typeof logs.writer>[];
  store: LogStore;
  time: number;
  count: number;
}

type Give = (kind: string, body: object, of?: object) => void;
type Deeds = Readonly<Record<string, () => void>>;

const inTeam = (desk: Desk, give: Give): Deeds => {
  const { dice } = desk;
  const named = (): object[] =>
    Array.from({ length: 1 + dice.below(2) }, () => {
      const id = dice.pick(names);
      return dice.below(2) === 0 ? { id, upTo: true } : { id };
    });
  return {
    report: () => {
      const session = dice.pick(sessions);
      const body = { id: dice.pick(names), kind: 'done', needs: 'none', status: 'x' };
      give('report', body, { session, term: dice.pick([1, 1, 1, 2]) });
    },
    item: () => {
      desk.count += 1;
      const id = `item-${String(dice.below(desk.count))}`;
      const status = dice.pick(['given', 'given', 'given', 'held', 'removed']);
      const item = { id, from: 'flux', what: 'wake', mode: 'queue', status };
      const body = { ...item, reports: named(), orders: named() };
      give('queue', body, { session: dice.pick(managers), term: 1 });
    },
    order: () => {
      const args = { message: { text: 'go' }, mode: 'queue' };
      const [id, by] = [dice.pick(names), `session:${dice.pick(managers)}`];
      give('command', { id, to: sessions[2], name: 'session.send', args, by, term: 1, until: 9 });
    },
    result: () => {
      const state = dice.pick(['started', 'done', 'refused', 'failed']);
      give('command.result', { id: dice.pick(names), state, code: 'expired' });
    },
  };
};

const inSession = ({ dice }: Desk, give: Give): Deeds => {
  const inOne = (): object => ({ session: dice.pick(sessions), term: dice.pick([1, 1, 1, 2]) });
  return {
    created: () => {
      give('session.created', newOne, { session: dice.pick(sessions) });
    },
    mark: () => {
      give('session.mark', { name: dice.pick(['title', 'pinned']), value: 'x' }, inOne());
    },
    state: () => {
      give('session.state', { run: 'finished', doing: 'none' }, inOne());
    },
  };
};

const seldom = (desk: Desk, give: Give): Deeds => {
  const { dice, folder, writers } = desk;
  return {
    deleted: () => {
      give('session.deleted', { deleted: dice.below(2) === 0 }, { session: dice.pick(sessions) });
    },
    owner: () => {
      const position = { log: dice.pick(writers).log, seq: 1 + dice.below(9) };
      const body = { box: logs.boxId(dice.pick(boxes)), how: 'taken', position };
      give('session.owner', body, { session: dice.pick(sessions), term: dice.pick([1, 2]) });
    },
    'a write that is undone halfway': () => {
      const session = dice.pick(sessions);
      const mark = (body: object): Draft => ({ kind: 'session.mark', session, body });
      const good = mark({ name: dice.pick(['title', 'pinned']), value: 'undone' });
      // The second one makes no sense.
      expect(() => desk.store.append([good, mark({ name: 7 })])).toThrow(EntryRefusedError);
    },
    'erased, long after': () => {
      desk.time += 30 * day;
      for (const one of desk.store.toErase()) desk.store.erase(one);
    },
    'damaged on the disk': () => {
      const [log, last] = dice.pick(Object.entries(desk.store.held()));
      const place = `WHERE log = '${log}' AND seq = ${String(1 + dice.below(last))}`;
      logs.edit(folder.folder, `UPDATE entries SET text = '{' ${place}`);
      desk.store.after(log, 0);
    },
    'worked out anew': () => {
      desk.count += 1;
      desk.store.close();
      desk.store = folder.open({ now: () => desk.time, version: `3.0.${String(desk.count)}` });
    },
  };
};

// Boxes of a network write in a team of four, in no order, and also what does not count. Now and then a session
// is erased, a write is undone, an entry is damaged on the disk, or all is worked out anew.
export const keptWorld = (seed: number): KeptWorld => {
  const folder = logs.world();
  onTestFinished(folder.close);
  const dice = random(seed);
  const writers = boxes.map((box, at) => logs.writer(box, `run${String(at)}`));
  const start = 1000;
  const desk: Desk = {
    dice,
    folder,
    writers,
    store: folder.open({ now: () => desk.time }),
    time: start,
    count: 0,
  };
  const give: Give = (kind, body, of) => {
    logs.give(
      desk.store,
      dice.pick(writers).text(kind, body, { stamp: 1 + dice.below(40), ...of }),
    );
  };
  const [team, others, rare] = [inTeam(desk, give), inSession(desk, give), seldom(desk, give)];
  give('session.created', newOne, { session: sessions[0] });
  return {
    act: () =>
      [1, 2, 3].map(() => {
        const deeds = dice.pick([team, team, team, team, team, others, others, rare]);
        const name = dice.pick(Object.keys(deeds));
        deeds[name]?.();
        return name;
      }),
    differs: () =>
      differsFromFile(desk.store, join(folder.folder, 'log.db'), { managers, sessions }),
  };
};
