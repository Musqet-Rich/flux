import { onTestFinished } from 'vitest';

import { random, type Random } from '../src/log/test/random.ts';
import { team as teamOf } from '../src/team/team.ts';
import { BOX } from './box-log.ts';
import { type SameWakes, sameWakes } from './same-wakes.ts';
import { type StuckWorld, stuckWorld } from './stuck-world.ts';

const minute = 60_000;

export interface KeptWakes extends Pick<SameWakes, 'differs'> {
  // Something happens, and some time passes.
  readonly step: () => void;
  // What was done, one after the other.
  readonly did: readonly string[];
}

const names = 'abcdefghijklmnopqrstuvwxyz';
const turns = [
  { run: 'finished' },
  { run: 'working', doing: 'turn' },
  { run: 'needs_you', why: 'question' },
  { run: 'needs_you', why: 'failed' },
] as const;

interface Run {
  readonly world: StuckWorld;
  readonly dice: Random;
  readonly leads: readonly string[];
  readonly builder: string;
  readonly all: string[];
  readonly newId: () => string;
  readonly managers: () => string[];
  // What is given or held, and may be taken back.
  readonly given: { readonly id: string; readonly to: string }[];
}

type Things = Readonly<Record<string, () => void>>;

const message = { text: 'a word' };

const asks = { kind: 'question', needs: 'manager' } as const;

const named = (those: readonly string[]): { id: string }[] => those.map((one) => ({ id: one }));

const wakesOf = ({ world, dice, all, leads, newId, managers, given }: Run): Things => {
  const wake = (to: string): void => {
    const [id, due] = [newId(), world.asks(to)];
    if (due.do !== 'wake') return;
    given.push({ id, to });
    const { reports, orders } = due.holds;
    world.item(to, { id, what: 'wake', reports: named(reports), orders: named(orders) });
  };
  const comeBack = (): void => {
    const last = given.pop();
    if (last) world.item(last.to, { id: last.id, what: 'wake', status: 'removed' });
  };
  return {
    report: () => {
      world.report(dice.pick(all), newId(), asks);
    },
    'a report comes in a turn of its manager': () => {
      const to = dice.pick(managers());
      world.state(to, { run: 'working', doing: 'turn' });
      world.report(dice.pick(all), newId(), asks);
      world.pass(3 * minute);
      world.state(to);
    },
    wake: () => {
      wake(dice.pick(managers()));
    },
    'the wake comes back': comeBack,
    'it comes back to one that was Director': () => {
      const [first = '', second = ''] = all;
      world.direct(first);
      world.write(first, newId());
      world.report(dice.pick(leads), newId(), asks);
      world.pass(3 * minute);
      wake(first);
      world.direct(second);
      comeBack();
    },
    'all is well again': () => {
      for (const one of given.splice(0)) world.item(one.to, { id: one.id, status: 'removed' });
      const body = { name: 'place', value: { place: 'normal' } } as const;
      world.log.append(all.map((session) => ({ kind: 'session.mark', session, body }) as const));
      for (const session of all) {
        world.command({ id: newId(), to: session, name: 'session.continue' });
        world.state(session);
      }
    },
  };
};

const ordersOf = ({ world, dice, all, newId, managers }: Run): Things => {
  // Those without a result.
  const open: string[] = [];
  const asked = (command: Parameters<typeof world.command>[0]): void => {
    open.push(command.id);
    world.command(command);
  };
  const byManager = (): { by: string; term: number } => ({
    by: `session:${dice.pick(managers())}`,
    term: 1,
  });
  return {
    'an order': () => {
      const args = { message, mode: 'queue', onlyToKnow: dice.below(4) === 0 };
      asked({ id: newId(), to: dice.pick(all), name: 'session.send', args, ...byManager() });
    },
    'an order to open one': () => {
      const args = { agent: 'claude', title: 'one more', message };
      const id = newId();
      asked({ id, to: BOX, name: 'session.open', args, ...byManager() });
      if (dice.below(2) === 0) world.result(id, 'refused', 'expired');
    },
    'a result': () => {
      const id = open.pop();
      if (id !== undefined) world.result(id, dice.pick(['done', 'refused', 'failed']), 'expired');
    },
    'a Stop': () => {
      const [to, turn, id] = [dice.pick(all), newId(), newId()];
      const by = dice.pick([{}, byManager()]);
      asked({ id, to, name: 'session.stop', args: { turn }, ...by });
      if (dice.below(3) === 0) return;
      world.ended(to, turn, 'stopped');
      world.report(to, newId(), { kind: 'stopped', code: 'stopped', turn });
    },
    'a Stop that is refused, as the turn is just over': () => {
      const [to, turn, id] = [dice.pick(all), newId(), newId()];
      world.command({ id, to, name: 'session.stop', args: { turn } });
      world.result(id, 'refused', 'not_possible');
      world.ended(to, turn, 'stopped');
    },
    'go on': () => {
      asked({ id: newId(), to: dice.pick(all), name: 'session.continue' });
    },
  };
};

const othersOf = ({ world, dice, all, leads, builder, newId, given }: Run): Things => ({
  'another Director': () => {
    world.direct(dice.pick([...all.slice(0, 2), null]));
  },
  'another setting': () => {
    world.log.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  },
  'the operator writes': () => {
    world.write(dice.pick(all), newId());
  },
  'how it stands': () => {
    world.state(dice.pick(all), dice.pick(turns));
  },
  'turns that fail': () => {
    const one = dice.pick(all);
    world.state(one, { run: 'needs_you', why: 'failed' });
    for (const _ of [1, 2, 3]) world.ended(one, newId(), 'failed', 'bad_request');
  },
  'something is held': () => {
    const [one, id] = [dice.pick(all), newId()];
    world.item(one, { id, from: 'operator', status: 'held', message });
    given.push({ id, to: one });
  },
  'settled or not': () => {
    const [session, value] = [
      dice.pick(all),
      dice.pick([{ place: 'settled', turn: null, at: 1000 }, { place: 'normal' }]),
    ];
    world.log.append([{ kind: 'session.mark', session, body: { name: 'place', value } }]);
  },
  'one more': () => {
    const name = names[all.length] ?? 'z';
    all.push(world.add(name, dice.pick(leads)));
    world.state(all.at(-1) ?? '');
  },
  'under another Lead': () => {
    world.report(builder, newId(), asks);
    world.add('builder', dice.pick(leads));
  },
});

// Two Leads and their Builders, and two sessions that are Director in turn, or none is. More are opened, and a
// Builder may come under the other Lead. Wakes are given, and the last one may come back unread, also to one
// that is Director no more.
export const keptWakes = async (seed: number): Promise<KeptWakes> => {
  const world = await stuckWorld();
  const { log, add, boss, lead, builder, pass } = world;
  const dice = random(seed);
  const leads = [lead, add('second', 'director')];
  const all = [boss, add('next'), ...leads, builder, add('another', leads[1])];
  for (const one of all) world.state(one);
  const same = sameWakes({ ...world, box: BOX, attachments: { path: () => {} } });
  onTestFinished(same.end);
  const did: string[] = [];
  let ids = 0;
  const run: Run = {
    world,
    dice,
    leads,
    builder,
    all,
    given: [],
    managers: () => [teamOf.director(log)?.session ?? [], leads].flat(),
    newId: () => {
      ids += 1;
      return String(ids);
    },
  };
  const things = { ...wakesOf(run), ...ordersOf(run), ...othersOf(run) };
  return {
    did,
    differs: same.differs,
    step: () => {
      const name = dice.pick(Object.keys(things));
      did.push(name);
      things[name]?.();
      pass(dice.pick([0, 5000, 3 * minute]));
      same.beat();
    },
  };
};
