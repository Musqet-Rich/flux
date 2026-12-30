// @full-writes
import { expect, test } from 'vitest';

import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { Draft } from '../log/log-store.ts';

const OTHER = 'other-box'.padEnd(22, '_');

const deletion = (session: string): Draft => ({
  kind: 'session.deleted',
  session,
  body: { deleted: true },
});

test('what waits in one that another box has taken over is left as it is', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  const second = box.send(session, 'second');
  await gave(1);
  const { log } = box.store;
  const body = { box: OTHER, how: 'taken', position: { log, seq: box.store.last(log) } } as const;
  box.store.append([deletion(session), { kind: 'session.owner', session, term: 2, body }]);
  tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  box.sessions.look();
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'waiting' }]);
  expect(box.bodies('queue', session).filter(({ status }) => status === 'held')).toEqual([]);
  expect(box.troubles).toEqual([]);
});

test('what waits does not start, not even while it cannot be written that it is held', async () => {
  const { agent, given, gave, tell } = handAgent();
  const disk = fullDisk((kinds) => kinds.every((kind) => kind === 'queue'));
  const box = await runningBox(agent, { around: disk.around });
  const { session, id } = box.open('hello');
  const second = box.send(session, 'second');
  await gave(1);
  box.store.append([deletion(session)]);
  tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  expect(box.troubles).toHaveLength(1);
  expect(box.bodies('msg.user', session)).toHaveLength(1);
  disk.full = false;
  box.sessions.look();
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
  expect(given).toHaveLength(1);
});

test('a look at a deleted session in which nothing waits writes nothing', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  box.store.append([deletion(session)]);
  tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  await box.sessions.close();
  expect(box.live).not.toContainEqual({ topic: 'entries', data: { entries: [] } });
});

test('its background work is ended with its agent, and not shown any longer', async () => {
  const { agent, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  const work = [{ id: '00000000-0000-4000-8000-000000000001', description: 'Tests' }];
  tell({ kind: 'turn-opened', by: 'message' }, { kind: 'background', work }, ended([id]));
  expect(box.state(session)?.background).toHaveLength(1);
  box.store.append([deletion(session)]);
  box.sessions.look();
  expect(box.state(session)?.background).toBeNull();
});
