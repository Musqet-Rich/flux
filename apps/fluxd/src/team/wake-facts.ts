import type { Report } from '@flux/protocol';

import type { Stands } from './may-wake.ts';

// What is known of a team at one time, for `whichWake`. All times are by the clock of this box.

// A session of the team, as Flux calls it to its manager.
export interface Named {
  readonly id: string;
  // `Builder "Fix the login"`. Of one on a limited member it is from the command that opened it.
  readonly name: string;
  // The box, if that is a limited member: then no words of the session go to an agent by themselves
  // (3-security, 3.5).
  readonly limited?: string | undefined;
}

export interface WaitingReport {
  readonly body: Report;
  readonly from: Named;
  readonly at: number;
  // Whether it is a cause. Not one of a session that the operator stopped, nor a Stop of this manager.
  readonly wakes: boolean;
  // The operator stopped that session, and this is the last that it has to say.
  readonly saysStopped: () => boolean;
  // The operator wrote to that session after its report before this one.
  readonly saysWrote: () => boolean;
}

// An order of this manager that was refused, failed or not done in time.
export interface FailedOrder {
  readonly id: string;
  readonly at: number;
  // One that was only to be known is no cause.
  readonly wakes: boolean;
  // To whom, or what was to be opened.
  readonly about: string;
  readonly code: string | undefined;
}

// A member at rest of which there is something to tell.
export interface RestingMember {
  readonly of: Named;
  readonly since: number;
  // The report with its question, which had no answer yet.
  readonly asks?: string | undefined;
}

// A Lead that gets nothing of what waits for it (6-director, 3.7).
export interface StuckLead {
  readonly of: Named;
  readonly since: number;
  // How it stands, in words.
  readonly how: string;
  // What would wake it, the oldest first.
  readonly waiting: readonly WaitingReport[];
  // Whether it is a cause. Not if the operator stopped it.
  readonly wakes: boolean;
}

export interface WakeFacts {
  readonly stands: Stands;
  // The oldest first, both.
  readonly reports: readonly WaitingReport[];
  readonly orders: readonly FailedOrder[];
  // Those the manager was not told of. Only the Director has any.
  readonly stuck: readonly StuckLead[];
  // None while the manager waits for the operator, or if the last that it was given told of such.
  readonly resting: readonly RestingMember[];
  readonly lastGiven: number | undefined;
  readonly wakes: readonly number[];
}
