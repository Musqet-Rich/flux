import { clipLine } from '../clip-line.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { nudgeTexts } from '../nudge-texts.ts';
import { sessionLifecycle } from '../session-lifecycle.ts';
import { compactTarget } from './compact-target.ts';
import type { Audit, ManagerControlOptions, ManagerRequest } from './manager-types.ts';
import { chainCaller } from './chain-caller.ts';
import { reuseGate } from './reuse-gate.ts';

type Send = Extract<ManagerRequest, { type: 'session.send' }>;

// What the manager is told beyond the seq: the target was cleared first, or revived from the
// archive (ADR 0063 § 13), with who sent each held write the clear dropped; and a send held while
// the session saves its notes and compacts (ADR 0042 § 20), delivered after, with the size that
// caused it.
const resultOf = (
  options: ManagerControlOptions,
  request: Send,
  session: string,
  sent: { seq: number; revived: boolean; held: boolean; dropped?: string[] },
): Record<string, unknown> => {
  const { seq, revived, held, dropped } = sent;
  const told = {
    ...(request.fresh === true ? { fresh: true } : {}),
    ...(revived ? { revived: true } : {}),
    ...(dropped === undefined ? {} : { dropped }),
  };
  if (!held) return { seq, ...told };
  const { contextTokens } = options.sessions.get(session);
  return {
    seq,
    deferred: 'context',
    ...(contextTokens === undefined ? {} : { contextTokens }),
    ...told,
  };
};

export const sendToTarget = async (
  options: ManagerControlOptions,
  request: Send,
  target: SessionRecord,
  audit: Audit,
): Promise<unknown> => {
  const { text } = request;
  // A bare `/clear` is the clear here as on `agent.send` (ADR 0034): handed to the worker it
  // would run the harness's own, leaving the box resuming the old context at the next spawn.
  // A fresh send is the same clear, then the text (ADR 0063 § 13.2), so a fresh `/clear` clears
  // once.
  const clearing = sessionLifecycle.isClearCommand(text);
  const { live, revived, cleared, dropped } = await reuseGate.ready(
    options,
    request,
    target,
    clearing,
  );
  const reuse = { revived, ...(dropped === undefined ? {} : { dropped }) };
  const how = `${revived ? 'revived; ' : ''}${request.fresh === true ? 'fresh; ' : ''}`;
  if (clearing && cleared !== undefined) {
    audit(live.session, 'send', `${how}${clipLine(text)}`);
    return resultOf(options, request, live.session, { seq: cleared.seq, ...reuse, held: false });
  }
  if (compactTarget.isCompact(text)) return compactTarget.compactTo(options, request, live, audit);
  const supervisor = options.supervisor(live);
  // A broadcast's label goes before a message, never a slash command, which must stay one. Any
  // text opening with `/` reads as one, as everywhere the daemon tells them apart (nudge-texts.ts).
  const { label } = request;
  const delivered =
    label === undefined || nudgeTexts.isCommand(text) ? text : `${label}\n\n${text}`;
  const seq = await supervisor.send(delivered, [], [], null, [], {
    manager: request.session,
  });
  chainCaller.sent(options, options.sessions.get(request.session), { target: live.session, seq });
  audit(live.session, 'send', `${how}${clipLine(text)}`);
  return resultOf(options, request, live.session, { seq, ...reuse, held: supervisor.holds(seq) });
};
