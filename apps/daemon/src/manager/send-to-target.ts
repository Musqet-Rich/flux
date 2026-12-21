import { clipLine } from '../clip-line.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { nudgeTexts } from '../nudge-texts.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';
import { compactTarget } from './compact-target.ts';
import { managerRefusals } from './manager-refusals.ts';
import type { Audit, ManagerControlOptions, ManagerRequest } from './manager-types.ts';
import { chainCaller } from './chain-caller.ts';

export const sendToTarget = async (
  options: ManagerControlOptions,
  request: Extract<ManagerRequest, { type: 'session.send' }>,
  target: SessionRecord,
  audit: Audit,
): Promise<unknown> => {
  const { text } = request;
  if (target.archived) throw new DaemonError('bad_params', `session ${target.session} is archived`);
  const caller = options.sessions.get(request.session);
  // A bare `/clear` is the clear here as on `agent.send` (ADR 0034): handed to the worker it
  // would run the harness's own, leaving the box resuming the old context at the next spawn.
  if (sessionLifecycle.isClearCommand(text)) {
    managerRefusals.operatorHeld(options, target);
    const { seq } = await options.clearSession(target.session, request.session);
    audit(target.session, 'send', clipLine(text));
    return { seq };
  }
  if (compactTarget.isCompact(text))
    return compactTarget.compactTo(options, request, target, audit);
  const supervisor = options.supervisor(target);
  // A broadcast's label goes before a message, never a slash command, which must stay one. Any
  // text opening with `/` reads as one, as everywhere the daemon tells them apart (nudge-texts.ts).
  const { label } = request;
  const delivered =
    label === undefined || nudgeTexts.isCommand(text) ? text : `${label}\n\n${text}`;
  const seq = await supervisor.send(delivered, [], [], null, [], {
    manager: request.session,
  });
  chainCaller.sent(options, caller, { target: target.session, seq });
  audit(target.session, 'send', clipLine(text));
  // Held while the session saves its notes and compacts (ADR 0042 § 20): delivered after, and
  // the manager is told so, with the size that caused it.
  if (!supervisor.holds(seq)) return { seq };
  const { contextTokens } = options.sessions.get(target.session);
  return { seq, deferred: 'context', ...(contextTokens === undefined ? {} : { contextTokens }) };
};
