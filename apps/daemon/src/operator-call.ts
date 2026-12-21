import type { FluxEvent } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { EventLog } from './create-event-log.ts';
import type { SessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import { hasManager } from './tree/has-manager.ts';

// The control socket's `choices` and `push` (flux_choices and flux_push, ADR 0063 § 3): each logs
// one event on the calling session's own log, inside the turn that made it. Only a top-level
// session calls them (tree/has-manager.ts): one with a manager is refused before anything is
// logged, since it speaks to its manager with flux_report, never to the operator. Its spawn lists
// neither tool, so this is reached only by an agent whose place changed while it ran.
//
// A push takes the session's plain push slot (ADR 0061 § 1.4, create-push-schedule.ts): one per
// 5 minutes, and none while the operator's `notifyOnAsk` is off. One that gets no slot is logged
// `notPushed`, to the feed only, and the agent is told. The notifier (create-notifier.ts) pushes
// the rest as "needs you", held in quiet hours or a mute until they end; one logged then is marked
// `held`, so the feed and the agent are not told it rang. A slot taken for a push that then
// fails to log is given back, since nothing rang.

export interface OperatorCallOptions {
  log: Pick<EventLog, 'append'>;
  sessions: Pick<SessionStore, 'get'>;
  emit: (event: FluxEvent) => void;
  // Takes the session's plain push slot and returns what gives it back, or null when it may not
  // ring now. Absent, every push rings.
  pushSlot?: (session: string) => (() => void) | null;
  // Whether a "needs you" push is held now, by quiet hours or a mute (create-push-schedule.ts
  // `holding`): one that may ring is logged `held`. Absent, none is.
  pushHeld?: () => boolean;
}

type ChoicesRequest = Extract<ControlRequest, { type: 'choices' }>;
type PushRequest = Extract<ControlRequest, { type: 'push' }>;

const refuseManaged = (options: OperatorCallOptions, session: string, tool: string): void => {
  if (hasManager(options.sessions, session)) {
    throw new DaemonError(
      'bad_params',
      `${tool} is only for a top-level session. This session has a manager: report to it with flux_report instead.`,
    );
  }
};

const choices = (options: OperatorCallOptions, request: ChoicesRequest): void => {
  refuseManaged(options, request.session, 'flux_choices');
  const payload = { options: request.options };
  options.emit(options.log.append(request.session, { type: 'choices', payload }));
};

// Whether the push rings, and whether it waits for quiet hours or a mute to end, for the agent to
// read.
const push = (
  options: OperatorCallOptions,
  request: PushRequest,
): { pushed: boolean; held: boolean } => {
  refuseManaged(options, request.session, 'flux_push');
  const back = options.pushSlot?.(request.session);
  const held = back !== null && options.pushHeld?.() === true;
  const payload = {
    text: request.text,
    ...(back === null ? { notPushed: true } : {}),
    ...(held ? { held: true } : {}),
  };
  let event: FluxEvent;
  try {
    event = options.log.append(request.session, { type: 'push', payload });
  } catch (error) {
    back?.();
    throw error;
  }
  options.emit(event);
  return { pushed: back !== null, held };
};

export const operatorCall: { choices: typeof choices; push: typeof push } = { choices, push };
