import type { ReportMode } from '../chain-floor/create-report-store.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// `report: each | batch` on a `chain` manager's open and send (ADR 0042 § 6). Only stored here:
// the router reads it in a later slice. A plain 0025 manager's tools never offer it, so one that
// names it anyway is refused rather than silently ignored.

const refusePlain = (caller: SessionRecord, report: ReportMode | undefined): void => {
  if (report === undefined || caller.chain === true) return;
  throw new DaemonError('bad_params', 'report is only for chain managers');
};

// The open's mode becomes the child's default; none given leaves it `each`.
const opened = (
  options: ManagerControlOptions,
  child: string,
  report: ReportMode | undefined,
): void => {
  if (report !== undefined) options.reports?.setDefault(child, report);
};

// Every send by a `chain` manager records its mode, the child's default when it names none.
const sent = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  send: { target: string; seq: number; report: ReportMode | undefined },
): void => {
  const { reports } = options;
  if (caller.chain !== true || reports === undefined) return;
  const report = send.report ?? reports.defaultOf(send.target) ?? 'each';
  reports.recordSend(send.target, send.seq, { manager: caller.session, report });
};

export const reportMode: {
  refusePlain: typeof refusePlain;
  opened: typeof opened;
  sent: typeof sent;
} = { refusePlain, opened, sent };
