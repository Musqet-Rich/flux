import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { onceIdle } from '../../test/once-idle.ts';
import { orderWorld } from '../../test/order-world.ts';
import { teamWorld } from '../../test/team-world.ts';
import type { ToolPlace } from './flux-tool.ts';
import { stopForManager } from './stop-for-manager.ts';

test('a turn is stopped, and one that has none says so', async () => {
  const { box, update, busy, under, manager } = await orderWorld();
  const [web, api] = [await busy('web'), under('api')];
  const turn = await box.running(web);
  expect(await update({ session: web, stop: true })).toEqual({
    failed: false,
    text: `"web", id ${web}: Its turn was stopped.`,
  });
  expect(box.bodies('command').at(-1)).toMatchObject({
    to: web,
    name: 'session.stop',
    args: { turn },
    by: `session:${manager}`,
  });
  expect(box.bodies('turn.ended', web)).toMatchObject([{ how: 'stopped' }]);
  expect((await update({ session: api, stop: true })).text).toMatch(
    /: There was no turn to stop\.$/u,
  );
});

test('one is stopped, named and closed in one go', async () => {
  const { box, update, busy, team } = await orderWorld();
  const web = await busy('web');
  const input = { session: web, title: 'Not needed', stop: true, close: true };
  expect((await update(input)).text).toMatch(
    /: Its turn was stopped\. Its title is now "Not needed"\. It is closed, and/u,
  );
  expect(team.row(web)).toMatchObject({ title: 'Not needed', place: { place: 'settled' } });
  expect(box.bodies('turn.ended', web)).toHaveLength(1);
});

test('one at work is not closed without a stop, and not stopped for what would be refused', async () => {
  const { box, update, busy, send, team } = await orderWorld();
  const web = await busy('web');
  expect((await update({ session: web, close: true })).text).toBe(
    'Nothing was changed. It is at work. Let it finish, or give "stop" as well.',
  );
  await send({ to: web, message: 'Later.', mode: 'queue' });
  const { text } = await update({ session: web, title: 'x', stop: true, close: true });
  expect(text).toContain('Nothing was changed. Messages wait for it.');
  expect(box.state(web)?.doing).toBe('turn');
  expect(team.row(web).title).toBe('web');
});

test('if the operator stopped that turn too, theirs counts, and the manager hears that', async () => {
  const { box, update, busy } = await orderWorld();
  const web = await busy('web');
  const turn = await box.running(web);
  const updating = update({ session: web, stop: true });
  box.command('session.stop', { turn }, { to: web });
  expect((await updating).text).toMatch(
    /The operator stopped it too, so leave it until they ask for it\.$/u,
  );
});

test('a message that comes once it was stopped keeps it from being closed, and the answer says both', async () => {
  const { box, update, busy, team } = await orderWorld();
  const web = await busy('web');
  onceIdle(box, web, () => {
    box.send(web, 'Wait!');
  });
  const { text, failed } = await update({ session: web, title: 'x', stop: true, close: true });
  expect(failed).toBe(true);
  expect(text).toContain('Its turn was stopped. It was not closed or renamed.');
  expect(team.row(web)).toMatchObject({ title: 'web' });
});

test('one that the operator closes once it was stopped is theirs, and the manager hears that', async () => {
  const { box, update, busy, team } = await orderWorld();
  const web = await busy('web');
  onceIdle(box, web, () => {
    team.settle(web);
  });
  expect((await update({ session: web, stop: true, close: true })).text).toMatch(
    /: Its turn was stopped\. It was closed already by the operator\.$/u,
  );
  expect(team.row(web).place).not.toHaveProperty('by');
});

test('one that gets ready for its first turn cannot be stopped yet, and nothing else is done', async () => {
  const { box, update, under, team } = await orderWorld();
  const web = under('web');
  const body = { run: 'working', doing: 'worktree' };
  box.store.append([{ kind: 'session.state', session: web, term: 1, body }]);
  const { text, failed } = await update({ session: web, title: 'x', stop: true });
  expect(failed).toBe(true);
  expect(text).toContain('It is just getting ready for a turn');
  expect(text).toMatch(/It was not renamed\. Ask for that again once it is over\.$/u);
  expect(team.row(web).title).toBe('web');
});

const inTurn = (id: string, doing: string): object => ({
  run: 'working',
  doing,
  turn: { id, openedBy: 'message' },
});

test.each([
  ['its turn is over by then', { ...inTurn('t', 'none'), run: 'finished' }, 'over already', true],
  ['somebody else is at it', inTurn('t', 'stop'), 'being stopped already', false],
  ['another one runs by then', inTurn('t2', 'turn'), 'the next one has begun', false],
])('a stop that is refused as %s says so', async (_, after, text, isOver) => {
  const { log, add, row } = await teamWorld();
  const web = add('web');
  const state = (body: object): void => {
    log.append([{ kind: 'session.state', session: web, term: 1, body }]);
  };
  state(inTurn('t', 'turn'));
  const place = {
    store: log,
    orders: () => {
      state(after);
      return Promise.resolve([{ id: 'a', result: { id: 'a', state: 'refused' } }]);
    },
  } as unknown as ToolPlace;
  const stopped = await stopForManager(place, row(web));
  expect(stopped).toEqual({ text: expect.stringContaining(text) as unknown, isOver });
});

test('one that takes longer to stop is waited for no longer, and the log is not read then', async () => {
  const waited: unknown[] = [];
  const place = {
    orders: (_: unknown, within: number) => {
      waited.push(within);
      return Promise.resolve([{ id: 'a', result: undefined }]);
    },
  } as unknown as ToolPlace;
  const row = { session: 'web', state: inTurn('t', 'turn') } as unknown as SessionRow;
  expect(await stopForManager(place, row)).toMatchObject({ isOver: false });
  expect(waited).toEqual([30_000]);
});
