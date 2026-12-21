import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0063 § 5.2 and § 7: owning a PR (a `pr_watch` row) is no excuse for silence. A subscribed
// session's turn that ends with no report still wakes its manager, since the PR may never change
// again (CI done, a review waited on) and only the manager would notice the stall. Tree: fm > g,
// g2; g > c, c2.

const { fromG } = quietRig;

test("the daemon's router wakes the manager on a subscribed session's silent turn", () => {
  const t = routerHarness(true, {}, true);
  t.subscribe('c', 7);
  t.turn('c', fromG(t));
  expect(t.entries('g').map((e) => [e.child, e.kind, e.waking])).toEqual([['c', 'stopped', true]]);
});
