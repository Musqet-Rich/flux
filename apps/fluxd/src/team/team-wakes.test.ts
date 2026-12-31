import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type CountedLog, countedLog } from '../../test/counted-log.ts';
import { type GivingWorld, givingWorld, minute, second } from '../../test/giving-world.ts';
import { rounds } from '../../test/rounds.ts';

// Who is to be woken costs a look through a team, so it is asked only when something may have changed it.

const names = ['web', 'relay', 'docs', 'login', 'phone', 'notes', 'search'];
const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// So many looks of five seconds each.
const looks = async (world: GivingWorld, left: number): Promise<void> => {
  if (left === 0) return;
  world.pass(5 * second);
  await rounds(1);
  await looks(world, left - 1);
};

// Until all are told who is at rest, and nobody is woken for it any more.
const comeToRest = async (world: GivingWorld, left = 15): Promise<void> => {
  if (left === 0) return;
  world.pass(5 * minute);
  await rounds(30);
  await comeToRest(world, left - 1);
};

const over = { id: 'its-turn', openedBy: 'message', how: 'finished', ended: 1000 } as const;

interface BigTeam {
  readonly world: GivingWorld;
  readonly counted: CountedLog;
  readonly leads: readonly string[];
}

// A Director, 8 Leads and 64 Builders, each with a finished turn and a report that only informs. The first Lead
// is woken for its Builders at rest. That is a whole turn, so of the others the log says that they were told.
const bigTeam = async (): Promise<BigTeam> => {
  const counted = countedLog();
  const world = await givingWorld({}, { around: counted.around });
  const { boss, lead, addAll } = world;
  addAll(names, 'director');
  const all = [lead, ...names.map((name) => `${BOX}-${name}`)];
  for (const one of all)
    addAll(
      letters.map((letter) => `${letter}-${one.slice(BOX.length)}`),
      one,
    );
  const builders = all.flatMap((one) =>
    letters.map((letter) => `${BOX}-${letter}-${one.slice(BOX.length)}`),
  );
  const atRest = { run: 'finished', doing: 'none', turn: over } as const;
  world.box().store.append([
    ...[boss, ...all, ...builders].map(
      (session) => ({ kind: 'session.state', session, term: 1, body: atRest }) as const,
    ),
    ...builders.map((session, at) => {
      const body = { id: `r${String(at)}`, kind: 'progress', needs: 'none', status: 'At it.' };
      return { kind: 'report', session, term: 1, body } as const;
    }),
    ...all.slice(1).map((session, at) => {
      const reports = letters.map((_, nth) => ({
        id: `r${String((at + 1) * letters.length + nth)}`,
      }));
      const its = { id: `told-${String(at)}`, from: 'flux', what: 'wake', reports };
      const body = { ...its, mode: 'queue', status: 'given', message: null } as const;
      return { kind: 'queue', session, term: 1, body } as const;
    }),
  ]);
  await comeToRest(world);
  counted.calls();
  return { world, counted, leads: all };
};

// The managers of whom it was asked whether they are to be woken.
const asked = (calls: readonly string[]): string[] => [
  ...new Set(calls.flatMap((one) => /^reportsNotGiven (.*)$/u.exec(one)?.[1] ?? [])),
];

test('a quiet team of 1, 8 and 64 writes nothing in an hour, and hardly reads', async () => {
  const { world, counted, leads: all } = await bigTeam();
  // Each Lead was told once of its Builders at rest, and then no more.
  expect(all.map((one) => world.wakes(one).length)).toEqual(all.map(() => 1));
  await looks(world, 720);
  // Only the two that had a turn have a runner, and at each look that sees what state its session is in. That
  // is all, also of the seven others.
  const calls = counted.calls();
  expect(calls).toHaveLength(720 * 2);
  expect(new Set(calls)).toEqual(
    new Set([world.boss, world.lead].map((one) => `values session.state ${one}`)),
  );
});

test('it asks again only of those above a session that something came of', async () => {
  const { world, counted } = await bigTeam();
  const { builder } = world;
  world
    .box()
    .store.append([
      { kind: 'note', session: builder, term: 1, body: { text: 'It says something.' } },
    ]);
  await looks(world, 1);
  expect(asked(counted.calls())).toEqual([]);
  world.report('news', { kind: 'progress' }, builder);
  await looks(world, 1);
  expect(new Set(asked(counted.calls()))).toEqual(new Set([world.boss, world.lead]));
  // Nobody else's team is another for a new Builder, an order or another setting.
  const newer = world.add('new', world.lead);
  const args = { message: { text: 'go' }, mode: 'queue', onlyToKnow: true } as const;
  const by = { by: `session:${world.lead}`, term: 1 };
  world.box().command('session.send', args, { to: newer, ...by });
  world.box().store.append([{ kind: 'setting', body: { name: 'send', value: 'steer' } }]);
  await looks(world, 1);
  expect(new Set(asked(counted.calls()))).toEqual(new Set([world.boss, world.lead]));
  // Who leads whom may be another now.
  world.direct(world.boss);
  await looks(world, 1);
  const calls = counted.calls();
  expect(asked(calls)).toHaveLength(9);
  // All sessions that ever were are read for all nine together: for who leads whom, for who is due, and for
  // what each leaves waiting.
  expect(calls.filter((one) => one === 'values session.created')).toHaveLength(3);
});

test('of an order only the first write has the managers looked at, and the rest waits for the next beat', async () => {
  const { world, counted } = await bigTeam();
  const { boss, lead, builder } = world;
  const body = { to: builder, by: `session:${lead}`, term: 1 };
  const args = { message: { text: 'go' }, mode: 'queue' } as const;
  const { store, command, sessions } = world.box();
  const id = command('session.send', args, body);
  sessions.look();
  expect(asked(counted.calls())).toContain(boss);
  const its = { session: builder, term: 1 };
  const working = { run: 'working', doing: 'turn' } as const;
  const item = { id, from: body.by, mode: 'queue', message: null } as const;
  for (const draft of [
    { kind: 'command.result', body: { id, state: 'started' } },
    { kind: 'queue', ...its, body: { ...item, status: 'waiting' } },
    { kind: 'session.state', ...its, body: working },
    { kind: 'queue', ...its, body: { ...item, status: 'given' } },
    { kind: 'command.result', body: { id, state: 'done' } },
  ] as const) {
    store.append([draft]);
    sessions.look();
  }
  expect(asked(counted.calls())).toEqual([]);
  await looks(world, 1);
  expect(asked(counted.calls())).toContain(boss);
});

test('of a Lead that is settled nothing is asked at each look', async () => {
  const { world, counted, leads: all } = await bigTeam();
  for (const lead of all) world.settle(lead);
  await looks(world, 2);
  counted.calls();
  await looks(world, 10);
  expect(counted.calls().filter((one) => !one.startsWith('values session.state '))).toEqual([]);
});
