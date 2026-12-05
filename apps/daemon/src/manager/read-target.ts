import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { clipLine } from '../clip-line.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { managerAsks } from '../manager-asks.ts';
import { briefRead } from './brief-read.ts';
import { chainScope } from './chain-scope.ts';
import { readTurn } from './read-turn.ts';
import { reportMode } from './report-mode.ts';
import type { Audit, ManagerControlOptions, ManagerRequest } from './manager-types.ts';
import { sessionContext } from './session-context.ts';

const readCap = 40;

// A notify summary is often the child's report itself, so its digest line is not clipped to 120
// characters like the others: it is flattened to one line and kept whole up to this many characters.
const notifyCap = 4_000;

const notifyText = (summary: string): string => {
  const flat = summary.replaceAll('\n', ' ');
  return flat.length > notifyCap
    ? `${flat.slice(0, notifyCap)}… (${String(flat.length - notifyCap)} more characters)`
    : flat;
};

// One line of a target's activity, roles and short text, for the read digest; null for events that
// do not belong in a supervision summary. If-chains, not a switch, keep the union narrowing without
// listing every event type the daemon knows.
const digestLine = (event: FluxEvent): string | null => {
  if (!fluxEvent.isKnown(event)) return null;
  if (event.type === 'msg.user') return `user: ${clipLine(event.payload.text)}`;
  if (event.type === 'msg.assistant') return `assistant: ${clipLine(event.payload.text)}`;
  if (event.type === 'tool.start' || event.type === 'tool.end') {
    return `tool: ${clipLine(event.payload.summary)}`;
  }
  if (event.type === 'notify')
    return `notify (${event.payload.level}): ${notifyText(event.payload.summary)}`;
  if (event.type === 'ask') return `ask: ${clipLine(event.payload.question)}`;
  if (event.type === 'ask.answered') return managerAsks.answeredLine(event);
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
  const caller = options.sessions.get(request.session);
  reportMode.refusePlain(reportMode.chainCaller(options, caller), 'brief', request.brief);
  if (request.brief === true) return briefRead(options, target, audit);
  const limit = request.limit ?? readCap;
  const last = options.log.lastSeq(target.session);
  const since = Math.max(0, last - limit);
  const skips = options.held?.skips(target.session) ?? [];
  const skipped = (seq: number): boolean => skips.some(([from, to]) => seq >= from && seq <= to);
  const events = options.log.read(target.session, since, limit).events;
  const lines = events
    .filter((e) => !skipped(e.seq) || readTurn.heldRow(e))
    .map((e) => digestLine(e))
    .filter((line): line is string => line !== null);
  const turn = readTurn.of(options, target);
  const digest =
    readTurn.lines(options.log, target, turn, Date.now()) +
    sessionContext.line(target) +
    (lines.length === 0 ? readTurn.empty(turn) : lines.join('\n')) +
    readTurn.lastReply(options.log, target.session, skipped) +
    managerAsks.readSection(
      options.asks,
      request.session,
      target,
      chainScope.answers(options.sessions, options.sessions.get(request.session), target),
    );
  audit(target.session, 'read', `read ${lines.length} of the last ${events.length} events`);
  const { state, pending } = turn;
  return { digest, count: lines.length, state, pending, ...sessionContext.of(target) };
};
