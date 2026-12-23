import type { RpcMethods } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import { ClientError } from '../client/client-error.ts';

// A message carries every comment still pending on the box, whatever this device has read so
// far: a send that did not wait for the log would leave them behind without a word.

const comment = {
  commentId: 'c1',
  ref: { path: 'a.ts', rev: 'worktree' },
  text: 'rename this',
};

const event = (seq: number, type: string, payload: unknown) => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});

const log = [event(1, 'msg.user', { text: 'go' }), event(2, 'comment.added', comment)];

const page = (since: number): RpcMethods['events.sync']['result'] => ({
  events: log.filter((e) => e.seq === since + 1),
  complete: since + 1 >= log.length,
});

test('a send while the first sync is still running waits for the comments it brings', async () => {
  const { store, calls } = await pairedStore([], {
    'events.sync': (p) => page(p.since),
    'agent.send': () => ({ seq: 3 }),
  });
  const opening = store.open('s1');
  await until(() => calls('events.sync').length === 1);
  expect(await store.send('s1', 'please')).toBe(true);
  expect(calls('agent.send')).toEqual([{ session: 's1', text: 'please', commentIds: ['c1'] }]);
  await opening;
  store.stop();
});

test('a send to a session not opened here reads its log first', async () => {
  const { store, calls } = await pairedStore([], {
    'events.sync': (p) => page(p.since),
    'agent.send': () => ({ seq: 3 }),
  });
  expect(await store.send('s1', 'please')).toBe(true);
  expect(calls('agent.send')).toEqual([{ session: 's1', text: 'please', commentIds: ['c1'] }]);
  store.stop();
});

test('a send whose log cannot be read is not made, and the draft stays', async () => {
  const { store, calls } = await pairedStore([], {
    'events.sync': () => {
      throw new ClientError('internal', 'no log');
    },
    'agent.send': () => ({ seq: 3 }),
  });
  store.composer('s1').text = 'please';
  expect(await store.send('s1', 'please')).toBe(false);
  expect(calls('agent.send')).toEqual([]);
  expect(store.composer('s1').text).toBe('please');
  expect(store.state.error?.message).toContain('no log');
  store.stop();
});
