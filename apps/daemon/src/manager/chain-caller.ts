import { chainGate } from '../chain-gate.ts';
import type { SessionRecord } from '../create-session-store.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// What a `chain` manager's sends add to a plain 0025 manager's (ADR 0042 § 5): the sender row each
// records, which is how the router knows whose inbox a turn's outcome goes to. The `report: each |
// batch` modes are gone (ADR 0063 § 5.1): a child's typed report alone decides whether its
// manager wakes.

// Whether the caller counts as a `chain` manager: the gate is open and the caller is `chain`.
const is = (options: ManagerControlOptions, caller: SessionRecord): boolean =>
  (options.chainOpen?.() ?? chainGate.on) && caller.chain === true;

// Every send by a `chain` manager records it as the write's sender.
const sent = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  send: { target: string; seq: number },
): void => {
  if (!is(options, caller)) return;
  options.reports?.recordSend(send.target, send.seq, { manager: caller.session });
};

export const chainCaller: {
  is: typeof is;
  sent: typeof sent;
} = { is, sent };
