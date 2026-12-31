import { expect, onTestFinished, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { keptWakes } from '../../test/kept-wakes.ts';
import { sameWakes } from '../../test/same-wakes.ts';
import { stuckWorld } from '../../test/stuck-world.ts';

// The answer that is kept of each manager is what it would be if it were asked anew, whatever was written
// since. Also when a wake comes back unread to one that is Director no more, with nothing after it.

test.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i', async (seed) => {
  const { step, did, differs } = await keptWakes(seed);
  for (let at = 0; at < 15; at += 1) {
    step();
    // With what was done, so that a failure says it.
    expect({ did, differs }).toEqual({ did, differs: [] });
  }
});

test('the Director is asked of again when a Builder of a Lead that gets nothing is stopped', async () => {
  const world = await stuckWorld();
  const { boss, lead, builder, report, item, pass, stop, ended, team } = world;
  const same = sameWakes({ ...world, box: BOX, attachments: { path: () => {} } });
  onTestFinished(same.end);
  item(lead, { id: 'held', from: 'operator', status: 'held' });
  report(builder, 'asks', { kind: 'question', needs: 'manager' });
  for (let minutes = 0; minutes < 37; minutes += 1) {
    pass(60_000);
    same.beat();
    team.beat();
  }
  expect(team.of(boss)).toMatchObject({ do: 'wake', holds: { stuck: [lead] } });
  // Nothing of it is written in the Lead.
  stop(builder, 'its-turn');
  ended(builder, 'its-turn', 'stopped');
  expect(team.of(boss)).toEqual({ do: 'nothing' });
  expect(same.differs).toEqual([]);
});

test('what a Builder asked counts at once when it goes on after a Stop, or is under another Lead', async () => {
  const world = await stuckWorld();
  const { lead, builder, report, pass, stop, state, add, team, command } = world;
  const second = add('second', 'director');
  state(second);
  report(builder, 'asks', { kind: 'question', needs: 'manager' });
  stop(builder, 'its-turn');
  pass(10_000);
  team.beat();
  expect(team.of(lead)).toEqual({ do: 'nothing' });
  // No beat comes between the write and the answer.
  const args = { message: { text: 'go' }, mode: 'queue' };
  command({ id: 'go', to: builder, name: 'session.send', args, by: `session:${lead}`, term: 1 });
  expect(team.of(lead)).toMatchObject({ do: 'wake', holds: { reports: ['asks'] } });
  expect(team.of(second)).toEqual({ do: 'nothing' });
  add('builder', second);
  expect(team.of(second)).toMatchObject({ do: 'wake', holds: { reports: ['asks'] } });
  expect(team.of(lead)).toEqual({ do: 'nothing' });
});

test('of an order that was refused a manager is told as soon as of anything else', async () => {
  const world = await stuckWorld();
  const { lead, result, pass, team, command } = world;
  const args = { agent: 'claude', title: 'one more', message: { text: 'go' } };
  expect(team.of(lead)).toEqual({ do: 'nothing' });
  command({ id: 'open', to: BOX, name: 'session.open', args, by: `session:${lead}`, term: 1 });
  team.beat();
  expect(team.of(lead)).toEqual({ do: 'nothing' });
  result('open', 'refused', 'team_full');
  // The first beat after it sees when it is due, and the second one that it is.
  pass(4000);
  team.beat();
  expect(team.of(lead)).toMatchObject({ do: 'look' });
  pass(1000);
  expect(team.of(lead)).toMatchObject({ do: 'wake', holds: { orders: ['open'] } });
});

test('a Lead is woken at once when a Stop of the Director is refused', async () => {
  const { boss, lead, builder, report, pass, team, command, result } = await stuckWorld();
  report(builder, 'asks', { kind: 'question', needs: 'manager' });
  pass(10_000);
  const by = { by: `session:${boss}`, term: 1 };
  command({ id: 'stop', to: lead, name: 'session.stop', args: { turn: 'over' }, ...by });
  expect(team.of(lead)).toEqual({ do: 'nothing' });
  // No beat comes between the write and the answer.
  result('stop', 'refused', 'not_possible');
  expect(team.of(lead)).toMatchObject({ do: 'wake', holds: { reports: ['asks'] } });
});
