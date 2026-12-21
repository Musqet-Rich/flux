import type { FluxEvent } from '@flux/protocol';
import { fluxEvent, guards } from '@flux/protocol';

import type { ControlRequest } from './create-control-socket.ts';
import type { EventFilter, EventLog } from './create-event-log.ts';
import type { SessionStore } from './create-session-store.ts';
import { laterEvent } from './later-event.ts';
import { lineBreak } from './manager/line-break.ts';

// `flux_read` with `full` (ADR 0063 § 2; ADR 0025's read surface, widened): a manager reads the
// fleet's logged report, notify, reply and state events with their payloads in full, instead of
// querying the SQLite file by hand. Read-only and not audited, like `sessions.list`; authorised
// against the caller's persisted `manager` flag by manager-control.ts before it gets here. A
// notify summary is never clipped (it is often the child's report); a report's fields are kept
// whole under their labels; a reply is capped like the read digest's last reply.

type EventsRead = Extract<ControlRequest, { type: 'events.read' }>;
type Kind = NonNullable<EventsRead['kinds']>[number];

const { isString, isFilledString, isInteger, isArrayOf, isOneOf, isOptional } = guards;

const kinds = ['report', 'notify', 'reply', 'state'] as const;
const levels = ['info', 'done', 'blocked'] as const;
const typeOf: Record<Kind, EventFilter['types'][number]> = {
  report: 'report',
  notify: 'notify',
  reply: 'msg.assistant',
  state: 'session.state',
};

const defaultLimit = 50;
const maxLimit = 200;
// The same cap as the read digest's last reply (manager-control.ts).
const replyCap = 20_000;
// What one result may carry, so a page of long replies does not overrun what the agent's MCP
// client accepts from a tool: the oldest blocks past it are left out, and the result says so.
const outputBudget = 80_000;

// A full ISO date and time with its zone, `Z` or an offset: `Date.parse` alone takes `"1"` or a
// local-time `"Dec 4 2026"`, which would read in the box's zone.
const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/u;

const isTimestamp = (v: unknown): v is string =>
  isString(v) && iso.test(v) && !Number.isNaN(Date.parse(v));

const isKinds = (v: unknown): v is Kind[] =>
  isArrayOf(v, (k): k is Kind => isOneOf(k, kinds)) && v.length > 0;

// The control-socket guard for `events.read` (create-control-socket.ts).
const isEventsRead = (v: Record<string, unknown>): boolean =>
  isFilledString(v['session']) &&
  isOptional(v['target'], isFilledString) &&
  isOptional(v['kinds'], isKinds) &&
  isOptional(v['level'], (l): l is string => isOneOf(l, levels)) &&
  isOptional(v['since'], isTimestamp) &&
  isOptional(v['limit'], (n): n is number => isInteger(n, 1) && n <= maxLimit);

const capped = (text: string): string =>
  text.length > replyCap
    ? `${text.slice(0, replyCap)}\n… (${String(text.length - replyCap)} more characters)`
    : text;

// A report field under its label, every further line indented two more spaces (its own indents
// and blank lines kept), so a field with line breaks reads as one and none of its lines can pose
// as a block's header. Notify summaries and replies are printed as logged.
const breaks = new RegExp(lineBreak, 'gu');
const ends = new RegExp(String.raw`^(?:\s|${lineBreak})+|(?:\s|${lineBreak})+$`, 'gu');
const field = (label: string, text: string): string =>
  `${label}: ${text.replaceAll(ends, '').replaceAll(breaks, '\n  ')}`;

// One event as a block: a header line an agent can scan (when, whose, which seq, what kind), then
// the payload text in full. If-chains, not a switch, keep the union narrowing.
const block = (event: FluxEvent, title: string | undefined): string | null => {
  if (!fluxEvent.isKnown(event)) return null;
  const who = title === undefined ? event.session : `${event.session} (${title})`;
  const head = `--- ${event.ts} | ${who} | seq ${String(event.seq)} | `;
  if (event.type === 'report') {
    const { kind, status, needs, next } = event.payload;
    return [
      `${head}report ${kind}`,
      field('status', status),
      field('needs', needs),
      field('next', next),
    ].join('\n');
  }
  if (event.type === 'notify')
    return `${head}notify ${event.payload.level}\n${event.payload.summary}`;
  if (event.type === 'msg.assistant') return `${head}reply\n${capped(event.payload.text)}`;
  if (event.type === 'session.state') {
    const { state, reason } = event.payload;
    return `${head}state ${state}${reason === undefined ? '' : `: ${reason}`}`;
  }
  return null;
};

// Newest first until the budget, always at least one, then turned oldest first.
const fit = (blocks: string[]): { kept: string[]; left: number } => {
  const kept: string[] = [];
  let used = 0;
  for (const b of blocks) {
    if (kept.length > 0 && used + b.length > outputBudget) break;
    kept.push(b);
    used += b.length + 2;
  }
  return { kept: kept.toReversed(), left: blocks.length - kept.length };
};

const describe = (
  request: EventsRead,
  wanted: readonly Kind[],
  only: readonly string[] | undefined,
): string => {
  const parts = [
    `kinds ${wanted.join(', ')}`,
    request.target === undefined
      ? only === undefined
        ? 'every session'
        : 'your subtree'
      : `session ${request.target}`,
    ...(request.level === undefined ? [] : [`notify level ${request.level}`]),
    ...(request.since === undefined ? [] : [`after ${request.since}`]),
  ];
  return parts.join('; ');
};

const narrow = '; read one session, with its target, to see further back';

// The advice to narrow to one session goes only on a read that is not already one.
const footer = (left: number, more: boolean, limit: number, targeted: boolean): string[] => [
  ...(left > 0
    ? [
        `(${String(left)} older matching events left out to stay under ${String(outputBudget)} characters${targeted ? '' : narrow}.)`,
      ]
    : []),
  ...(more ? [`(Older events match too: the newest ${String(limit)} are shown.)`] : []),
];

interface ReadOptions {
  log: EventLog;
  sessions: SessionStore;
}

// An unknown `target` is refused by the store's `get`, as on the other verbs.
const titles = (sessions: SessionStore, target: string | undefined): Map<string, string> =>
  target === undefined
    ? new Map(sessions.list().map((s) => [s.session, s.title]))
    : new Map([[target, sessions.get(target).title]]);

// The query as given, or with `only` (ADR 0042 § 2: a `chain` general's untargeted read covers just
// its subtree) one query per session in it, merged.
const newest = (log: EventLog, filter: EventFilter, only?: readonly string[]): FluxEvent[] =>
  only === undefined
    ? log.newest(filter)
    : only
        .flatMap((session) => log.newest({ ...filter, session }))
        .toSorted(laterEvent)
        .slice(0, filter.limit);

// A `level` with no `kinds` means the notify events at that level alone. `only`, when given, keeps
// an untargeted read to those sessions.
const read = (
  options: ReadOptions,
  request: EventsRead,
  only?: readonly string[],
): { text: string; count: number } => {
  const names = titles(options.sessions, request.target);
  const wanted: readonly Kind[] =
    request.kinds ?? (request.level === undefined ? kinds : ['notify']);
  const limit = Math.min(request.limit ?? defaultLimit, maxLimit);
  // One more than shown, to know whether older events match.
  const found = newest(
    options.log,
    {
      types: [...new Set(wanted)].map((k) => typeOf[k]),
      limit: limit + 1,
      ...(request.target === undefined ? {} : { session: request.target }),
      ...(request.since === undefined ? {} : { after: new Date(request.since).toISOString() }),
      ...(request.level === undefined ? {} : { level: request.level }),
    },
    only,
  );
  const blocks = found
    .slice(0, limit)
    .map((e) => block(e, names.get(e.session)))
    .filter((b): b is string => b !== null);
  const { kept, left } = fit(blocks);
  const head = `Events (${describe(request, wanted, only)}): ${String(kept.length)}, oldest first.`;
  if (kept.length === 0) return { text: `${head}\nNo matching events.`, count: 0 };
  const text = [
    head,
    ...kept,
    ...footer(left, found.length > limit, limit, request.target !== undefined),
  ].join('\n\n');
  return { text, count: kept.length };
};

// One value export per file (engineering.md § Code style).
export const managerEvents: {
  is: typeof isEventsRead;
  read: typeof read;
  maxLimit: number;
} = { is: isEventsRead, read, maxLimit };
