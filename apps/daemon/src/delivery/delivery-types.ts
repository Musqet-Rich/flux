import type { FluxEvent, FluxSettings } from '@flux/protocol';

import type { SessionRecord, SessionStore } from '../create-session-store.ts';
import type { InboxStore } from '../routing/create-inbox-store.ts';
import type { RideAlong, SessionSupervisor } from '../supervisor-types.ts';
import type { StormsOptions } from './create-storms.ts';
import type { Flush, HoldGate, Timer } from './delivery-pace.ts';

// Delivery's interfaces (ADR 0042 §§ 7–8, create-delivery.ts): what it needs of a manager's
// supervisor, the daemon's sinks it is connected to, its options and its calls.

// What a wake needs of the manager's supervisor.
export type WakeTarget = Pick<SessionSupervisor, 'send' | 'state' | 'unconsumed'>;

export interface DeliverySinks {
  emit: (event: FluxEvent) => void;
  supervisor: (record: SessionRecord) => WakeTarget;
  // The phone, for § 11's storm pushes and escalations.
  push?: (message: { session: string; type: string; summary: string }) => Promise<void>;
  // A breaker tripped or reset, so the tree rows' chips may have moved (§ 17).
  treeChanged?: () => void;
  chainGate?: boolean;
}

export interface Delivery {
  connect: (sinks: DeliverySinks) => void;
  observe: (event: FluxEvent) => void;
  // The operator interrupted the session's running turn (§ 7): a wake turn under way settles as
  // `interrupted`, and the interrupt counts as an operator turn for pacing.
  interrupted: (session: string) => void;
  // The operator wrote to the session: a turn it joins counts as theirs for pacing.
  operatorWrote: (session: string) => void;
  // The operator's write is about to start a turn on the session (§ 7, Riding along): its queued
  // entries go with it, moved to `in_flight` under a `wake` row logged now. Their wake text and
  // what settles them as failed should the write not reach the agent; null when nothing rides.
  rideAlong: (session: string) => RideAlong | null;
  // The session was archived or detached: a storm of its (§ 11) goes.
  forget: (session: string) => void;
  // A storm-demoted flush is due in the manager's inbox (§ 11), for § 6's "nothing due".
  stormDue: (manager: string) => boolean;
  // The operator switched routing (§ 15): no burst wait carries across the switch.
  switched: () => void;
  // An operator hold on the manager ended (§ 5): what it held back may go.
  holdEnded: (session: string) => void;
  // The operator tapped "release" on its row (`sessions.release`): a tripped breaker resets too.
  release: (session: string) => void;
  // Connected with the chain gate open.
  live: () => boolean;
  // § 12: lifts the deliveries pause, if set, and looks at every `chain` manager's inbox again.
  resumeAll: () => void;
  // Looks at every `chain` manager's inbox again, lifting nothing (a self-update's start).
  look: () => void;
  // The session's agent process exited, `caused` by an interrupt or a close or not.
  exited: (session: string, caused: boolean) => void;
  // A paced wake (not a ride) is bound to the session: a crash now marks it `down` (§ 10), whose
  // page a top-level manager's is (manager-down.ts), so the notifier's crash page stays quiet.
  pagesDown: (session: string) => boolean;
  // The daemon is stopping: no timer fires and nothing more is sent.
  stop: () => void;
}

// The log, sessions and inbox come with the storms' options (create-storms.ts).
export interface DeliveryOptions extends StormsOptions {
  sessions: SessionStore;
  inbox: InboxStore;
  // Whether the operator has routing on (§ 15): off, nothing queued is delivered. The notify
  // toggles, for § 11's pushes.
  settings: { get: () => FluxSettings; getRouting: () => boolean };
  // § 6's digest flush (routing/digest-flush.ts `DigestFlush`); none never flushes.
  flush?: Flush;
  // The operator holds (§ 5, hold/hold-gate.ts); none holds nothing.
  hold?: HoldGate;
  // § 12's deliveries pause (restart-pause.ts); none never pauses.
  pause?: { paused: () => boolean; lift: () => boolean };
  now?: () => number;
  schedule?: (run: () => void, ms: number) => Timer;
}

// A types-only module still needs a runtime export named as the file for the module shape rule
// and for the coverage table; this is that export.
export const deliveryTypes = { version: 1 } as const;
