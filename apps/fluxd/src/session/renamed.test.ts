import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { drafts } from '../../test/drafts.ts';
import { givingWorld, minute, second } from '../../test/giving-world.ts';
import { orderWorld, type OrderWorld } from '../../test/order-world.ts';
import { renameIn } from '../../test/rename-in.ts';
import { rounds } from '../../test/rounds.ts';

// The operator gives a session another name: nothing but that changes, and it stays.

const refusal =
  'The operator gave it its title, and only the operator can change that one, in the menu of the session.';

// In the middle of a turn, stopped in one, closed, and one that asks something.
const ofEachSort = async ({ box, under, busy, team }: OrderWorld): Promise<string[]> => {
  const [working, stopped] = [await busy('working'), await busy('stopped')];
  box.command('session.stop', { turn: await box.running(stopped) }, { to: stopped });
  await box.turns(stopped, 1);
  const [closed, asks] = [under('closed'), under('asks')];
  team.settle(closed);
  const body = { run: 'needs_you', why: 'question', doing: 'none', since: 1000 };
  box.store.append([
    { kind: 'session.state', session: asks, term: 1, body },
    drafts.queued(asks, 'a', { status: 'held' }),
  ]);
  return [working, stopped, closed, asks];
};

test('only its title changes, whatever it does, and nobody is told or woken', async () => {
  const world = await orderWorld();
  const { box, team, manager } = world;
  const all = [manager, ...(await ofEachSort(world))];
  await rounds(40);
  const rows = (): SessionRow[] => all.map((one) => team.row(one));
  const entries = (): string[][] => all.map((one) => box.written(one));
  const [before, wrote, commands] = [rows(), entries(), box.bodies('command')];
  for (const one of all) renameIn(box.store, one, 'Another name');
  box.sessions.look();
  box.sessions.retry();
  await rounds(40);
  const title = 'Another name';
  const stamp = expect.any(Number) as number;
  expect(rows()).toEqual(
    before.map((row) => Object.assign(row, { title, stamps: { ...row.stamps, title: stamp } })),
  );
  expect(entries()).toEqual(wrote.map((kinds) => kinds.concat('session.mark')));
  expect(box.bodies('command')).toEqual(commands);
});

test('a Lead and its Builder can be renamed at rest, and the next wake has the new name', async () => {
  const { box, boss, lead, builder, read, report, pass, wakes, woken } = await givingWorld();
  for (const one of [boss, lead, builder]) renameIn(box().store, one, `New ${one.slice(-4)}`);
  box().sessions.look();
  pass(20 * minute);
  await rounds(40);
  expect([boss, lead, builder].flatMap((one) => wakes(one))).toEqual([]);
  expect(read).toEqual([]);
  report('one');
  pass(5 * second);
  await woken(1);
  expect(read).toHaveLength(1);
  expect(read[0]).toContain(`New ${builder.slice(-4)}`);
  expect(read[0]).not.toContain('its builder');
});

test('the name is there after a restart, and no manager changes it then either', async () => {
  const { box, builder, row, again } = await givingWorld();
  renameIn(box().store, builder, 'Mine');
  await again();
  const [mark] = box().store.values('session.mark', builder);
  expect(mark?.body).toEqual({ name: 'title', value: 'Mine', by: null });
  expect(row(builder).title).toBe('Mine');
});

test('a manager hears that the name stays, and nothing else it asked for is done', async () => {
  const { box, update, busy, under, team, orders } = await orderWorld();
  const [web, api] = [await busy('web'), under('api')];
  for (const one of [web, api]) renameIn(box.store, one, 'Mine');
  const turn = await box.running(web);
  const refused = {
    failed: true,
    text: expect.stringContaining(`Nothing was changed. ${refusal}`) as unknown,
  };
  expect(await update({ session: web, title: 'x', stop: true })).toMatchObject(refused);
  expect(await update({ session: api, title: 'x', close: true })).toMatchObject(refused);
  expect(orders()).toEqual([]);
  expect(await box.running(web)).toBe(turn);
  expect(team.row(api)).toMatchObject({ title: 'Mine' });
  expect(team.row(api).place?.place).not.toBe('settled');
  // Without a title it is done.
  expect(await update({ session: api, close: true })).toMatchObject({ failed: false });
  expect(team.row(api)).toMatchObject({ title: 'Mine', place: { place: 'settled' } });
});

test('its manager reads the new name, and can use it to find the session', async () => {
  const { box, read, under } = await orderWorld();
  const web = under('web');
  renameIn(box.store, web, 'The harbour page');
  expect((await read({})).text).toContain('The harbour page');
  expect((await read({ session: web })).text).toContain('The harbour page');
});

test('a name from before, or from a manager, can be changed by a manager until the operator gives one', async () => {
  const { box, manager, update, under } = await orderWorld();
  const web = under('web');
  const mark = (): object | undefined => box.bodies('session.mark', web).at(-1);
  // From a box that did not write down who gave it.
  box.store.append([
    { kind: 'session.mark', session: web, body: { name: 'title', value: 'From before' } },
  ]);
  expect(await update({ session: web, title: 'One' })).toMatchObject({ failed: false });
  expect(mark()).toEqual({ name: 'title', value: 'One', by: manager });
  expect(await update({ session: web, title: 'Two' })).toMatchObject({ failed: false });
  renameIn(box.store, web, 'Mine');
  expect(mark()).toEqual({ name: 'title', value: 'Mine', by: null });
  expect(await update({ session: web, title: 'Three' })).toMatchObject({ failed: true });
  expect(mark()).toEqual({ name: 'title', value: 'Mine', by: null });
});

test('a command that was under way as the operator gave the name is refused by the box as well', async () => {
  const { box, manager, under, team } = await orderWorld();
  const web = under('web');
  renameIn(box.store, web, 'Mine');
  const args = { title: 'x', closed: true };
  const id = box.command('session.update', args, { to: web, by: `session:${manager}`, term: 1 });
  await box.until(() => box.result(id) !== undefined);
  expect(box.result(id)).toMatchObject({ state: 'refused', code: 'operator_named' });
  expect(team.row(web)).toMatchObject({ title: 'Mine' });
  expect(team.row(web).place?.place).not.toBe('settled');
});
