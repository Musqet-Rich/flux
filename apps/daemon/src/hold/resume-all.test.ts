import { expect, test } from 'vitest';

import { createTreeHandlers } from '../create-tree-handlers.ts';
import type { HandlerContext } from '../handler-context.ts';
import { openDatabase } from '../open-database.ts';
import { openStores } from '../open-stores.ts';

// "Resume all" (`sessions.release` with no session, ADR 0042 §§ 12, 17) over the real stores and
// routing wiring: it lifts the deliveries pause a restart set, even with every `chain` manager
// `down`, and moves the managers' chips.

const row = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

const setup = () => {
  const db = openDatabase(':memory:');
  const stores = openStores(db, '/r', '/tmp/flux-resume-all');
  stores.sessions.create({
    ...row,
    session: 'm',
    title: 'm',
    worktree: '/w/m',
    manager: true,
    chain: true,
  });
  const changed = { count: 0 };
  const target = {
    send: () => Promise.resolve(0),
    state: () => 'idle' as const,
    unconsumed: () => false,
    inFlight: () => ({ turn: [], queued: [] }),
  };
  const treeChanged = (): void => {
    changed.count += 1;
  };
  stores.delivery.connect({
    emit: () => {},
    supervisor: () => target,
    treeChanged,
    chainGate: true,
  });
  const ctx = { ...stores, chainGate: true } as unknown as HandlerContext;
  return { db, stores, changed, release: createTreeHandlers(ctx)['sessions.release'] };
};

test('resume all lifts the deliveries pause, even with every manager down', async () => {
  const { db, stores, changed, release } = setup();
  stores.pause.pause(new Date());
  db.exec("UPDATE sessions SET down = 1 WHERE session = 'm'");
  expect(stores.sessions.get('m').down).toBe(true);
  await release({}, {} as never);
  expect(stores.pause.paused()).toBe(false);
  expect(changed.count).toBe(1);
});

test('releasing one session leaves the pause set', async () => {
  const { stores, release } = setup();
  stores.pause.pause(new Date());
  await release({ session: 'm' }, {} as never);
  expect(stores.pause.paused()).toBe(true);
});
