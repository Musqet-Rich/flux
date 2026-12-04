import { effectScope, nextTick, reactive } from 'vue';
import { expect, test } from 'vitest';

import type { RouterHistory } from '../router/create-router.ts';
import { createRouter } from '../router/create-router.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import { useLaunchHome } from './useLaunchHome.ts';

// Launch opens Home, the field marshal (ADR 0042 § 17), once, from the sessions screen only.

const s = (session: string, extra: Partial<TreeSession> = {}): TreeSession => ({
  session,
  title: session,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 1,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: 't',
  ...extra,
});

const launch = (path: string) => {
  let at = path;
  const history: RouterHistory = {
    location: () => ({ pathname: at, search: '' }),
    push: (p) => {
      at = p;
    },
    replace: (p) => {
      at = p;
    },
    listen: () => {},
  };
  const router = createRouter(history);
  const list = reactive<{ sessions: TreeSession[] | null }>({ sessions: null });
  const scope = effectScope();
  scope.run(() => {
    useLaunchHome(() => list.sessions, router);
  });
  const arrive = async (sessions: TreeSession[]): Promise<void> => {
    list.sessions = sessions;
    await nextTick();
  };
  const stop = (): void => {
    scope.stop();
  };
  return { router, arrive, path: () => at, stop };
};

const fleet = [s('flat'), s('fm', { chain: true })];

test('the first list from the sessions screen opens the field marshal, replacing the list', async () => {
  const app = launch('/');
  await app.arrive(fleet);
  expect(app.router.current.route).toEqual({ name: 'session', session: 'fm' });
  expect(app.path()).toBe('/s/fm');
  app.stop();
});

test('a first hello with no field marshal, even an empty one, settles it: a later one moves nothing', async () => {
  const app = launch('/');
  await app.arrive([s('flat')]);
  expect(app.router.current.route).toEqual({ name: 'sessions' });
  await app.arrive(fleet);
  expect(app.router.current.route).toEqual({ name: 'sessions' });
  app.stop();
  const empty = launch('/');
  await empty.arrive([]);
  await empty.arrive(fleet);
  expect(empty.router.current.route).toEqual({ name: 'sessions' });
  empty.stop();
});

test('a launch onto a session, or a move before the list arrives, is left alone', async () => {
  const onto = launch('/s/flat');
  await onto.arrive(fleet);
  expect(onto.router.current.route).toEqual({ name: 'session', session: 'flat' });
  onto.stop();
  const moved = launch('/');
  moved.router.go({ name: 'new' });
  await nextTick();
  moved.router.go({ name: 'sessions' });
  await moved.arrive(fleet);
  expect(moved.router.current.route).toEqual({ name: 'sessions' });
  moved.stop();
});
