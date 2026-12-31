import { rmSync } from 'node:fs';
import { expect, test } from 'vitest';

import { minute } from '../../test/giving-world.ts';
import { notesWorld } from '../../test/notes-world.ts';
import { refusingStore } from '../../test/refusing-store.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { notesOf } from './notes-of.ts';

const hour = 60 * minute;

test('they are written after a turn, if they changed, and at most once an hour', async () => {
  const { note, turn, kept, pass } = await notesWorld();
  await turn();
  // The file is there, and nothing in it.
  expect(kept()).toEqual([]);
  pass(minute);
  note('first');
  // Nobody looks without a turn.
  pass(hour);
  expect(kept()).toEqual([]);
  await turn();
  expect(kept()).toEqual(['first']);
  note('second');
  await turn();
  pass(hour - 1);
  expect(kept()).toEqual(['first']);
  pass(1);
  expect(kept()).toEqual(['first', 'second']);
  pass(hour);
  await turn();
  expect(kept()).toEqual(['first', 'second']);
});

test('the file is looked at once a minute at most', async () => {
  const { note, turn, kept, pass } = await notesWorld();
  await turn();
  note('first');
  await turn();
  pass(minute - 1);
  expect(kept()).toEqual([]);
  pass(1);
  expect(kept()).toEqual(['first']);
});

test('a file that is gone takes nothing away, and one that was emptied does', async () => {
  const { box, lead, note, turn, kept, pass } = await notesWorld();
  note('first');
  await turn();
  rmSync(`${box().folder}/notes/${lead}.md`);
  pass(hour);
  box().sessions.look();
  expect(kept()).toEqual(['first']);
  pass(hour);
  note('');
  await turn();
  expect(kept()).toEqual(['first', '']);
  expect(notesOf(box().store, lead)).toBeUndefined();
});

test('only managers have a file, and only theirs is read', async () => {
  const { box, boss, lead, builder, add, state, note, turn, kept } = await notesWorld();
  const ordinary = add('ordinary');
  state(boss);
  state(ordinary);
  for (const one of [boss, lead, builder, ordinary]) note(`of ${one}`, one);
  for (const one of [boss, lead, builder, ordinary]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await turn(one);
  }
  expect([boss, lead, builder, ordinary].map((one) => kept(one))).toEqual([
    [`of ${boss}`],
    [`of ${lead}`],
    [],
    [],
  ]);
  expect(notesOf(box().store, boss)).toBe(`of ${boss}`);
});

test('at the end of the role they are written at once', async () => {
  const { box, boss, add, direct, state, note, turn, kept } = await notesWorld();
  state(boss);
  note('first', boss);
  await turn(boss);
  note('last words', boss);
  direct(add('its successor'));
  box().sessions.look();
  expect(kept(boss)).toEqual(['first', 'last words']);
});

test('those of a former Director are tried again once a minute, not at every look', async () => {
  const { around, free } = refusingStore('first');
  const { box, boss, state, note, turn, direct, kept, pass } = await notesWorld({ around });
  state(boss);
  await turn(boss);
  note('first', boss);
  direct(null);
  for (let look = 0; look < 5; look += 1) box().sessions.look();
  expect(box().troubles).toHaveLength(1);
  free();
  pass(minute);
  expect(kept(boss)).toEqual(['first']);
});

test('they are written when fluxd ends in the normal way', async () => {
  const { note, turn, kept, again } = await notesWorld();
  note('first');
  await turn();
  note('second');
  await turn();
  expect(kept()).toEqual(['first']);
  await again();
  expect(kept()).toEqual(['first', 'second']);
});

test('what a fluxd that was killed did not write any more the next one does', async () => {
  const { box, lead, note, turn } = await notesWorld();
  note('first');
  await turn();
  await box().sessions.close();
  // It is as if it had been gone before this.
  note('second');
  const start = (hours: number): Promise<RunningBox> =>
    runningBox(
      scriptedAgent(() => []),
      { in: box().folder, now: () => 1_800_000_000_000 + hours * hour },
    );
  const early = await start(0);
  early.sessions.look();
  expect(notesOf(early.store, lead)).toBe('first');
  const late = await start(1);
  late.sessions.look();
  expect(notesOf(late.store, lead)).toBe('second');
});

test('a full disk keeps them for the next look', async () => {
  const { around, free } = refusingStore('first');
  const { box, note, turn, kept, pass } = await notesWorld({ around });
  note('first');
  await turn();
  expect(kept()).toEqual([]);
  expect(box().troubles).toHaveLength(1);
  free();
  pass(minute);
  expect(kept()).toEqual(['first']);
});

test('of a deleted session nothing is written, until it is brought back', async () => {
  const { box, lead, note, turn, kept, pass, erase } = await notesWorld();
  await turn();
  note('first');
  await turn();
  erase(lead);
  pass(minute);
  expect(kept()).toEqual([]);
  box().store.append([{ kind: 'session.deleted', session: lead, body: { deleted: false } }]);
  pass(minute);
  await turn();
  expect(kept()).toEqual(['first']);
});

test('of a session that another box has by now nothing is written', async () => {
  const { box, lead, note, turn, kept, pass } = await notesWorld();
  await turn();
  note('first');
  const position = { log: box().store.log, seq: 1000 };
  const body = { box: 'another'.padEnd(22, '_'), how: 'taken', position } as const;
  box().store.append([{ kind: 'session.owner', session: lead, term: 2, body }]);
  pass(hour);
  box().sessions.look();
  await box().sessions.close();
  expect(kept()).toEqual([]);
});

test('they go from the log with the session, and do not come back', async () => {
  const { box, lead, note, turn, kept, pass, erase } = await notesWorld();
  note('first');
  await turn();
  note('second');
  await turn();
  expect(kept()).toEqual(['first']);
  erase(lead);
  for (const time of [hour, 7 * 24 * hour, hour]) {
    pass(time);
    box().sessions.look();
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await rounds();
  }
  expect(box().store.values('session.created', lead)).toEqual([]);
  await box().sessions.close();
  expect(kept()).toEqual([]);
});

test('a clock that was put back does not make them wait', async () => {
  const { note, turn, kept, pass } = await notesWorld();
  note('first');
  await turn();
  note('second');
  pass(-2 * hour);
  await turn();
  expect(kept()).toEqual(['first', 'second']);
});
