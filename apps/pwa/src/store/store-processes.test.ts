import type { ProcessEntry } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import { ClientError } from '../client/client-error.ts';

// The Processes tab's data (ADR 0063 § 14, process-actions.ts): `process.list` reads a session's
// list once, the live `process` frame restates it whole from then on, `process.stop` drops the
// row once the box says the process is gone, and a daemon without the registry reads as `none`.

const dev: ProcessEntry = { pid: 4242, command: 'pnpm dev', started: '2026-12-21T10:00:00Z' };
const watcher: ProcessEntry = {
  pid: 4300,
  command: 'tsc --watch',
  started: '2026-12-21T10:05:00Z',
};

test('a list read, then frames restate it whole, with or without an open log', async () => {
  const box = await pairedStore([], { 'process.list': () => ({ processes: [dev] }) });
  const { store, relay } = box;
  await store.refreshProcesses('s1');
  expect(box.calls('process.list')).toEqual([{ session: 's1' }]);
  expect(store.state.processes['s1']).toEqual([dev]);
  await relay.ephemeral({ type: 'process', session: 's1', processes: [dev, watcher] });
  await until(() => store.state.processes['s1']?.length === 2);
  await relay.ephemeral({ type: 'process', session: 's1', processes: [watcher] });
  await until(() => store.state.processes['s1']?.length === 1);
  expect(store.state.processes['s1']).toEqual([watcher]);
  // An archive or a delete sends the empty list.
  await relay.ephemeral({ type: 'process', session: 's1', processes: [] });
  await until(() => store.state.processes['s1']?.length === 0);
  store.stop();
});

test('a daemon without the registry answers not_found: none, and no error shown', async () => {
  const box = await pairedStore();
  await box.store.refreshProcesses('s1');
  expect(box.store.state.processes['s1']).toBe('none');
  expect(box.store.state.error).toBeNull();
  box.store.stop();
});

test('not_found for a session the list does not know (deleted) reads as none running', async () => {
  const box = await pairedStore();
  await box.store.refreshProcesses('gone');
  expect(box.store.state.processes['gone']).toEqual([]);
  box.store.stop();
});

test('another failure keeps the list already shown', async () => {
  const box = await pairedStore([], { 'process.list': () => ({ processes: [dev] }) });
  await box.store.refreshProcesses('s1');
  box.relay.refuseCall('process.list', 'internal');
  await box.store.refreshProcesses('s1');
  expect(box.store.state.processes['s1']).toEqual([dev]);
  box.store.stop();
});

test('a stop sends one call and drops the row once the box answers', async () => {
  const box = await pairedStore([], {
    'process.list': () => ({ processes: [dev, watcher] }),
    'process.stop': () => ({}),
  });
  await box.store.refreshProcesses('s1');
  expect(await box.store.stopProcess('s1', dev.pid)).toBe(true);
  expect(box.calls('process.stop')).toEqual([{ session: 's1', pid: dev.pid }]);
  expect(box.store.state.processes['s1']).toEqual([watcher]);
  box.store.stop();
});

test('a refused stop keeps the row and shows why', async () => {
  const box = await pairedStore([], {
    'process.list': () => ({ processes: [dev] }),
    'process.stop': () => {
      throw new ClientError('not_found', 'no such process');
    },
  });
  await box.store.refreshProcesses('s1');
  expect(await box.store.stopProcess('s1', dev.pid)).toBe(false);
  expect(box.store.state.processes['s1']).toEqual([dev]);
  expect(box.store.state.error?.message).toContain('no such process');
  box.store.stop();
});
