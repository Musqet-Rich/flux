import { expect, test } from 'vitest';

import { routerHarness } from '../../test/router-harness.ts';

// An archive or unarchive (`router.forget`) frees what the router held of the session in memory,
// as a close does (slice gap G9): a turn it had half seen is never routed. Tree: fm > g > c.

test('a captain’s open turn is routed at its end', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g'], writes: [t.from('g', 'go')], end: 'open' });
  t.finish('c');
  expect(t.routed('c')).toHaveLength(1);
});

test('after forget, the turn it had half seen routes nothing', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['manager:g'], writes: [t.from('g', 'go')], end: 'open' });
  t.router.forget('c');
  t.finish('c');
  expect(t.routed('c')).toEqual([]);
});
