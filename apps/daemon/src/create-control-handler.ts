import type { ControlRequest } from './create-control-socket.ts';
import { DaemonError } from './daemon-error.ts';
import { operatorCall } from './operator-call.ts';
import { logReport } from './log-report.ts';
import type { ManagerControlOptions } from './manager-control.ts';
import { managerControl } from './manager-control.ts';
import type { ToolCheck } from './compaction-guard/check-tool.ts';
import { checkTool } from './compaction-guard/check-tool.ts';
import type { StopCheck } from './report-gate/check-stop.ts';
import { checkStop } from './report-gate/check-stop.ts';

// What the control socket does with each request: `report` logs a managed session's flux_report
// (log-report.ts, ADR 0063 § 4); `choices` and `push` log a top-level session's flux_choices and
// flux_push (operator-call.ts, § 3); `pair` mints a pairing URL; `devices.rm` revokes a device;
// the manager verbs (ADR 0025) list/open/send/close/read other sessions, each authorised against
// the caller's persisted `manager` flag; `stop.check` answers the report gate's Stop hook (ADR
// 0063 § 4.1), and `tool.check` the compaction guard's PreToolUse hook (§ 6.5).

export interface ControlHandlerOptions extends ManagerControlOptions {
  pairingUrl: () => string;
  revokeDevice: (deviceId: string) => Promise<void>;
  // Takes the session's push slot (ADR 0061 § 1.4, create-push-schedule.ts), one per 5 minutes,
  // and returns what gives it back, or null when it had one or the push could not go at all
  // (`notifyOnAsk` off, a routed child). Absent, every push request pushes.
  pushSlot?: (session: string) => (() => void) | null;
  // Whether a "needs you" push would be held now (quiet hours or a mute), so a flux_push says so.
  pushHeld?: () => boolean;
}

// The report gate (ADR 0063 § 4.1), with the chain gate and each session's live turn provenance.
// A late hook from an archived or ended session passes without making it a fresh supervisor.
const stopCheck = (options: ControlHandlerOptions, request: StopCheck) => {
  const record = options.sessions.get(request.session);
  if (record.archived || record.state === 'ended') return {};
  const gate = options.chainOpen?.();
  const supervisor = (session: string) => options.supervisor(options.sessions.get(session));
  const provenance = (session: string): string[] => supervisor(session).provenance();
  return checkStop({ ...options, provenance, ...(gate === undefined ? {} : { gate }) }, request);
};

// The compaction guard (ADR 0063 § 6.5). A late hook from an archived or ended session allows the
// call without making it a fresh supervisor.
const toolCheck = (options: ControlHandlerOptions, request: ToolCheck) => {
  const record = options.sessions.get(request.session);
  if (record.archived || record.state === 'ended') return {};
  return checkTool({ sessions: options.sessions, supervisor: options.supervisor(record) }, request);
};

type TierRequest = Extract<ControlRequest, { type: 'report' | 'choices' | 'push' }>;

// The calls that follow the session's place in the tree (ADR 0063 §§ 3, 4): a managed session's
// report, a top-level one's choices and push.
const tierCall = (options: ControlHandlerOptions, request: TierRequest): object => {
  if (request.type === 'report') {
    logReport(options, request);
    return {};
  }
  if (request.type === 'choices') {
    operatorCall.choices(options, request);
    return {};
  }
  return operatorCall.push(options, request);
};

export const createControlHandler = (
  options: ControlHandlerOptions,
): ((request: ControlRequest) => Promise<unknown>) => {
  return async (request) => {
    if (request.type === 'pair') return { url: options.pairingUrl() };
    if (request.type === 'devices.rm') {
      await options.revokeDevice(request.deviceId);
      return {};
    }
    // The manager verbs authorise the caller themselves (ADR 0025 §5) before touching any session.
    if (managerControl.is(request)) return managerControl.handle(options, request);
    // The report gate (ADR 0063 § 4.1) only reads; a nudge sequence's own turns are `self`, exempt.
    if (request.type === 'stop.check') return stopCheck(options, request);
    if (request.type === 'tool.check') return toolCheck(options, request);
    // attach-control.ts sends flux_pr's `pr.status` to pr-control.ts, and a script's verbs to
    // script-send.ts, script-wait.ts and script-sessions.ts, instead.
    if (
      request.type === 'pr.status' ||
      request.type === 'script.send' ||
      request.type === 'script.wait' ||
      request.type === 'script.sessions'
    ) {
      throw new DaemonError('bad_params', `${request.type} is not handled here`);
    }
    const record = options.sessions.get(request.session);
    // A nudge sequence (ADR 0042 § 20) refuses the agent's report, choices and push during its
    // own turns, so nothing is logged, pushed or rung while it saves its notes and compacts.
    const refused = options.supervisor(record).refusal(request.type);
    if (refused !== null) throw new DaemonError('conflict', refused);
    return tierCall(options, request);
  };
};
