import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type StuckWorld, stuckWorld } from '../../test/stuck-world.ts';
import type { TeamWakes } from './team-wakes.ts';

// When the Director hears that a Lead gets nothing of what waits for it (6-director, 3.7).

const question = { kind: 'question', needs: 'manager' } as const;
const full: Partial<SessionState> = { run: 'needs_you', why: 'context_full' };

const asked = async (lead: Partial<SessionState> = full): Promise<StuckWorld> => {
  const world = await stuckWorld();
  world.state(world.lead, lead);
  world.report(world.builder, 'asks', question);
  return world;
};

// The Director is given what it is told by now, as its runner would.
const tell = ({ boss, item }: StuckWorld, team: TeamWakes): string => {
  const what = team.now(boss);
  const { text, stuck } =
    what.do === 'wake' ? what.holds : { text: what.do, stuck: [] as string[] };
  const named = stuck.map((id) => ({ id }));
  item(boss, { id: `told-${text.length}`, what: 'wake', stuck: named });
  return text;
};

test.each<[string, Partial<SessionState>, string]>([
  ['has a full context', full, 'needs somebody, as its context is full'],
  ['was away', { run: 'needs_you', why: 'away' }, 'its box was away'],
  ['has no account', { run: 'waiting_for_account' }, 'waiting for an account'],
])('a Lead that %s: the Director is woken after 30 minutes', async (_, state, words) => {
  const world = await asked(state);
  const { boss, lead, builder, team, run } = world;
  run(29);
  expect(team.due()).not.toContain(boss);
  run(1.5);
  expect(team.due()).toContain(boss);
  const text = tell(world, team);
  expect(text).toContain('These Leads get nothing of what waits for them.');
  expect(text).toContain(`- Lead "lead", id ${lead}: `);
  expect(text).toContain(words);
  expect(text).toContain(
    `1 report waits for it, the oldest 30 min ago, from the Builder "builder", id ${builder}.`,
  );
});

test('it is told once, also after a restart, until the Lead was given something', async () => {
  const world = await asked();
  const { boss, lead, builder, run, again, report, item, state } = world;
  run(31);
  expect(tell(world, world.team)).toContain('Lead "lead"');
  report(builder, 'asks-more', question);
  run(180);
  expect(world.team.due()).toEqual([]);
  const team = again();
  run(60);
  expect(team.due()).toEqual([]);
  // It got both, and is stuck again.
  item(lead, { id: 'given', what: 'wake', reports: [{ id: 'asks' }, { id: 'asks-more' }] });
  report(builder, 'third', question);
  state(lead, full);
  run(29);
  expect(team.due()).toEqual([]);
  run(2);
  expect(team.due()).toEqual([boss]);
});

test('another Director is told of it once more, and only once', async () => {
  const world = await asked();
  const { add, state, direct, run, team } = world;
  run(31);
  tell(world, team);
  const next = add('next');
  state(next);
  direct(next);
  run(3);
  expect(team.due()).toEqual([next]);
  expect(tell({ ...world, boss: next }, team)).toContain('Lead "lead"');
  run(180);
  expect(team.due()).toEqual([]);
});

test('one that the operator stopped does not wake another Director either', async () => {
  const world = await asked({});
  const { add, lead, stop, ended, state, direct, run, team, report } = world;
  stop(lead, 'turn-1');
  ended(lead, 'turn-1', 'stopped');
  run(120);
  const next = add('next');
  state(next);
  direct(next);
  run(120);
  expect(team.due()).toEqual([]);
  const other = add('other', 'director');
  state(other);
  report(other, 'own', question);
  run(3);
  expect(tell({ ...world, boss: next }, team)).toContain('as the operator stopped them.');
});

test('one that the operator stopped wakes nobody, and is told beside something else', async () => {
  const world = await asked({});
  const { boss, lead, stop, ended, run, team, report, add, state } = world;
  stop(lead, 'turn-1');
  ended(lead, 'turn-1', 'stopped');
  run(120);
  expect(team.due()).toEqual([]);
  const other = add('other', 'director');
  state(other);
  report(other, 'own', question);
  run(0.5);
  expect(team.due()).toEqual([boss]);
  const text = tell(world, team);
  expect(text).toContain('Only for you to know, as the operator stopped them.');
  expect(text).toContain(': stopped by the operator. 1 report waits for it');
});

test('one that the Director stopped itself is told of', async () => {
  const world = await asked({});
  const { boss, lead, stop, ended, run, team } = world;
  stop(lead, 'turn-1', boss);
  ended(lead, 'turn-1', 'stopped');
  run(31);
  expect(tell(world, team)).toContain(': stopped by its manager.');
});

test('a turn of 2 hours counts, a shorter one does not', async () => {
  const world = await asked({
    run: 'working',
    doing: 'turn',
    turn: { id: 't', openedBy: 'message' },
  });
  const { boss, run, team } = world;
  run(119);
  expect(team.due()).toEqual([]);
  run(2);
  expect(team.due()).toEqual([boss]);
  expect(tell(world, team)).toContain(': in a turn for hours.');
});

test('a Lead that gets it in the last moment is no news', async () => {
  const world = await asked();
  const { lead, run, team, item } = world;
  run(31);
  item(lead, { id: 'given', what: 'wake', reports: [{ id: 'asks' }] });
  expect(team.due()).toEqual([]);
});

test('a Lead that is only warned of an update still gets nothing, and that is not told again', async () => {
  const { boss, lead, run, team, item } = await asked();
  run(31);
  const [what] = team.due();
  expect(what).toBe(boss);
  item(boss, { id: 'told', what: 'wake', stuck: [{ id: lead }] });
  expect(team.due()).toEqual([]);
  item(lead, { id: 'warned', what: 'update', mode: 'steer' });
  run(61);
  expect(team.due()).toEqual([]);
});

test('nothing for a report that wakes nobody, nor for a Lead that is settled', async () => {
  const world = await stuckWorld();
  const { lead, builder, state, report, run, team, settle } = world;
  state(lead, full);
  report(builder, 'says', { kind: 'progress' });
  run(60);
  expect(team.due()).toEqual([]);
  report(builder, 'asks', question);
  settle(lead);
  run(60);
  expect(team.due()).toEqual([]);
});

test('a sleep of 8 hours is no waiting', async () => {
  const world = await asked();
  const { boss, run, sleep, team } = world;
  run(20);
  sleep(480);
  run(9);
  expect(team.due()).toEqual([]);
  run(3);
  expect(team.due()).toEqual([boss]);
});

test('a restart begins the 30 minutes anew', async () => {
  const world = await asked();
  const { boss, run, again } = world;
  run(20);
  const team = again();
  run(29);
  expect(team.due()).toEqual([]);
  run(2.5);
  expect(team.due()).toEqual([boss]);
});

test('a Lead of which the Director hears nothing makes the Director stuck', async () => {
  const world = await asked();
  const { boss, log, patience, run, state } = world;
  state(boss, full);
  const stands = () => ({ cause: `stuck/${world.lead}`, turn: undefined });
  run(55);
  expect(patience.stuckSince(boss, stands)).toBeUndefined();
  run(6);
  expect(patience.stuckSince(boss, stands)).toBeGreaterThan(0);
  expect(log.values('queue', boss)).toEqual([]);
});

test('hearing of such a Lead is news: who still waits for an answer is told 30 minutes later', async () => {
  const world = await asked();
  const { boss, add, state, report, item, run, team } = world;
  const other = add('other', 'director');
  state(other);
  report(other, 'open', question);
  item(boss, { id: 'given', what: 'wake', reports: [{ id: 'open' }] });
  run(31);
  expect(tell(world, team)).toContain('These Leads get nothing');
  run(32);
  expect(tell(world, team)).toContain('Still waiting for your answer:');
});

test('what the Lead was only to know is nothing given: the Director is not told again', async () => {
  const world = await asked();
  const { lead, run, team, item } = world;
  run(31);
  expect(tell(world, team)).toContain('Lead "lead"');
  item(lead, { id: 'by-the-way', from: 'operator', onlyToKnow: true });
  run(60);
  expect(team.due()).toEqual([]);
});
