import { expect, test } from 'vitest';

import { givingWorld, minute, second } from '../../test/giving-world.ts';
import { byText } from '../../test/by-text.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { Step } from '../agent/script.ts';

// An order that came to nothing is told of once: by the answer of the tool that gave it, or else by a wake
// (6-director, 2 and 3.3).

const opens: Step = { do: 'call', tool: 'flux_open', input: { message: 'Do it.' } };

// A Lead that has as many Builders as it may, and asks for one more.
const full = async (...more: readonly Step[]): ReturnType<typeof givingWorld> => {
  const world = await givingWorld({ script: byText({ hello: [opens, ...more] }) });
  const body = { name: 'team-limit', value: 1 };
  world.box().store.append([{ kind: 'setting', body }]);
  return world;
};

const openOrder = (box: RunningBox): string =>
  box.bodies('command').find(({ name }) => name === 'session.open')?.id ?? '';

test('one that the answer told of brings no wake, once that turn has finished', async () => {
  const { box, lead, pass, wakes } = await full();
  box().send(lead, 'hello');
  await box().turns(lead, 1);
  const id = openOrder(box());
  expect(box().result(id)).toMatchObject({ state: 'refused', code: 'team_full' });
  expect(box().bodies('queue', lead).at(-1)).toMatchObject({
    what: 'reports_read',
    status: 'given',
    reports: [],
    orders: [{ id }],
  });
  pass(10 * minute);
  expect(wakes()).toEqual([]);
});

test('one that was done leaves nothing to be told of', async () => {
  const { box, lead } = await givingWorld({ script: byText({ hello: [opens] }) });
  box().send(lead, 'hello');
  await box().turns(lead, 1);
  expect(box().result(openOrder(box()))?.state).toBe('done');
  expect(
    box()
      .bodies('queue', lead)
      .map(({ what }) => what),
  ).not.toContain('reports_read');
});

test('it is told again if that turn did not finish, as the answer may not have come', async () => {
  const { box, lead, pass, wakes, woken } = await full({
    do: 'end-turn',
    as: { how: 'failed', why: 'other', reason: 'It broke.' },
  });
  box().send(lead, 'hello');
  await box().turns(lead, 1);
  pass(5 * second);
  await woken(1);
  expect(wakes()[0]?.orders).toHaveLength(1);
});

test('one that is refused later comes with a wake, once', async () => {
  const { box, lead, builder, erase, read, pass, wakes, woken } = await givingWorld();
  erase(builder);
  const args = { message: { text: 'Go on.' }, mode: 'queue' } as const;
  const id = box().command('session.send', args, { to: builder, by: `session:${lead}`, term: 1 });
  expect(box().result(id)?.state).toBe('refused');
  pass(5 * second);
  await woken(1);
  expect(wakes()).toMatchObject([{ reports: [], orders: [{ id }] }]);
  expect(read[0]).toContain('These orders of yours came to nothing:');
  pass(10 * minute);
  expect(wakes()).toHaveLength(1);
});
