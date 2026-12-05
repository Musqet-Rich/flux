import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import type { FluxEvent } from '@flux/protocol';

import type { PushMessage } from '../create-notifier.ts';
import type { InboxEntry } from '../routing/inbox-entry.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { stormBreaker } from './storm-breaker.ts';
import { stormChild } from './storm-child.ts';
import type { SidesOptions } from './storm-sides.ts';
import { stormSides } from './storm-sides.ts';

// Storms and runaway cost (ADR 0042 § 11), for delivery (create-delivery.ts), which calls it only
// with the chain gate open: a child's storm (storm-child.ts) and a manager's breaker
// (storm-breaker.ts), with what they do outside (storm-sides.ts). A storm's timers act only while
// `live` (the gate open and routing on); a batch slot passed while not live is skipped.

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
  // Delivery looks at the manager's inbox again.
  poke: (manager: string) => void;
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
  // An entry about `child` went to `manager`'s inbox.
  routed: (child: string, manager: string, entryId: string) => void;
  delivered: (entries: readonly InboxEntry[]) => void;
  // Entries a storm demoted wait in the manager's inbox, and their window has ended: they flush.
  flushDue: (manager: string) => boolean;
  // A delivery or ride took the manager's queued entries.
  flushed: (manager: string) => void;
  stop: () => void;
}

type Clock = Pick<Parameters<typeof stormBreaker>[0], 'now' | 'schedule'>;

type Options = StormsOptions & Clock;

// The edges in force: none until delivery connects.
interface Held {
  edges: StormEdges;
}

const nothing: StormEdges = {
  emit: () => {},
  push: () => false,
  poke: () => {},
  live: () => false,
  changed: () => {},
};

// A timer's or an event's work, only while live.
const whenLive =
  (held: Held) =>
  <A extends unknown[]>(run: (...args: A) => void) =>
  (...args: A): void => {
    if (held.edges.live()) run(...args);
  };

const sidesOf = (options: Options, held: Held) =>
  stormSides({
    ...options,
    tree: () => treeIndex(options.sessions),
    emit: (event) => {
      held.edges.emit(event);
    },
    push: (message) => held.edges.push(message),
    newId: () => randomBytes(4).toString('hex'),
  });

const partsOf = (options: Options, held: Held, flush: Set<string>) => {
  const sides = sidesOf(options, held);
  const { now, schedule } = options;
  const breaker = stormBreaker({
    db: options.db,
    now,
    schedule,
    tripped: (manager) => {
      sides.managerTripped(manager);
      held.edges.changed();
    },
    batch: whenLive(held)(sides.batch),
  });
  const child = stormChild({
    inbox: options.inbox,
    now,
    schedule,
    tripped: sides.childTripped,
    escalate: sides.ask,
    ended: (managers) => {
      for (const m of managers) flush.add(m);
      for (const m of managers) held.edges.poke(m);
    },
  });
  return { breaker, child };
};

export const createStorms = (options: Options): Storms => {
  const held: Held = { edges: nothing };
  const flush = new Set<string>();
  const { breaker, child } = partsOf(options, held, flush);
  const live = whenLive(held);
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
    routed: live(child.routed),
    delivered: live(child.delivered),
    flushDue: (manager) =>
      flush.has(manager) && options.inbox.entries(manager, ['queued']).length > 0,
    flushed: (manager) => {
      flush.delete(manager);
    },
    stop: () => {
      breaker.stop();
      child.stop();
    },
  };
};
