import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// § 6's late completion across a daemon restart (ADR 0042 § 12): a general's last judged turn is
// kept in its routing marks, so the start judges it again. Tree: fm > g, g2; g > c, c2.

const { done } = quietRig;

const kinds = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.state]);

// g reported progress as a digest while c still worked; then the daemon stopped, closing every
// agent, and the next start settled c to idle without the router seeing it (settle-orphans.ts).
const stoppedMidCampaign = (): RouterHarness => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g', { provenance: ['wake'], notifies: done });
  t.router.closed('c');
  t.router.closed('g');
  t.sessions.setState('c', 'idle');
  return t;
};

test('a general’s turn from before a restart is judged at the start, once', () => {
  const t = stoppedMidCampaign();
  expect(kinds(t, 'fm')).toEqual([['g', 'done', false, 'queued']]);
  t.router.started();
  expect(kinds(t, 'fm')).toEqual([
    ['g', 'done', false, 'superseded'],
    ['g', 'done', true, 'queued'],
  ]);
  t.router.started();
  expect(t.entries('fm')).toHaveLength(2);
});

test('an archived general’s record goes with it', () => {
  const t = stoppedMidCampaign();
  t.router.archived('g');
  t.router.started();
  expect(t.entries('fm').filter((e) => e.waking)).toEqual([]);
});
