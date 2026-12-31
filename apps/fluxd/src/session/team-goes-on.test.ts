import { expect, test } from 'vitest';

import { firstTime, minute, second } from '../../test/giving-world.ts';
import { signIns } from '../../test/sign-ins.ts';
import { wholeTeam, type WholeTeam } from '../../test/whole-team.ts';
import type { TurnEnd } from '../agent/agent.ts';

// A Director, two Leads and their Builders whom one thing stops at the same moment: a limit, a restart, a
// sleep. Each that was in a turn goes on by itself, one after the other, and nobody else begins anything.

// With one Builder for each Lead, as each place in the row takes a look at all of them.
const small = { each: 1 } as const;
const places = 5;
const steps = Array.from({ length: places }, (_, at) => at + 1);

const limit: TurnEnd = {
  how: 'out',
  why: 'limit',
  reason: 'No more.',
  resetsAt: firstTime + 60 * minute,
};

const runs = ({ box }: WholeTeam, sessions: readonly string[]): unknown[] => [
  ...new Set(sessions.map((one) => box().state(one)?.run)),
];

const isOut = ({ box }: WholeTeam, session: string): boolean =>
  box().state(session)?.run === 'waiting_for_account';

const hasCarriedOn = ({ box, carried }: WholeTeam, session: string): boolean =>
  carried(session) > 0 && box().state(session)?.doing === 'none';

// All that are named here have run out of the one account.
const outOfAccount = async (team: WholeTeam, sessions: readonly string[]): Promise<void> => {
  const { box, work, endAll } = team;
  await work(sessions);
  endAll(limit);
  await box().until(() => sessions.every((one) => isOut(team, one)));
};

const once = (sessions: readonly string[]): number[] => sessions.map(() => 1);

test('at a limit all of them stop and nobody is told, and after it each carries on in its place', async () => {
  const team = await wholeTeam(small);
  const { box, all, wakes, pass, inTime, carried } = team;
  await outOfAccount(team, all);
  expect(box().bodies('report')).toEqual([]);
  expect(all.flatMap((one) => wakes(one))).toEqual([]);
  pass(59 * minute);
  expect(await inTime(all, 1)).toEqual([0]);
  pass(2 * minute);
  expect(await inTime(all, places)).toEqual(steps);
  expect(all.map((one) => carried(one))).toEqual(once(all));
});

test('after a limit those that were at rest stay so, and take no place', async () => {
  const team = await wholeTeam();
  const { leads, buildersOf, box, pass, inTime, carried } = team;
  const busy = buildersOf(leads[0]);
  await outOfAccount(team, busy);
  pass(61 * minute);
  expect(await inTime(busy, 2)).toEqual([1, 2]);
  const others = buildersOf(leads[1]);
  expect(others.map((one) => carried(one))).toEqual(others.map(() => 0));
  expect(others.flatMap((one) => box().bodies('msg.user', one))).toEqual([]);
});

test('after a limit the operator is answered at once, and moves nobody', async () => {
  const team = await wholeTeam(small);
  const { all, leads, buildersOf, box, pass, inTime } = team;
  await outOfAccount(team, all);
  const [last] = buildersOf(leads[1]).slice(-1) as [string];
  box().send(last, 'mine');
  pass(61 * minute);
  await box().until(() =>
    box()
      .bodies('msg.user', last)
      .some(({ text }) => text === 'mine'),
  );
  const others = all.filter((one) => one !== last);
  expect(await inTime(others, places - 1)).toEqual(steps.slice(0, -1));
});

test('what a person stopped does not go on after a limit, nor after a start', async () => {
  const team = await wholeTeam(small);
  const { all, box, work, endAll, pass, again, inTime, carried } = team;
  const [stopped, ...others] = all as [string, ...string[]];
  await work(all);
  box().command('session.stop', { turn: String(box().state(stopped)?.turn?.id) }, { to: stopped });
  await box().turns(stopped, 1);
  endAll(limit);
  await box().until(() => others.every((one) => isOut(team, one)));
  pass(61 * minute);
  await inTime(others, places);
  await again();
  pass(minute);
  await inTime(others, 2);
  expect(carried(stopped)).toBe(0);
  expect(others.map((one) => carried(one))).toEqual(once(others));
});

test('after a start each that was cut carries on, in its place', async () => {
  const team = await wholeTeam(small);
  const { all, work, again, inTime, carried } = team;
  await work(all);
  await again();
  expect(await inTime(all, places)).toEqual(steps);
  expect(all.map((one) => carried(one))).toEqual(once(all));
});

test('fluxd ends once more in the middle of the row: nobody is lost, and nobody goes twice', async () => {
  const team = await wholeTeam();
  const { all, box, work, again, inTime, carried } = team;
  await work(all);
  await again();
  expect(await inTime(all, 3)).toEqual([1, 2, 3]);
  // The next one goes as the last look ends.
  await box().until(() => all.slice(0, 4).every((one) => hasCarriedOn(team, one)));
  await again();
  // Those that are left begin the row anew.
  const left = all.slice(4);
  expect(await inTime(left, left.length)).toEqual(steps.slice(0, left.length));
  expect(all.map((one) => carried(one))).toEqual(once(all));
});

test('a restart in the middle of a limit: the row comes once that is over', async () => {
  const team = await wholeTeam(small);
  const { all, pass, again, inTime, carried } = team;
  await outOfAccount(team, all);
  await again();
  expect(await inTime(all, places + 1)).toEqual([0, ...steps.map(() => 0)]);
  pass(61 * minute);
  expect(await inTime(all, places)).toEqual(steps);
  expect(all.map((one) => carried(one))).toEqual(once(all));
});

test('who gets a word of the operator or a "Go on" in the middle of the row goes at once', async () => {
  const team = await wholeTeam();
  const { all, leads, box, work, again, inTime, carried } = team;
  await work(all);
  await again();
  expect(await inTime(all, 1)).toEqual([1]);
  const [written, told] = all.slice(-2) as [string, string];
  box().send(written, 'mine');
  box().command('session.continue', {}, { to: told });
  await box().until(() => [written, told].every((one) => hasCarriedOn(team, one)));
  // It has no place any more, so what comes now does not wait for that either.
  box().command(
    'session.send',
    { message: { text: 'an order' }, mode: 'queue' },
    { to: written, by: `session:${leads[1]}`, term: 1 },
  );
  await box().until(() =>
    box()
      .bodies('msg.user', written)
      .some(({ text }) => text.endsWith('an order')),
  );
  const others = all.slice(0, -2);
  expect(await inTime(others, others.length - 1)).toEqual(steps.slice(1, others.length));
  expect(all.map((one) => carried(one))).toEqual(once(all));
});

test('one that is stopped by its sign-in goes on once that is answered, and not by itself', async () => {
  const team = await wholeTeam();
  const { leads, buildersOf, box, pass, finds, inTime } = team;
  const all = buildersOf(leads[0]);
  await outOfAccount(team, all);
  finds(signIns.and(signIns.repoKey));
  pass(61 * minute);
  await box().until(() => all.every((one) => box().state(one)?.why === 'sign_in'));
  pass(10 * minute);
  expect(await inTime(all, 2)).toEqual([0, 0]);
  expect(runs(team, all)).toEqual(['needs_you']);
});

test('one dead sign-in of eight Builders is one wake for their manager', async () => {
  const team = await wholeTeam();
  const { leads, buildersOf, box, pass, finds, wakes, woken, add, state } = team;
  const lead = leads[0];
  const more = ['three', 'four', 'five', 'six', 'seven', 'eight'].map((name) =>
    add(`k ${name}`, lead),
  );
  for (const one of more) state(one);
  const all = [...buildersOf(lead), ...more];
  finds(signIns.and(signIns.repoKey));
  for (const one of all)
    box().command(
      'session.send',
      { message: { text: 'go' }, mode: 'queue' },
      { to: one, by: `session:${lead}`, term: 1 },
    );
  await box().until(() => all.every((one) => box().state(one)?.why === 'sign_in'));
  expect(
    box()
      .bodies('report')
      .filter(({ code }) => code === 'sign_in'),
  ).toHaveLength(8);
  finds(signIns.subscription);
  pass(5 * second);
  await woken(1, lead);
  pass(minute);
  expect(wakes(lead)).toHaveLength(1);
  expect(wakes(lead)[0]?.reports).toHaveLength(8);
});

test('a "Go on" right after somebody signed in does not stand in the row', async () => {
  const team = await wholeTeam();
  const { box, leads, buildersOf, finds, work, endAll } = team;
  const [first, last] = buildersOf(leads[1]) as [string, string];
  await work([first, last]);
  finds(signIns.nobody);
  endAll({ how: 'out', why: 'signed-out', reason: 'Nobody.' });
  await box().until(() => [first, last].every((one) => isOut(team, one)));
  finds(signIns.subscription);
  box().command('session.continue', {}, { to: last });
  await box().until(() => hasCarriedOn(team, last));
  expect(team.carried(first)).toBe(0);
});
