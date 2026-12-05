import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { openDatabase } from './open-database.ts';
import { openStores } from './open-stores.ts';
import { sessionLifecycle } from './session-lifecycle.ts';

// ADR 0042 § 15 at the archive: the router's cascade runs once per archive, and the tree frames
// follow it. The router and the attention tracker are recorded; the rest is real.

const setup = () => {
  const stores = openStores(openDatabase(':memory:'), '/r', '/r/attachments');
  const calls: string[] = [];
  const record = (name: string) => (session?: string) => {
    calls.push(session === undefined ? name : `${name} ${session}`);
  };
  stores.sessions.create({
    session: 's1',
    title: 's1',
    repo: '/r',
    worktree: '/r/w/s1',
    branch: 'b',
    base: 'HEAD',
    harness: 'claude',
  });
  const ctx = {
    ...stores,
    asks: createAskRegistry(),
    closeSupervisor: () => Promise.resolve(),
    forgetAgentSession: () => {},
    router: { archived: record('archived'), forget: record('forget') },
    attention: { treeChanged: record('treeChanged') },
  } as unknown as Parameters<typeof sessionLifecycle.archive>[0];
  return { ctx, calls };
};

test('an archive runs the cascade and tells the tree; archiving it again does neither', async () => {
  const { ctx, calls } = setup();
  await sessionLifecycle.archive(ctx, { session: 's1' });
  await sessionLifecycle.archive(ctx, { session: 's1' });
  expect(calls).toEqual(['archived s1', 'treeChanged', 'forget s1', 'forget s1']);
});

test('of two overlapping archives only the first runs the cascade', async () => {
  const { ctx, calls } = setup();
  await Promise.all([
    sessionLifecycle.archive(ctx, { session: 's1' }),
    sessionLifecycle.archive(ctx, { session: 's1' }),
  ]);
  expect(calls.filter((c) => c === 'archived s1')).toEqual(['archived s1']);
});
