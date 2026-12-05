import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { openDatabase } from '../open-database.ts';
import { openStores } from '../open-stores.ts';

// The operator hold wired into the routing core (ADR 0042 § 5, routing/open-routing.ts), over the
// real stores: the quiet test reads the hold, so a held captain raises no `idle`; its end writes the
// owed note through the router and rechecks the idle lane; an interrupt's hold is the `held` chip.

const row = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

const setup = () => {
  const stores = openStores(openDatabase(':memory:'), '/r', '/tmp/flux-hold-routing');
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
  const emit = (event: FluxEvent): void => {
    stores.holds.observe(event);
    stores.router.observe(event);
    stores.attention.observe(event);
  };
  stores.router.connect({ emit, chainGate: true });
  stores.attention.connect({ emitEphemeral: () => {}, chainGate: true });
  stores.holds.connect({ push: () => Promise.resolve(), chainGate: true });
  const append = (session: string, type: string, payload: unknown): void => {
    emit(stores.log.append(session, { type, payload } as never));
  };
  return { stores, append };
};

test("a held captain's turn raises no idle; the hold's end notes its manager, then the idle", () => {
  const { stores, append } = setup();
  const { seq } = stores.log.append('c', { type: 'msg.user', payload: { text: 'build it' } });
  stores.reports.recordSend('c', seq, { manager: 'g', report: 'each' });
  stores.sessions.setState('c', 'running');
  append('c', 'session.state', { state: 'running' });
  append('c', 'turn.started', { provenance: ['manager:g'] });
  stores.holds.interrupted('c');
  const chip = stores.sessions.list().find((s) => s.session === 'c')?.attention;
  append('c', 'notify', { level: 'done', summary: 'status: built / needs: none / next: wait' });
  append('c', 'turn.ended', {});
  stores.sessions.setState('c', 'idle');
  append('c', 'session.state', { state: 'idle' });
  stores.holds.release('c');
  const entries = stores.inbox.entries('g', ['queued']);
  expect([chip, entries.map((e) => [e.kind, e.waking])]).toEqual([
    'held',
    [
      ['done', true],
      ['note', true],
      ['idle', true],
    ],
  ]);
  expect(entries[1]?.text).toBe(
    'operator hold ended: released by operator; you may act on it again',
  );
});
