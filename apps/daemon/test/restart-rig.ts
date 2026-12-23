import type { PushMessage } from '../src/create-notifier.ts';
import { restartPause } from '../src/delivery/restart-pause.ts';
import type { RestartFacts } from '../src/delivery/settle-restart.ts';
import { settleRestart } from '../src/delivery/settle-restart.ts';
import type { DeliveryHarness } from './delivery-harness.ts';
import { deliveryHarness } from './delivery-harness.ts';

// A start's routing work (ADR 0042 § 12) over the delivery harness's real stores: `settle` runs
// it as a start does, its entry ids `r1`, `r2`, …, and keeps what it pushed; `midWake` is a
// daemon stopped with a wake carrying `e1` in flight.

export interface Run {
  pushes: PushMessage[];
  // The sessions given a `restarted` entry (ADR 0048 tells them not to resume), and those whose
  // managers hear how they resume.
  restarted: string[];
  resuming: string[];
}

const settle = (h: DeliveryHarness, facts: Partial<RestartFacts>): Run => {
  const run: Run = { pushes: [], restarted: [], resuming: [] };
  // Ids go on from an earlier start's.
  let n = h.entries().filter((e) => /^r\d+$/u.test(e.id)).length;
  const restart = settleRestart({
    ...h,
    settings: { get: () => h.flux, getRouting: () => h.routing.on },
    pause: restartPause(h.db),
    newId: () => {
      n += 1;
      return `r${String(n)}`;
    },
  });
  const all = { selfUpdate: false, interrupted: [], stopped: [], held: [] };
  const at = { ...all, now: new Date(h.now()), ...facts };
  const told = restart(at, (message) => {
    run.pushes.push(message);
    return Promise.resolve();
  });
  return { ...run, ...told };
};

const midWake = (): DeliveryHarness => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  return h.restart();
};

const heldPush: PushMessage = {
  session: 'c',
  type: 'restarted',
  summary: 'Flux restarted; these held messages were not delivered: your message to Builder.',
};

export const restartRig = {
  settle,
  midWake,
  heldPush,
  paused: (h: DeliveryHarness): boolean => restartPause(h.db).paused(),
  kinds: (h: DeliveryHarness): unknown[][] =>
    h.entries().map((e) => [e.id, e.kind, e.waking, e.state]),
};
