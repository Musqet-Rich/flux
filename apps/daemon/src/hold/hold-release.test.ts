import type { FluxEvent } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { createTreeHandlers } from '../create-tree-handlers.ts';
import type { HandlerContext } from '../handler-context.ts';
import { openDatabase } from '../open-database.ts';
import { openStores } from '../open-stores.ts';

// `sessions.release` on a held manager over the real stores and the real routing wiring
// (routing/open-routing.ts): the hold goes, its owed note is written, the tripped breaker
// clears, and the hold's end lets delivery send the wake it held back (ADR 0042 §§ 5, 7, 11).

const row = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

afterEach(() => {
  vi.useRealTimers();
});

const setup = () => {
  const db = openDatabase(':memory:');
  const stores = openStores(db, '/r', '/tmp/flux-hold-release');
  const add = (session: string, extra: object): void => {
    stores.sessions.create({
      ...row,
      session,
      title: session,
      worktree: `/w/${session}`,
      ...extra,
    });
  };
  add('fm', { manager: true, chain: true });
  add('g', { manager: true, chain: true, parent: 'fm' });
  add('c', { parent: 'g' });
  const sent: string[] = [];
  const emit = (event: FluxEvent): void => {
    stores.holds.observe(event);
    stores.router.observe(event);
    stores.delivery.observe(event);
  };
  // Each manager's supervisor at its edge; only `g`'s wakes are kept.
  const target = (session: string) => ({
    send: (text: string) => {
      if (session === 'g') sent.push(text);
      return Promise.resolve(
        stores.log.append(session, { type: 'msg.user', payload: { text } }).seq,
      );
    },
    state: () => 'idle' as const,
    unconsumed: () => false,
    inFlight: () => ({ turn: [], queued: [] }),
  });
  stores.router.connect({ emit, chainGate: true });
  stores.delivery.connect({ emit, supervisor: (r) => target(r.session), chainGate: true });
  stores.holds.connect({ push: () => Promise.resolve(), chainGate: true });
  const append = (session: string, type: string, payload: unknown): void => {
    emit(stores.log.append(session, { type, payload } as never));
  };
  const ctx = { ...stores, chainGate: true } as unknown as HandlerContext;
  return { db, stores, sent, append, release: createTreeHandlers(ctx)['sessions.release'] };
};

test('release ends the hold, notes its manager, clears the breaker, and the held wake goes', async () => {
  vi.useFakeTimers();
  const { db, stores, sent, append, release } = setup();
  append('g', 'turn.started', { provenance: ['manager:fm'] });
  stores.holds.interrupted('g');
  append('g', 'turn.ended', {});
  append('g', 'session.state', { state: 'idle' });
  db.prepare('UPDATE sessions SET breaker = ? WHERE session = ?').run(
    new Date().toISOString(),
    'g',
  );
  stores.router.note('c', [{ manager: 'g', kind: 'note', waking: true, text: 'c is done' }]);
  vi.advanceTimersByTime(10 * 60_000);
  expect(sent).toEqual([]);
  await release({ session: 'g' }, {} as never);
  const breaker = db.prepare('SELECT breaker FROM sessions WHERE session = ?').get('g');
  expect([stores.holds.held('g'), breaker]).toEqual([false, { breaker: null }]);
  expect(stores.inbox.entries('fm', ['queued']).map((e) => e.text)).toEqual([
    'operator hold ended: released by operator; you may act on it again',
  ]);
  vi.advanceTimersByTime(4999);
  expect(sent).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(sent).toHaveLength(1);
});
