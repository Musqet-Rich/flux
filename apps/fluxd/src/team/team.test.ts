import { expect, test } from 'vitest';

import { teamWorld } from '../../test/team-world.ts';
import { team } from './team.ts';

test('a session has its role from the log as it is, so a replaced Director is ordinary at once', async () => {
  const { log, add, direct, row } = await teamWorld();
  const [boss, next] = [add('boss'), add('next')];
  const lead = add('lead', 'director');
  const builder = add('builder', lead);
  const roles = (): string[] =>
    [boss, next, lead, builder].map((one) => team.roleOf(log, row(one)));
  expect(roles()).toEqual(['ordinary', 'ordinary', 'lead', 'builder']);
  direct(boss);
  expect(roles()).toEqual(['director', 'ordinary', 'lead', 'builder']);
  direct(next);
  expect(roles()).toEqual(['ordinary', 'director', 'lead', 'builder']);
  expect(team.managerOf(log, row(lead))?.session).toBe(next);
  expect(team.managerOf(log, row(builder))?.session).toBe(lead);
});

test('one whose manager is gone keeps its role, and nobody answers it but the operator', async () => {
  const { log, add, direct, row, settle, erase } = await teamWorld();
  const [settled, deleted] = [add('settled', 'director'), add('deleted', 'director')];
  const all = [settled, deleted, `${settled}-nobody`].map((lead) => add(`under ${lead}`, lead));
  settle(settled);
  erase(deleted);
  expect(all.map((one) => team.roleOf(log, row(one)))).toEqual(['builder', 'builder', 'builder']);
  expect(all.map((one) => team.managerOf(log, row(one)))).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  // A Lead without a Director, and with one that was deleted all the same.
  expect(team.managerOf(log, row(settled))).toBeUndefined();
  const boss = add('boss');
  direct(boss);
  expect(team.managerOf(log, row(settled))?.session).toBe(boss);
  erase(boss);
  expect(team.managerOf(log, row(settled))).toBeUndefined();
});

test('one that reports to nobody has no manager, and one under a Builder has none that counts', async () => {
  const { log, add, row } = await teamWorld();
  const builder = add('builder', add('lead', 'director'));
  expect(team.managerOf(log, row(add('ordinary')))).toBeUndefined();
  expect(team.managerOf(log, row(add('fourth tier', builder)))).toBeUndefined();
});

test('the Director can answer, though it was settled before it became that', async () => {
  const { log, add, direct, row, settle } = await teamWorld();
  const [boss, lead] = [add('boss'), add('lead', 'director')];
  settle(boss);
  direct(boss);
  expect(team.managerOf(log, row(lead))?.session).toBe(boss);
});

test('one that reports to somebody is not the Director, whatever the setting says', async () => {
  const { log, add, direct } = await teamWorld();
  direct(add('builder', add('lead', 'director')));
  expect(team.director(log)).toBeUndefined();
});

test('one of a kind that may not lead does not, whatever the log says', async () => {
  const { log, add, direct, row } = await teamWorld();
  const [boss, lead] = [add('boss', undefined, 'pi'), add('lead', 'director', 'pi')];
  direct(boss);
  expect([boss, lead].map((one) => team.roleOf(log, row(one)))).toEqual(['ordinary', 'builder']);
  expect(team.director(log)).toBeUndefined();
});

test('the Builders of a Lead stay that if the setting names their Lead', async () => {
  const { log, add, direct, row } = await teamWorld();
  const lead = add('lead', 'director');
  const builder = add('builder', lead);
  direct(lead);
  expect(team.roleOf(log, row(builder))).toBe('builder');
});
