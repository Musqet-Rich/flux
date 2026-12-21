import { DaemonError } from '../src/daemon-error.ts';
import type { RouterHarness } from './router-harness.ts';

// § 4's quiet test driven by hand (ADR 0042): a clock the test moves and a hold it sets, for the
// router harness (§ 6's digest flush ages entries by the clock). Tree as the router harness:
// fm > g, g2; g > c, c2.

const minute = 60_000;

const create = () => {
  // `broken`: the hold check throws, as any routing fault might.
  const c = { t: 0, held: new Set<string>(), broken: false };
  const held = (s: string): boolean => {
    if (c.broken) throw new DaemonError('internal', 'hold store unreadable');
    return c.held.has(s);
  };
  const options = { now: () => c.t, held };
  return {
    c,
    options,
    advance: (ms: number): void => {
      c.t += ms;
    },
  };
};

// A turn `g` sent.
const fromG = (t: RouterHarness) => ({
  provenance: ['manager:g'],
  writes: [t.from('g', 'build it')],
});

export const quietRig: { create: typeof create; fromG: typeof fromG; minute: number } = {
  create,
  fromG,
  minute,
};
