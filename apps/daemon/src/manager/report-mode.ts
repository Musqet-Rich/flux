import { chainGate } from '../chain-gate.ts';
import type { ReportMode } from '../chain-floor/create-report-store.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// `report: each | batch` on a `chain` manager's open and send (ADR 0042 § 6), and `brief` on its
// read (§ 8). The modes are only stored here: the router reads them in a later slice. A plain 0025
// manager's tools never offer either parameter, so one that names one anyway is refused rather
// than silently ignored.

// Whether the caller counts as a `chain` manager for these parameters: the gate is open and the
// caller is `chain`. Every verb that takes `report` or `brief` asks this one helper.
const chainCaller = (options: ManagerControlOptions, caller: SessionRecord): boolean =>
  (options.chainOpen?.() ?? chainGate.on) && caller.chain === true;

const refusePlain = (chain: boolean, name: 'report' | 'brief', value: unknown): void => {
  if (value === undefined || chain) return;
  throw new DaemonError('bad_params', `${name} is only for chain managers`);
};

// The open's mode becomes the child's default under this manager; none given leaves it `each`.
const opened = (
  options: ManagerControlOptions,
  manager: string,
  child: string,
  report: ReportMode | undefined,
): void => {
  if (report !== undefined) options.reports?.setDefault(manager, child, report);
};

// Every send by a `chain` manager records its mode, else its default for the child, else `each`.
const sent = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  send: { target: string; seq: number; report: ReportMode | undefined },
): void => {
  const { reports } = options;
  if (!chainCaller(options, caller) || reports === undefined) return;
  const report = send.report ?? reports.defaultOf(caller.session, send.target) ?? 'each';
  reports.recordSend(send.target, send.seq, { manager: caller.session, report });
};

export const reportMode: {
  chainCaller: typeof chainCaller;
  refusePlain: typeof refusePlain;
  opened: typeof opened;
  sent: typeof sent;
} = { chainCaller, refusePlain, opened, sent };
