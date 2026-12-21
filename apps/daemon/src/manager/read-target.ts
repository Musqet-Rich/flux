import type { EventPayloads, FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { clipLine } from '../clip-line.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { readTurn } from './read-turn.ts';
import type { Audit, ManagerControlOptions, ManagerRequest } from './manager-types.ts';
import { sessionContext } from './session-context.ts';
import { wholeLine } from './whole-line.ts';

const readCap = 40;

// A report, and a notify summary, which is often the child's report itself, is not clipped to 120
// characters like the other digest lines but kept whole on one line (whole-line.ts).

// One line of a target's activity, roles and short text, for the read digest; null for events that
// do not belong in a supervision summary. If-chains, not a switch, keep the union narrowing without
// listing every event type the daemon knows.
type Answered = EventPayloads['ask.answered'];

// How an older build's ask was settled, then the answer when there was one.
const settledBy = ({ by, manager }: Answered): string => {
  if (manager !== undefined) return `answered by manager ${manager}`;
  if (by === 'device') return 'answered by the operator';
  return by === 'timeout' ? 'settled by its timeout' : 'aborted';
};

const answeredLine = (answered: Answered): string => {
  const { answer } = answered;
  return `ask ${settledBy(answered)}${answer === '' ? '' : `: ${clipLine(answer)}`}`;
};

const digestLine = (event: FluxEvent): string | null => {
  if (!fluxEvent.isKnown(event)) return null;
  if (event.type === 'msg.user') return `user: ${clipLine(event.payload.text)}`;
  if (event.type === 'msg.assistant') return `assistant: ${clipLine(event.payload.text)}`;
  if (event.type === 'tool.start' || event.type === 'tool.end') {
    return `tool: ${clipLine(event.payload.summary)}`;
  }
  if (event.type === 'notify')
    return `notify (${event.payload.level}): ${wholeLine(event.payload.summary)}`;
  if (event.type === 'report') {
    const { kind, status, needs, next } = event.payload;
    return `report (${kind}): ${wholeLine(`${status} / needs: ${needs} / next: ${next}`)}`;
  }
  // An `ask` and its answer, which only an older build logs (flux_ask was removed in 2.0).
  if (event.type === 'ask') return `ask: ${clipLine(event.payload.question)}`;
  if (event.type === 'ask.answered') return answeredLine(event.payload);
  if (event.type === 'manager.answered') {
    const { actor, askId, detail } = event.payload;
    return `manager ${actor} answered ask ${askId}: ${detail}`;
  }
  if (event.type === 'file.offered') return `offered file: ${event.payload.attachment.name}`;
  if (event.type === 'write.dropped') {
    const { seq, by, manager, reason } = event.payload;
    const sender = manager === undefined ? by : `manager ${manager}`;
    return `dropped unsent: message ${seq} from ${sender} (${reason})`;
  }
  if (event.type === 'session.state') return `state: ${event.payload.state}`;
  return null;
};

export const readTarget = (
  options: ManagerControlOptions,
  request: Extract<ManagerRequest, { type: 'session.read' }>,
  target: SessionRecord,
  audit: Audit,
): unknown => {
  const limit = request.limit ?? readCap;
  const last = options.log.lastSeq(target.session);
  const since = Math.max(0, last - limit);
  const skips = options.held?.skips(target.session) ?? [];
  const skipped = (seq: number): boolean => skips.some(([from, to]) => seq >= from && seq <= to);
  const events = options.log.read(target.session, since, limit).events;
  const lines = events
    .filter((e) => !skipped(e.seq))
    .map((e) => digestLine(e))
    .filter((line): line is string => line !== null);
  const turn = readTurn.of(options, target);
  const digest =
    readTurn.lines(options.log, target, turn, Date.now()) +
    sessionContext.line(target) +
    (lines.length === 0 ? readTurn.empty(turn) : lines.join('\n')) +
    readTurn.lastReply(options.log, target.session, skipped, turn);
  audit(target.session, 'read', `read ${lines.length} of the last ${events.length} events`);
  const { state, pending } = turn;
  return { digest, count: lines.length, state, pending, ...sessionContext.of(target) };
};
