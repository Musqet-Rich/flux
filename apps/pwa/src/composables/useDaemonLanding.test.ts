import { effectScope, nextTick, reactive } from 'vue';
import { afterEach, expect, test, vi } from 'vitest';

import type { RouterHistory } from '../router/create-router.ts';
import { createRouter } from '../router/create-router.ts';
import type { TreeSession } from '../tree/tree-types.ts';
import { useDaemonLanding } from './useDaemonLanding.ts';

// A switch to another daemon lands on a session there once it answers: the one last open on it
// this visit if still live, else the tree's first row; only from the sessions screen.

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

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.useRealTimers();
});

// Starts with daemon `a` open and answered, on `path`; or, booting, with none open yet.
const app = (path: string, sessions: TreeSession[], booting = false) => {
  let at = path;
  const pushed: string[] = [];
  const history: RouterHistory = {
    location: () => ({ pathname: at, search: '' }),
    push: (p) => {
      at = p;
      pushed.push(p);
    },
    replace: (p) => {
      at = p;
    },
    listen: () => {},
  };
  const router = createRouter(history);
  const state = reactive<{
    activeDaemon: string | null;
    daemon: string | null;
    sessions: TreeSession[];
  }>(
    booting
      ? { activeDaemon: null, daemon: null, sessions }
      : { activeDaemon: 'a', daemon: 'A', sessions },
  );
  const scope = effectScope();
  scope.run(() => {
    useDaemonLanding(state, router);
  });
  stops.push(() => {
    scope.stop();
  });
  // A switch as the store makes it: let go (nothing open), open `id` with its stashed list (none
  // the first time), and later its hello answers with `list`.
  const switchTo = (id: string, stashed: TreeSession[] = []): void => {
    state.activeDaemon = null;
    state.daemon = null;
    state.sessions = [];
    state.activeDaemon = id;
    state.sessions = stashed;
  };
  const answer = async (list: TreeSession[]): Promise<void> => {
    state.daemon = state.activeDaemon?.toUpperCase() ?? null;
    state.sessions = list;
    await nextTick();
  };
  return { router, state, switchTo, answer, path: () => at, pushed };
};

const fleet = [s('flat'), s('fm', { chain: true }), s('cap', { parent: 'fm' })];

test('a switch goes to the sessions screen at once, then to the first row once the daemon answers', async () => {
  const a = app('/s/x', [s('x')]);
  a.switchTo('b');
  expect(a.router.current.route).toEqual({ name: 'sessions' });
  await nextTick();
  expect(a.router.current.route).toEqual({ name: 'sessions' });
  await a.answer(fleet);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'fm' });
  // Replaced: Back skips the empty list.
  expect(a.pushed).toEqual(['/']);
});

test('with no field marshal the first row is the first session listed', async () => {
  const a = app('/s/x', [s('x')]);
  a.switchTo('b');
  await a.answer([s('old', { archived: true }), s('one'), s('two')]);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'one' });
});

test('switching back restores the session last open there, from any of its screens', async () => {
  const a = app('/s/x/changes', [s('w'), s('x')]);
  a.switchTo('b');
  await a.answer(fleet);
  a.router.go({ name: 'session', session: 'cap' });
  a.switchTo('a', [s('w'), s('x')]);
  await a.answer([s('w'), s('x')]);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'x' });
  a.switchTo('b', fleet);
  await a.answer(fleet);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'cap' });
});

test('a remembered session that is gone or archived falls back to the first row', async () => {
  const a = app('/s/x', [s('w'), s('x')]);
  a.switchTo('b');
  await a.answer(fleet);
  a.switchTo('a');
  await a.answer([s('w'), s('x', { archived: true })]);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'w' });
  a.router.go({ name: 'session', session: 'w' });
  a.switchTo('b');
  await a.answer([s('only')]);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'only' });
});

test('a notification routed after the switch, or a move before the answer, is left alone', async () => {
  const a = app('/s/x', [s('x')]);
  a.switchTo('b');
  a.router.go({ name: 'session', session: 'flat' });
  await a.answer(fleet);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'flat' });
  const b = app('/s/x', [s('x')]);
  b.switchTo('b');
  b.router.go({ name: 'settings' });
  b.router.go({ name: 'sessions' });
  await b.answer(fleet);
  expect(b.router.current.route).toEqual({ name: 'sessions' });
});

test('an empty daemon, or one that never answers, stays on the sessions screen', async () => {
  const a = app('/s/x', [s('x')]);
  a.switchTo('b', fleet);
  await nextTick();
  expect(a.router.current.route).toEqual({ name: 'sessions' });
  a.switchTo('c');
  await a.answer([]);
  expect(a.router.current.route).toEqual({ name: 'sessions' });
});

test('a second switch before the first answers lands only on the second', async () => {
  const a = app('/s/x', [s('x')]);
  a.switchTo('b');
  a.switchTo('c');
  await a.answer([s('c1')]);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'c1' });
  // A later reconnect's hello on the same daemon moves nothing.
  a.router.go({ name: 'sessions' });
  await a.answer([s('c1'), s('c2')]);
  expect(a.router.current.route).toEqual({ name: 'sessions' });
});

test('the first daemon opened (boot) is left to the launch', async () => {
  const a = app('/', [], true);
  a.switchTo('a');
  await a.answer(fleet);
  expect(a.router.current.route).toEqual({ name: 'sessions' });
  expect(a.pushed).toEqual([]);
});

test('a session opened at boot is the one restored after a switch away and back', async () => {
  const a = app('/s/x', [], true);
  a.switchTo('a');
  await a.answer([s('w'), s('x')]);
  a.switchTo('b');
  await a.answer(fleet);
  a.switchTo('a');
  await a.answer([s('w'), s('x')]);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'x' });
});

test("Back onto the last daemon's session does not stand for this one's", async () => {
  const a = app('/s/x', [s('x')]);
  a.switchTo('b');
  await a.answer(fleet);
  a.router.go({ name: 'session', session: 'cap' });
  // Back across the switch: a's old address, b still open.
  a.router.go({ name: 'session', session: 'x' });
  a.switchTo('a');
  await a.answer([s('x')]);
  a.switchTo('b');
  await a.answer(fleet);
  expect(a.router.current.route).toEqual({ name: 'session', session: 'fm' });
});

test('an answer that comes long after the switch moves nothing', async () => {
  vi.useFakeTimers();
  const a = app('/s/x', [s('x')]);
  a.switchTo('b');
  vi.advanceTimersByTime(10_001);
  await a.answer(fleet);
  expect(a.router.current.route).toEqual({ name: 'sessions' });
});
