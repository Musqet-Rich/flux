import type { DatabaseSync } from 'node:sqlite';

import type { FluxEvent } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import { stormBreaker } from './storm-breaker.ts';
import type { SidesOptions } from './storm-sides.ts';
import { stormSides } from './storm-sides.ts';

// Storms and runaway cost (ADR 0042 § 11), for delivery (create-delivery.ts), which calls it only
// with the chain gate open: a manager's breaker (storm-breaker.ts), with what it does outside
// (storm-sides.ts). A batch slot passed while not `live` (the gate open and routing on) is skipped.
// A child's own storm limit is the next slice's.

export interface StormsOptions extends Pick<
  SidesOptions,
  'log' | 'sessions' | 'inbox' | 'settings'
> {
  db: DatabaseSync;
}

// Delivery's side, given once it has its sinks.
export interface StormEdges {
  emit: (event: FluxEvent) => void;
  push: (message: PushMessage) => boolean;
  live: () => boolean;
  // A breaker tripped or reset: the tree rows' chips may have moved.
  changed: () => void;
}

export interface Storms {
  connect: (edges: StormEdges) => void;
  // A paced wake is about to go: false when the breaker trips instead (§ 11).
  admit: (manager: string) => boolean;
  // The admitted wake was refused before it was sent (`conflict`): it is not counted.
  unadmit: (manager: string) => void;
  paused: (manager: string) => boolean;
  // The operator sent to the manager: a tripped breaker resets.
  reset: (manager: string) => void;
  stop: () => void;
}

type Clock = Pick<Parameters<typeof stormBreaker>[0], 'now' | 'schedule'>;

const nothing: StormEdges = {
  emit: () => {},
  push: () => false,
  live: () => false,
  changed: () => {},
};

export const createStorms = (options: StormsOptions & Clock): Storms => {
  const held = { edges: nothing };
  const sides = stormSides({
    ...options,
    emit: (event) => {
      held.edges.emit(event);
    },
    push: (message) => held.edges.push(message),
  });
  const breaker = stormBreaker({
    db: options.db,
    now: options.now,
    schedule: options.schedule,
    tripped: (manager) => {
      sides.managerTripped(manager);
      held.edges.changed();
    },
    batch: (manager) => {
      if (held.edges.live()) sides.batch(manager);
    },
  });
  return {
    connect: (given) => {
      held.edges = given;
      breaker.resume();
    },
    // A fault in the breaker is logged, never thrown into delivery's timer; the wake goes unless
    // the breaker got as far as tripping.
    admit: (manager) => {
      try {
        return breaker.admit(manager);
      } catch (error) {
        console.error(`flux daemon: session ${manager}: breaker failed: ${String(error)}`);
        return !breaker.paused(manager);
      }
    },
    unadmit: breaker.unadmit,
    paused: breaker.paused,
    reset: (manager) => {
      if (breaker.reset(manager)) held.edges.changed();
    },
    stop: breaker.stop,
  };
};
