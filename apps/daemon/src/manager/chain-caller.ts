import { chainGate } from '../chain-gate.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// A `chain` manager's verbs beyond a plain 0025 manager's (ADR 0042 §§ 5, 8): `brief` on its read,
// and the sender row each of its sends records, which is how the router knows whose inbox a
// turn's outcome goes to. A plain manager's tools never offer `brief`, so one that names it anyway
// is refused rather than silently ignored. The `report: each | batch` modes are gone (ADR 0063 §
// 5.1): a child's typed report alone decides whether its manager wakes.

// Whether the caller counts as a `chain` manager: the gate is open and the caller is `chain`.
const is = (options: ManagerControlOptions, caller: SessionRecord): boolean =>
  (options.chainOpen?.() ?? chainGate.on) && caller.chain === true;

const refusePlain = (chain: boolean, name: 'brief', value: unknown): void => {
  if (value === undefined || chain) return;
  throw new DaemonError('bad_params', `${name} is only for chain managers`);
};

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
  refusePlain: typeof refusePlain;
  sent: typeof sent;
} = { is, refusePlain, sent };
