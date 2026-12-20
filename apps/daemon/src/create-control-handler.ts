import type { Attachment, FluxEvent } from '@flux/protocol';
import { attachment } from '@flux/protocol';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import type { Answer } from './create-ask-registry.ts';
import type { AttachmentStore } from './create-attachment-store.ts';
import type { ControlRequest } from './create-control-socket.ts';
import { DaemonError } from './daemon-error.ts';
import { logReport } from './log-report.ts';
import type { ManagerControlOptions } from './manager-control.ts';
import { managerControl } from './manager-control.ts';
import type { StopCheck } from './report-gate/check-stop.ts';
import { checkStop } from './report-gate/check-stop.ts';

// What the control socket does with each request: `ask` logs the question, parks the session in
// waiting_user until an answer or the timeout, then logs the answer; `notify` logs; `report` logs
// a managed session's flux_report (log-report.ts, ADR 0063 § 4); `compact`
// sends `/compact` to the agent as a queued user turn (self-compaction, ADR 0008); `offer` copies
// a file in as an attachment and logs `file.offered` for the operator to download (ADR 0036,
// flux_file_send); `pair` mints a pairing URL; `devices.rm` revokes a device; the manager verbs
// (ADR 0025) list/open/send/close/read/answer other sessions, each authorised against the caller's
// persisted `manager` flag; `stop.check` answers the report gate's Stop hook (ADR 0042 § 19).

export interface ControlHandlerOptions extends ManagerControlOptions {
  attachments: Pick<AttachmentStore, 'offer' | 'remove' | 'markSent'>;
  pairingUrl: () => string;
  revokeDevice: (deviceId: string) => Promise<void>;
  askTimeoutMs?: number;
  // Whether the session's live agent was spawned without flux_ask (the ask-tool switch,
  // create-ask-tool-spawns.ts); absent in tests that skip it, where every agent but a chain
  // manager has it.
  askWithheld?: (session: string) => boolean;
  // Takes the session's urgent push slot (ADR 0060 § 4, create-push-schedule.ts) and returns what
  // gives it back, or null when it had one; absent, every urgent notify is urgent.
  urgentSlot?: (session: string) => (() => void) | null;
  // The same for a plain push (ADR 0061 § 1.4), one per 5 minutes; null too when the push could
  // not go at all (`notifyOnAsk` off, a routed child). Absent, every push request pushes.
  pushSlot?: (session: string) => (() => void) | null;
}

const defaultAskTimeoutMs = 30 * 60 * 1000;

type OfferRequest = Extract<ControlRequest, { type: 'offer' }>;

// The agent's path is resolved against the session's worktree, where its relative paths live; a
// leading `~/` is the flux user's home, as the agent's own shell would read it.
const sourcePath = (worktree: string, path: string): string =>
  path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : resolve(worktree, path);

// The copy is taken first and the event logged after; a log that refuses the row takes the copy
// back out, so no file sits on the box that no event names. Only the append is guarded: once the
// row is in the log the file must stay, whatever the broadcast does; a rollback that fails too
// reports the append's error, the one that matters. The row is then marked sent at the event's
// seq, as a message's attachments are, so even a sweep that predates the `offered` mark (an older
// daemon run on this database) sees a sent file and keeps it. The agent gets the shape the device
// sees, so its tool result can say what it offered.
const offer = async (
  options: ControlHandlerOptions,
  worktree: string,
  request: OfferRequest,
): Promise<{ attachment: Attachment }> => {
  const source = sourcePath(worktree, request.path);
  const { id, name, mime, size } = await options.attachments.offer(request.session, source);
  const shown: Attachment = { id, name, mime, size, image: attachment.isImage(mime, size) };
  const note = request.note?.trim() ?? '';
  const payload = { attachment: shown, ...(note === '' ? {} : { note }) };
  let logged: FluxEvent;
  try {
    logged = options.log.append(request.session, { type: 'file.offered', payload });
  } catch (error) {
    await options.attachments.remove(id).catch(() => null);
    throw error;
  }
  options.emit(logged);
  // Best effort: the `offered` mark already keeps the row from this daemon's sweep, so a failed
  // update must not turn an offer the operator can see into an error for the agent.
  try {
    options.attachments.markSent([id], logged.seq);
  } catch {
    // Nothing to undo; see above.
  }
  return { attachment: shown };
};

type AskRequest = Extract<ControlRequest, { type: 'ask' }>;

// `ask` logs the question, parks the session in waiting_user until the first answer (a device, a
// manager, ADR 0042 § 9) or the timeout, then logs the answer.
const ask = async (
  options: ControlHandlerOptions,
  session: string,
  request: AskRequest,
  signal?: AbortSignal,
): Promise<Answer> => {
  const append = (input: Parameters<ControlHandlerOptions['log']['append']>[1]): void => {
    options.emit(options.log.append(session, input));
  };
  const askId = crypto.randomUUID();
  const timeoutMs = request.timeoutMs ?? options.askTimeoutMs ?? defaultAskTimeoutMs;
  const timeoutAt = new Date(Date.now() + timeoutMs).toISOString();
  const supervisor = options.supervisor(options.sessions.get(session));
  const { question } = request;
  const choices = request.options === undefined ? {} : { options: request.options };
  append({ type: 'ask', payload: { askId, question, ...choices, timeoutAt } });
  supervisor.waiting(true);
  const open = { askId, session, question, ...choices };
  const answer = await options.asks.ask(open, timeoutMs, signal);
  supervisor.waiting(false);
  append({ type: 'ask.answered', payload: { askId, ...answer } });
  // A manager's answer (ADR 0042 § 9) is audited after the answer itself, on the asking
  // session's log, so the timeline reads the answer and then who gave it.
  if (answer.manager !== undefined) {
    append({
      type: 'manager.answered',
      payload: {
        actor: answer.manager,
        target: session,
        askId,
        detail: managerControl.clip(answer.answer),
      },
    });
  }
  return answer;
};

// The report gate (ADR 0042 § 19), with the chain gate and each session's live turn provenance.
// A late hook from an archived or ended session passes without making it a fresh supervisor.
const stopCheck = (options: ControlHandlerOptions, request: StopCheck) => {
  const record = options.sessions.get(request.session);
  if (record.archived || record.state === 'ended') return {};
  const gate = options.chainOpen?.();
  const supervisor = (session: string) => options.supervisor(options.sessions.get(session));
  const provenance = (session: string): string[] => supervisor(session).provenance();
  const compacting = (session: string): boolean => supervisor(session).compacting();
  const live = { provenance, compacting };
  return checkStop({ ...options, ...live, ...(gate === undefined ? {} : { gate }) }, request);
};

// Throws when the session's agent has no flux_ask, so a call that reaches the box anyway is
// refused before anything is logged.
const refuseAsk = (
  options: ControlHandlerOptions,
  record: { session: string; chain?: boolean },
): void => {
  // A `chain` manager has no flux_ask (ADR 0042 § 3): its server does not list it, and a blocked
  // manager would stop its whole subtree.
  if (record.chain === true) {
    throw new DaemonError(
      'bad_params',
      'a chain manager has no flux_ask: put the question in your reply, then end the turn with flux_notify level blocked and the question in needs:',
    );
  }
  // The ask-tool switch off. Judged by the agent's spawn, not the current switch, so an agent
  // given the tool before the switch went off keeps it (create-ask-tool-spawns.ts).
  if (options.askWithheld?.(record.session) === true) {
    throw new DaemonError(
      'bad_params',
      'flux_ask is switched off on this box: put the question in your reply, then end the turn with flux_notify level blocked and the question in needs:',
    );
  }
};

type NotifyRequest = Extract<ControlRequest, { type: 'notify' }>;

// Urgent rides only on `blocked` (ADR 0060 § 4); on any other level it is dropped. One past its
// session's limit is logged marked `demoted`. Urgent implies push (ADR 0061 § 1.2), so a dropped
// or demoted urgent is a push request: logged `push` when it will go (within the session's plain
// limit, `notifyOnAsk` on and no routed child), else `notPushed`, so the feed can say which. A
// slot taken for a notify that then fails to log is given back, since nothing rang.
const notify = (options: ControlHandlerOptions, session: string, r: NotifyRequest): void => {
  const { level, summary } = r;
  const urgent = level === 'blocked' && r.urgent === true;
  const back = urgent ? options.urgentSlot?.(session) : undefined;
  const rings = urgent && back !== null;
  const asked = !rings && (r.push === true || r.urgent === true);
  const plain = asked ? options.pushSlot?.(session) : undefined;
  const payload = {
    level,
    summary,
    ...(urgent ? (rings ? { urgent: true } : { demoted: true }) : {}),
    ...(asked ? (plain === null ? { notPushed: true } : { push: true }) : {}),
  };
  let event: FluxEvent;
  try {
    event = options.log.append(session, { type: 'notify', payload });
  } catch (error) {
    back?.();
    plain?.();
    throw error;
  }
  options.emit(event);
};

export const createControlHandler = (
  options: ControlHandlerOptions,
): ((request: ControlRequest, signal?: AbortSignal) => Promise<unknown>) => {
  return async (request, signal) => {
    if (request.type === 'pair') return { url: options.pairingUrl() };
    if (request.type === 'devices.rm') {
      await options.revokeDevice(request.deviceId);
      return {};
    }
    // The manager verbs authorise the caller themselves (ADR 0025 §5) before touching any session.
    if (managerControl.is(request)) return managerControl.handle(options, request, signal);
    // The report gate (ADR 0042 § 19) only reads; a nudge sequence's own turns are `self`, exempt.
    if (request.type === 'stop.check') return stopCheck(options, request);
    // attach-control.ts sends the PR tools' verbs to pr-control.ts, and a script's verbs to
    // script-send.ts, script-wait.ts and script-sessions.ts, instead.
    if (
      request.type === 'pr.status' ||
      request.type === 'pr.wait' ||
      request.type === 'script.send' ||
      request.type === 'script.wait' ||
      request.type === 'script.sessions'
    ) {
      throw new DaemonError('bad_params', `${request.type} is not handled here`);
    }
    const record = options.sessions.get(request.session);
    // A nudge sequence (ADR 0042 § 20) refuses the agent's ask, notify, report and file offer during its
    // own turns, and its ask until the held writes have gone out, so nothing is logged, pushed or
    // rung while it saves its notes and compacts, and no open ask sits behind the held writes.
    const supervisor = options.supervisor(record);
    if (request.type === 'compact') {
      await supervisor.compact(request.focus);
      return {};
    }
    const refused = supervisor.refusal(request.type);
    if (refused !== null) throw new DaemonError('conflict', refused);
    if (request.type === 'notify') {
      notify(options, record.session, request);
      return {};
    }
    if (request.type === 'report') {
      logReport(options, record, request);
      return {};
    }
    if (request.type === 'offer') return offer(options, record.worktree, request);
    refuseAsk(options, record);
    return ask(options, record.session, request, signal);
  };
};
