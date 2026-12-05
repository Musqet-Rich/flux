import { effectScope, nextTick, reactive } from 'vue';
import { expect, test } from 'vitest';

import type { ConnectionStatus } from '../client/create-connection.ts';
import { useWhenConnected } from './useWhenConnected.ts';

// A view's box fetch waits for the link, and runs again after a reconnect.

const mount = (initial: ConnectionStatus) => {
  const link = reactive<{ status: ConnectionStatus }>({ status: initial });
  const runs: ConnectionStatus[] = [];
  const scope = effectScope();
  scope.run(() => {
    useWhenConnected(
      () => link.status,
      () => {
        runs.push(link.status);
      },
    );
  });
  const become = async (status: ConnectionStatus): Promise<void> => {
    link.status = status;
    await nextTick();
  };
  const stop = (): void => {
    scope.stop();
  };
  return { runs, become, stop };
};

test('an open link fetches at once', () => {
  const view = mount('connected');
  expect(view.runs).toHaveLength(1);
  view.stop();
});

test('a view opened from a reload fetches when the link comes up, not before', async () => {
  const view = mount('stopped');
  await view.become('connecting');
  expect(view.runs).toHaveLength(0);
  await view.become('connected');
  expect(view.runs).toEqual(['connected']);
  view.stop();
});

test('a reconnect fetches again; a closed view does not', async () => {
  const view = mount('connected');
  await view.become('no_host');
  await view.become('connected');
  expect(view.runs).toHaveLength(2);
  view.stop();
  await view.become('connecting');
  await view.become('connected');
  expect(view.runs).toHaveLength(2);
});
