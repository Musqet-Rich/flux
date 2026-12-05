import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { openDatabase } from '../open-database.ts';
import { openStores } from '../open-stores.ts';

// The supervisor reports every agent exit to the router it is given (`exited`, even a crash a
// nudge sequence carries on past, which logs no `ended`), and the routing wiring hands it on to
// delivery (ADR 0042 § 7, slice gap G32): over the real stores, a crash in a started wake turn
// fails it though the turn then ends cleanly.

const row = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

const setup = () => {
  const stores = openStores(openDatabase(':memory:'), '/r', '/tmp/flux-exits');
  const add = (session: string, extra: object): void => {
    stores.sessions.create({
      ...row,
      session,
      title: session,
      worktree: `/w/${session}`,
      ...extra,
    });
  };
  add('m', { manager: true, chain: true });
  add('c', { parent: 'm' });
  const emit = (event: FluxEvent): void => {
    stores.router.observe(event);
    stores.delivery.observe(event);
  };
  const target = {
    send: () => Promise.resolve(0),
    state: () => 'idle' as const,
    unconsumed: () => false,
    inFlight: () => ({ turn: [], queued: [] }),
  };
  stores.router.connect({ emit, chainGate: true });
  stores.delivery.connect({ emit, supervisor: () => target, chainGate: true });
  stores.inbox.add(
    { id: 'e1', manager: 'm', child: 'c', kind: 'done', waking: true, text: 'x' },
    () => {},
  );
  const append = (type: string, payload: unknown): void => {
    emit(stores.log.append('m', { type, payload } as never));
  };
  return { stores, append };
};

test.each([
  [false, ['queued', 1]],
  [true, ['delivered', 0]],
])('an exit (caused: %s) through the router reaches the wake in flight', (caused, after) => {
  const { stores, append } = setup();
  expect(stores.delivery.rideAlong('m')).not.toBeNull();
  append('turn.started', { provenance: ['operator', 'wake'] });
  stores.router.exited('m', caused);
  append('turn.ended', {});
  const e1 = stores.inbox.find('m', 'e1');
  expect([e1?.state, e1?.failures]).toEqual(after);
});
