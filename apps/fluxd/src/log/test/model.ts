import { deeds } from './deeds.ts';
import { logs } from './logs.ts';
import type { Machine } from './machine.ts';
import { machine } from './machine.ts';
import type { MemberRules } from './member-rules.ts';
import { net } from './net.ts';
import { network } from './network.ts';
import type { Random } from './random.ts';

// A network of a few boxes to which anything happens in any order: writing, connections that come
// and go, kills, backups put back, joining, removal, deleting and erasing. In the end all of them
// are connected, and must hold the same.

export interface Model {
  // One thing that happens. Says what.
  act: () => string;
  // All join and are connected until nothing moves any more. Gives the most that any of them held
  // of each log before.
  gather: () => Record<string, number>;
  // Long after, everything that is deleted is erased.
  eraseAll: () => void;
  members: () => Machine[];
  // Every entry there ever was, by its log and number.
  written: ReadonlyMap<string, string>;
  close: () => void;
}

type Deed = (one: Machine, session: string) => void;

const day = 24 * 60 * 60 * 1000;

interface Desk {
  dice: Random;
  sessions: string[];
  written: Map<string, string>;
  next: (name: string) => string;
  network: Parameters<typeof network.connectAll>[0];
  // If a session is brought back after a box has erased it, or while one that is away does so, the
  // copies differ for good (1-log, 4). So none that was erased anywhere is brought back, and those
  // that were are erased only once all know the same.
  broughtBack: Set<string>;
  erased: Set<string>;
  time: number;
}

const bringBack = (desk: Desk, one: Machine): void => {
  if (one.stage !== 'member') return;
  network.connectAll(desk.network);
  const deleted = one.store
    .values('session.deleted')
    .find(
      ({ session = '', time, body }) =>
        body.deleted && !desk.erased.has(session) && desk.time - time < 5 * day,
    );
  if (deleted?.session === undefined) return;
  const { session } = deleted;
  desk.broughtBack.add(session);
  one.write({ kind: 'session.deleted', session, body: { deleted: false } });
  network.connectAll(desk.network);
};

const erase = ({ broughtBack, erased }: Desk, one: Machine): void => {
  for (const session of one.store.toErase()) {
    if (broughtBack.has(session)) continue;
    one.store.erase(session);
    erased.add(session);
  }
};

// Those with a higher number happen more often.
type Deeds = Record<string, [often: number, deed: Deed]>;

const writing = (desk: Desk): Deeds => ({
  setting: [
    2,
    (one) => {
      deeds.setting(desk, one);
    },
  ],
  create: [
    2,
    (one) => {
      deeds.create(desk, one);
    },
  ],
  speak: [
    6,
    (one) => {
      deeds.speak(desk, one);
    },
  ],
  takeOver: [
    2,
    (one) => {
      deeds.takeOver(desk, one);
    },
  ],
  command: [
    1,
    (one, session) => {
      deeds.command(desk, one, session);
    },
  ],
  mark: [
    1,
    (one, session) => {
      deeds.mark(desk, one, session);
    },
  ],
  remove: [
    1,
    (one, session) => {
      deeds.remove(desk, one, session);
    },
  ],
});

const connecting = ({ dice, next, network: all }: Desk): Deeds => ({
  connect: [
    6,
    (one) => {
      const other = dice.pick(all.machines);
      // One that is out still calls, and is served by whoever does not know.
      if (one.stage !== 'new' && other.stage !== 'new') network.connect(all, one, other);
    },
  ],
  cut: [
    2,
    (one) => {
      all.lines.cut(one.id, dice.pick(all.machines).id);
    },
  ],
  step: [
    12,
    () => {
      for (let left = dice.below(12); left > 0; left -= 1) all.lines.step(dice);
    },
  ],
  join: [
    2,
    (one) => {
      network.join(all, one);
    },
  ],
  expel: [
    1,
    (one) => {
      network.remove(all, one, dice.pick(all.machines));
    },
  ],
  comeBack: [
    1,
    () => {
      network.comeBack(all, logs.boxId(next('again')));
    },
  ],
});

const trouble = (desk: Desk): Deeds => ({
  kill: [
    1,
    (one) => {
      one.restart('now');
    },
  ],
  backUp: [
    1,
    (one) => {
      one.backUp();
    },
  ],
  putBack: [
    1,
    (one) => {
      one.restart('backup');
    },
  ],
  erase: [
    2,
    (one) => {
      erase(desk, one);
    },
  ],
  bringBack: [
    1,
    (one) => {
      bringBack(desk, one);
    },
  ],
  wait: [
    1,
    () => {
      desk.time += (1 + desk.dice.below(8)) * day;
    },
  ],
});

const deedsOf = (desk: Desk): [string, Deed][] =>
  Object.entries({ ...writing(desk), ...connecting(desk), ...trouble(desk) }).flatMap(
    ([name, [often, deed]]) => Array.from({ length: often }, (): [string, Deed] => [name, deed]),
  );

const start = (dice: Random, size: number, newRules: () => MemberRules): Desk => {
  let count = 0;
  const lines = net();
  const machines: Machine[] = [];
  const written = new Map<string, string>();
  const desk: Desk = {
    dice,
    sessions: [],
    written,
    next: (name) => `${name}${(count += 1)}`,
    network: { lines, dice, machines, written },
    broughtBack: new Set(),
    erased: new Set(),
    time: 1_000_000_000_000,
  };
  const place = { lines, written, time: () => desk.time, next: desk.next };
  for (let at = 0; at < size; at += 1) {
    const ahead = dice.below(120_000) - 60_000;
    machines.push(machine(place, logs.boxId(`box${at}`), ahead, newRules()));
  }
  // The network begins with one.
  for (const first of machines.slice(0, 1)) first.stage = 'member';
  deeds.create(desk, dice.pick(machines));
  return desk;
};

const mostHeld = (members: readonly Machine[]): Record<string, number> => {
  const most: Record<string, number> = {};
  for (const [log, last] of members.flatMap(({ store }) => Object.entries(store.held()))) {
    most[log] = Math.max(last, most[log] ?? 0);
  }
  return most;
};

export const model = (dice: Random, size: number, newRules: () => MemberRules): Model => {
  const desk = start(dice, size, newRules);
  const { machines } = desk.network;
  const list = deedsOf(desk);
  const members = (): Machine[] => network.membersOf(desk.network);
  return {
    members,
    written: desk.written,
    act: () => {
      desk.time += dice.below(60_000);
      const [name, deed] = dice.pick(list);
      deed(dice.pick(machines), dice.pick(desk.sessions));
      return name;
    },
    gather: () => {
      for (const one of machines) network.join(desk.network, one);
      const most = mostHeld(members());
      network.connectAll(desk.network);
      return most;
    },
    eraseAll: () => {
      desk.time += 30 * day;
      for (const { store } of members()) for (const one of store.toErase()) store.erase(one);
    },
    close: () => {
      for (const one of machines) one.close();
    },
  };
};
