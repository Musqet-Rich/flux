import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import type { FluxEvent } from '@flux/protocol';

import type { InboxEntry } from '../routing/inbox-entry.ts';
import { treeIndex } from '../tree/tree-index.ts';
import type { Escalation, EscalationEdges, EscalationOptions } from './create-escalation.ts';
import { createEscalation } from './create-escalation.ts';
import { stormBreaker } from './storm-breaker.ts';
import { stormChild } from './storm-child.ts';
import type { SidesOptions } from './storm-sides.ts';
import { stormSides } from './storm-sides.ts';

// Storms and runaway cost (ADR 0042 § 11), for delivery (create-delivery.ts), which calls it only
// with the chain gate open: a child's storm (storm-child.ts) and a manager's breaker
// (storm-breaker.ts), with what they do outside (storm-sides.ts). A storm's timers act only while
// `live` (the gate open and routing on); a batch slot passed while not live is skipped. Beside
// them, § 10's escalation (create-escalation.ts), which reads the breaker: a paused manager's
// entries escalate only through its batches, never also as stuck.

export interface StormsOptions
  extends
    Pick<SidesOptions, 'log' | 'sessions' | 'inbox' | 'settings'>,
    Partial<Pick<EscalationOptions, 'fold'>> {
  db: DatabaseSync;
}

// Delivery's side, given once it has its sinks.
export interface StormEdges {
  emit: (event: FluxEvent) => void;
  // Delivery looks at the manager's inbox again.
  poke: (manager: string) => void;
  live: () => boolean;
  // A breaker tripped or reset: the tree rows' chips may have moved.
  changed: () => void;
  // The phone, for § 10's escalations and § 11's storm pushes, all folded; null with nowhere
  // to send.
  phone: EscalationEdges['push'];
  // § 12's deliveries pause is set: no stuck clock runs.
  restartPaused: () => boolean;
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
  // A wake turn settled, delivering these entries (storm-child.ts).
  settled: (delivered: readonly InboxEntry[]) => void;
  // Entries a storm demoted wait queued in the manager's inbox, their window ended: they flush.
  flushDue: (manager: string) => boolean;
  // The child was archived or detached: its storm goes.
  forget: (child: string) => void;
  // A logged event, for § 10's rate-limit holds and down managers (create-escalation.ts).
  observe: (event: FluxEvent) => void;
  // § 12's deliveries pause lifted: every `chain` manager's stuck clocks start again now, and a
  // breaker batch slot the pause held goes.
  resumed: () => void;
  // A start's settling has run: each tripped breaker's batch slot is armed (§ 12).
  armed: () => void;
  // The manager's wake turn crashed, nobody causing it: it is `down` (§ 10).
  down: (manager: string) => void;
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
  poke: () => {},
  live: () => false,
  changed: () => {},
  phone: null,
  restartPaused: () => false,
};

// A timer's or an event's work, only while live.
const whenLive =
  (held: Held) =>
  <A extends unknown[]>(run: (...args: A) => void) =>
  (...args: A): void => {
    if (held.edges.live()) run(...args);
  };

const sidesOf = (options: Options, held: Held, escalation: Escalation) =>
  stormSides({
    ...options,
    tree: () => treeIndex(options.sessions),
    emit: (event) => {
      held.edges.emit(event);
    },
    push: (message) => escalation.send(message),
    poke: (manager) => {
      held.edges.poke(manager);
    },
    newId: () => randomBytes(4).toString('hex'),
  });

// One step of a trip, a fault in it logged rather than thrown.
const logged = (manager: string, what: string, run: () => void): void => {
  try {
    run();
  } catch (error) {
    console.error(`flux daemon: session ${manager}: ${what}: ${String(error)}`);
  }
};

const partsOf = (options: Options, held: Held) => {
  const escalation = createEscalation(options);
  const sides = sidesOf(options, held, escalation);
  const { now, schedule } = options;
  const breaker = stormBreaker({
    db: options.db,
    now,
    schedule,
    // The paused chip moves first, and each step is logged on its own, so a throw in either
    // never skips the other: no stale chip, no lost trip push.
    tripped: (manager) => {
      logged(manager, 'paused chip not moved', () => {
        held.edges.changed();
      });
      logged(manager, 'trip not told', () => {
        sides.managerTripped(manager);
      });
    },
    batch: (manager) => {
      if (!held.edges.live()) return false;
      sides.batch(manager);
      return true;
    },
    restartPaused: () => held.edges.restartPaused(),
  });
  const child = stormChild({
    inbox: options.inbox,
    now,
    schedule,
    tripped: sides.childTripped,
    asks: sides.asks,
    ended: (managers) => {
      for (const m of managers) held.edges.poke(m);
    },
  });
  return { breaker, child, escalation };
};

// Whether the breaker is tripped, after it failed: false when that can't be read either.
const pausedOrNot = (
  breaker: { paused: (manager: string) => boolean },
  manager: string,
): boolean => {
  try {
    return breaker.paused(manager);
  } catch (error) {
    console.error(`flux daemon: session ${manager}: breaker unread: ${String(error)}`);
    return false;
  }
};

// The live `chain` managers, whose inboxes a start rebuilds the child storms from.
const chainManagers = (sessions: Options['sessions']): string[] =>
  sessions
    .list()
    .filter((s) => s.chain === true && s.archived !== true)
    .map((s) => s.session);

export const createStorms = (options: Options): Storms => {
  const held: Held = { edges: nothing };
  const { breaker, child, escalation } = partsOf(options, held);
  const live = whenLive(held);
  return {
    connect: (given) => {
      held.edges = given;
      breaker.rebuild();
      child.resume(chainManagers(options.sessions));
      const paused = (manager: string): boolean => breaker.paused(manager) || given.restartPaused();
      escalation.connect({ ...given, push: given.phone, paused });
    },
    // A fault in the breaker is logged, never thrown into delivery's timer; the wake goes unless
    // the breaker got as far as tripping, or when that can't be read either.
    admit: (manager) => {
      try {
        return breaker.admit(manager);
      } catch (error) {
        console.error(`flux daemon: session ${manager}: breaker failed: ${String(error)}`);
        return !pausedOrNot(breaker, manager);
      }
    },
    unadmit: breaker.unadmit,
    paused: breaker.paused,
    reset: (manager) => {
      if (!breaker.reset(manager)) return;
      escalation.reset(manager);
      held.edges.changed();
    },
    routed: live(child.routed),
    settled: (delivered) => {
      child.settled(delivered, held.edges.live());
    },
    flushDue: child.flushDue,
    forget: child.forget,
    observe: escalation.observe,
    resumed: () => {
      for (const s of options.sessions.list()) if (s.chain === true) escalation.reset(s.session);
      breaker.resume();
    },
    down: escalation.down,
    armed: breaker.resume,
    stop: () => {
      breaker.stop();
      child.stop();
      escalation.stop();
    },
  };
};
