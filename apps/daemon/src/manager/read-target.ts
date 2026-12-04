import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { clipLine } from '../clip-line.ts';
import type { EventLog } from '../create-event-log.ts';
import type { SessionRecord } from '../create-session-store.ts';
import { managerAsks } from '../manager-asks.ts';
import { briefRead } from './brief-read.ts';
import { chainScope } from './chain-scope.ts';
import { reportMode } from './report-mode.ts';
import type { Audit, ManagerControlOptions, ManagerRequest } from './manager-types.ts';
import { sessionContext } from './session-context.ts';

const readCap = 40;

// The newest assistant message rides along with the digest, unclipped up to this many characters:
// it is usually the turn's report, the part a manager most needs, and the 120-character line
// clip below cuts it off.
const lastReplyCap = 20_000;

// A notify summary is often the child's report itself, so its digest line is not clipped to 120
// characters like the others: it is flattened to one line and kept whole up to this many characters.
const notifyCap = 4_000;

const notifyText = (summary: string): string => {
  const flat = summary.replaceAll('\n', ' ');
  return flat.length > notifyCap
    ? `${flat.slice(0, notifyCap)}… (${String(flat.length - notifyCap)} more characters)`
    : flat;
};

// The newest assistant message outside the nudge and compact turns (ADR 0042 § 20): the reply to
// a nudge is the agent's notes about itself, not its last real reply.
const lastReal = (
  log: EventLog,
  target: string,
  skipped: (seq: number) => boolean,
): FluxEvent | null => {
  const event = log.lastOfType(target, 'msg.assistant');
  if (event === null || !skipped(event.seq)) return event;
  let found: FluxEvent | null = null;
  let since = 0;
  for (;;) {
    const page = log.read(target, since);
    for (const e of page.events) if (e.type === 'msg.assistant' && !skipped(e.seq)) found = e;
    const last = page.events.at(-1);
    if (page.complete || last === undefined) return found;
    since = last.seq;
  }
};

const lastReply = (log: EventLog, target: string, skipped: (seq: number) => boolean): string => {
  const event = lastReal(log, target, skipped);
  if (event === null || !fluxEvent.isKnown(event) || event.type !== 'msg.assistant') return '';
  const text = event.payload.text;
  const body =
    text.length > lastReplyCap
      ? `${text.slice(0, lastReplyCap)}\n… (${String(text.length - lastReplyCap)} more characters)`
      : text;
  return `\n\nlast assistant message (seq ${String(event.seq)}, in full):\n${body}`;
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
    .filter((e) => !skipped(e.seq))
    .map((e) => digestLine(e))
    .filter((line): line is string => line !== null);
  const digest =
    sessionContext.line(target) +
    (lines.length === 0 ? '(no recent activity)' : lines.join('\n')) +
    lastReply(options.log, target.session, skipped) +
    managerAsks.readSection(
      options.asks,
      request.session,
      target,
      chainScope.answers(options.sessions, options.sessions.get(request.session), target),
    );
  audit(target.session, 'read', `read ${lines.length} of the last ${events.length} events`);
  return { digest, count: lines.length, ...sessionContext.of(target) };
};
