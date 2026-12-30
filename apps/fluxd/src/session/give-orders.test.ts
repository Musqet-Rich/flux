import { expect, onTestFinished, test, vi } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { rounds } from '../../test/rounds.ts';
import { teamWorld } from '../../test/team-world.ts';
import type { Draft } from '../log/log-store.ts';
import { giveOrders } from './give-orders.ts';
import { sessionLog } from './session-log.ts';

test('that it was begun is no answer yet, and what came of it is', async () => {
  const { log: store, add } = await teamWorld();
  const session = add('lead');
  const log = sessionLog({ box: BOX, log: store, now: () => 1000 }, session);
  const write = (drafts: readonly Draft[]): void => {
    store.append(drafts);
  };
  const giving = giveOrders({ store, log, write }, [
    { id: 'a', to: BOX, name: 'session.stop', args: { turn: 'one' } },
  ]);
  const first = Promise.race([giving, rounds(3).then(() => 'none yet')]);
  expect(store.command('a')?.body).toMatchObject({ by: `session:${session}`, needs: null });
  store.append([{ kind: 'command.result', body: { id: 'a', state: 'started' } }]);
  expect(await first).toBe('none yet');
  store.append([{ kind: 'command.result', body: { id: 'a', state: 'done' } }]);
  expect(await giving).toMatchObject([{ id: 'a', result: { id: 'a', state: 'done' } }]);
});

test('its time is up after the log was closed: no answer, and the log is not read', async () => {
  const { log: open, add } = await teamWorld();
  const log = sessionLog({ box: BOX, log: open, now: () => 1000 }, add('lead'));
  const results = vi.fn<typeof open.results>(open.results);
  const store = { ...open, results };
  const write = (drafts: readonly Draft[]): void => {
    store.append(drafts);
  };
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const order = { id: 'a', to: BOX, name: 'session.stop', args: { turn: 'one' } } as const;
  const giving = giveOrders({ store, log, write }, [order]);
  results.mockImplementation(() => {
    throw new Error('closed');
  });
  await vi.advanceTimersByTimeAsync(5000);
  expect(await giving).toEqual([{ id: 'a', result: undefined }]);
});
