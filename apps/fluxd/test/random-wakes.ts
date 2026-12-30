import { random, type Random } from '../src/log/test/random.ts';
import type { WhichWake } from '../src/team/which-wake.ts';
import { type Given, type Happened, type Plain, plainWakes, type Stopped } from './plain-wakes.ts';
import { type WakeWorld, wakeWorld } from './wake-world.ts';

const second = 1000;
const minute = 60 * second;

export interface RandomWakes {
  // Something happens, some time passes, and each manager is asked. What the two versions of the rules
  // say, for whoever compares them.
  readonly step: () => { real: unknown; plain: unknown }[];
  // Everybody is at rest and free again, until nothing wakes any more.
  readonly end: () => void;
  // The ids of the reports that were written, and of those that were given and did not come back.
  readonly written: () => string[];
  readonly given: () => string[];
  // The time between each two wakes of the same manager.
  readonly apart: () => number[];
}

interface Run {
  readonly world: WakeWorld;
  readonly dice: Random;
  readonly all: Happened[];
  readonly team: ReadonlyMap<string, readonly string[]>;
  readonly newId: (what: string) => string;
}

const states = {
  working: { run: 'working', doing: 'turn' },
  rests: {},
  asks: { run: 'needs_you', why: 'question' },
} as const;

const setState = ({ world, all }: Run, of: string, run: keyof typeof states): void => {
  world.state(of, states[run]);
  all.push({ at: world.now(), what: 'state', of, run });
};

const write = ({ world, all, newId }: Run, to: string, by?: string): void => {
  world.write(to, newId('word'), by);
  all.push({ at: world.now(), what: 'wrote', to });
};

const kinds = ['progress', 'progress', 'progress', 'done', 'question', 'blocked'] as const;
const needs = ['none', 'none', 'manager', 'operator'] as const;
const report = ({ world, all, dice, newId }: Run, of: string): void => {
  const [id, said] = [newId('report'), { kind: dice.pick(kinds), needs: dice.pick(needs) }];
  world.report(of, id, said);
  all.push({ at: world.now(), what: 'report', of, id, ...said });
};

// So many at once that only inform.
const inform = ({ world, all, newId }: Run, of: string, count: number): void => {
  const ids = Array.from({ length: count }, () => newId('report'));
  const said = { kind: 'progress', needs: 'none' } as const;
  world.report(of, ids, said);
  for (const id of ids) all.push({ at: world.now(), what: 'report', of, id, ...said });
};

// A session is stopped, and nearly always there is a report of that.
const stop = ({ world, all, dice, newId }: Run, of: string, by: string): void => {
  const turn = newId('turn');
  world.stop(of, turn, by === 'operator' ? undefined : by);
  world.ended(of, turn, 'stopped');
  const stopped: Stopped = { at: world.now(), what: 'stop', of, by };
  all.push(stopped);
  if (dice.below(5) === 0) return;
  const id = newId('report');
  world.report(of, id, { kind: 'stopped', code: 'stopped', turn });
  all.push({
    at: world.now(),
    what: 'report',
    of,
    id,
    kind: 'stopped',
    needs: 'none',
    stop: stopped,
  });
};

const fail = ({ world, all, dice, newId }: Run, by: string, to: string): void => {
  const [id, wakes] = [newId('order'), dice.below(3) > 0];
  const args = { message: { text: 'a word' }, mode: 'queue', onlyToKnow: !wakes };
  world.command({ id, to, name: 'session.send', by: `session:${by}`, args });
  world.result(id, 'refused', 'expired');
  all.push({ at: world.now(), what: 'order', by, id, wakes });
};

const happen = (run: Run): void => {
  const { dice, team, all, world } = run;
  const manager = dice.pick([...team.keys()]);
  const member = dice.pick(team.get(manager) ?? []);
  const last = all.findLast((one): one is Given => one.what === 'given' && one.to === manager);
  dice.pick([
    () => {
      report(run, member);
    },
    () => {
      report(run, member);
    },
    () => {
      inform(run, member, 1 + dice.below(25));
    },
    () => {
      setState(run, member, dice.pick(['working', 'rests', 'rests', 'asks']));
    },
    () => {
      setState(run, manager, dice.pick(['working', 'rests', 'rests', 'rests', 'asks']));
    },
    () => {
      stop(run, member, dice.pick(['operator', manager]));
    },
    () => {
      write(run, member, manager);
    },
    () => {
      write(run, dice.pick([manager, member]));
    },
    () => {
      fail(run, manager, member);
    },
    () => {
      if (!last || last.isBack || dice.below(2) === 0) return;
      // Its turn was stopped before the agent had read it.
      world.item(manager, { id: last.id, what: 'wake', status: 'removed' });
      last.isBack = true;
    },
  ])();
};

const restingIn = (text: string): string[][] =>
  [...text.matchAll(/^- (?:Lead|Builder) "[^"]*", id ([\w-]+)(?:, report ([\w-]+))?$/gmu)].map(
    ([, id = '', asks]) => (asks === undefined ? [id] : [id, asks]),
  );

const byText = (all: readonly (readonly (string | undefined)[])[]): string[] =>
  all.map((one) => one.join(' ').trim()).toSorted();

const said = (what: WhichWake): unknown =>
  what.do === 'wake'
    ? {
        reports: what.holds.reports,
        orders: what.holds.orders,
        resting: byText(restingIn(what.holds.text)),
      }
    : 'not now';

const plainly = (due: Plain | undefined): unknown =>
  due ? { ...due, resting: byText(due.resting) } : 'not now';

const ask = (run: Run, manager: string): { real: unknown; plain: unknown }[] => {
  const { world, all, team, newId } = run;
  const plain = (at: number): Plain | undefined => plainWakes({ all, team }, manager, at);
  const what = world.asks(manager);
  const due = plain(world.now());
  const seen = [{ real: said(what), plain: plainly(due) }];
  if (what.do === 'look') {
    // The first moment that it is due, and none before.
    seen.push(
      { real: 'later', plain: what.at > world.now() ? 'later' : 'at once' },
      { real: 'not now', plain: plainly(plain(what.at - 1)) },
      { real: true, plain: plain(what.at) !== undefined },
    );
  }
  if (what.do === 'nothing') {
    seen.push({
      real: 'not now',
      plain: plainly(plain(world.now() + 100 * 60 * minute)),
    });
  }
  if (what.do === 'wake') {
    const id = newId('wake');
    const { reports, orders } = what.holds;
    const named = {
      reports: reports.map((one) => ({ id: one })),
      orders: orders.map((one) => ({ id: one })),
    };
    world.item(manager, { id, what: 'wake', ...named });
    const isRest = (due?.resting.length ?? 0) > 0;
    all.push({
      at: world.now(),
      what: 'given',
      id,
      to: manager,
      reports,
      orders,
      isRest,
      isBack: false,
    });
  }
  return seen;
};

export const randomWakes = async (seed: number): Promise<RandomWakes> => {
  const [world, dice, all] = [await wakeWorld(), random(seed), [] as Happened[]];
  const boss = world.add('boss');
  world.direct(boss);
  const lead = world.add('lead', 'director');
  const builders = ['a', 'b', 'c'].map((name) => world.add(name, lead));
  const team = new Map([
    [boss, [lead]],
    [lead, builders],
  ]);
  let ids = 0;
  const newId = (what: string): string => {
    ids += 1;
    return `${what}-${String(ids)}`;
  };
  const run: Run = { world, dice, all, team, newId };
  for (const one of [boss, lead, ...builders]) setState(run, one, 'rests');
  const managers = [boss, lead];
  const wakes = (): Given[] =>
    all.filter((one): one is Given => one.what === 'given' && !one.isBack);
  const written = (): string[] => all.flatMap((one) => (one.what === 'report' ? [one.id] : []));
  const isLeft = (): boolean => wakes().flatMap(({ reports }) => reports).length < written().length;
  return {
    written,
    given: () => wakes().flatMap(({ reports }) => reports),
    apart: () =>
      managers.flatMap((manager) => {
        const times = wakes().flatMap(({ at, to }) => (to === manager ? [at] : []));
        return times.slice(1).map((at, one) => at - Number(times[one]));
      }),
    step: () => {
      happen(run);
      world.pass(dice.pick([0, second, 4 * second, minute, 2 * minute, 7 * minute, 31 * minute]));
      return managers.flatMap((one) => ask(run, one));
    },
    end: () => {
      for (const one of [...managers, ...builders]) {
        setState(run, one, 'rests');
        write(run, one);
      }
      // One about the rest takes 20 along, and there is no other until something else opens a turn.
      for (let left = 30; left > 0 && isLeft(); left -= 1) {
        for (const one of managers) write(run, one);
        world.pass(31 * minute);
        for (const one of managers) ask(run, one);
      }
    },
  };
};
