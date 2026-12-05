import { chainGate } from '../chain-gate.ts';

// Whether the box routes at all (ADR 0042 § 15). `open`: the chain gate is, so a tree exists and
// § 15's archive and detach rules apply. `on`: it is, and the operator has not set `routing: off`.
// The router reads nothing while `on` is false; delivery (§ 7) should check it too before starting
// a wake, so nothing queued before the switch is delivered after it.
export const routingGate: {
  open: (gate: { chainGate?: boolean }) => boolean;
  on: (gate: { chainGate?: boolean }, settings: { getRouting: () => boolean }) => boolean;
} = {
  open: (gate) => chainGate.open(gate),
  on: (gate, settings) => chainGate.open(gate) && settings.getRouting(),
};
