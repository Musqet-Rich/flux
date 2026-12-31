import { expect, test } from 'vitest';

import { firstTime, minute } from '../../test/giving-world.ts';
import { ringsFor } from '../../test/rings-for.ts';
import { rounds } from '../../test/rounds.ts';
import { signIns } from '../../test/sign-ins.ts';
import { wholeTeam, type WholeTeam } from '../../test/whole-team.ts';
import type { TurnEnd } from '../agent/agent.ts';
import { AgentUnusableError } from '../agent/agent-unusable-error.ts';

// A Director, two Leads and four Builders of whom something stops only some, or stops all in another way than
// a limit or a restart does.

const limit: TurnEnd = {
  how: 'out',
  why: 'limit',
  reason: 'No more.',
  resetsAt: firstTime + 60 * minute,
};

const why = ({ box }: WholeTeam, session: string): string | null | undefined =>
  box().state(session)?.why;

const isOut = ({ box }: WholeTeam, session: string): boolean =>
  box().state(session)?.run === 'waiting_for_account';

const order = ({ box }: WholeTeam, lead: string, session: string, text = 'go'): void => {
  box().command(
    'session.send',
    { message: { text }, mode: 'queue' },
    { to: session, by: `session:${lead}`, term: 1 },
  );
};

const codes = ({ box }: WholeTeam, session: string): unknown[] =>
  box()
    .bodies('report', session)
    .map(({ code }) => code);

const endsOf = ({ box }: WholeTeam, session: string): unknown[] =>
  box()
    .bodies('turn.ended', session)
    .map(({ how }) => how);

test('an agent that cannot be used any more ends no turn, and each that needs it is told of once', async () => {
  const team = await wholeTeam();
  const { box, leads, buildersOf, work, endAll, finds, pass, wakes, woken } = team;
  const [lead] = leads;
  const [busy, next] = buildersOf(lead) as [string, string];
  await work([busy]);
  finds(new AgentUnusableError('It is too old.'));
  pass(minute);
  endAll({ how: 'finished' });
  await box().turns(busy, 1);
  expect(endsOf(team, busy)).toEqual(['finished']);
  order(team, lead, next);
  await box().until(() => why(team, next) === 'unusable_agent');
  pass(10 * minute);
  await rounds(40);
  pass(10 * minute);
  await rounds(40);
  expect(codes(team, next)).toEqual(['unusable_agent']);
  expect(endsOf(team, next)).toEqual([]);
  finds(signIns.subscription);
  box().command('session.continue', {}, { to: next });
  await box().turns(next, 1);
  box().command('session.continue', {}, { to: lead });
  pass(10 * minute);
  await woken(1, lead);
  expect(wakes(lead)).toHaveLength(1);
});

test('Leads at a limit are given what their Builders reported meanwhile once it is over, in one wake', async () => {
  const team = await wholeTeam({ builders: 'pi' });
  const { box, leads, buildersOf, work, endAll, report, pass, wakes, woken, inTime } = team;
  await work(leads);
  endAll(limit);
  await box().until(() => leads.every((one) => isOut(team, one)));
  const builders = leads.flatMap((lead) => buildersOf(lead));
  for (const lead of leads) for (const one of buildersOf(lead)) order(team, lead, one);
  await Promise.all(builders.map((one) => box().turns(one, 1)));
  for (const one of builders) report(`of-${one}`, { needs: 'manager' }, one);
  pass(50 * minute);
  expect(leads.flatMap((one) => wakes(one))).toEqual([]);
  pass(11 * minute);
  expect(await inTime(leads, 2)).toEqual([1, 2]);
  pass(minute);
  await Promise.all(leads.map((one) => woken(1, one)));
  expect(leads.map((one) => wakes(one).length)).toEqual([1, 1]);
});

test('Builders at a limit are no matter for their Leads, who work on', async () => {
  const team = await wholeTeam({ leads: 'pi' });
  const { box, leads, buildersOf, work, endAll, pass, wakes, carried, inTime } = team;
  const builders = leads.flatMap((lead) => buildersOf(lead)).toSorted();
  await work(builders);
  endAll(limit);
  await box().until(() => builders.every((one) => isOut(team, one)));
  for (const one of leads) box().send(one, 'go');
  await Promise.all(leads.map((one) => box().turns(one, 1)));
  pass(50 * minute);
  expect(builders.flatMap((one) => codes(team, one))).toEqual([]);
  expect(leads.flatMap((one) => wakes(one))).toEqual([]);
  pass(11 * minute);
  expect(await inTime(builders, 4)).toEqual([1, 2, 3, 4]);
  expect(leads.map((one) => carried(one))).toEqual([0, 0]);
});

test('a limit that ends while the computer sleeps: each goes on in its place, and a Lead has one wake', async () => {
  const team = await wholeTeam();
  const { box, all, leads, buildersOf, work, endAll, report, sleep, inTime, pass, wakes, woken } =
    team;
  await work(all);
  endAll(limit);
  await box().until(() => all.every((one) => isOut(team, one)));
  for (const one of leads.flatMap((lead) => buildersOf(lead)))
    report(`of-${one}`, { needs: 'manager' }, one);
  sleep(180 * minute);
  expect(await inTime(all, all.length)).toEqual(all.map((_, at) => at + 1));
  pass(minute);
  await Promise.all(leads.map((one) => woken(1, one)));
  pass(10 * minute);
  expect(leads.map((one) => wakes(one).length)).toEqual([1, 1]);
  expect(all.map((one) => team.carried(one))).toEqual(all.map(() => 1));
});

test('one trouble that all of them have rings once, for the Director', async () => {
  const team = await wholeTeam();
  const { box, all, boss, finds, row } = team;
  finds(signIns.and(signIns.repoKey));
  for (const one of all) box().send(one, 'go');
  await box().until(() => all.every((one) => why(team, one) === 'sign_in'));
  expect(all.filter((one) => ringsFor(box().store, row(one), firstTime))).toEqual([boss]);
});
